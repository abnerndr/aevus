import "server-only";

import { and, eq, inArray, ne, sql } from "drizzle-orm";

import { getDb } from "@/db/client";
import {
  orderItems,
  orders,
  productListings,
  products,
  stores,
} from "@/db/schema";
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
    claimed = await getDb().transaction(async (tx) => {
    const [order] = await tx
      .select({
        id: orders.id,
        status: orders.status,
        stockAppliedAt: orders.stockAppliedAt,
        storeId: orders.storeId,
        channel: stores.channel,
      })
      .from(orders)
      .innerJoin(stores, and(eq(stores.id, orders.storeId), eq(stores.ownerId, orders.ownerId)))
      .where(and(eq(orders.id, input.orderId), eq(orders.ownerId, input.ownerId)))
      .for("update")
      .limit(1);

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

    const lines = await tx
      .select({
        id: orderItems.id,
        productId: orderItems.productId,
        externalItemId: orderItems.externalItemId,
        title: orderItems.title,
        quantity: orderItems.quantity,
        unitCostCents: orderItems.unitCostCents,
      })
      .from(orderItems)
      .where(and(eq(orderItems.orderId, order.id), eq(orderItems.ownerId, input.ownerId)));

    // Resolve unmapped lines via listing (store + external item) inside the same claim.
    const unmapped = lines.filter((line) => !line.productId);
    for (const line of unmapped) {
      const [listing] = await tx
        .select({
          productId: productListings.productId,
          costPriceCents: products.costPriceCents,
        })
        .from(productListings)
        .innerJoin(
          products,
          and(
            eq(products.id, productListings.productId),
            eq(products.ownerId, productListings.ownerId),
          ),
        )
        .where(
          and(
            eq(productListings.ownerId, input.ownerId),
            eq(productListings.storeId, order.storeId),
            eq(productListings.externalItemId, line.externalItemId),
          ),
        )
        .limit(1);

      if (!listing) continue;

      await tx
        .update(orderItems)
        .set({
          productId: listing.productId,
          unitCostCents: line.unitCostCents ?? listing.costPriceCents,
        })
        .where(eq(orderItems.id, line.id));
      line.productId = listing.productId;
      line.unitCostCents = line.unitCostCents ?? listing.costPriceCents;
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
      const [product] = await tx
        .select({ costPriceCents: products.costPriceCents })
        .from(products)
        .where(and(eq(products.id, line.productId), eq(products.ownerId, input.ownerId)))
        .limit(1);
      if (!product) continue;
      await tx
        .update(orderItems)
        .set({ unitCostCents: product.costPriceCents })
        .where(eq(orderItems.id, line.id));
      line.unitCostCents = product.costPriceCents;
    }

    const combined = new Map<string, number>();
    for (const line of lines) {
      const productId = line.productId!;
      combined.set(productId, (combined.get(productId) ?? 0) + line.quantity);
    }

    const decremented: StockClaimSuccess["decremented"] = [];
    for (const [productId, quantity] of combined) {
      const [updated] = await tx
        .update(products)
        .set({
          stock: sql`${products.stock} - ${quantity}`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(products.id, productId),
            eq(products.ownerId, input.ownerId),
            sql`${products.stock} >= ${quantity}`,
          ),
        )
        .returning({ id: products.id, stock: products.stock });

      if (!updated) {
        const [current] = await tx
          .select({ stock: products.stock, title: products.title, sku: products.sku })
          .from(products)
          .where(and(eq(products.id, productId), eq(products.ownerId, input.ownerId)))
          .limit(1);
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
    const [claimedOrder] = await tx
      .update(orders)
      .set({ stockAppliedAt: appliedAt, updatedAt: appliedAt })
      .where(
        and(
          eq(orders.id, order.id),
          eq(orders.ownerId, input.ownerId),
          sql`${orders.stockAppliedAt} IS NULL`,
        ),
      )
      .returning({ id: orders.id, stockAppliedAt: orders.stockAppliedAt });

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
      const listings = await tx
        .select({
          id: productListings.id,
          storeId: productListings.storeId,
          externalItemId: productListings.externalItemId,
          publicationMetadata: productListings.publicationMetadata,
          stockSyncVersion: productListings.stockSyncVersion,
          channel: stores.channel,
        })
        .from(productListings)
        .innerJoin(
          stores,
          and(eq(stores.id, productListings.storeId), eq(stores.ownerId, productListings.ownerId)),
        )
        .where(
          and(
            eq(productListings.ownerId, input.ownerId),
            eq(productListings.productId, entry.productId),
            ne(productListings.storeId, order.storeId),
            sql`${productListings.externalItemId} IS NOT NULL`,
          ),
        );

      for (const listing of listings) {
        if (!listing.externalItemId) continue;
        const nextVersion = listing.stockSyncVersion + 1;
        await tx
          .update(productListings)
          .set({
            stockSyncDesiredQuantity: entry.stockAfter,
            stockSyncVersion: nextVersion,
            stockSyncStatus: "pending",
            stockSyncError: null,
            updatedAt: new Date(),
          })
          .where(eq(productListings.id, listing.id));

        pending.push({
          listingId: listing.id,
          storeId: listing.storeId,
          productId: entry.productId,
          channel: listing.channel,
          externalItemId: listing.externalItemId,
          publicationMetadata: listing.publicationMetadata ?? {},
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
  const [row] = await getDb()
    .select({
      id: productListings.id,
      storeId: productListings.storeId,
      productId: productListings.productId,
      externalItemId: productListings.externalItemId,
      publicationMetadata: productListings.publicationMetadata,
      stockSyncVersion: productListings.stockSyncVersion,
      channel: stores.channel,
      stock: products.stock,
    })
    .from(productListings)
    .innerJoin(
      stores,
      and(eq(stores.id, productListings.storeId), eq(stores.ownerId, productListings.ownerId)),
    )
    .innerJoin(
      products,
      and(eq(products.id, productListings.productId), eq(products.ownerId, productListings.ownerId)),
    )
    .where(and(eq(productListings.id, input.listingId), eq(productListings.ownerId, input.ownerId)))
    .limit(1);

  if (!row?.externalItemId) {
    return {
      ok: false,
      code: "ANUNCIO_NAO_ENCONTRADO",
      message: "Anúncio não encontrado ou sem item externo para sincronizar estoque.",
    };
  }

  const nextVersion = row.stockSyncVersion + 1;
  await getDb()
    .update(productListings)
    .set({
      stockSyncDesiredQuantity: row.stock,
      stockSyncVersion: nextVersion,
      stockSyncStatus: "pending",
      stockSyncError: null,
      updatedAt: new Date(),
    })
    .where(eq(productListings.id, row.id));

  const outcome = await pushListingStock(input.ownerId, {
    listingId: row.id,
    storeId: row.storeId,
    productId: row.productId,
    channel: row.channel,
    externalItemId: row.externalItemId,
    publicationMetadata: row.publicationMetadata ?? {},
    desiredQuantity: row.stock,
    version: nextVersion,
  });

  return { ok: true, status: outcome === "stale" ? "skipped" : outcome };
}

async function loadPendingSyncTargets(ownerId: string): Promise<PendingSync[]> {
  const rows = await getDb()
    .select({
      id: productListings.id,
      storeId: productListings.storeId,
      productId: productListings.productId,
      externalItemId: productListings.externalItemId,
      publicationMetadata: productListings.publicationMetadata,
      stockSyncVersion: productListings.stockSyncVersion,
      stockSyncDesiredQuantity: productListings.stockSyncDesiredQuantity,
      channel: stores.channel,
      stock: products.stock,
    })
    .from(productListings)
    .innerJoin(
      stores,
      and(eq(stores.id, productListings.storeId), eq(stores.ownerId, productListings.ownerId)),
    )
    .innerJoin(
      products,
      and(eq(products.id, productListings.productId), eq(products.ownerId, productListings.ownerId)),
    )
    .where(
      and(
        eq(productListings.ownerId, ownerId),
        inArray(productListings.stockSyncStatus, ["pending", "error"]),
        sql`${productListings.externalItemId} IS NOT NULL`,
      ),
    );

  return rows.flatMap((row) => {
    if (!row.externalItemId) return [];
    return [{
      listingId: row.id,
      storeId: row.storeId,
      productId: row.productId,
      channel: row.channel,
      externalItemId: row.externalItemId,
      publicationMetadata: row.publicationMetadata ?? {},
      // Always prefer the live product stock over a stale desired snapshot.
      desiredQuantity: row.stock,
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

  const [updated] = await getDb()
    .update(productListings)
    .set({
      stockSyncStatus: "synced",
      stockSyncDesiredQuantity: target.desiredQuantity,
      stockSyncError: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(productListings.id, target.listingId),
        eq(productListings.stockSyncVersion, target.version),
      ),
    )
    .returning({ id: productListings.id });

  if (!updated) {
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
  await getDb()
    .update(productListings)
    .set({
      stockSyncStatus: "error",
      stockSyncError: `${code}: ${message}`.slice(0, 500),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(productListings.id, listingId),
        eq(productListings.stockSyncVersion, version),
      ),
    );
}
