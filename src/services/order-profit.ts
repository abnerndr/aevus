/**
 * Real profit for an imported order.
 * Marketplace fee and product cost that are null stay unknown — never coerce null → 0.
 * Discount/freight are shown separately in the UI and are not invented here.
 */

export type OrderProfitInput = {
  totalAmountCents: number;
  marketplaceFeeCents: number | null;
  /** Sum of (unitCostCents * quantity) when every line has a known cost; otherwise null. */
  totalCostCents: number | null;
};

export type OrderProfitResult =
  | { kind: "known"; profitCents: number }
  | { kind: "unknown"; reason: "fee" | "cost" | "fee_and_cost" };

export function computeOrderProfit(input: OrderProfitInput): OrderProfitResult {
  const feeUnknown = input.marketplaceFeeCents == null;
  const costUnknown = input.totalCostCents == null;

  if (feeUnknown && costUnknown) {
    return { kind: "unknown", reason: "fee_and_cost" };
  }
  if (feeUnknown) return { kind: "unknown", reason: "fee" };
  if (costUnknown) return { kind: "unknown", reason: "cost" };

  return {
    kind: "known",
    profitCents: input.totalAmountCents - input.marketplaceFeeCents! - input.totalCostCents!,
  };
}

export function profitLabel(result: OrderProfitResult): string {
  if (result.kind === "known") return "Lucro real";
  if (result.reason === "fee") return "Lucro indisponível (taxa desconhecida)";
  if (result.reason === "cost") return "Lucro indisponível (custo desconhecido)";
  return "Lucro indisponível (taxa e custo desconhecidos)";
}
