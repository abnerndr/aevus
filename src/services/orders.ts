import "server-only";

import { getDb } from "@/db/client";
import { jsonObject, toInputJson } from "@/db/json";
import type { MarketplaceChannel, NormalizedOrder } from "@/integrations/types";
import type { OrderDetail, OrderListItem, OrderListQuery } from "@/schemas/orders";
import { computeOrderProfit, profitLabel } from "@/services/order-profit";
import { isConfirmableSaleStatus } from "@/services/order-sale-status";

export type UpsertOrderResult = {
  orderId: string;
  created: boolean;
  externalOrderId: string;
};

export type { OrderDetail, OrderListItem };

const channelLabels: Record<MarketplaceChannel, string> = {
  mercado_livre: "Mercado Livre",
  shopee: "Shopee",
  tiktok_shop: "TikTok Shop",
};

function buyerDataFromNormalized(order: NormalizedOrder): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  if (order.buyer) data.buyer = order.buyer;
  if (order.recipient) data.recipient = order.recipient;
  if (order.currency) data.currency = order.currency;
  return data;
}

/**
 * Idempotent upsert by (storeId, externalOrderId). Preserves provider metadata for T11/T13.
 * Links order lines to catalog products via listing (store + externalItemId) and snapshots cost.
 */
export async function upsertNormalizedOrder(input: {
  ownerId: string;
  storeId: string;
  order: NormalizedOrder;
}): Promise<UpsertOrderResult> {
  const { order } = input;
  const providerCreatedAt = order.providerCreatedAt ? new Date(order.providerCreatedAt) : null;
  const providerUpdatedAt = order.providerUpdatedAt ? new Date(order.providerUpdatedAt) : null;
  const buyerData = toInputJson(buyerDataFromNormalized(order));
  const metadata = toInputJson(order.metadata);

  return getDb().$transaction(async (tx) => {
    const existing = await tx.order.findFirst({
      where: { storeId: input.storeId, externalOrderId: order.externalOrderId },
      select: { id: true },
    });

    let orderId: string;
    let created = false;

    if (existing) {
      orderId = existing.id;
      await tx.order.updateMany({
        where: { id: orderId, ownerId: input.ownerId },
        data: {
          buyerData,
          totalAmountCents: order.totalAmountCents,
          marketplaceFeeCents: order.marketplaceFeeCents ?? null,
          discountCents: order.discountCents ?? null,
          freightCents: order.freightCents ?? null,
          status: order.providerStatus,
          providerCreatedAt,
          providerUpdatedAt,
          metadata,
        },
      });
    } else {
      const inserted = await tx.order.create({
        data: {
          ownerId: input.ownerId,
          storeId: input.storeId,
          externalOrderId: order.externalOrderId,
          buyerData,
          totalAmountCents: order.totalAmountCents,
          marketplaceFeeCents: order.marketplaceFeeCents ?? null,
          discountCents: order.discountCents ?? null,
          freightCents: order.freightCents ?? null,
          status: order.providerStatus,
          providerCreatedAt,
          providerUpdatedAt,
          metadata,
        },
        select: { id: true },
      });
      orderId = inserted.id;
      created = true;
    }

    for (const line of order.lines) {
      const listing = await tx.productListing.findFirst({
        where: {
          ownerId: input.ownerId,
          storeId: input.storeId,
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
      const mappedProductId = listing?.productId ?? null;
      const mappedCost = product?.costPriceCents ?? null;

      await tx.$executeRaw`
        INSERT INTO order_items (
          owner_id,
          order_id,
          product_id,
          external_line_id,
          external_item_id,
          external_variation_id,
          title,
          quantity,
          unit_price_cents,
          unit_cost_cents
        ) VALUES (
          CAST(${input.ownerId} AS uuid),
          CAST(${orderId} AS uuid),
          CAST(${mappedProductId} AS uuid),
          ${line.externalLineId},
          ${line.externalItemId},
          ${line.externalVariationId ?? null},
          ${line.title ?? null},
          ${line.quantity},
          ${line.unitPriceCents},
          ${mappedCost}
        )
        ON CONFLICT (order_id, external_line_id) DO UPDATE SET
          external_item_id = EXCLUDED.external_item_id,
          external_variation_id = EXCLUDED.external_variation_id,
          title = EXCLUDED.title,
          quantity = EXCLUDED.quantity,
          unit_price_cents = EXCLUDED.unit_price_cents,
          product_id = CASE
            WHEN EXCLUDED.product_id IS NULL THEN order_items.product_id
            ELSE COALESCE(order_items.product_id, EXCLUDED.product_id)
          END,
          unit_cost_cents = CASE
            WHEN EXCLUDED.unit_cost_cents IS NULL THEN order_items.unit_cost_cents
            ELSE COALESCE(order_items.unit_cost_cents, EXCLUDED.unit_cost_cents)
          END
      `;
    }

    return { orderId, created, externalOrderId: order.externalOrderId };
  });
}

export async function listOrders(
  ownerId: string,
  filters: OrderListQuery = {},
): Promise<OrderListItem[]> {
  const db = getDb();
  const stores = await db.store.findMany({
    where: { ownerId, ...(filters.channel ? { channel: filters.channel } : {}) },
  });
  if (stores.length === 0) return [];
  const storeById = new Map(stores.map((store) => [store.id, store]));

  const rows = await db.order.findMany({
    where: {
      ownerId,
      storeId: { in: [...storeById.keys()] },
      ...(filters.status ? { status: filters.status } : {}),
    },
    include: { _count: { select: { items: true } } },
  });

  rows.sort((left, right) => {
    const byDate = (right.providerCreatedAt ?? right.createdAt).getTime()
      - (left.providerCreatedAt ?? left.createdAt).getTime();
    if (byDate !== 0) return byDate;
    return left.id < right.id ? 1 : left.id > right.id ? -1 : 0;
  });

  return rows.flatMap((row) => {
    const store = storeById.get(row.storeId);
    if (!store) return [];
    return [{
      id: row.id,
      externalOrderId: row.externalOrderId,
      channel: store.channel,
      channelLabel: channelLabels[store.channel],
      shopName: store.shopName,
      storeId: row.storeId,
      status: row.status,
      totalAmountCents: row.totalAmountCents,
      marketplaceFeeCents: row.marketplaceFeeCents,
      discountCents: row.discountCents,
      freightCents: row.freightCents,
      stockAppliedAt: row.stockAppliedAt?.toISOString() ?? null,
      providerCreatedAt: row.providerCreatedAt?.toISOString() ?? null,
      providerUpdatedAt: row.providerUpdatedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      confirmable: isConfirmableSaleStatus(store.channel, row.status) && !row.stockAppliedAt,
      itemCount: row._count.items,
    }];
  });
}

export async function getOrderDetail(
  ownerId: string,
  orderId: string,
): Promise<OrderDetail | null> {
  const db = getDb();
  const row = await db.order.findFirst({ where: { id: orderId, ownerId } });
  if (!row) return null;
  const store = await db.store.findFirst({ where: { id: row.storeId, ownerId } });
  if (!store) return null;

  let invoice: OrderDetail["invoice"] = null;
  if (row.invoiceId) {
    const invoiceRow = await db.invoice.findFirst({
      where: { id: row.invoiceId, ownerId },
    });
    if (invoiceRow) {
      const statusLabel =
        invoiceRow.status === "authorized"
          ? "Autorizada"
          : invoiceRow.status === "rejected"
            ? "Rejeitada"
            : invoiceRow.status === "cancelled"
              ? "Cancelada"
              : "Processando";
      invoice = {
        id: invoiceRow.id,
        status: invoiceRow.status,
        statusLabel,
        accessKey: invoiceRow.accessKey,
        errorMessage: invoiceRow.errorMessage,
        deliveryStatus: invoiceRow.deliveryStatus,
        deliveryError: invoiceRow.deliveryError,
        deliveryDueAt: invoiceRow.deliveryDueAt?.toISOString() ?? null,
        hasXml: Boolean(invoiceRow.xmlUrl),
        hasDanfe: Boolean(invoiceRow.danfeUrl),
        cancellationAllowed: invoiceRow.cancellationAllowed,
      };
    }
  }

  const itemRows = await db.orderItem.findMany({ where: { orderId, ownerId } });
  const productIds = [...new Set(itemRows.flatMap((item) => item.productId ? [item.productId] : []))];
  const productRows = productIds.length === 0
    ? []
    : await db.product.findMany({
      where: { ownerId, id: { in: productIds } },
      select: { id: true, sku: true, title: true },
    });
  const productById = new Map(productRows.map((product) => [product.id, product]));
  const items = itemRows.map((item) => {
    const product = item.productId ? productById.get(item.productId) : undefined;
    return { ...item, productSku: product?.sku ?? null, productTitle: product?.title ?? null };
  });

  let totalCostCents: number | null = 0;
  for (const item of items) {
    if (item.unitCostCents == null) {
      totalCostCents = null;
      break;
    }
    totalCostCents += item.unitCostCents * item.quantity;
  }

  const profitResult = computeOrderProfit({
    totalAmountCents: row.totalAmountCents,
    marketplaceFeeCents: row.marketplaceFeeCents,
    totalCostCents,
  });

  const stockSyncErrors = productIds.length === 0
    ? []
    : await db.productListing.findMany({
      where: {
        ownerId,
        productId: { in: productIds },
        stockSyncStatus: { in: ["pending", "error"] },
      },
      select: {
        id: true,
        productId: true,
        storeId: true,
        stockSyncError: true,
        stockSyncStatus: true,
      },
    });
  const syncStores = stockSyncErrors.length === 0
    ? []
    : await db.store.findMany({
      where: { ownerId, id: { in: [...new Set(stockSyncErrors.map((entry) => entry.storeId))] } },
      select: { id: true, channel: true },
    });
  const syncStoreById = new Map(syncStores.map((entry) => [entry.id, entry.channel]));

  const buyerData = jsonObject(row.buyerData);

  return {
    id: row.id,
    externalOrderId: row.externalOrderId,
    channel: store.channel,
    channelLabel: channelLabels[store.channel],
    shopName: store.shopName,
    storeId: row.storeId,
    status: row.status,
    totalAmountCents: row.totalAmountCents,
    marketplaceFeeCents: row.marketplaceFeeCents,
    discountCents: row.discountCents,
    freightCents: row.freightCents,
    stockAppliedAt: row.stockAppliedAt?.toISOString() ?? null,
    providerCreatedAt: row.providerCreatedAt?.toISOString() ?? null,
    providerUpdatedAt: row.providerUpdatedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    confirmable: isConfirmableSaleStatus(store.channel, row.status) && !row.stockAppliedAt,
    itemCount: items.length,
    buyer: (buyerData.buyer as Record<string, unknown> | undefined) ?? null,
    recipient: (buyerData.recipient as Record<string, unknown> | undefined) ?? null,
    metadata: jsonObject(row.metadata),
    items: items.map((item) => ({
      id: item.id,
      productId: item.productId,
      externalLineId: item.externalLineId,
      externalItemId: item.externalItemId,
      externalVariationId: item.externalVariationId,
      title: item.title,
      quantity: item.quantity,
      unitPriceCents: item.unitPriceCents,
      unitCostCents: item.unitCostCents,
      productSku: item.productSku,
      productTitle: item.productTitle,
    })),
    profit: profitResult.kind === "known"
      ? { kind: "known", profitCents: profitResult.profitCents, label: profitLabel(profitResult) }
      : {
        kind: "unknown",
        profitCents: null,
        label: profitLabel(profitResult),
        reason: profitResult.reason,
      },
    invoice,
    stockSyncErrors: stockSyncErrors.flatMap((entry) => {
      const channel = syncStoreById.get(entry.storeId);
      if (!channel) return [];
      return [{
        listingId: entry.id,
        productId: entry.productId,
        storeId: entry.storeId,
        channel,
        error: entry.stockSyncError,
        status: entry.stockSyncStatus,
      }];
    }),
  };
}
