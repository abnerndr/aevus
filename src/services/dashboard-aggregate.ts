import type { MarketplaceChannel } from "@/integrations/types";
import { computeOrderProfit } from "@/services/order-profit";
import {
  isCancelledOrReturnStatus,
  isConfirmableSaleStatus,
} from "@/services/order-sale-status";

import type { DashboardPeriodDays } from "./dashboard-period";

/** Products with stock at or below this value appear in the low-stock alert. */
export const LOW_STOCK_THRESHOLD = 5;

const channelLabels: Record<MarketplaceChannel, string> = {
  mercado_livre: "Mercado Livre",
  shopee: "Shopee",
  tiktok_shop: "TikTok Shop",
};

const channelOrder: MarketplaceChannel[] = ["mercado_livre", "shopee", "tiktok_shop"];

export type DashboardInvoiceStatus = "pending" | "authorized" | "rejected" | "cancelled";

export type DashboardOrderRow = {
  id: string;
  channel: MarketplaceChannel;
  status: string;
  totalAmountCents: number;
  marketplaceFeeCents: number | null;
  /** Pre-aggregated cost for the order; null if any line cost is unknown. */
  totalCostCents: number | null;
  providerCreatedAt: Date | null;
  invoiceStatus: DashboardInvoiceStatus | null;
  deliveryStatus: string | null;
};

export type DashboardProductRow = {
  id: string;
  sku: string;
  title: string;
  stock: number;
};

export type DashboardPeriodInput = {
  days: DashboardPeriodDays;
  start: Date;
  end: Date;
  timezone: string;
};

export type DashboardFeeByChannel = {
  channel: MarketplaceChannel;
  channelLabel: string;
  feeCents: number;
  knownOrderCount: number;
  unknownFeeOrderCount: number;
};

export type DashboardEstimatedProfit = {
  kind: "known" | "partial" | "unknown";
  profitCents: number | null;
  label: string;
  coveredOrderCount: number;
  incompleteOrderCount: number;
};

export type DashboardSummary = {
  period: {
    days: DashboardPeriodDays;
    start: string;
    end: string;
    timezone: string;
  };
  grossRevenueCents: number;
  eligibleOrderCount: number;
  feesByChannel: DashboardFeeByChannel[];
  estimatedProfit: DashboardEstimatedProfit;
  pendingInvoices: {
    awaitingAuthorizationCount: number;
    awaitingMarketplaceDeliveryCount: number;
  };
  lowStock: {
    threshold: number;
    products: DashboardProductRow[];
  };
};

export function isRevenueEligible(channel: MarketplaceChannel, status: string): boolean {
  if (isCancelledOrReturnStatus(channel, status)) return false;
  return isConfirmableSaleStatus(channel, status);
}

export function isOrderInPeriod(
  providerCreatedAt: Date | null,
  period: { start: Date; end: Date },
): boolean {
  if (!providerCreatedAt) return false;
  const ms = providerCreatedAt.getTime();
  return ms >= period.start.getTime() && ms <= period.end.getTime();
}

/** Authorized NF-e still not delivered to the marketplace (incl. homolog block). */
const openDeliveryStatuses = new Set(["pending", "scheduled", "failed", "blocked_homolog"]);

export function aggregateDashboard(input: {
  orders: DashboardOrderRow[];
  products: DashboardProductRow[];
  period: DashboardPeriodInput;
  lowStockThreshold?: number;
}): DashboardSummary {
  const threshold = input.lowStockThreshold ?? LOW_STOCK_THRESHOLD;
  const inPeriod = input.orders.filter((row) => isOrderInPeriod(row.providerCreatedAt, input.period));
  const eligible = inPeriod.filter((row) => isRevenueEligible(row.channel, row.status));

  let grossRevenueCents = 0;
  const feeMap = new Map<
    MarketplaceChannel,
    { feeCents: number; knownOrderCount: number; unknownFeeOrderCount: number }
  >();

  let coveredProfitCents = 0;
  let coveredOrderCount = 0;
  let incompleteOrderCount = 0;
  let awaitingAuthorizationCount = 0;
  let awaitingMarketplaceDeliveryCount = 0;

  for (const row of eligible) {
    grossRevenueCents += row.totalAmountCents;

    const fees = feeMap.get(row.channel) ?? {
      feeCents: 0,
      knownOrderCount: 0,
      unknownFeeOrderCount: 0,
    };
    if (row.marketplaceFeeCents == null) {
      fees.unknownFeeOrderCount += 1;
    } else {
      fees.feeCents += row.marketplaceFeeCents;
      fees.knownOrderCount += 1;
    }
    feeMap.set(row.channel, fees);

    const profit = computeOrderProfit({
      totalAmountCents: row.totalAmountCents,
      marketplaceFeeCents: row.marketplaceFeeCents,
      totalCostCents: row.totalCostCents,
    });
    if (profit.kind === "known") {
      coveredProfitCents += profit.profitCents;
      coveredOrderCount += 1;
    } else {
      incompleteOrderCount += 1;
    }

    if (row.invoiceStatus !== "authorized") {
      awaitingAuthorizationCount += 1;
    } else if (row.deliveryStatus && openDeliveryStatuses.has(row.deliveryStatus)) {
      awaitingMarketplaceDeliveryCount += 1;
    }
  }

  const feesByChannel: DashboardFeeByChannel[] = channelOrder
    .filter((channel) => feeMap.has(channel))
    .map((channel) => {
      const fees = feeMap.get(channel)!;
      return {
        channel,
        channelLabel: channelLabels[channel],
        feeCents: fees.feeCents,
        knownOrderCount: fees.knownOrderCount,
        unknownFeeOrderCount: fees.unknownFeeOrderCount,
      };
    });

  const estimatedProfit = buildEstimatedProfit(coveredProfitCents, coveredOrderCount, incompleteOrderCount);

  const lowStockProducts = input.products
    .filter((product) => product.stock <= threshold)
    .slice()
    .sort((a, b) => a.stock - b.stock || a.sku.localeCompare(b.sku));

  return {
    period: {
      days: input.period.days,
      start: input.period.start.toISOString(),
      end: input.period.end.toISOString(),
      timezone: input.period.timezone,
    },
    grossRevenueCents,
    eligibleOrderCount: eligible.length,
    feesByChannel,
    estimatedProfit,
    pendingInvoices: {
      awaitingAuthorizationCount,
      awaitingMarketplaceDeliveryCount,
    },
    lowStock: {
      threshold,
      products: lowStockProducts,
    },
  };
}

function buildEstimatedProfit(
  profitCents: number,
  coveredOrderCount: number,
  incompleteOrderCount: number,
): DashboardEstimatedProfit {
  if (coveredOrderCount === 0 && incompleteOrderCount === 0) {
    return {
      kind: "known",
      profitCents: 0,
      label: "Lucro líquido estimado",
      coveredOrderCount: 0,
      incompleteOrderCount: 0,
    };
  }
  if (coveredOrderCount === 0) {
    return {
      kind: "unknown",
      profitCents: null,
      label: "Lucro líquido estimado indisponível (taxa ou custo desconhecido)",
      coveredOrderCount: 0,
      incompleteOrderCount,
    };
  }
  if (incompleteOrderCount > 0) {
    return {
      kind: "partial",
      profitCents,
      label: `Lucro líquido estimado (cobertura incompleta: ${coveredOrderCount} de ${coveredOrderCount + incompleteOrderCount} pedidos)`,
      coveredOrderCount,
      incompleteOrderCount,
    };
  }
  return {
    kind: "known",
    profitCents,
    label: "Lucro líquido estimado",
    coveredOrderCount,
    incompleteOrderCount: 0,
  };
}
