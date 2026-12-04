import "server-only";

import { randomUUID } from "node:crypto";

import { getDb } from "@/db/client";
import { jsonObject } from "@/db/json";
import type { FiscalAddress } from "@/db/types";
import type { Invoice, Prisma } from "@/generated/prisma/client";
import {
  buildFocusNfePayload,
  createFocusNfeClient,
  isHomologationXml,
  loadFocusNfeConfig,
  translateSefazMessage,
  type FocusHttpTransport,
  type FocusNfeClient,
  type FocusNfeDocument,
} from "@/integrations/focus-nfe";
import { getMarketplaceAdapter } from "@/integrations/registry";
import type { MarketplaceChannel } from "@/integrations/types";
import { authorizationMatchesSecret } from "@/lib/secure-compare";
import { ensureFocusIssuer, loadFocusEmissionToken } from "@/services/focus-issuer";
import { ensureFreshMarketplaceCredentials } from "@/services/marketplace-token";
import { writeSyncLog } from "@/services/sync-logs";

const SHOPEE_DELAY_MS = 5 * 60 * 1000;
/** Lease while a delivery worker holds a claimed job (crash recovery). */
const DELIVERY_CLAIM_LEASE_MS = 15 * 60 * 1000;

export type InvoicePublic = {
  id: string;
  orderId: string;
  providerRef: string | null;
  accessKey: string | null;
  number: string | null;
  series: string | null;
  status: "pending" | "authorized" | "rejected" | "cancelled";
  statusLabel: string;
  errorMessage: string | null;
  xmlUrl: string | null;
  danfeUrl: string | null;
  deliveryStatus: string;
  deliveryError: string | null;
  deliveryDueAt: string | null;
  cancellationAllowed: boolean | null;
  createdAt: string;
  updatedAt: string;
};

export type EmitInvoiceResult =
  | { ok: true; invoice: InvoicePublic }
  | { ok: false; code: string; message: string; invoice?: InvoicePublic };

function statusLabel(status: InvoicePublic["status"]) {
  switch (status) {
    case "authorized":
      return "Autorizada";
    case "rejected":
      return "Rejeitada";
    case "cancelled":
      return "Cancelada";
    default:
      return "Processando";
  }
}

function toPublic(row: Invoice): InvoicePublic {
  return {
    id: row.id,
    orderId: row.orderId,
    providerRef: row.providerRef,
    accessKey: row.accessKey,
    number: row.number,
    series: row.series,
    status: row.status,
    statusLabel: statusLabel(row.status),
    errorMessage: row.errorMessage,
    xmlUrl: row.xmlUrl,
    danfeUrl: row.danfeUrl,
    deliveryStatus: row.deliveryStatus,
    deliveryError: row.deliveryError,
    deliveryDueAt: row.deliveryDueAt?.toISOString() ?? null,
    cancellationAllowed: row.cancellationAllowed,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function partyRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function textField(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function buildProviderRef(orderId: string) {
  // Stable-enough unique ref claimed before Focus call; UUID suffix avoids collisions.
  return `ord_${orderId.replace(/-/g, "")}_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

function applyDocumentToRow(
  doc: FocusNfeDocument,
  client: FocusNfeClient,
): Prisma.InvoiceUpdateInput {
  const status = client.mapDocumentStatus(doc);
  return {
    status,
    accessKey: doc.accessKey,
    number: doc.number,
    series: doc.series,
    xmlUrl: doc.xmlPath,
    danfeUrl: doc.danfePath,
    errorMessage:
      status === "rejected"
        ? translateSefazMessage(doc.mensagemSefaz, doc.statusCode)
        : status === "authorized"
          ? null
          : doc.mensagemSefaz
            ? translateSefazMessage(doc.mensagemSefaz, doc.statusCode)
            : null,
    cancellationAllowed: doc.cancellationAllowed,
    updatedAt: new Date(),
  };
}

async function scheduleMarketplaceDelivery(input: {
  invoiceId: string;
  ownerId: string;
  channel: MarketplaceChannel;
  environment: string;
}) {
  const now = new Date();
  if (input.environment !== "producao") {
    await getDb().invoice.updateMany({
      where: { id: input.invoiceId, ownerId: input.ownerId },
      data: {
        deliveryStatus: "blocked_homolog",
        deliveryError:
          "NF-e de homologação (Focus) não pode ser enviada a marketplaces de produção como nota válida. Configure FOCUS_NFE_ENVIRONMENT=producao e XML autorizado de produção, com a flag ALLOW_INVOICE_UPLOAD do canal.",
        deliveryDueAt: null,
        updatedAt: now,
      },
    });
    return;
  }

  const dueAt =
    input.channel === "shopee"
      ? new Date(now.getTime() + SHOPEE_DELAY_MS)
      : now;

  await getDb().invoice.updateMany({
    where: { id: input.invoiceId, ownerId: input.ownerId },
    data: {
      deliveryStatus: input.channel === "shopee" ? "scheduled" : "pending",
      deliveryDueAt: dueAt,
      deliveryError: null,
      updatedAt: now,
    },
  });
}

/**
 * Claim a unique provider ref in DB before calling Focus.
 * Concurrent callers for the same open order serialize on the order row.
 */
export async function claimInvoiceEmission(input: {
  ownerId: string;
  orderId: string;
}): Promise<
  | { ok: true; invoiceId: string; providerRef: string; reused: boolean }
  | { ok: false; code: string; message: string; invoiceId?: string }
> {
  return getDb().$transaction(async (tx) => {
    const [order] = await tx.$queryRaw<Array<{ id: string; invoiceId: string | null }>>`
      SELECT id, invoice_id AS "invoiceId"
      FROM orders
      WHERE id = CAST(${input.orderId} AS uuid)
        AND owner_id = CAST(${input.ownerId} AS uuid)
      FOR UPDATE
    `;

    if (!order) {
      return {
        ok: false as const,
        code: "PEDIDO_NAO_ENCONTRADO",
        message: "Pedido não encontrado.",
      };
    }

    if (order.invoiceId) {
      const [existing] = await tx.$queryRaw<Invoice[]>`
        SELECT
          id,
          owner_id AS "ownerId",
          order_id AS "orderId",
          provider_ref AS "providerRef",
          access_key AS "accessKey",
          number,
          series,
          status,
          xml_url AS "xmlUrl",
          danfe_url AS "danfeUrl",
          error_message AS "errorMessage",
          delivery_status AS "deliveryStatus",
          delivery_due_at AS "deliveryDueAt",
          delivery_attempts AS "deliveryAttempts",
          delivery_error AS "deliveryError",
          cancellation_allowed AS "cancellationAllowed",
          created_at AS "createdAt",
          updated_at AS "updatedAt"
        FROM invoices
        WHERE id = CAST(${order.invoiceId} AS uuid)
          AND owner_id = CAST(${input.ownerId} AS uuid)
        FOR UPDATE
      `;

      if (existing) {
        if (existing.status === "authorized") {
          return {
            ok: false as const,
            code: "NFE_JA_AUTORIZADA",
            message: "Este pedido já tem NF-e autorizada.",
            invoiceId: existing.id,
          };
        }
        if (existing.status === "pending" && existing.providerRef) {
          // Ambiguous/in-flight: reuse same ref (consult/retry), never create another.
          return {
            ok: true as const,
            invoiceId: existing.id,
            providerRef: existing.providerRef,
            reused: true,
          };
        }
        if (existing.status === "rejected" || existing.status === "cancelled") {
          // Allow a new claim with a new ref after terminal failure/cancel.
        } else if (existing.providerRef) {
          return {
            ok: true as const,
            invoiceId: existing.id,
            providerRef: existing.providerRef,
            reused: true,
          };
        }
      }
    }

    const providerRef = buildProviderRef(input.orderId);
    const inserted = await tx.invoice.create({
      data: {
        ownerId: input.ownerId,
        orderId: input.orderId,
        providerRef,
        status: "pending",
        deliveryStatus: "none",
      },
    });

    await tx.order.updateMany({
      where: { id: input.orderId, ownerId: input.ownerId },
      data: { invoiceId: inserted.id },
    });

    return {
      ok: true as const,
      invoiceId: inserted.id,
      providerRef,
      reused: false,
    };
  });
}

export async function emitInvoiceForOrder(input: {
  ownerId: string;
  orderId: string;
  client?: FocusNfeClient;
  transport?: FocusHttpTransport;
}): Promise<EmitInvoiceResult> {
  const config = loadFocusNfeConfig();
  const client =
    input.client ?? createFocusNfeClient({ config, transport: input.transport });

  const issuerResult = await ensureFocusIssuer({
    ownerId: input.ownerId,
    client,
    transport: input.transport,
  });
  if (!issuerResult.ok) {
    return { ok: false, code: issuerResult.code, message: issuerResult.message };
  }

  const orderRow = await getDb().order.findFirst({
    where: { id: input.orderId, ownerId: input.ownerId },
  });
  const orderStore = orderRow
    ? await getDb().store.findFirst({ where: { id: orderRow.storeId, ownerId: input.ownerId } })
    : null;
  const order = orderRow && orderStore
    ? { ...orderRow, channel: orderStore.channel, metadata: jsonObject(orderRow.metadata) }
    : null;

  if (!order) {
    return { ok: false, code: "PEDIDO_NAO_ENCONTRADO", message: "Pedido não encontrado." };
  }

  const profile = await getDb().fiscalProfile.findUnique({ where: { ownerId: input.ownerId } });
  if (!profile) {
    return {
      ok: false,
      code: "PERFIL_FISCAL_AUSENTE",
      message: "Cadastre o perfil fiscal antes de emitir.",
    };
  }

  const itemRows = await getDb().orderItem.findMany({
    where: { orderId: input.orderId, ownerId: input.ownerId },
  });
  const lineProducts = itemRows.some((item) => item.productId)
    ? await getDb().product.findMany({
      where: {
        ownerId: input.ownerId,
        id: { in: itemRows.flatMap((item) => item.productId ? [item.productId] : []) },
      },
      select: { id: true, title: true, sku: true, ncm: true, origin: true },
    })
    : [];
  const lineProductById = new Map(lineProducts.map((product) => [product.id, product]));
  const lines = itemRows.map((item) => {
    const product = item.productId ? lineProductById.get(item.productId) : undefined;
    return {
      ...item,
      productTitle: product?.title ?? null,
      productSku: product?.sku ?? null,
      ncm: product?.ncm ?? null,
      origin: product?.origin ?? null,
    };
  });

  const buyerData = partyRecord(order.buyerData) ?? {};
  const recipient =
    partyRecord(buyerData.recipient)
    ?? partyRecord(order.metadata?.recipient)
    ?? partyRecord(buyerData.buyer);
  const addressExtra =
    partyRecord(recipient?.address)
    ?? partyRecord(order.metadata?.recipientAddress)
    ?? {};

  const paymentMeta = partyRecord(order.metadata?.payment);
  const authorizationCode = textField(paymentMeta?.authorizationCode)
    ?? textField(paymentMeta?.authorization_code);

  const payloadResult = buildFocusNfePayload({
    issuer: {
      cnpj: profile.cnpj,
      razaoSocial: profile.razaoSocial,
      ie: profile.ie,
      crt: profile.crt === 4 ? 4 : 1,
      address: profile.address as FiscalAddress,
    },
    recipient: {
      name: textField(recipient?.name) ?? "",
      taxId: textField(recipient?.taxId) ?? "",
      email: textField(recipient?.email),
      phone: textField(recipient?.phone),
      street: textField(recipient?.street) ?? textField(addressExtra.street) ?? "",
      number: textField(recipient?.number) ?? textField(addressExtra.number) ?? "",
      neighborhood:
        textField(recipient?.neighborhood) ?? textField(addressExtra.neighborhood) ?? "",
      city: textField(recipient?.city) ?? textField(addressExtra.city) ?? "",
      state: textField(recipient?.state) ?? textField(addressExtra.state) ?? "",
      postalCode: textField(recipient?.postalCode) ?? textField(addressExtra.postalCode) ?? "",
      municipalityCode:
        textField(recipient?.municipalityCode)
        ?? textField(addressExtra.municipalityCode)
        ?? "",
      complement: textField(recipient?.complement) ?? textField(addressExtra.complement),
      country: textField(recipient?.country),
    },
    items: lines.map((line) => ({
      description: line.productTitle ?? line.title ?? "Item",
      quantity: line.quantity,
      unitPriceCents: line.unitPriceCents,
      ncm: line.ncm ?? "",
      origin: line.origin ?? "",
      cfop: profile.defaultCfop,
      csosn: profile.defaultCsosn,
      sku: line.productSku ?? undefined,
    })),
    financials: {
      freightCents: order.freightCents ?? 0,
      discountCents: order.discountCents ?? 0,
      totalAmountCents: order.totalAmountCents,
      ...(authorizationCode
        ? {
            payment: {
              method: textField(paymentMeta?.method) ?? "99",
              amountCents: order.totalAmountCents,
              authorizationCode,
            },
          }
        : {}),
    },
  });

  if (!payloadResult.ok) {
    return {
      ok: false,
      code: payloadResult.code,
      message: payloadResult.message,
    };
  }

  const claim = await claimInvoiceEmission({
    ownerId: input.ownerId,
    orderId: input.orderId,
  });
  if (!claim.ok) {
    const invoice = claim.invoiceId
      ? await getInvoice(input.ownerId, claim.invoiceId)
      : undefined;
    return {
      ok: false,
      code: claim.code,
      message: claim.message,
      invoice: invoice ?? undefined,
    };
  }

  if (claim.reused) {
    const consulted = await client.getNfe({
      emissionToken: issuerResult.emissionToken,
      ref: claim.providerRef,
    });
    if (consulted.ok) {
      await persistFocusDocument({
        ownerId: input.ownerId,
        invoiceId: claim.invoiceId,
        doc: consulted.data,
        client,
        channel: order.channel,
        environment: issuerResult.issuer.environment,
      });
      const invoice = await getInvoice(input.ownerId, claim.invoiceId);
      return { ok: true, invoice: invoice! };
    }
    // If consult failed with not found, retry emit with same ref.
  }

  const emitted = await client.emitNfe({
    emissionToken: issuerResult.emissionToken,
    ref: claim.providerRef,
    payload: payloadResult.payload,
  });

  if (!emitted.ok) {
    if (emitted.ambiguous) {
      const consulted = await client.getNfe({
        emissionToken: issuerResult.emissionToken,
        ref: claim.providerRef,
      });
      if (consulted.ok) {
        await persistFocusDocument({
          ownerId: input.ownerId,
          invoiceId: claim.invoiceId,
          doc: consulted.data,
          client,
          channel: order.channel,
          environment: issuerResult.issuer.environment,
        });
        const invoice = await getInvoice(input.ownerId, claim.invoiceId);
        return { ok: true, invoice: invoice! };
      }

      // Ambiguous POST + failed consult: keep pending + same provider_ref.
      // Never reject — a new claim would mint another Focus note.
      await getDb().invoice.updateMany({
        where: { id: claim.invoiceId, ownerId: input.ownerId },
        data: {
          status: "pending",
          errorMessage:
            "Emissão em andamento ou sem confirmação da Focus. Tente novamente em instantes — a mesma referência será reutilizada.",
        },
      });

      const invoice = await getInvoice(input.ownerId, claim.invoiceId);
      return {
        ok: false,
        code: "NFE_EMIT_AMBIGUA",
        message:
          "Não foi possível confirmar a emissão na Focus (timeout ou falha temporária). A nota permanece pendente com a mesma referência — não gere outra.",
        invoice: invoice ?? undefined,
      };
    }

    // Clear non-ambiguous Focus failures (e.g. 4xx) → rejected.
    await getDb().invoice.updateMany({
      where: { id: claim.invoiceId, ownerId: input.ownerId },
      data: {
        status: "rejected",
        errorMessage: emitted.message,
      },
    });

    const invoice = await getInvoice(input.ownerId, claim.invoiceId);
    return {
      ok: false,
      code: emitted.code,
      message: emitted.message,
      invoice: invoice ?? undefined,
    };
  }

  await persistFocusDocument({
    ownerId: input.ownerId,
    invoiceId: claim.invoiceId,
    doc: emitted.data,
    client,
    channel: order.channel,
    environment: issuerResult.issuer.environment,
  });

  const invoice = await getInvoice(input.ownerId, claim.invoiceId);
  return { ok: true, invoice: invoice! };
}

async function persistFocusDocument(input: {
  ownerId: string;
  invoiceId: string;
  doc: FocusNfeDocument;
  client: FocusNfeClient;
  channel: MarketplaceChannel;
  environment: string;
}) {
  const patch = applyDocumentToRow(input.doc, input.client);
  await getDb().invoice.updateMany({
    where: { id: input.invoiceId, ownerId: input.ownerId },
    data: patch,
  });

  if (input.client.mapDocumentStatus(input.doc) === "authorized") {
    await scheduleMarketplaceDelivery({
      invoiceId: input.invoiceId,
      ownerId: input.ownerId,
      channel: input.channel,
      environment: input.environment,
    });
  }
}

export async function getInvoice(ownerId: string, invoiceId: string) {
  const row = await getDb().invoice.findFirst({ where: { id: invoiceId, ownerId } });
  return row ? toPublic(row) : null;
}

export async function getInvoiceByOrder(ownerId: string, orderId: string) {
  const row = await getDb().invoice.findFirst({
    where: { orderId, ownerId },
    orderBy: { createdAt: "desc" },
  });
  return row ? toPublic(row) : null;
}

/**
 * Cancel an authorized NF-e when Focus reports cancellation is allowed.
 * Eligibility comes only from provider responses (`cancellationAllowed`).
 */
export async function cancelInvoiceForOrder(input: {
  ownerId: string;
  orderId: string;
  justificativa: string;
  client?: FocusNfeClient;
  transport?: FocusHttpTransport;
}): Promise<EmitInvoiceResult> {
  const justificativa = input.justificativa.trim();
  if (justificativa.length < 15) {
    return {
      ok: false,
      code: "JUSTIFICATIVA_CURTA",
      message: "A justificativa do cancelamento precisa ter pelo menos 15 caracteres.",
    };
  }

  const currentInvoice = await getDb().invoice.findFirst({
    where: { orderId: input.orderId, ownerId: input.ownerId },
    orderBy: { createdAt: "desc" },
  });
  const order = currentInvoice
    ? await getDb().order.findFirst({ where: { id: currentInvoice.orderId, ownerId: input.ownerId } })
    : null;
  const store = order
    ? await getDb().store.findFirst({ where: { id: order.storeId, ownerId: input.ownerId } })
    : null;
  const issuer = await getDb().focusIssuer.findUnique({ where: { ownerId: input.ownerId } });
  const row = currentInvoice && order && store
    ? { invoice: currentInvoice, channel: store.channel, environment: issuer?.environment ?? null }
    : null;

  if (!row) {
    return {
      ok: false,
      code: "NFE_NAO_ENCONTRADA",
      message: "Este pedido ainda não tem NF-e.",
    };
  }

  if (row.invoice.status === "cancelled") {
    const invoice = toPublic(row.invoice);
    return { ok: true, invoice };
  }

  if (row.invoice.status !== "authorized") {
    return {
      ok: false,
      code: "NFE_NAO_AUTORIZADA",
      message: "Só é possível cancelar uma NF-e autorizada.",
      invoice: toPublic(row.invoice),
    };
  }

  if (row.invoice.cancellationAllowed !== true) {
    return {
      ok: false,
      code: "CANCELAMENTO_NAO_PERMITIDO",
      message: "A Focus não permite cancelar esta NF-e no momento.",
      invoice: toPublic(row.invoice),
    };
  }

  if (!row.invoice.providerRef) {
    return {
      ok: false,
      code: "NFE_SEM_REF",
      message: "A NF-e não tem referência na Focus para cancelar.",
      invoice: toPublic(row.invoice),
    };
  }

  const config = loadFocusNfeConfig();
  const client =
    input.client ?? createFocusNfeClient({ config, transport: input.transport });
  const emissionToken = await loadFocusEmissionToken(input.ownerId);
  if (!emissionToken) {
    return {
      ok: false,
      code: "EMISSOR_AUSENTE",
      message: "Emissor Focus não vinculado. Não é possível cancelar.",
      invoice: toPublic(row.invoice),
    };
  }

  const cancelled = await client.cancelNfe({
    emissionToken,
    ref: row.invoice.providerRef,
    justificativa,
  });

  if (!cancelled.ok) {
    return {
      ok: false,
      code: cancelled.code,
      message: cancelled.message,
      invoice: toPublic(row.invoice),
    };
  }

  await persistFocusDocument({
    ownerId: input.ownerId,
    invoiceId: row.invoice.id,
    doc: cancelled.data,
    client,
    channel: row.channel,
    environment: row.environment ?? config.environment,
  });

  const invoice = await getInvoice(input.ownerId, row.invoice.id);
  return { ok: true, invoice: invoice! };
}

export async function applyFocusWebhook(input: {
  ref: string;
  body: Record<string, unknown>;
  authorizationHeader: string | null;
  client?: FocusNfeClient;
  transport?: FocusHttpTransport;
}): Promise<{ ok: true } | { ok: false; code: string; message: string; status: number }> {
  const config = loadFocusNfeConfig();
  if (!config.webhookSecret) {
    return {
      ok: false,
      code: "WEBHOOK_NAO_CONFIGURADO",
      message: "FOCUS_NFE_WEBHOOK_SECRET não configurado.",
      status: 503,
    };
  }

  if (!authorizationMatchesSecret(input.authorizationHeader, config.webhookSecret)) {
    return {
      ok: false,
      code: "WEBHOOK_NAO_AUTORIZADO",
      message: "Autorização do webhook Focus inválida.",
      status: 401,
    };
  }

  const invoiceRow = await getDb().invoice.findFirst({ where: { providerRef: input.ref } });
  const invoiceOrder = invoiceRow
    ? await getDb().order.findFirst({ where: { id: invoiceRow.orderId, ownerId: invoiceRow.ownerId } })
    : null;
  const invoiceStore = invoiceOrder
    ? await getDb().store.findFirst({ where: { id: invoiceOrder.storeId, ownerId: invoiceRow!.ownerId } })
    : null;
  const invoice = invoiceRow && invoiceOrder && invoiceStore
    ? {
      id: invoiceRow.id,
      ownerId: invoiceRow.ownerId,
      providerRef: invoiceRow.providerRef,
      status: invoiceRow.status,
      channel: invoiceStore.channel,
    }
    : null;

  if (!invoice || !invoice.providerRef) {
    return {
      ok: false,
      code: "NFE_NAO_ENCONTRADA",
      message: "Referência Focus não encontrada.",
      status: 404,
    };
  }

  const issuer = await getDb().focusIssuer.findUnique({ where: { ownerId: invoice.ownerId } });
  if (!issuer) {
    return {
      ok: false,
      code: "EMISSOR_AUSENTE",
      message: "Emissor Focus não vinculado ao dono da nota.",
      status: 409,
    };
  }

  const client =
    input.client ?? createFocusNfeClient({ config, transport: input.transport });
  const emissionToken = await loadFocusEmissionToken(invoice.ownerId);
  if (!emissionToken) {
    return {
      ok: false,
      code: "TOKEN_AUSENTE",
      message: "Token de emissão do emissor ausente.",
      status: 409,
    };
  }

  // Canonical lookup — do not trust webhook body alone for status transitions.
  const consulted = await client.getNfe({
    emissionToken,
    ref: invoice.providerRef,
  });
  if (!consulted.ok) {
    return {
      ok: false,
      code: consulted.code,
      message: consulted.message,
      status: 502,
    };
  }

  // Preserve authorized/cancelled against stale processing events.
  if (
    (invoice.status === "authorized" || invoice.status === "cancelled")
    && client.mapDocumentStatus(consulted.data) === "pending"
  ) {
    return { ok: true };
  }

  await persistFocusDocument({
    ownerId: invoice.ownerId,
    invoiceId: invoice.id,
    doc: consulted.data,
    client,
    channel: invoice.channel,
    environment: issuer.environment,
  });

  return { ok: true };
}

export async function downloadInvoiceFile(input: {
  ownerId: string;
  invoiceId: string;
  kind: "xml" | "danfe";
  client?: FocusNfeClient;
  transport?: FocusHttpTransport;
}): Promise<
  | { ok: true; bytes: Buffer; contentType: string; filename: string }
  | { ok: false; code: string; message: string; status: number }
> {
  const row = await getDb().invoice.findFirst({
    where: { id: input.invoiceId, ownerId: input.ownerId },
  });
  if (!row) {
    return { ok: false, code: "NFE_NAO_ENCONTRADA", message: "Nota não encontrada.", status: 404 };
  }

  const path = input.kind === "xml" ? row.xmlUrl : row.danfeUrl;
  if (!path) {
    return {
      ok: false,
      code: "ARQUIVO_INDISPONIVEL",
      message: "Arquivo ainda não disponível para esta nota.",
      status: 404,
    };
  }

  const emissionToken = await loadFocusEmissionToken(input.ownerId);
  if (!emissionToken) {
    return {
      ok: false,
      code: "TOKEN_AUSENTE",
      message: "Token de emissão do emissor ausente.",
      status: 409,
    };
  }

  const config = loadFocusNfeConfig();
  const client =
    input.client ?? createFocusNfeClient({ config, transport: input.transport });
  const downloaded = await client.downloadFile({
    emissionToken,
    pathOrUrl: path,
  });
  if (!downloaded.ok) {
    return {
      ok: false,
      code: downloaded.code,
      message: downloaded.message,
      status: 502,
    };
  }

  const contentType =
    downloaded.data.contentType
    ?? (input.kind === "xml" ? "application/xml" : "application/pdf");
  const filename =
    input.kind === "xml"
      ? `nfe-${row.accessKey ?? row.id}.xml`
      : `danfe-${row.accessKey ?? row.id}.pdf`;

  return {
    ok: true,
    bytes: downloaded.data.bytes,
    contentType,
    filename,
  };
}

function invoiceUploadTarget(
  channel: MarketplaceChannel,
  externalOrderId: string,
  metadata: Record<string, unknown>,
) {
  if (channel === "mercado_livre") {
    const shipmentIds = Array.isArray(metadata.shipmentIds)
      ? metadata.shipmentIds.map(String)
      : [];
    const shipmentId = shipmentIds[0] ?? textField(metadata.shipmentId);
    return shipmentId ? { shipmentId } : null;
  }
  if (channel === "shopee") {
    const orderSn = textField(metadata.orderSn) ?? externalOrderId;
    return { orderSn };
  }
  const packageIds = Array.isArray(metadata.packageIds)
    ? metadata.packageIds.map(String)
    : [];
  const orderIds = Array.isArray(metadata.orderIds)
    ? metadata.orderIds.map(String)
    : [externalOrderId];
  const packageId = packageIds[0];
  if (!packageId) return null;
  return { packageId, orderIds };
}

/**
 * Deliver authorized production XML to the origin marketplace.
 * Homolog XML is never uploaded as a valid production invoice.
 */
export async function deliverInvoiceToMarketplace(input: {
  ownerId: string;
  invoiceId: string;
  client?: FocusNfeClient;
  transport?: FocusHttpTransport;
  force?: boolean;
}): Promise<{ ok: true } | { ok: false; code: string; message: string }> {
  const invoice = await getDb().invoice.findFirst({
    where: { id: input.invoiceId, ownerId: input.ownerId },
  });
  const order = invoice
    ? await getDb().order.findFirst({ where: { id: invoice.orderId, ownerId: input.ownerId } })
    : null;
  const store = order
    ? await getDb().store.findFirst({ where: { id: order.storeId, ownerId: input.ownerId } })
    : null;
  const issuer = await getDb().focusIssuer.findUnique({ where: { ownerId: input.ownerId } });
  const row = invoice && order && store
    ? {
      invoice,
      externalOrderId: order.externalOrderId,
      metadata: order.metadata,
      storeId: order.storeId,
      channel: store.channel,
      environment: issuer?.environment ?? null,
    }
    : null;

  if (!row) {
    return { ok: false, code: "NFE_NAO_ENCONTRADA", message: "Nota não encontrada." };
  }
  if (row.invoice.status !== "authorized") {
    return {
      ok: false,
      code: "NFE_NAO_AUTORIZADA",
      message: "Só é possível enviar NF-e autorizada ao marketplace.",
    };
  }

  if (row.environment !== "producao") {
    await getDb().invoice.updateMany({
      where: { id: input.invoiceId, ownerId: input.ownerId },
      data: {
        deliveryStatus: "blocked_homolog",
        deliveryError:
          "Pré-requisito: Focus em produção com XML autorizado (tpAmb=1). Homologação não é enviada aos marketplaces.",
      },
    });
    return {
      ok: false,
      code: "ENTREGA_BLOQUEADA_HOMOLOG",
      message:
        "NF-e de homologação não pode ser enviada a marketplaces de produção. Use FOCUS_NFE_ENVIRONMENT=producao.",
    };
  }

  if (
    !input.force
    && row.invoice.deliveryStatus === "scheduled"
    && row.invoice.deliveryDueAt
    && row.invoice.deliveryDueAt.getTime() > Date.now()
  ) {
    return {
      ok: false,
      code: "ENTREGA_AGENDADA",
      message: `Aguarde até ${row.invoice.deliveryDueAt.toISOString()} (atraso Shopee de 5 minutos).`,
    };
  }

  const downloaded = await downloadInvoiceFile({
    ownerId: input.ownerId,
    invoiceId: input.invoiceId,
    kind: "xml",
    client: input.client,
    transport: input.transport,
  });
  if (!downloaded.ok) {
    return { ok: false, code: downloaded.code, message: downloaded.message };
  }

  const xml = downloaded.bytes.toString("utf8");
  if (isHomologationXml(xml)) {
    await getDb().invoice.updateMany({
      where: { id: input.invoiceId, ownerId: input.ownerId },
      data: {
        deliveryStatus: "blocked_homolog",
        deliveryError: "XML com tpAmb=2 (homologação SEFAZ) bloqueado para upload em marketplace.",
      },
    });
    return {
      ok: false,
      code: "XML_HOMOLOGACAO",
      message: "XML de homologação não é enviado aos marketplaces como nota válida.",
    };
  }

  const target = invoiceUploadTarget(
    row.channel,
    row.externalOrderId,
    partyRecord(row.metadata) ?? {},
  );
  if (!target) {
    await getDb().invoice.updateMany({
      where: { id: input.invoiceId, ownerId: input.ownerId },
      data: {
        deliveryStatus: "failed",
        deliveryError: "Pedido sem identificador de envio/pacote exigido pelo canal.",
        deliveryAttempts: row.invoice.deliveryAttempts + 1,
      },
    });
    return {
      ok: false,
      code: "ALVO_MARKETPLACE",
      message: "Pedido sem identificador de envio/pacote exigido pelo canal.",
    };
  }

  const creds = await ensureFreshMarketplaceCredentials({
    ownerId: input.ownerId,
    storeId: row.storeId,
    channel: row.channel,
  });
  if (!creds.ok) {
    await getDb().invoice.updateMany({
      where: { id: input.invoiceId, ownerId: input.ownerId },
      data: {
        deliveryStatus: "failed",
        deliveryError: creds.message,
        deliveryAttempts: row.invoice.deliveryAttempts + 1,
        deliveryDueAt: new Date(Date.now() + 60_000),
      },
    });
    return { ok: false, code: creds.code, message: creds.message };
  }

  const adapter = getMarketplaceAdapter(row.channel);
  const uploaded = await adapter.uploadInvoice({
    accessToken: creds.credentials.accessToken,
    extras: creds.credentials.extras,
    xml,
    target,
    metadata: partyRecord(row.metadata) ?? {},
  });

  await writeSyncLog({
    ownerId: input.ownerId,
    storeId: row.storeId,
    channel: row.channel,
    action: "upload_invoice",
    status: uploaded.ok ? "success" : "error",
    payloadSummary: {
      invoiceId: input.invoiceId,
      target,
    },
    errorDetail: uploaded.ok ? null : uploaded.message,
  });

  if (!uploaded.ok) {
    await getDb().invoice.updateMany({
      where: { id: input.invoiceId, ownerId: input.ownerId },
      data: {
        deliveryStatus: "failed",
        deliveryError: uploaded.message,
        deliveryAttempts: row.invoice.deliveryAttempts + 1,
        deliveryDueAt: new Date(Date.now() + 60_000),
      },
    });
    return { ok: false, code: uploaded.code, message: uploaded.message };
  }

  await getDb().invoice.updateMany({
    where: { id: input.invoiceId, ownerId: input.ownerId },
    data: {
      deliveryStatus: "delivered",
      deliveryError: null,
      deliveryAttempts: row.invoice.deliveryAttempts + 1,
      deliveryDueAt: null,
    },
  });

  return { ok: true };
}

/**
 * Atomically claim due delivery jobs (FOR UPDATE SKIP LOCKED + lease on due_at)
 * so two worker ticks cannot double-upload the same invoice.
 */
async function claimDueInvoiceDeliveryJobs(input: {
  limit: number;
  now: Date;
}): Promise<Array<{ id: string; ownerId: string }>> {
  const leaseUntil = new Date(input.now.getTime() + DELIVERY_CLAIM_LEASE_MS);

  return getDb().$transaction(async (tx) => tx.$queryRaw<Array<{ id: string; ownerId: string }>>`
      WITH due AS (
        SELECT id
        FROM invoices
        WHERE delivery_status IN ('pending', 'scheduled', 'failed')
          AND (delivery_due_at IS NULL OR delivery_due_at <= ${input.now})
          AND status = 'authorized'
        ORDER BY delivery_due_at ASC NULLS FIRST
        LIMIT ${input.limit}
        FOR UPDATE SKIP LOCKED
      )
      UPDATE invoices AS i
      SET
        delivery_due_at = ${leaseUntil},
        updated_at = now()
      FROM due
      WHERE i.id = due.id
      RETURNING i.id, i.owner_id AS "ownerId"
    `);
}

/**
 * Process due marketplace delivery jobs (DB-backed; survives restart).
 */
export async function processDueInvoiceDeliveries(input?: {
  limit?: number;
  now?: Date;
  client?: FocusNfeClient;
  transport?: FocusHttpTransport;
}) {
  const now = input?.now ?? new Date();
  const limit = input?.limit ?? 20;

  const due = await claimDueInvoiceDeliveryJobs({ limit, now });

  const results: Array<{ invoiceId: string; ok: boolean; code?: string; message?: string }> = [];
  for (const job of due) {
    const result = await deliverInvoiceToMarketplace({
      ownerId: job.ownerId,
      invoiceId: job.id,
      client: input?.client,
      transport: input?.transport,
      force: true,
    });
    results.push({
      invoiceId: job.id,
      ok: result.ok,
      ...(result.ok ? {} : { code: result.code, message: result.message }),
    });
  }
  return results;
}

export async function emitInvoiceBatch(input: {
  ownerId: string;
  orderIds: string[];
  client?: FocusNfeClient;
  transport?: FocusHttpTransport;
}) {
  const results: Array<{
    orderId: string;
    ok: boolean;
    code?: string;
    message?: string;
    invoice?: InvoicePublic;
  }> = [];

  for (const orderId of input.orderIds) {
    const result = await emitInvoiceForOrder({
      ownerId: input.ownerId,
      orderId,
      client: input.client,
      transport: input.transport,
    });
    if (result.ok) {
      results.push({ orderId, ok: true, invoice: result.invoice });
    } else {
      results.push({
        orderId,
        ok: false,
        code: result.code,
        message: result.message,
        invoice: result.invoice,
      });
    }
  }

  return results;
}
