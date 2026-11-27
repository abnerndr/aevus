import { randomBytes, randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { POST as register } from "@/app/api/auth/cadastro/route";
import { GET as getSettings } from "@/app/api/configuracoes/route";
import { getDb } from "@/db/client";
import { fiscalProfiles, invoices, orderItems, products, stores } from "@/db/schema";
import type { FocusHttpRequest, FocusHttpResponse } from "@/integrations/focus-nfe";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import { createCredentialCipher } from "@/lib/credential-crypto";
import {
  applyFocusWebhook,
  claimInvoiceEmission,
  deliverInvoiceToMarketplace,
  emitInvoiceForOrder,
  processDueInvoiceDeliveries,
} from "@/services/invoices";
import { upsertNormalizedOrder } from "@/services/orders";
import { buildPkcs12Fixture } from "@/testing/pkcs12-fixture";

vi.mock("server-only", () => ({}));

const databaseUrl = process.env.TEST_DATABASE_URL;
const appUrl = "https://app.example.test";
const testId = randomUUID();
const emailSuffix = `@nfe-${testId}.example.test`;
const encryptionKey = randomBytes(32);
const webhookSecret = "hook-secret-test";
const masterToken = "master-token-test";

type Auth = { cookie: string; sessionId: string; ownerId: string };

function request(url: string, options: {
  method?: string;
  body?: object | string;
  cookie?: string;
  sessionId?: string;
  authorization?: string;
} = {}) {
  const headers = new Headers({ origin: appUrl });
  if (options.body !== undefined) headers.set("content-type", "application/json");
  if (options.cookie) headers.set("cookie", options.cookie);
  if (options.sessionId) headers.set(sessionIdentityHeader, options.sessionId);
  if (options.authorization) headers.set("authorization", options.authorization);
  return new NextRequest(appUrl + url, {
    method: options.method ?? "GET",
    headers,
    body: typeof options.body === "string"
      ? options.body
      : options.body !== undefined
        ? JSON.stringify(options.body)
        : undefined,
  });
}

async function account(): Promise<Auth> {
  const response = await register(request("/api/auth/cadastro", {
    method: "POST",
    body: {
      name: "Vendedor NFe",
      email: randomUUID() + emailSuffix,
      password: "senha-test-123",
    },
  }));
  expect(response.status).toBe(201);
  const { data: user } = await response.json();
  const cookie = response.headers.get("set-cookie")!.split(";")[0]!;
  const settings = await getSettings(request("/api/configuracoes", { cookie }));
  return {
    cookie,
    ownerId: user.id,
    sessionId: settings.headers.get(sessionIdentityHeader)!,
  };
}

function mockFocusTransport(state: {
  refs: Map<string, Record<string, unknown>>;
  emitCalls: number;
}) {
  return async (req: FocusHttpRequest): Promise<FocusHttpResponse> => {
    if (req.url.includes("/empresas") && req.method === "POST") {
      const body = {
        id: "company-1",
        cnpj: "11222333000181",
        token_homologacao: "issuer-homolog-token",
        token_producao: "issuer-prod-token",
      };
      return {
        status: 200,
        headers: { get: () => "application/json" },
        text: async () => JSON.stringify(body),
        arrayBuffer: async () => Buffer.from(JSON.stringify(body)),
        json: async () => body,
      };
    }
    if (req.url.includes("/empresas/") && req.method === "PUT") {
      const body = { id: "company-1" };
      return {
        status: 200,
        headers: { get: () => "application/json" },
        text: async () => JSON.stringify(body),
        arrayBuffer: async () => Buffer.from(JSON.stringify(body)),
        json: async () => body,
      };
    }
    if (req.method === "POST" && req.url.includes("/nfe")) {
      state.emitCalls += 1;
      const url = new URL(req.url);
      const ref = url.searchParams.get("ref")!;
      if (state.refs.has(ref)) {
        const existing = state.refs.get(ref)!;
        return {
          status: 200,
          headers: { get: () => "application/json" },
          text: async () => JSON.stringify(existing),
          arrayBuffer: async () => Buffer.from(JSON.stringify(existing)),
          json: async () => existing,
        };
      }
      const alpha = "352607ABCDE01200018155001000000123123456789A";
      const doc = {
        status: "autorizado",
        chave_nfe: `NFe${alpha}`,
        numero: "1",
        serie: "1",
        caminho_xml_nota_fiscal: "/arquivos/nota.xml",
        caminho_danfe: "/arquivos/nota.pdf",
        cancelavel: true,
      };
      state.refs.set(ref, doc);
      return {
        status: 201,
        headers: { get: () => "application/json" },
        text: async () => JSON.stringify(doc),
        arrayBuffer: async () => Buffer.from(JSON.stringify(doc)),
        json: async () => doc,
      };
    }
    if (req.method === "GET" && req.url.includes("/nfe/")) {
      const ref = decodeURIComponent(req.url.split("/nfe/")[1]!.split("?")[0]!);
      const doc = state.refs.get(ref);
      if (!doc) {
        return {
          status: 404,
          headers: { get: () => "application/json" },
          text: async () => JSON.stringify({ mensagem: "nao encontrado" }),
          arrayBuffer: async () => Buffer.from("{}"),
          json: async () => ({}),
        };
      }
      return {
        status: 200,
        headers: { get: () => "application/json" },
        text: async () => JSON.stringify(doc),
        arrayBuffer: async () => Buffer.from(JSON.stringify(doc)),
        json: async () => doc,
      };
    }
    if (req.url.includes("/arquivos/")) {
      const xml = `<?xml version="1.0"?><nfeProc><NFe><infNFe Id="NFe352607ABCDE01200018155001000000123123456789A"><ide><tpAmb>2</tpAmb></ide></infNFe></NFe></nfeProc>`;
      return {
        status: 200,
        headers: {
          get: (name) => (name.toLowerCase() === "content-type" ? "application/xml" : null),
        },
        text: async () => xml,
        arrayBuffer: async () => Buffer.from(xml),
        json: async () => ({}),
      };
    }
    return {
      status: 500,
      headers: { get: () => null },
      text: async () => "unexpected",
      arrayBuffer: async () => Buffer.from("unexpected"),
      json: async () => ({}),
    };
  };
}

async function seedOrder(ownerId: string) {
  const [store] = await getDb()
    .insert(stores)
    .values({
      ownerId,
      channel: "shopee",
      shopName: "Loja Shopee",
      externalShopId: `shop-${randomUUID()}`,
      status: "connected",
    })
    .returning();

  const pfxBytes = buildPkcs12Fixture({ cnpj: "11222333000181", password: "cert-pass" });
  const cipher = createCredentialCipher(encryptionKey);
  await getDb().insert(fiscalProfiles).values({
    ownerId,
    cnpj: "11222333000181",
    razaoSocial: "Comércio MEI",
    ie: "ISENTO",
    taxRegime: "MEI",
    crt: 4,
    defaultCfop: "5102",
    defaultCsosn: "102",
    address: {
      street: "Rua A",
      number: "10",
      neighborhood: "Centro",
      city: "São Paulo",
      state: "SP",
      postalCode: "01001000",
      municipalityCode: "3550308",
    },
    certificateA1Enc: cipher.encrypt(pfxBytes),
    certificatePasswordEnc: cipher.encrypt("cert-pass"),
  });

  const [product] = await getDb()
    .insert(products)
    .values({
      ownerId,
      sku: `SKU-${randomUUID().slice(0, 8)}`,
      title: "Caneca",
      costPriceCents: 1000,
      basePriceCents: 2550,
      stock: 10,
      ncm: "69111010",
      origin: "0",
    })
    .returning();

  const upserted = await upsertNormalizedOrder({
    ownerId,
    storeId: store.id,
    order: {
      externalOrderId: `ORD-${randomUUID().slice(0, 8)}`,
      channel: "shopee",
      providerStatus: "READY_TO_SHIP",
      providerCreatedAt: new Date().toISOString(),
      totalAmountCents: 5600,
      freightCents: 1000,
      discountCents: 500,
      lines: [{
        externalLineId: "1",
        externalItemId: "item-1",
        quantity: 2,
        unitPriceCents: 2550,
        title: "Caneca",
      }],
      recipient: {
        name: "Maria Compradora",
        taxId: "39053344705",
        street: "Rua B",
        number: "20",
        neighborhood: "Jardins",
        city: "São Paulo",
        state: "SP",
        postalCode: "01415000",
        municipalityCode: "3550308",
      },
      metadata: { orderSn: "SN123" },
    },
  });

  await getDb()
    .update(orderItems)
    .set({ productId: product.id })
    .where(eq(orderItems.orderId, upserted.orderId));

  return { store, product, orderId: upserted.orderId };
}

describe.skipIf(!databaseUrl)("NF-e emission in PostgreSQL", () => {
  beforeAll(() => {
    vi.stubEnv("DATABASE_URL", databaseUrl!);
    vi.stubEnv("APP_URL", appUrl);
    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEY", encryptionKey.toString("base64"));
    vi.stubEnv("FOCUS_NFE_MASTER_TOKEN", masterToken);
    vi.stubEnv("FOCUS_NFE_ENVIRONMENT", "homologacao");
    vi.stubEnv("FOCUS_NFE_WEBHOOK_SECRET", webhookSecret);
  });

  afterEach(async () => {
    await getDb().$client.query(
      `UPDATE order_items SET product_id = NULL
       WHERE owner_id IN (SELECT id FROM users WHERE email LIKE $1)`,
      [`%${emailSuffix}`],
    );
    await getDb().$client.query("DELETE FROM users WHERE email LIKE $1", [`%${emailSuffix}`]);
  });

  afterAll(async () => {
    await getDb().$client.end();
    vi.unstubAllEnvs();
  });

  it("claims unique provider ref before Focus and reuses on concurrent emit", async () => {
    const auth = await account();
    const { orderId } = await seedOrder(auth.ownerId);
    const state = { refs: new Map<string, Record<string, unknown>>(), emitCalls: 0 };
    const transport = mockFocusTransport(state);

    const [a, b] = await Promise.all([
      claimInvoiceEmission({ ownerId: auth.ownerId, orderId }),
      claimInvoiceEmission({ ownerId: auth.ownerId, orderId }),
    ]);
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(a.providerRef).toBe(b.providerRef);
    expect(a.invoiceId).toBe(b.invoiceId);

    const first = await emitInvoiceForOrder({
      ownerId: auth.ownerId,
      orderId,
      transport,
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.invoice.accessKey).toMatch(/[A-Za-z]/);
    expect(first.invoice.accessKey).toHaveLength(44);
    expect(first.invoice.deliveryStatus).toBe("blocked_homolog");

    const emitsBefore = state.emitCalls;
    const second = await emitInvoiceForOrder({
      ownerId: auth.ownerId,
      orderId,
      transport,
    });
    expect(second.ok).toBe(false);
    if (second.ok) return;
    expect(second.code).toBe("NFE_JA_AUTORIZADA");
    expect(state.emitCalls).toBe(emitsBefore);
  });

  it("webhook authenticates and consults Focus by ref with issuer binding", async () => {
    const auth = await account();
    const { orderId } = await seedOrder(auth.ownerId);
    const state = { refs: new Map<string, Record<string, unknown>>(), emitCalls: 0 };
    const transport = mockFocusTransport(state);

    const emitted = await emitInvoiceForOrder({
      ownerId: auth.ownerId,
      orderId,
      transport,
    });
    expect(emitted.ok).toBe(true);
    if (!emitted.ok) return;

    const denied = await applyFocusWebhook({
      ref: emitted.invoice.providerRef!,
      body: { ref: emitted.invoice.providerRef },
      authorizationHeader: "Bearer wrong",
      transport,
    });
    expect(denied.ok).toBe(false);
    if (denied.ok) return;
    expect(denied.status).toBe(401);

    await getDb()
      .update(invoices)
      .set({ status: "pending", updatedAt: new Date() })
      .where(eq(invoices.id, emitted.invoice.id));

    const applied = await applyFocusWebhook({
      ref: emitted.invoice.providerRef!,
      body: { ref: emitted.invoice.providerRef, status: "processando_autorizacao" },
      authorizationHeader: `Bearer ${webhookSecret}`,
      transport,
    });
    expect(applied.ok).toBe(true);

    const [row] = await getDb()
      .select()
      .from(invoices)
      .where(eq(invoices.id, emitted.invoice.id));
    expect(row.status).toBe("authorized");
    expect(row.cancellationAllowed).toBe(true);
  });

  it("blocks homolog marketplace delivery and keeps Shopee delay durable in DB", async () => {
    const auth = await account();
    const { orderId } = await seedOrder(auth.ownerId);
    const state = { refs: new Map<string, Record<string, unknown>>(), emitCalls: 0 };
    const transport = mockFocusTransport(state);

    const emitted = await emitInvoiceForOrder({
      ownerId: auth.ownerId,
      orderId,
      transport,
    });
    expect(emitted.ok).toBe(true);
    if (!emitted.ok) return;
    expect(emitted.invoice.deliveryStatus).toBe("blocked_homolog");

    const delivery = await deliverInvoiceToMarketplace({
      ownerId: auth.ownerId,
      invoiceId: emitted.invoice.id,
      transport,
      force: true,
    });
    expect(delivery.ok).toBe(false);
    if (delivery.ok) return;
    expect(delivery.code).toBe("ENTREGA_BLOQUEADA_HOMOLOG");

    const due = new Date(Date.now() + 5 * 60 * 1000);
    await getDb()
      .update(invoices)
      .set({
        deliveryStatus: "scheduled",
        deliveryDueAt: due,
        deliveryError: null,
      })
      .where(eq(invoices.id, emitted.invoice.id));

    const early = await processDueInvoiceDeliveries({
      now: new Date(),
      transport,
    });
    expect(early.find((r) => r.invoiceId === emitted.invoice.id)).toBeUndefined();

    const later = await processDueInvoiceDeliveries({
      now: new Date(due.getTime() + 1000),
      transport,
    });
    const job = later.find((r) => r.invoiceId === emitted.invoice.id);
    expect(job).toBeTruthy();
    expect(job?.ok).toBe(false);
  });
});
