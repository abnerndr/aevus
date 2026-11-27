import { describe, expect, it } from "vitest";

import { feeRuleFormSchema } from "./fee-rules";

describe("feeRuleFormSchema", () => {
  it("converte percentuais e valores em reais para o contrato da API", () => {
    expect(feeRuleFormSchema.parse({
      channel: "mercado_livre",
      listingType: " classic ",
      categoryId: " ",
      commissionPercent: "13,5",
      fixedFee: "6,00",
      shippingEstimate: "10",
    })).toEqual({
      channel: "mercado_livre",
      listingType: "classic",
      categoryId: null,
      commissionBps: 1350,
      fixedFeeCents: 600,
      shippingEstimateCents: 1000,
    });
  });

  it("rejeita comissão inválida em português", () => {
    const parsed = feeRuleFormSchema.safeParse({
      channel: "shopee",
      listingType: "standard",
      categoryId: "",
      commissionPercent: "101",
      fixedFee: "0",
      shippingEstimate: "0",
    });

    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((issue) => issue.message))
      .toContain("Informe um percentual de 0 a 100.");
  });
});
