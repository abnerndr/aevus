import { describe, expect, it } from "vitest";

import { computeOrderProfit, profitLabel } from "./order-profit";

describe("computeOrderProfit", () => {
  it("returns known profit when fee and cost are present", () => {
    const result = computeOrderProfit({
      totalAmountCents: 10000,
      marketplaceFeeCents: 1500,
      totalCostCents: 4000,
    });
    expect(result).toEqual({ kind: "known", profitCents: 4500 });
    expect(profitLabel(result)).toBe("Lucro real");
  });

  it("keeps null fee unknown instead of coercing to zero", () => {
    const result = computeOrderProfit({
      totalAmountCents: 10000,
      marketplaceFeeCents: null,
      totalCostCents: 4000,
    });
    expect(result).toEqual({ kind: "unknown", reason: "fee" });
    expect(profitLabel(result)).toMatch(/taxa desconhecida/);
  });

  it("keeps null cost unknown instead of coercing to zero", () => {
    const result = computeOrderProfit({
      totalAmountCents: 10000,
      marketplaceFeeCents: 1500,
      totalCostCents: null,
    });
    expect(result).toEqual({ kind: "unknown", reason: "cost" });
  });

  it("labels both fee and cost unknown", () => {
    const result = computeOrderProfit({
      totalAmountCents: 10000,
      marketplaceFeeCents: null,
      totalCostCents: null,
    });
    expect(result).toEqual({ kind: "unknown", reason: "fee_and_cost" });
  });
});
