import { describe, expect, it } from "vitest";

import {
  LOW_STOCK_THRESHOLD,
  aggregateDashboard,
  isOrderInPeriod,
  type DashboardOrderRow,
  type DashboardProductRow,
} from "./dashboard-aggregate";
import { periodBounds } from "./dashboard-period";

const now = new Date("2026-11-27T15:00:00.000Z");
const period = { ...periodBounds(30, now), days: 30 as const };

function order(partial: Partial<DashboardOrderRow> & Pick<DashboardOrderRow, "id" | "channel">): DashboardOrderRow {
  return {
    status: "paid",
    totalAmountCents: 10000,
    marketplaceFeeCents: 1000,
    totalCostCents: 4000,
    providerCreatedAt: new Date("2026-11-20T12:00:00.000Z"),
    invoiceStatus: null,
    deliveryStatus: null,
    ...partial,
  };
}

describe("periodBounds / isOrderInPeriod", () => {
  it("uses a rolling window ending at now (not import time)", () => {
    const bounds = periodBounds(7, now);
    expect(bounds.end.toISOString()).toBe(now.toISOString());
    expect(bounds.start.toISOString()).toBe("2026-11-20T15:00:00.000Z");
    expect(bounds.timezone).toBe("America/Sao_Paulo");

    expect(isOrderInPeriod(new Date("2026-11-20T15:00:00.000Z"), bounds)).toBe(true);
    expect(isOrderInPeriod(new Date("2026-11-20T14:59:59.999Z"), bounds)).toBe(false);
    expect(isOrderInPeriod(null, bounds)).toBe(false);
  });
});

describe("aggregateDashboard", () => {
  it("sums multi-channel gross revenue and fees only for eligible statuses", () => {
    const orders = [
      order({
        id: "ml-1",
        channel: "mercado_livre",
        status: "paid",
        totalAmountCents: 10000,
        marketplaceFeeCents: 1200,
        totalCostCents: 3000,
      }),
      order({
        id: "sp-1",
        channel: "shopee",
        status: "READY_TO_SHIP",
        totalAmountCents: 20000,
        marketplaceFeeCents: 2500,
        totalCostCents: 8000,
      }),
      order({
        id: "tt-1",
        channel: "tiktok_shop",
        status: "AWAITING_SHIPMENT",
        totalAmountCents: 5000,
        marketplaceFeeCents: 400,
        totalCostCents: 1500,
      }),
      // unpaid / cancelled excluded from completed revenue
      order({
        id: "ml-unpaid",
        channel: "mercado_livre",
        status: "payment_required",
        totalAmountCents: 99999,
        marketplaceFeeCents: 1,
        totalCostCents: 1,
      }),
      order({
        id: "sp-cancel",
        channel: "shopee",
        status: "CANCELLED",
        totalAmountCents: 88888,
        marketplaceFeeCents: 1,
        totalCostCents: 1,
      }),
    ];

    const summary = aggregateDashboard({ orders, products: [], period });

    // 10000 + 20000 + 5000
    expect(summary.grossRevenueCents).toBe(35000);
    expect(summary.eligibleOrderCount).toBe(3);

    expect(summary.feesByChannel).toEqual([
      {
        channel: "mercado_livre",
        channelLabel: "Mercado Livre",
        feeCents: 1200,
        knownOrderCount: 1,
        unknownFeeOrderCount: 0,
      },
      {
        channel: "shopee",
        channelLabel: "Shopee",
        feeCents: 2500,
        knownOrderCount: 1,
        unknownFeeOrderCount: 0,
      },
      {
        channel: "tiktok_shop",
        channelLabel: "TikTok Shop",
        feeCents: 400,
        knownOrderCount: 1,
        unknownFeeOrderCount: 0,
      },
    ]);

    // profits: (10000-1200-3000) + (20000-2500-8000) + (5000-400-1500) = 5800 + 9500 + 3100 = 18400
    expect(summary.estimatedProfit).toMatchObject({
      kind: "known",
      profitCents: 18400,
      coveredOrderCount: 3,
      incompleteOrderCount: 0,
    });
    expect(summary.estimatedProfit.label).toMatch(/estimado/i);
  });

  it("does not double-count amounts when costs come from multiple item lines", () => {
    // totalCostCents is pre-aggregated per order (sum of lines) — never join-inflate totals
    const orders = [
      order({
        id: "ml-multi",
        channel: "mercado_livre",
        totalAmountCents: 15980,
        marketplaceFeeCents: 1000,
        totalCostCents: 5000, // 2 lines already summed by the loader
      }),
    ];
    const summary = aggregateDashboard({ orders, products: [], period });
    expect(summary.grossRevenueCents).toBe(15980);
    expect(summary.estimatedProfit.profitCents).toBe(9980);
  });

  it("keeps null fees/costs unknown and labels incomplete coverage", () => {
    const orders = [
      order({
        id: "known",
        channel: "mercado_livre",
        totalAmountCents: 10000,
        marketplaceFeeCents: 1000,
        totalCostCents: 4000,
      }),
      order({
        id: "fee-null",
        channel: "shopee",
        status: "READY_TO_SHIP",
        totalAmountCents: 8000,
        marketplaceFeeCents: null,
        totalCostCents: 2000,
      }),
      order({
        id: "cost-null",
        channel: "tiktok_shop",
        status: "DELIVERED",
        totalAmountCents: 6000,
        marketplaceFeeCents: 500,
        totalCostCents: null,
      }),
    ];

    const summary = aggregateDashboard({ orders, products: [], period });
    expect(summary.grossRevenueCents).toBe(24000);
    expect(summary.feesByChannel.find((row) => row.channel === "shopee")).toMatchObject({
      feeCents: 0,
      knownOrderCount: 0,
      unknownFeeOrderCount: 1,
    });
    expect(summary.estimatedProfit).toMatchObject({
      kind: "partial",
      profitCents: 5000,
      coveredOrderCount: 1,
      incompleteOrderCount: 2,
    });
    expect(summary.estimatedProfit.label).toMatch(/cobertura incompleta/i);
  });

  it("counts pending NF-e authorization separately from marketplace delivery", () => {
    const orders = [
      order({ id: "no-invoice", channel: "mercado_livre", invoiceStatus: null }),
      order({
        id: "pending-auth",
        channel: "shopee",
        status: "READY_TO_SHIP",
        invoiceStatus: "pending",
        deliveryStatus: "none",
      }),
      order({
        id: "rejected",
        channel: "tiktok_shop",
        status: "AWAITING_SHIPMENT",
        invoiceStatus: "rejected",
        deliveryStatus: "none",
      }),
      order({
        id: "authorized-pending-delivery",
        channel: "mercado_livre",
        invoiceStatus: "authorized",
        deliveryStatus: "pending",
      }),
      order({
        id: "authorized-blocked-homolog",
        channel: "tiktok_shop",
        status: "AWAITING_SHIPMENT",
        invoiceStatus: "authorized",
        deliveryStatus: "blocked_homolog",
      }),
      order({
        id: "authorized-delivered",
        channel: "shopee",
        status: "SHIPPED",
        invoiceStatus: "authorized",
        deliveryStatus: "delivered",
      }),
      // ineligible unpaid must not appear as pending NF-e
      order({
        id: "unpaid",
        channel: "mercado_livre",
        status: "payment_required",
        invoiceStatus: null,
      }),
    ];

    const summary = aggregateDashboard({ orders, products: [], period });
    expect(summary.pendingInvoices).toEqual({
      awaitingAuthorizationCount: 3,
      awaitingMarketplaceDeliveryCount: 2,
    });
  });

  it("ignores orders outside the period and without provider dates", () => {
    const orders = [
      order({
        id: "inside",
        channel: "mercado_livre",
        providerCreatedAt: new Date("2026-11-10T12:00:00.000Z"),
        totalAmountCents: 1000,
      }),
      order({
        id: "outside",
        channel: "mercado_livre",
        providerCreatedAt: new Date("2026-10-01T12:00:00.000Z"),
        totalAmountCents: 99999,
      }),
      order({
        id: "no-provider-date",
        channel: "mercado_livre",
        providerCreatedAt: null,
        totalAmountCents: 88888,
      }),
    ];
    const summary = aggregateDashboard({ orders, products: [], period });
    expect(summary.grossRevenueCents).toBe(1000);
    expect(summary.eligibleOrderCount).toBe(1);
  });

  it("lists low-stock products at or below the clear threshold", () => {
    const products: DashboardProductRow[] = [
      { id: "p1", sku: "SKU-1", title: "Baixo", stock: 3 },
      { id: "p2", sku: "SKU-2", title: "Limite", stock: LOW_STOCK_THRESHOLD },
      { id: "p3", sku: "SKU-3", title: "Ok", stock: LOW_STOCK_THRESHOLD + 1 },
      { id: "p4", sku: "SKU-4", title: "Zerado", stock: 0 },
    ];
    const summary = aggregateDashboard({ orders: [], products, period });
    expect(summary.lowStock.threshold).toBe(LOW_STOCK_THRESHOLD);
    expect(summary.lowStock.products.map((p) => p.sku)).toEqual(["SKU-4", "SKU-1", "SKU-2"]);
  });
});
