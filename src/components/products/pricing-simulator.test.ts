import { describe, expect, it } from "vitest";

import type { FeeRule } from "@/schemas/fee-rules";

import {
  formatCommissionPercent,
  formatOptionalCents,
} from "./format";
import { createPricingSimulation, pricingSourceLabel } from "./pricing-simulator-model";

const store = {
  id: "11111111-1111-4111-8111-111111111111",
  channel: "mercado_livre" as const,
  shopName: "Minha loja",
};

const customRule = {
  id: "22222222-2222-4222-8222-222222222222",
  channel: "mercado_livre",
  listingType: "classic",
  categoryId: null,
  commissionBps: 1000,
  fixedFeeCents: 500,
  shippingEstimateCents: 500,
  source: "custom",
  exampleLabel: null,
} satisfies FeeRule;

const baseInput = {
  stores: [store],
  storeId: store.id,
  rules: [customRule],
  mode: "sale" as const,
  costPrice: "50,00",
  salePrice: "100,00",
  desiredMargin: "20",
  listingType: "classic",
  categoryId: "",
  logisticType: "",
  shippingMode: "",
  weightG: "300",
  lengthCm: "30",
  widthCm: "20",
  heightCm: "3",
  taxRegime: "SIMPLES_NACIONAL" as const,
  taxRateBps: 500,
  minimumMarginBps: 3000,
};

describe("exibição de comissão e taxa fixa no simulador", () => {
  it("formata comissão % e taxa fixa; null vira estado desconhecido", () => {
    expect(formatCommissionPercent(1000)).toBe("10%");
    expect(formatCommissionPercent(1350)).toBe("13,5%");
    expect(formatCommissionPercent(null)).toBe("—");
    expect(formatOptionalCents(500)).toBe("R$\u00a05,00");
    expect(formatOptionalCents(0)).toBe("R$\u00a00,00");
    expect(formatOptionalCents(null)).toBe("—");
  });
});

describe("simulador local de precificação", () => {
  it("usa o motor compartilhado e sinaliza margem abaixo da preferência", () => {
    const simulation = createPricingSimulation(baseInput);

    expect(simulation.status).toBe("ready");
    if (simulation.status !== "ready") return;
    expect(simulation.rule).toEqual(customRule);
    expect(simulation.result).toMatchObject({
      ok: true,
      salePriceCents: 10_000,
      commissionBps: 1000,
      commissionCents: 1_000,
      fixedFeeCents: 500,
      marketplaceFeeCents: 1_500,
      shippingEstimateCents: 500,
      taxEstimateCents: 500,
      proceedsCents: 7_500,
      netProfitCents: 2_500,
      marginBps: 2_500,
      belowMinimumMargin: true,
      marketplaceFeeSource: { kind: "custom", ruleId: customRule.id },
    });
  });

  it("calcula o preço reverso sem chamada de rede e respeita a margem desejada", () => {
    const simulation = createPricingSimulation({
      ...baseInput,
      mode: "margin",
      salePrice: "",
      desiredMargin: "20",
    });

    expect(simulation.status).toBe("ready");
    if (simulation.status !== "ready") return;
    expect(simulation.result.ok).toBe(true);
    if (!simulation.result.ok) return;
    expect(simulation.result.salePriceCents).toBeGreaterThan(0);
    expect(simulation.result.marginBps).toBeGreaterThanOrEqual(2000);
    expect(simulation.result.marketplaceFeeSource).toEqual({
      kind: "custom",
      ruleId: customRule.id,
    });
  });

  it("retorna estados honestos quando não há loja, regra ou dados suficientes", () => {
    expect(createPricingSimulation({ ...baseInput, stores: [], storeId: "" })).toMatchObject({
      status: "empty_stores",
    });
    expect(createPricingSimulation({ ...baseInput, salePrice: "" })).toMatchObject({
      status: "incomplete",
    });
    expect(createPricingSimulation({ ...baseInput, rules: [] })).toMatchObject({
      status: "ready",
      result: { ok: false, code: "REGRA_DE_TAXA_NAO_ENCONTRADA" },
    });
  });

  it("identifica claramente a procedência customizada, de exemplo e de API", () => {
    expect(pricingSourceLabel({ kind: "custom", ruleId: "custom" })).toBe("Regra personalizada");
    expect(pricingSourceLabel({
      kind: "example",
      ruleId: "example",
      exampleLabel: "Modelo ilustrativo",
    })).toBe("Exemplo: Modelo ilustrativo");
    expect(pricingSourceLabel({ kind: "api" })).toBe("Cotação da API");
  });

  it("possui uma extensão explícita para futura cotação exata do canal", () => {
    const simulation = createPricingSimulation({
      ...baseInput,
      quote: {
        salePriceCents: 10_000,
        context: {
          channel: store.channel,
          listingType: "classic",
          categoryId: null,
          storeId: store.id,
          weightG: 300,
          dimensions: { lengthCm: 30, widthCm: 20, heightCm: 3 },
        },
        marketplaceFeeCents: 1_700,
        shippingEstimateCents: 400,
      },
    });

    expect(simulation.status).toBe("ready");
    if (simulation.status !== "ready") return;
    expect(simulation.result).toMatchObject({
      ok: true,
      commissionBps: null,
      commissionCents: null,
      fixedFeeCents: null,
      marketplaceFeeCents: 1_700,
      shippingEstimateCents: 400,
      marketplaceFeeSource: { kind: "api" },
      shippingSource: { kind: "api" },
    });
  });
});
