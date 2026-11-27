import "server-only";

import { and, eq, inArray, sql } from "drizzle-orm";

import { getDb } from "@/db/client";
import { invoices, orderItems, orders, products, stores } from "@/db/schema";
import type { MarketplaceChannel } from "@/integrations/types";
import {
  aggregateDashboard,
  type DashboardInvoiceStatus,
  type DashboardOrderRow,
  type DashboardSummary,
} from "@/services/dashboard-aggregate";
import {
  periodBounds,
  type DashboardPeriodDays,
} from "@/services/dashboard-period";

export type { DashboardSummary };

/**
 * Loads owned orders (same source as /pedidos), aggregates costs per order
 * without join inflation, and builds the dashboard summary for the period.
 */
export async function getDashboardSummary(
  ownerId: string,
  periodDays: DashboardPeriodDays,
  now: Date = new Date(),
): Promise<DashboardSummary> {
  const bounds = periodBounds(periodDays, now);

  const orderRows = await getDb()
    .select({
      id: orders.id,
      channel: stores.channel,
      status: orders.status,
      totalAmountCents: orders.totalAmountCents,
      marketplaceFeeCents: orders.marketplaceFeeCents,
      providerCreatedAt: orders.providerCreatedAt,
      invoiceStatus: invoices.status,
      deliveryStatus: invoices.deliveryStatus,
    })
    .from(orders)
    .innerJoin(stores, and(eq(stores.id, orders.storeId), eq(stores.ownerId, orders.ownerId)))
    .leftJoin(
      invoices,
      and(
        eq(invoices.id, orders.invoiceId),
        eq(invoices.orderId, orders.id),
        eq(invoices.ownerId, orders.ownerId),
      ),
    )
    .where(eq(orders.ownerId, ownerId));

  const orderIds = orderRows.map((row) => row.id);
  const costByOrder = new Map<string, number | null>();

  if (orderIds.length > 0) {
    // Aggregate per order in SQL so item/invoice joins cannot inflate totals.
    const costRows = await getDb()
      .select({
        orderId: orderItems.orderId,
        totalCostCents: sql<number | null>`
          CASE
            WHEN bool_or(${orderItems.unitCostCents} IS NULL) THEN NULL
            ELSE sum(${orderItems.unitCostCents} * ${orderItems.quantity})::int
          END
        `,
      })
      .from(orderItems)
      .where(and(eq(orderItems.ownerId, ownerId), inArray(orderItems.orderId, orderIds)))
      .groupBy(orderItems.orderId);

    for (const row of costRows) {
      costByOrder.set(row.orderId, row.totalCostCents);
    }
  }

  const dashboardOrders: DashboardOrderRow[] = orderRows.map((row) => ({
    id: row.id,
    channel: row.channel as MarketplaceChannel,
    status: row.status,
    totalAmountCents: row.totalAmountCents,
    marketplaceFeeCents: row.marketplaceFeeCents,
    // Match getOrderDetail: no lines → cost 0; any null unit cost → unknown.
    totalCostCents: costByOrder.has(row.id) ? costByOrder.get(row.id)! : 0,
    providerCreatedAt: row.providerCreatedAt,
    invoiceStatus: (row.invoiceStatus as DashboardInvoiceStatus | null) ?? null,
    deliveryStatus: row.deliveryStatus ?? null,
  }));

  const catalogProducts = await getDb()
    .select({
      id: products.id,
      sku: products.sku,
      title: products.title,
      stock: products.stock,
    })
    .from(products)
    .where(eq(products.ownerId, ownerId));

  return aggregateDashboard({
    orders: dashboardOrders,
    products: catalogProducts,
    period: { ...bounds, days: periodDays },
  });
}
