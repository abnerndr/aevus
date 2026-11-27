import type { FeeRule } from "@/schemas/fee-rules";
import type { MarketplaceFeeQuote } from "@/schemas/pricing";
import type { ConnectedStore } from "@/schemas/products";
import {
  calculatePricing,
  findFeeRule,
  suggestPrice,
  type PricingResult,
  type PricingSource,
} from "@/services/pricing";

export type PricingSimulationInput = {
  stores: readonly ConnectedStore[];
  storeId: string;
  rules: readonly FeeRule[];
  mode: "sale" | "margin";
  costPrice: string;
  salePrice: string;
  desiredMargin: string;
  listingType: string;
  categoryId: string;
  logisticType: string;
  shippingMode: string;
  weightG: string;
  lengthCm: string;
  widthCm: string;
  heightCm: string;
  taxRegime: "MEI" | "SIMPLES_NACIONAL";
  taxRateBps: number;
  minimumMarginBps: number;
  quote?: MarketplaceFeeQuote;
};

export type PricingSimulation =
  | { status: "empty_stores" }
  | { status: "incomplete" }
  | { status: "ready"; rule: FeeRule | undefined; result: PricingResult };

function decimal(value: string) {
  const trimmed = value.trim();
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(trimmed)) return null;
  return Number(trimmed.replace(",", "."));
}

function cents(value: string) {
  const parsed = decimal(value);
  return parsed === null ? null : Math.round(parsed * 100);
}

function bps(value: string) {
  const parsed = decimal(value);
  return parsed === null || parsed > 100 ? null : Math.round(parsed * 100);
}

function optionalPositive(value: string) {
  if (!value.trim()) return undefined;
  const parsed = Number(value.trim().replace(",", "."));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function createPricingSimulation(input: PricingSimulationInput): PricingSimulation {
  if (input.stores.length === 0) return { status: "empty_stores" };

  const store = input.stores.find(({ id }) => id === input.storeId);
  const costPriceCents = cents(input.costPrice);
  const salePriceCents = cents(input.salePrice);
  const desiredMarginBps = bps(input.desiredMargin);
  const weightG = optionalPositive(input.weightG);
  const dimensions = [
    optionalPositive(input.lengthCm),
    optionalPositive(input.widthCm),
    optionalPositive(input.heightCm),
  ] as const;
  if (!store || costPriceCents === null || !input.listingType.trim() ||
    weightG === null || dimensions.includes(null) ||
    (dimensions.some((value) => value !== undefined) && dimensions.some((value) => value === undefined)) ||
    (input.mode === "sale" ? salePriceCents === null : desiredMarginBps === null)) {
    return { status: "incomplete" };
  }

  const context = {
    channel: store.channel,
    listingType: input.listingType.trim(),
    categoryId: input.categoryId.trim() || null,
    storeId: store.id,
    logisticType: input.logisticType.trim() || undefined,
    shippingMode: input.shippingMode.trim() || undefined,
    weightG: weightG === undefined ? undefined : Math.round(weightG),
    dimensions: dimensions.every((value) => value !== undefined)
      ? { lengthCm: dimensions[0]!, widthCm: dimensions[1]!, heightCm: dimensions[2]! }
      : undefined,
  };
  const rule = findFeeRule(input.rules, context);
  const shared = {
    context,
    costPriceCents,
    taxRegime: input.taxRegime,
    taxRateBps: input.taxRateBps,
    minimumMarginBps: input.mode === "margin" ? desiredMarginBps! : input.minimumMarginBps,
    rule,
  };
  const result = input.mode === "sale"
    ? calculatePricing({ ...shared, salePriceCents: salePriceCents!, quote: input.quote })
    : suggestPrice(shared);

  return { status: "ready", rule, result };
}

export function pricingSourceLabel(source: PricingSource) {
  if (source.kind === "api") return "Cotação da API";
  if (source.kind === "example") return `Exemplo: ${source.exampleLabel}`;
  return "Regra personalizada";
}
