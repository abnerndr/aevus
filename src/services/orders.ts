import "server-only";

import { and, desc, eq, inArray, sql } from "drizzle-orm";

import { getDb } from "@/db/client";
import { invoices, orderItems, orders, productListings, products, stores } from "@/db/schema";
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

  return getDb().transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: orders.id })
      .from(orders)
      .where(
        and(
          eq(orders.storeId, input.storeId),
          eq(orders.externalOrderId, order.externalOrderId),
        ),
      )
      .limit(1);

    let orderId: string;
    let created = false;

    if (existing) {
      orderId = existing.id;
      await tx
        .update(orders)
        .set({
          buyerData: buyerDataFromNormalized(order),
          totalAmountCents: order.totalAmountCents,
          marketplaceFeeCents: order.marketplaceFeeCents ?? null,
          discountCents: order.discountCents ?? null,
          freightCents: order.freightCents ?? null,
          status: order.providerStatus,
          providerCreatedAt,
          providerUpdatedAt,
          metadata: order.metadata,
          updatedAt: new Date(),
        })
        .where(and(eq(orders.id, orderId), eq(orders.ownerId, input.ownerId)));
    } else {
      const [inserted] = await tx
        .insert(orders)
        .values({
          ownerId: input.ownerId,
          storeId: input.storeId,
          externalOrderId: order.externalOrderId,
          buyerData: buyerDataFromNormalized(order),
          totalAmountCents: order.totalAmountCents,
          marketplaceFeeCents: order.marketplaceFeeCents ?? null,
          discountCents: order.discountCents ?? null,
          freightCents: order.freightCents ?? null,
          status: order.providerStatus,
          providerCreatedAt,
          providerUpdatedAt,
          metadata: order.metadata,
        })
        .returning({ id: orders.id });
      orderId = inserted.id;
      created = true;
    }

    for (const line of order.lines) {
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
            eq(productListings.storeId, input.storeId),
            eq(productListings.externalItemId, line.externalItemId),
          ),
        )
        .limit(1);

      const mappedProductId = listing?.productId ?? null;
      const mappedCost = listing?.costPriceCents ?? null;

      await tx
        .insert(orderItems)
        .values({
          ownerId: input.ownerId,
          orderId,
          productId: mappedProductId,
          externalLineId: line.externalLineId,
          externalItemId: line.externalItemId,
          externalVariationId: line.externalVariationId ?? null,
          title: line.title ?? null,
          quantity: line.quantity,
          unitPriceCents: line.unitPriceCents,
          unitCostCents: mappedCost,
        })
        .onConflictDoUpdate({
          target: [orderItems.orderId, orderItems.externalLineId],
          set: {
            externalItemId: line.externalItemId,
            externalVariationId: line.externalVariationId ?? null,
            title: line.title ?? null,
            quantity: line.quantity,
            unitPriceCents: line.unitPriceCents,
            // Keep historical mapping/cost once set; fill only when still null.
            productId: mappedProductId == null
              ? sql`${orderItems.productId}`
              : sql`COALESCE(${orderItems.productId}, ${mappedProductId})`,
            unitCostCents: mappedCost == null
              ? sql`${orderItems.unitCostCents}`
              : sql`COALESCE(${orderItems.unitCostCents}, ${mappedCost})`,
          },
        });
    }

    return { orderId, created, externalOrderId: order.externalOrderId };
  });
}

export async function listOrders(
  ownerId: string,
  filters: OrderListQuery = {},
): Promise<OrderListItem[]> {
  const conditions = [eq(orders.ownerId, ownerId)];
  if (filters.channel) conditions.push(eq(stores.channel, filters.channel));
  if (filters.status) conditions.push(eq(orders.status, filters.status));

  const rows = await getDb()
    .select({
      id: orders.id,
      externalOrderId: orders.externalOrderId,
      channel: stores.channel,
      shopName: stores.shopName,
      storeId: orders.storeId,
      status: orders.status,
      totalAmountCents: orders.totalAmountCents,
      marketplaceFeeCents: orders.marketplaceFeeCents,
      discountCents: orders.discountCents,
      freightCents: orders.freightCents,
      stockAppliedAt: orders.stockAppliedAt,
      providerCreatedAt: orders.providerCreatedAt,
      providerUpdatedAt: orders.providerUpdatedAt,
      createdAt: orders.createdAt,
      itemCount: sql<number>`(
        SELECT count(*)::int FROM order_items
        WHERE order_items.order_id = ${orders.id}
      )`,
    })
    .from(orders)
    .innerJoin(stores, and(eq(stores.id, orders.storeId), eq(stores.ownerId, orders.ownerId)))
    .where(and(...conditions))
    .orderBy(
      desc(sql`COALESCE(${orders.providerCreatedAt}, ${orders.createdAt})`),
      desc(orders.id),
    );

  return rows.map((row) => ({
    id: row.id,
    externalOrderId: row.externalOrderId,
    channel: row.channel,
    channelLabel: channelLabels[row.channel],
    shopName: row.shopName,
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
    confirmable: isConfirmableSaleStatus(row.channel, row.status) && !row.stockAppliedAt,
    itemCount: Number(row.itemCount),
  }));
}

export async function getOrderDetail(
  ownerId: string,
  orderId: string,
): Promise<OrderDetail | null> {
  const [row] = await getDb()
    .select({
      id: orders.id,
      externalOrderId: orders.externalOrderId,
      channel: stores.channel,
      shopName: stores.shopName,
      storeId: orders.storeId,
      status: orders.status,
      totalAmountCents: orders.totalAmountCents,
      marketplaceFeeCents: orders.marketplaceFeeCents,
      discountCents: orders.discountCents,
      freightCents: orders.freightCents,
      stockAppliedAt: orders.stockAppliedAt,
      providerCreatedAt: orders.providerCreatedAt,
      providerUpdatedAt: orders.providerUpdatedAt,
      createdAt: orders.createdAt,
      buyerData: orders.buyerData,
      metadata: orders.metadata,
      invoiceId: orders.invoiceId,
    })
    .from(orders)
    .innerJoin(stores, and(eq(stores.id, orders.storeId), eq(stores.ownerId, orders.ownerId)))
    .where(and(eq(orders.id, orderId), eq(orders.ownerId, ownerId)))
    .limit(1);

  if (!row) return null;

  let invoice: OrderDetail["invoice"] = null;
  if (row.invoiceId) {
    const [invoiceRow] = await getDb()
      .select()
      .from(invoices)
      .where(and(eq(invoices.id, row.invoiceId), eq(invoices.ownerId, ownerId)))
      .limit(1);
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

  const items = await getDb()
    .select({
      id: orderItems.id,
      productId: orderItems.productId,
      externalLineId: orderItems.externalLineId,
      externalItemId: orderItems.externalItemId,
      externalVariationId: orderItems.externalVariationId,
      title: orderItems.title,
      quantity: orderItems.quantity,
      unitPriceCents: orderItems.unitPriceCents,
      unitCostCents: orderItems.unitCostCents,
      productSku: products.sku,
      productTitle: products.title,
    })
    .from(orderItems)
    .leftJoin(
      products,
      and(eq(products.id, orderItems.productId), eq(products.ownerId, orderItems.ownerId)),
    )
    .where(and(eq(orderItems.orderId, orderId), eq(orderItems.ownerId, ownerId)));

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

  const productIds = [...new Set(items.map((item) => item.productId).filter(Boolean))] as string[];
  const stockSyncErrors = productIds.length === 0
    ? []
    : await getDb()
      .select({
        listingId: productListings.id,
        productId: productListings.productId,
        storeId: productListings.storeId,
        channel: stores.channel,
        error: productListings.stockSyncError,
        status: productListings.stockSyncStatus,
      })
      .from(productListings)
      .innerJoin(
        stores,
        and(eq(stores.id, productListings.storeId), eq(stores.ownerId, productListings.ownerId)),
      )
      .where(
        and(
          eq(productListings.ownerId, ownerId),
          inArray(productListings.productId, productIds),
          inArray(productListings.stockSyncStatus, ["pending", "error"]),
        ),
      );

  const buyerData = row.buyerData ?? {};

  return {
    id: row.id,
    externalOrderId: row.externalOrderId,
    channel: row.channel,
    channelLabel: channelLabels[row.channel],
    shopName: row.shopName,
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
    confirmable: isConfirmableSaleStatus(row.channel, row.status) && !row.stockAppliedAt,
    itemCount: items.length,
    buyer: (buyerData.buyer as Record<string, unknown> | undefined) ?? null,
    recipient: (buyerData.recipient as Record<string, unknown> | undefined) ?? null,
    metadata: row.metadata ?? {},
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
    stockSyncErrors: stockSyncErrors.map((entry) => ({
      listingId: entry.listingId,
      productId: entry.productId,
      storeId: entry.storeId,
      channel: entry.channel,
      error: entry.error,
      status: entry.status,
    })),
  };
}
