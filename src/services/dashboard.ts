import "server-only";

import { getDb } from "@/db/client";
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
  const db = getDb();

  const [orderRows, storeRows, invoiceRows, catalogProducts] = await Promise.all([
    db.order.findMany({
      where: { ownerId },
      select: {
        id: true,
        storeId: true,
        status: true,
        totalAmountCents: true,
        marketplaceFeeCents: true,
        providerCreatedAt: true,
        invoiceId: true,
      },
    }),
    db.store.findMany({
      where: { ownerId },
      select: { id: true, channel: true },
    }),
    db.invoice.findMany({
      where: { ownerId },
      select: { id: true, status: true, deliveryStatus: true },
    }),
    db.product.findMany({
      where: { ownerId },
      select: { id: true, sku: true, title: true, stock: true },
    }),
  ]);

  const storeById = new Map(storeRows.map((store) => [store.id, store]));
  const invoiceById = new Map(invoiceRows.map((invoice) => [invoice.id, invoice]));
  const orderIds = orderRows.map((row) => row.id);
  const costByOrder = new Map<string, number | null>();

  if (orderIds.length > 0) {
    const items = await db.orderItem.findMany({
      where: { ownerId, orderId: { in: orderIds } },
      select: { orderId: true, unitCostCents: true, quantity: true },
    });
    const grouped = new Map<string, Array<{ unitCostCents: number | null; quantity: number }>>();
    for (const item of items) {
      const lines = grouped.get(item.orderId) ?? [];
      lines.push(item);
      grouped.set(item.orderId, lines);
    }
    for (const [orderId, lines] of grouped) {
      costByOrder.set(
        orderId,
        lines.some((line) => line.unitCostCents == null)
          ? null
          : lines.reduce((sum, line) => sum + line.unitCostCents! * line.quantity, 0),
      );
    }
  }

  const dashboardOrders: DashboardOrderRow[] = orderRows.flatMap((row) => {
    const store = storeById.get(row.storeId);
    if (!store) return [];
    const invoice = row.invoiceId ? invoiceById.get(row.invoiceId) : undefined;
    return [{
      id: row.id,
      channel: store.channel as MarketplaceChannel,
      status: row.status,
      totalAmountCents: row.totalAmountCents,
      marketplaceFeeCents: row.marketplaceFeeCents,
      totalCostCents: costByOrder.has(row.id) ? costByOrder.get(row.id)! : 0,
      providerCreatedAt: row.providerCreatedAt,
      invoiceStatus: (invoice?.status as DashboardInvoiceStatus | undefined) ?? null,
      deliveryStatus: invoice?.deliveryStatus ?? null,
    }];
  });

  return aggregateDashboard({
    orders: dashboardOrders,
    products: catalogProducts,
    period: { ...bounds, days: periodDays },
  });
}
