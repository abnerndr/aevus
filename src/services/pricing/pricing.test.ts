import { describe, expect, it } from "vitest";

import type { FeeRule } from "@/schemas/fee-rules";

import { calculatePricing, findFeeRule, suggestPrice, type PricingInput } from "./index";

const context = { channel: "mercado_livre", listingType: "classic", categoryId: "MLB123" } as const;
const rule: FeeRule = {
  id: "9fd92d79-c85d-4628-9920-ba3c8a9d7547",
  ...context,
  categoryId: null,
  commissionBps: 1300,
  fixedFeeCents: 600,
  shippingEstimateCents: 1000,
  source: "custom",
  exampleLabel: null,
};
const mercadoLivre: PricingInput = {
  context,
  salePriceCents: 10_000,
  costPriceCents: 4_000,
  taxRegime: "SIMPLES_NACIONAL",
  taxRateBps: 650,
  minimumMarginBps: 2500,
  rule,
};

describe("calculatePricing", () => {
  it("distinguishes Mercado Livre commission, proceeds after estimated tax, and profit after cost", () => {
    expect(calculatePricing(mercadoLivre)).toEqual({
      ok: true,
      salePriceCents: 10_000,
      commissionBps: 1300,
      commissionCents: 1300,
      fixedFeeCents: 600,
      marketplaceFeeCents: 1900,
      shippingEstimateCents: 1000,
      taxEstimateCents: 650,
      taxRegime: "SIMPLES_NACIONAL",
      taxRateBps: 650,
      proceedsCents: 6450,
      netProfitCents: 2450,
      marginBps: 2450,
      belowMinimumMargin: true,
      marketplaceFeeSource: { kind: "custom", ruleId: rule.id },
      shippingSource: { kind: "custom", ruleId: rule.id },
    });
  });

  it("uses Shopee program settings and the explicitly configured MEI estimate", () => {
    const shopee = { channel: "shopee", listingType: "free_shipping", categoryId: null } as const;
    const input: PricingInput = {
      context: shopee,
      salePriceCents: 8000,
      costPriceCents: 3000,
      taxRegime: "MEI",
      taxRateBps: 0,
      minimumMarginBps: 2200,
      rule: { ...rule, ...shopee, commissionBps: 2000, fixedFeeCents: 400, shippingEstimateCents: 800 },
    };
    expect(calculatePricing(input)).toMatchObject({
      ok: true, commissionCents: 1600, taxEstimateCents: 0, proceedsCents: 5200,
      netProfitCents: 2200, marginBps: 2750, belowMinimumMargin: false,
    });
    expect(calculatePricing({ ...input, taxRateBps: 375 })).toMatchObject({
      ok: true, taxEstimateCents: 300, netProfitCents: 1900,
    });
  });

  it("shows TikTok Shop model provenance and uses the configured Simples rate", () => {
    const tiktok = { channel: "tiktok_shop", listingType: "standard", categoryId: null } as const;
    expect(calculatePricing({
      ...mercadoLivre,
      context: tiktok,
      costPriceCents: 6000,
      taxRateBps: 500,
      rule: {
        ...rule, ...tiktok, commissionBps: 600, fixedFeeCents: 200, shippingEstimateCents: 900,
        source: "example", exampleLabel: "Exemplo TikTok Shop",
      },
    })).toMatchObject({
      ok: true, commissionCents: 600, proceedsCents: 7800, netProfitCents: 1800, marginBps: 1800,
      marketplaceFeeSource: { kind: "example", ruleId: rule.id, exampleLabel: "Exemplo TikTok Shop" },
    });
  });

  it("rounds the commission and tax half-cent separately and retains a negative margin", () => {
    expect(calculatePricing({
      ...mercadoLivre, salePriceCents: 1, costPriceCents: 0, taxRateBps: 5000,
      rule: { ...rule, commissionBps: 5000, fixedFeeCents: 0, shippingEstimateCents: 0 },
    })).toMatchObject({
      ok: true, commissionCents: 1, taxEstimateCents: 1, proceedsCents: -1,
      netProfitCents: -1, marginBps: -10000, belowMinimumMargin: true,
    });
  });

  it("shows a zero sale's loss with no margin or margin alert", () => {
    expect(calculatePricing({ ...mercadoLivre, salePriceCents: 0 })).toMatchObject({
      ok: true, commissionCents: 0, taxEstimateCents: 0, proceedsCents: -1600, netProfitCents: -5600,
      marginBps: null, belowMinimumMargin: null,
    });
  });

  it.each([
    { salePriceCents: -1 },
    { salePriceCents: 0.01 },
    { salePriceCents: Number.POSITIVE_INFINITY },
    { costPriceCents: 2_147_483_648 },
    { taxRateBps: Number.NaN },
    { taxRateBps: 10_001 },
    { minimumMarginBps: -1 },
  ])("rejects invalid numeric inputs %o", (invalid) => {
    expect(calculatePricing({ ...mercadoLivre, ...invalid })).toMatchObject({ ok: false, code: "DADOS_INVALIDOS" });
  });

  it("reports results outside the signed database range", () => {
    expect(calculatePricing({
      ...mercadoLivre,
      salePriceCents: 1,
      costPriceCents: 2_147_483_647,
      rule: { ...rule, commissionBps: 0, fixedFeeCents: 3, shippingEstimateCents: 0 },
    })).toMatchObject({ ok: false, code: "VALOR_FORA_DO_LIMITE" });
    expect(calculatePricing({
      ...mercadoLivre,
      rule: { ...rule, fixedFeeCents: 2_147_483_647 },
    })).toMatchObject({ ok: false, code: "VALOR_FORA_DO_LIMITE" });
  });

  it("requires an applicable rule when the quote cannot supply fees and freight", () => {
    expect(calculatePricing({ ...mercadoLivre, rule: undefined })).toMatchObject({
      ok: false, code: "REGRA_DE_TAXA_NAO_ENCONTRADA",
    });
    expect(calculatePricing({ ...mercadoLivre, rule: { ...rule, listingType: "premium" } })).toMatchObject({
      ok: false, code: "REGRA_DE_TAXA_NAO_ENCONTRADA",
    });
  });

  const quotedContext = {
    ...context, storeId: "570b5203-dd1a-4900-993a-d348f765d267",
    logisticType: "fulfillment", shippingMode: "me2", weightG: 250,
    dimensions: { widthCm: 10, lengthCm: 20, heightCm: 5 },
  };
  const quoted = {
    ...mercadoLivre,
    context: quotedContext,
    quote: { context: quotedContext, salePriceCents: 10_000, marketplaceFeeCents: 1234, fixedFeeCents: 234 },
  };

  it("derives the commission split only when the quote omits its commission rate", () => {
    expect(calculatePricing(quoted)).toMatchObject({
      ok: true, commissionBps: null, commissionCents: 1000, fixedFeeCents: 234, marketplaceFeeCents: 1234,
      shippingEstimateCents: 1000, taxEstimateCents: 650, proceedsCents: 7116, netProfitCents: 3116,
      marketplaceFeeSource: { kind: "api" }, shippingSource: { kind: "custom", ruleId: rule.id },
    });
  });

  it("treats an explicitly null quoted commission rate as unknown", () => {
    expect(calculatePricing({
      ...quoted,
      quote: { ...quoted.quote, commissionBps: null },
    })).toMatchObject({
      ok: true,
      commissionBps: null,
      commissionCents: 1000,
      fixedFeeCents: 234,
      marketplaceFeeCents: 1234,
    });
  });

  it("does not derive a commission that contradicts the quoted commission rate", () => {
    expect(calculatePricing({
      ...quoted,
      quote: { ...quoted.quote, commissionBps: 1300 },
    })).toMatchObject({
      ok: true,
      commissionBps: 1300,
      commissionCents: null,
      fixedFeeCents: 234,
      marketplaceFeeCents: 1234,
    });
  });

  it("allows quote-only pricing with shipping and preserves unknown fee components", () => {
    expect(calculatePricing({
      ...quoted, rule: undefined,
      quote: { ...quoted.quote, fixedFeeCents: undefined, commissionBps: undefined, shippingEstimateCents: 700 },
    })).toMatchObject({
      ok: true, commissionBps: null, commissionCents: null, fixedFeeCents: null, marketplaceFeeCents: 1234,
      shippingEstimateCents: 700, proceedsCents: 7416, netProfitCents: 3416,
      marketplaceFeeSource: { kind: "api" }, shippingSource: { kind: "api" },
    });
    expect(calculatePricing({ ...quoted, rule: undefined })).toMatchObject({
      ok: false, code: "FRETE_NAO_CONFIGURADO",
    });
  });

  it("recomputes with the rule when the user changes the sale price", () => {
    expect(calculatePricing({ ...quoted, salePriceCents: 11_000 })).toMatchObject({
      ok: true, commissionCents: 1430, fixedFeeCents: 600, marketplaceFeeCents: 2030,
      taxEstimateCents: 715, proceedsCents: 7255, netProfitCents: 3255,
      marketplaceFeeSource: { kind: "custom", ruleId: rule.id },
    });
  });

  it.each([
    { categoryId: "MLB456" },
    { storeId: "756aadbd-d858-4644-9b98-7bd72c2ba924" },
    { logisticType: "cross_docking" },
    { shippingMode: "me1" },
    { weightG: 350 },
    { dimensions: { widthCm: 20, lengthCm: 20, heightCm: 5 } },
  ])("discards a quote for a different input context %o", (changedContext) => {
    expect(calculatePricing({ ...quoted, context: { ...quotedContext, ...changedContext } })).toMatchObject({
      ok: true, marketplaceFeeCents: 1900, marketplaceFeeSource: { kind: "custom", ruleId: rule.id },
    });
  });

  it("rejects a fee split larger than the quoted total", () => {
    expect(calculatePricing({ ...quoted, quote: { ...quoted.quote, fixedFeeCents: 1300 } })).toMatchObject({
      ok: false, code: "DADOS_INVALIDOS",
    });
  });
});

describe("findFeeRule", () => {
  const example = { ...rule, source: "example", exampleLabel: "Exemplo Clássico" } as const;
  const exactExample = { ...example, categoryId: "MLB123" };
  const exactRule = { ...rule, categoryId: "MLB123" };
  const unrelated = { ...rule, commissionBps: 0, categoryId: "MLB456" };
  const premium = { ...rule, listingType: "premium" };
  const shopee = { ...rule, channel: "shopee" } as const;

  it("prioritizes the seller's exact category, then their general rule over the model", () => {
    expect(findFeeRule([unrelated, premium, shopee, example, exactExample, rule, exactRule], context)).toEqual(exactRule);
    expect(findFeeRule([unrelated, premium, shopee, exactExample, rule], context)).toEqual(rule);
  });

  it("inherits applicable example rules by category and then listing type", () => {
    expect(findFeeRule([example, exactExample], context)).toEqual(exactExample);
    expect(findFeeRule([example, exactExample], { ...context, categoryId: "MLB456" })).toEqual(example);
    expect(findFeeRule([unrelated, premium, shopee], context)).toBeUndefined();
  });
});

describe("suggestPrice", () => {
  it("finds the first cent that meets the target after separate rounding", () => {
    const input = { ...mercadoLivre, minimumMarginBps: 2000 };
    expect(calculatePricing({ ...input, salePriceCents: 9256 })).toMatchObject({
      ok: true, commissionCents: 1203, taxEstimateCents: 602, netProfitCents: 1851,
      marginBps: 2000, belowMinimumMargin: true,
    });
    expect(suggestPrice(input)).toMatchObject({
      ok: true, salePriceCents: 9257, netProfitCents: 1852, belowMinimumMargin: false,
    });
  });

  it("checks earlier cents even when the rounded margin can fall as the price rises", () => {
    expect(suggestPrice({
      ...mercadoLivre, costPriceCents: 1, taxRateBps: 3333, minimumMarginBps: 0,
      rule: { ...rule, commissionBps: 3333, fixedFeeCents: 0, shippingEstimateCents: 0 },
    })).toMatchObject({ ok: true, salePriceCents: 1, netProfitCents: 0 });
  });

  it("uses the configured model even when a quote exists for one possible price", () => {
    const result = suggestPrice({
      ...mercadoLivre,
      minimumMarginBps: 2000,
      quote: { context, salePriceCents: 9257, marketplaceFeeCents: 1 },
    });
    expect(result).toMatchObject({
      ok: true, salePriceCents: 9257, marketplaceFeeCents: 1803,
      marketplaceFeeSource: { kind: "custom", ruleId: rule.id },
    });
  });

  it("accepts the maximum supported sale and reports targets beyond that range", () => {
    const input = {
      ...mercadoLivre,
      costPriceCents: 2_147_483_647, taxRateBps: 0, minimumMarginBps: 0,
      rule: { ...rule, commissionBps: 0, fixedFeeCents: 0, shippingEstimateCents: 0 },
    };
    expect(suggestPrice(input)).toMatchObject({ ok: true, salePriceCents: 2_147_483_647, netProfitCents: 0 });
    expect(suggestPrice({ ...input, minimumMarginBps: 1 })).toMatchObject({ ok: false, code: "PRECO_SUGERIDO_INVIAVEL" });
  });

  it("reports a reverse model with a nonpositive rate denominator", () => {
    expect(suggestPrice({ ...mercadoLivre, minimumMarginBps: 8050 })).toMatchObject({
      ok: false, code: "PRECO_SUGERIDO_INVIAVEL",
    });
  });

  it("suggests one cent for a 100% margin when there are no costs or fees", () => {
    expect(suggestPrice({
      ...mercadoLivre,
      costPriceCents: 0,
      taxRateBps: 0,
      minimumMarginBps: 10_000,
      rule: { ...rule, commissionBps: 0, fixedFeeCents: 0, shippingEstimateCents: 0 },
    })).toMatchObject({
      ok: true,
      salePriceCents: 1,
      netProfitCents: 1,
      marginBps: 10_000,
      belowMinimumMargin: false,
    });
  });

  it("searches past one cent when 50% commission rounding initially misses a 50% margin", () => {
    expect(suggestPrice({
      ...mercadoLivre,
      costPriceCents: 0,
      taxRateBps: 0,
      minimumMarginBps: 5000,
      rule: { ...rule, commissionBps: 5000, fixedFeeCents: 0, shippingEstimateCents: 0 },
    })).toMatchObject({
      ok: true,
      salePriceCents: 2,
      netProfitCents: 1,
      belowMinimumMargin: false,
    });
  });

  it("uses a rounding window when the target consumes more than the nominal rate remainder", () => {
    expect(suggestPrice({
      ...mercadoLivre,
      costPriceCents: 0,
      taxRateBps: 0,
      minimumMarginBps: 10_000,
      rule: { ...rule, commissionBps: 1, fixedFeeCents: 0, shippingEstimateCents: 0 },
    })).toMatchObject({
      ok: true,
      salePriceCents: 1,
      netProfitCents: 1,
      belowMinimumMargin: false,
    });
  });
});
