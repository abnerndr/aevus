import "server-only";

import { getDb } from "@/db/client";
import { jsonObject } from "@/db/json";
import { getMarketplaceAdapter } from "@/integrations/registry";
import type { MarketplaceChannel } from "@/integrations/types";
import { ensureFreshMarketplaceCredentials } from "@/services/marketplace-token";
import { isConfirmableSaleStatus } from "@/services/order-sale-status";
import { writeSyncLog } from "@/services/sync-logs";

export type StockClaimFailure =
  | {
    ok: false;
    code:
      | "PEDIDO_NAO_ENCONTRADO"
      | "STATUS_NAO_CONFIRMADO"
      | "ESTOQUE_JA_APLICADO"
      | "ITENS_SEM_MAPEAMENTO"
      | "ESTOQUE_INSUFICIENTE"
      | "CANAL_DESCONHECIDO";
    message: string;
    details?: unknown;
  };

export type StockClaimSuccess = {
  ok: true;
  orderId: string;
  stockAppliedAt: string;
  decremented: Array<{ productId: string; quantity: number; stockAfter: number }>;
  pendingStockSyncs: Array<{ listingId: string; storeId: string; productId: string; version: number }>;
};

export type StockClaimResult = StockClaimSuccess | StockClaimFailure;

class ClaimAbort extends Error {
  readonly result: StockClaimFailure;
  constructor(result: StockClaimFailure) {
    super(result.message);
    this.result = result;
  }
}


type PendingSync = {
  listingId: string;
  storeId: string;
  productId: string;
  channel: MarketplaceChannel;
  externalItemId: string;
  publicationMetadata: Record<string, unknown>;
  desiredQuantity: number;
  version: number;
};

/**
 * Claim the order once (stockAppliedAt), validate mapped lines, and decrement
 * combined quantities atomically. Does not call marketplaces inside the transaction.
 */
export async function claimOrderStock(input: {
  ownerId: string;
  orderId: string;
}): Promise<StockClaimResult> {
  let claimed: {
    orderId: string;
    stockAppliedAt: string;
    decremented: StockClaimSuccess["decremented"];
    pending: PendingSync[];
  };
  try {
    claimed = await getDb().$transaction(async (tx) => {
    const [order] = await tx.$queryRaw<Array<{
      id: string;
      status: string;
      stockAppliedAt: Date | null;
      storeId: string;
      channel: MarketplaceChannel;
    }>>`
      SELECT
        o.id,
        o.status,
        o.stock_applied_at AS "stockAppliedAt",
        o.store_id AS "storeId",
        s.channel
      FROM orders o
      INNER JOIN stores s ON s.id = o.store_id AND s.owner_id = o.owner_id
      WHERE o.id = CAST(${input.orderId} AS uuid)
        AND o.owner_id = CAST(${input.ownerId} AS uuid)
      LIMIT 1
      FOR UPDATE OF o
    `;

    if (!order) {
      throw new ClaimAbort({
        ok: false,
        code: "PEDIDO_NAO_ENCONTRADO" as const,
        message: "Pedido não encontrado.",
      });
    }

    if (order.stockAppliedAt) {
      throw new ClaimAbort({
        ok: false,
        code: "ESTOQUE_JA_APLICADO" as const,
        message: "O estoque deste pedido já foi baixado.",
        details: { stockAppliedAt: order.stockAppliedAt.toISOString() },
      });
    }

    if (!isConfirmableSaleStatus(order.channel, order.status)) {
      throw new ClaimAbort({
        ok: false,
        code: "STATUS_NAO_CONFIRMADO" as const,
        message:
          `O status "${order.status}" deste canal ainda não confirma a venda para baixa de estoque.`,
        details: { channel: order.channel, status: order.status },
      });
    }

    const lines = await tx.orderItem.findMany({
      where: { orderId: order.id, ownerId: input.ownerId },
      select: {
        id: true,
        productId: true,
        externalItemId: true,
        title: true,
        quantity: true,
        unitCostCents: true,
      },
    });

    // Resolve unmapped lines via listing (store + external item) inside the same claim.
    const unmapped = lines.filter((line) => !line.productId);
    for (const line of unmapped) {
      const listing = await tx.productListing.findFirst({
        where: {
          ownerId: input.ownerId,
          storeId: order.storeId,
          externalItemId: line.externalItemId,
        },
        select: { productId: true },
      });
      const product = listing
        ? await tx.product.findFirst({
          where: { id: listing.productId, ownerId: input.ownerId },
          select: { costPriceCents: true },
        })
        : null;

      if (!listing || !product) continue;

      await tx.orderItem.update({
        where: { id: line.id },
        data: {
          productId: listing.productId,
          unitCostCents: line.unitCostCents ?? product.costPriceCents,
        },
      });
      line.unitCostCents = line.unitCostCents ?? product.costPriceCents;
      line.productId = listing.productId;
    }

    const stillUnmapped = lines.filter((line) => !line.productId);
    if (stillUnmapped.length > 0) {
      throw new ClaimAbort({
        ok: false,
        code: "ITENS_SEM_MAPEAMENTO" as const,
        message:
          "Alguns itens do pedido não estão vinculados a um produto do catálogo. Publique ou vincule o anúncio antes de confirmar a venda.",
        details: {
          lines: stillUnmapped.map((line) => ({
            externalItemId: line.externalItemId,
            title: line.title,
            quantity: line.quantity,
          })),
        },
      });
    }

    // Snapshot historical unit cost when still missing (preserves T14 history).
    for (const line of lines) {
      if (line.unitCostCents != null || !line.productId) continue;
      const product = await tx.product.findFirst({
        where: { id: line.productId, ownerId: input.ownerId },
        select: { costPriceCents: true },
      });
      if (!product) continue;
      await tx.orderItem.update({
        where: { id: line.id },
        data: { unitCostCents: product.costPriceCents },
      });
      line.unitCostCents = product.costPriceCents;
    }

    const combined = new Map<string, number>();
    for (const line of lines) {
      const productId = line.productId!;
      combined.set(productId, (combined.get(productId) ?? 0) + line.quantity);
    }

    const decremented: StockClaimSuccess["decremented"] = [];
    for (const [productId, quantity] of combined) {
      const [updated] = await tx.$queryRaw<Array<{ id: string; stock: number }>>`
        UPDATE products
        SET stock = stock - ${quantity}, updated_at = now()
        WHERE id = CAST(${productId} AS uuid)
          AND owner_id = CAST(${input.ownerId} AS uuid)
          AND stock >= ${quantity}
        RETURNING id, stock
      `;

      if (!updated) {
        const current = await tx.product.findFirst({
          where: { id: productId, ownerId: input.ownerId },
          select: { stock: true, title: true, sku: true },
        });
        throw new ClaimAbort({
          ok: false,
          code: "ESTOQUE_INSUFICIENTE" as const,
          message: current
            ? `Estoque insuficiente para "${current.title}" (SKU ${current.sku}). Disponível: ${current.stock}; necessário: ${quantity}.`
            : "Estoque insuficiente para um dos produtos do pedido.",
          details: {
            productId,
            available: current?.stock ?? null,
            required: quantity,
          },
        });
      }

      decremented.push({
        productId: updated.id,
        quantity,
        stockAfter: updated.stock,
      });
    }

    const appliedAt = new Date();
    const [claimedOrder] = await tx.$queryRaw<Array<{ id: string; stockAppliedAt: Date | null }>>`
      UPDATE orders
      SET stock_applied_at = ${appliedAt}, updated_at = ${appliedAt}
      WHERE id = CAST(${order.id} AS uuid)
        AND owner_id = CAST(${input.ownerId} AS uuid)
        AND stock_applied_at IS NULL
      RETURNING id, stock_applied_at AS "stockAppliedAt"
    `;

    if (!claimedOrder?.stockAppliedAt) {
      throw new ClaimAbort({
        ok: false,
        code: "ESTOQUE_JA_APLICADO" as const,
        message: "O estoque deste pedido já foi baixado.",
      });
    }

    // Queue absolute desired qty on OTHER linked channels (not the sold store).
    const pending: PendingSync[] = [];
    for (const entry of decremented) {
      const listings = await tx.productListing.findMany({
        where: {
          ownerId: input.ownerId,
          productId: entry.productId,
          storeId: { not: order.storeId },
          externalItemId: { not: null },
        },
        select: {
          id: true,
          storeId: true,
          externalItemId: true,
          publicationMetadata: true,
          stockSyncVersion: true,
        },
      });
      const listingStores = listings.length === 0
        ? []
        : await tx.store.findMany({
          where: { ownerId: input.ownerId, id: { in: listings.map((listing) => listing.storeId) } },
          select: { id: true, channel: true },
        });
      const channelByStore = new Map(listingStores.map((store) => [store.id, store.channel]));

      for (const listing of listings) {
        if (!listing.externalItemId) continue;
        const channel = channelByStore.get(listing.storeId);
        if (!channel) continue;
        const nextVersion = listing.stockSyncVersion + 1;
        await tx.productListing.update({
          where: { id: listing.id },
          data: {
            stockSyncDesiredQuantity: entry.stockAfter,
            stockSyncVersion: nextVersion,
            stockSyncStatus: "pending",
            stockSyncError: null,
          },
        });

        pending.push({
          listingId: listing.id,
          storeId: listing.storeId,
          productId: entry.productId,
          channel,
          externalItemId: listing.externalItemId,
          publicationMetadata: jsonObject(listing.publicationMetadata),
          desiredQuantity: entry.stockAfter,
          version: nextVersion,
        });
      }
    }

    return {
      orderId: claimedOrder.id,
      stockAppliedAt: claimedOrder.stockAppliedAt.toISOString(),
      decremented,
      pending,
    };
  });
  } catch (error) {
    if (error instanceof ClaimAbort) return error.result;
    throw error;
  }

  // Network sync AFTER the DB transaction commits.
  await flushPendingStockSyncs(input.ownerId, claimed.pending);

  return {
    ok: true,
    orderId: claimed.orderId,
    stockAppliedAt: claimed.stockAppliedAt,
    decremented: claimed.decremented,
    pendingStockSyncs: claimed.pending.map((item) => ({
      listingId: item.listingId,
      storeId: item.storeId,
      productId: item.productId,
      version: item.version,
    })),
  };
}

/**
 * Push absolute desired quantity for pending/error listings.
 * Always re-reads the current product.stock so retries never send a stale higher qty.
 * Completions only mark synced when the listing version still matches.
 */
export async function flushPendingStockSyncs(
  ownerId: string,
  targets?: PendingSync[],
): Promise<{ synced: number; errors: number }> {
  const queue = targets ?? await loadPendingSyncTargets(ownerId);
  let synced = 0;
  let errors = 0;

  for (const target of queue) {
    const result = await pushListingStock(ownerId, target);
    if (result === "synced") synced += 1;
    else if (result === "error") errors += 1;
  }

  return { synced, errors };
}

export async function retryListingStockSync(input: {
  ownerId: string;
  listingId: string;
}): Promise<
  | { ok: true; status: "synced" | "skipped" | "pending" | "error" }
  | { ok: false; code: string; message: string }
> {
  const db = getDb();
  const listing = await db.productListing.findFirst({
    where: { id: input.listingId, ownerId: input.ownerId },
  });
  const store = listing
    ? await db.store.findFirst({ where: { id: listing.storeId, ownerId: input.ownerId } })
    : null;
  const product = listing
    ? await db.product.findFirst({ where: { id: listing.productId, ownerId: input.ownerId } })
    : null;

  if (!listing?.externalItemId || !store || !product) {
    return {
      ok: false,
      code: "ANUNCIO_NAO_ENCONTRADO",
      message: "Anúncio não encontrado ou sem item externo para sincronizar estoque.",
    };
  }

  const nextVersion = listing.stockSyncVersion + 1;
  await db.productListing.update({
    where: { id: listing.id },
    data: {
      stockSyncDesiredQuantity: product.stock,
      stockSyncVersion: nextVersion,
      stockSyncStatus: "pending",
      stockSyncError: null,
    },
  });

  const outcome = await pushListingStock(input.ownerId, {
    listingId: listing.id,
    storeId: listing.storeId,
    productId: listing.productId,
    channel: store.channel,
    externalItemId: listing.externalItemId,
    publicationMetadata: jsonObject(listing.publicationMetadata),
    desiredQuantity: product.stock,
    version: nextVersion,
  });

  return { ok: true, status: outcome === "stale" ? "skipped" : outcome };
}

async function loadPendingSyncTargets(ownerId: string): Promise<PendingSync[]> {
  const db = getDb();
  const rows = await db.productListing.findMany({
    where: {
      ownerId,
      stockSyncStatus: { in: ["pending", "error"] },
      externalItemId: { not: null },
    },
  });
  if (rows.length === 0) return [];

  const [stores, products] = await Promise.all([
    db.store.findMany({
      where: { ownerId, id: { in: [...new Set(rows.map((row) => row.storeId))] } },
      select: { id: true, channel: true },
    }),
    db.product.findMany({
      where: { ownerId, id: { in: [...new Set(rows.map((row) => row.productId))] } },
      select: { id: true, stock: true },
    }),
  ]);
  const channelByStore = new Map(stores.map((store) => [store.id, store.channel]));
  const stockByProduct = new Map(products.map((product) => [product.id, product.stock]));

  return rows.flatMap((row) => {
    const channel = channelByStore.get(row.storeId);
    const stock = stockByProduct.get(row.productId);
    if (!row.externalItemId || !channel || stock === undefined) return [];
    return [{
      listingId: row.id,
      storeId: row.storeId,
      productId: row.productId,
      channel,
      externalItemId: row.externalItemId,
      publicationMetadata: jsonObject(row.publicationMetadata),
      // Always prefer the live product stock over a stale desired snapshot.
      desiredQuantity: stock,
      version: row.stockSyncVersion,
    }];
  });
}

async function pushListingStock(
  ownerId: string,
  target: PendingSync,
): Promise<"synced" | "error" | "stale" | "pending"> {
  const adapter = getMarketplaceAdapter(target.channel);
  if (!adapter.available) {
    await markListingSyncError(
      target.listingId,
      target.version,
      "ADAPTER_INDISPONIVEL",
      "O adapter deste canal ainda não está disponível para sincronizar estoque.",
    );
    return "error";
  }

  const credentials = await ensureFreshMarketplaceCredentials({
    ownerId,
    storeId: target.storeId,
    channel: target.channel,
  });
  if (!credentials.ok) {
    await markListingSyncError(target.listingId, target.version, credentials.code, credentials.message);
    await writeSyncLog({
      ownerId,
      storeId: target.storeId,
      channel: target.channel,
      action: "sync_stock",
      status: "error",
      payloadSummary: {
        actionId: "sync_stock",
        listingId: target.listingId,
        productId: target.productId,
        quantity: target.desiredQuantity,
        version: target.version,
      },
      errorDetail: credentials.message,
    });
    return "error";
  }

  const extras = { ...credentials.credentials.extras };
  const result = await adapter.syncStock({
    accessToken: credentials.credentials.accessToken,
    extras,
    externalItemId: target.externalItemId,
    quantity: target.desiredQuantity,
    publicationMetadata: target.publicationMetadata,
  });

  if (!result.ok) {
    await markListingSyncError(target.listingId, target.version, result.code, result.message);
    await writeSyncLog({
      ownerId,
      storeId: target.storeId,
      channel: target.channel,
      action: "sync_stock",
      status: "error",
      payloadSummary: {
        actionId: "sync_stock",
        listingId: target.listingId,
        productId: target.productId,
        quantity: target.desiredQuantity,
        version: target.version,
        providerCode: result.code,
      },
      errorDetail: result.message,
    });
    return "error";
  }

  const updated = await getDb().productListing.updateMany({
    where: { id: target.listingId, stockSyncVersion: target.version },
    data: {
      stockSyncStatus: "synced",
      stockSyncDesiredQuantity: target.desiredQuantity,
      stockSyncError: null,
    },
  });

  if (updated.count === 0) {
    // A newer version was queued; ignore this completion so a stale higher qty cannot win.
    return "stale";
  }

  await writeSyncLog({
    ownerId,
    storeId: target.storeId,
    channel: target.channel,
    action: "sync_stock",
    status: "success",
    payloadSummary: {
      actionId: "sync_stock",
      listingId: target.listingId,
      productId: target.productId,
      quantity: target.desiredQuantity,
      version: target.version,
      externalItemId: target.externalItemId,
    },
  });

  return "synced";
}

async function markListingSyncError(
  listingId: string,
  version: number,
  code: string,
  message: string,
) {
  await getDb().productListing.updateMany({
    where: { id: listingId, stockSyncVersion: version },
    data: {
      stockSyncStatus: "error",
      stockSyncError: `${code}: ${message}`.slice(0, 500),
    },
  });
}
