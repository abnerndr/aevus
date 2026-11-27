import { basisPointsPerUnit, maxAmountCents, type FeeRule, type FeeRuleKey } from "@/schemas/fee-rules";
import {
  pricingInputSchema,
  reversePricingInputSchema,
  type PricingContext,
  type PricingInput,
  type ReversePricingInput,
} from "@/schemas/pricing";

export type { MarketplaceFeeQuote, PricingContext, PricingInput, ReversePricingInput } from "@/schemas/pricing";

type RuleSource =
  | { kind: "custom"; ruleId: string }
  | { kind: "example"; ruleId: string; exampleLabel: string };

export type PricingSource = RuleSource | { kind: "api" };

export type PricingBreakdown = {
  ok: true;
  salePriceCents: number;
  commissionBps: number | null;
  commissionCents: number | null;
  fixedFeeCents: number | null;
  marketplaceFeeCents: number;
  shippingEstimateCents: number;
  taxEstimateCents: number;
  taxRegime: PricingInput["taxRegime"];
  taxRateBps: number;
  proceedsCents: number;
  netProfitCents: number;
  marginBps: number | null;
  belowMinimumMargin: boolean | null;
  marketplaceFeeSource: PricingSource;
  shippingSource: PricingSource;
};

const errorMessages = {
  DADOS_INVALIDOS: "Confira os valores e dados da simulação.",
  REGRA_DE_TAXA_NAO_ENCONTRADA: "Configure uma regra de taxa para este canal e tipo de anúncio.",
  FRETE_NAO_CONFIGURADO: "Configure uma estimativa de frete para este anúncio.",
  VALOR_FORA_DO_LIMITE: "O resultado da simulação ultrapassa o limite monetário permitido.",
  PRECO_SUGERIDO_INVIAVEL: "A margem desejada é inviável com estas taxas e os limites de preço.",
};

export type PricingResult = PricingBreakdown | {
  ok: false;
  code: keyof typeof errorMessages;
  message: string;
};

function failure(code: keyof typeof errorMessages): PricingResult {
  return { ok: false, code, message: errorMessages[code] };
}

function appliesTo(rule: FeeRule, context: FeeRuleKey) {
  return rule.channel === context.channel &&
    rule.listingType === context.listingType &&
    (rule.categoryId === null || rule.categoryId === context.categoryId);
}

export function findFeeRule(rules: readonly FeeRule[], context: FeeRuleKey): FeeRule | undefined {
  const applicable = rules.filter((rule) => appliesTo(rule, context));
  for (const source of ["custom", "example"] as const) {
    const exact = applicable.find((rule) => rule.source === source && rule.categoryId === context.categoryId);
    if (exact) return exact;

    const general = applicable.find((rule) => rule.source === source && rule.categoryId === null);
    if (general) return general;
  }
  return undefined;
}

function ruleSource(rule: FeeRule): RuleSource {
  return rule.source === "example"
    ? { kind: "example", ruleId: rule.id, exampleLabel: rule.exampleLabel }
    : { kind: "custom", ruleId: rule.id };
}

function sameContext(left: PricingContext, right: PricingContext) {
  return left.channel === right.channel &&
    left.listingType === right.listingType &&
    left.categoryId === right.categoryId &&
    left.storeId === right.storeId &&
    left.logisticType === right.logisticType &&
    left.shippingMode === right.shippingMode &&
    left.weightG === right.weightG &&
    left.dimensions?.lengthCm === right.dimensions?.lengthCm &&
    left.dimensions?.widthCm === right.dimensions?.widthCm &&
    left.dimensions?.heightCm === right.dimensions?.heightCm;
}

function applyRate(cents: number, bps: number) {
  return Math.floor((cents * bps + basisPointsPerUnit / 2) / basisPointsPerUnit);
}

type FeeAmounts = {
  commissionBps: number | null;
  commissionCents: number | null;
  fixedFeeCents: number | null;
  marketplaceFeeCents: number;
  marketplaceFeeSource: PricingSource;
};

function estimatedFees(salePriceCents: number, rule: FeeRule): FeeAmounts {
  const commissionCents = applyRate(salePriceCents, rule.commissionBps);
  return {
    commissionBps: rule.commissionBps,
    commissionCents,
    fixedFeeCents: rule.fixedFeeCents,
    marketplaceFeeCents: commissionCents + rule.fixedFeeCents,
    marketplaceFeeSource: ruleSource(rule),
  };
}

function settlement(
  input: ReversePricingInput,
  salePriceCents: number,
  marketplaceFeeCents: number,
  shippingEstimateCents: number,
) {
  const taxEstimateCents = applyRate(salePriceCents, input.taxRateBps);
  const proceedsCents = salePriceCents - marketplaceFeeCents - shippingEstimateCents - taxEstimateCents;
  return { taxEstimateCents, proceedsCents, netProfitCents: proceedsCents - input.costPriceCents };
}

function belowMinimumMargin(salePriceCents: number, netProfitCents: number, minimumMarginBps: number) {
  return netProfitCents * basisPointsPerUnit < salePriceCents * minimumMarginBps;
}

function breakdown(
  input: ReversePricingInput,
  salePriceCents: number,
  fees: FeeAmounts,
  shippingEstimateCents: number,
  shippingSource: PricingSource,
): PricingResult {
  const amounts = settlement(input, salePriceCents, fees.marketplaceFeeCents, shippingEstimateCents);
  const { netProfitCents } = amounts;
  if (fees.marketplaceFeeCents > maxAmountCents || netProfitCents < -maxAmountCents - 1) {
    return failure("VALOR_FORA_DO_LIMITE");
  }

  const absoluteMarginBps = salePriceCents === 0
    ? null
    : Math.floor((Math.abs(netProfitCents) * basisPointsPerUnit + salePriceCents / 2) / salePriceCents);

  return {
    ok: true,
    salePriceCents,
    ...fees,
    shippingEstimateCents,
    shippingSource,
    ...amounts,
    taxRegime: input.taxRegime,
    taxRateBps: input.taxRateBps,
    marginBps: absoluteMarginBps && netProfitCents < 0 ? -absoluteMarginBps : absoluteMarginBps,
    belowMinimumMargin: salePriceCents === 0
      ? null
      : belowMinimumMargin(salePriceCents, netProfitCents, input.minimumMarginBps),
  };
}

export function calculatePricing(input: PricingInput): PricingResult {
  const parsed = pricingInputSchema.safeParse(input);
  if (!parsed.success) return failure("DADOS_INVALIDOS");

  const { context, salePriceCents, rule, quote } = parsed.data;
  const fallback = rule && appliesTo(rule, context) ? rule : undefined;
  if (quote && quote.salePriceCents === salePriceCents && sameContext(quote.context, context)) {
    const commissionBps = quote.commissionBps ?? null;
    const fixedFeeCents = quote.fixedFeeCents ?? null;
    const fees: FeeAmounts = {
      commissionBps,
      commissionCents: fixedFeeCents === null || commissionBps !== null
        ? null
        : quote.marketplaceFeeCents - fixedFeeCents,
      fixedFeeCents,
      marketplaceFeeCents: quote.marketplaceFeeCents,
      marketplaceFeeSource: { kind: "api" },
    };
    if (quote.shippingEstimateCents !== undefined) {
      return breakdown(parsed.data, salePriceCents, fees, quote.shippingEstimateCents, { kind: "api" });
    }
    if (!fallback) return failure("FRETE_NAO_CONFIGURADO");
    return breakdown(parsed.data, salePriceCents, fees, fallback.shippingEstimateCents, ruleSource(fallback));
  }

  if (!fallback) return failure("REGRA_DE_TAXA_NAO_ENCONTRADA");
  return breakdown(
    parsed.data, salePriceCents, estimatedFees(salePriceCents, fallback),
    fallback.shippingEstimateCents, ruleSource(fallback),
  );
}

export function suggestPrice(input: ReversePricingInput & Pick<PricingInput, "quote">): PricingResult {
  const parsed = reversePricingInputSchema.safeParse(input);
  if (!parsed.success) return failure("DADOS_INVALIDOS");

  const { rule, context, taxRateBps, costPriceCents, minimumMarginBps } = parsed.data;
  if (!rule || !appliesTo(rule, context)) return failure("REGRA_DE_TAXA_NAO_ENCONTRADA");

  const priceBpsRemaining = basisPointsPerUnit - rule.commissionBps - taxRateBps - minimumMarginBps;
  const fixedCosts = costPriceCents + rule.fixedFeeCents + rule.shippingEstimateCents;
  if (priceBpsRemaining <= 0) {
    // Rate rounding repeats every basis-point unit; with a nonpositive remainder,
    // later windows cannot improve on the first one.
    const lastPrice = Math.min(maxAmountCents, basisPointsPerUnit);
    for (let price = 1; price <= lastPrice; price++) {
      const marketplaceFeeCents = applyRate(price, rule.commissionBps) + rule.fixedFeeCents;
      const { netProfitCents } = settlement(parsed.data, price, marketplaceFeeCents, rule.shippingEstimateCents);
      if (!belowMinimumMargin(price, netProfitCents, minimumMarginBps)) {
        return breakdown(
          parsed.data, price, estimatedFees(price, rule),
          rule.shippingEstimateCents, ruleSource(rule),
        );
      }
    }
    return failure("PRECO_SUGERIDO_INVIAVEL");
  }

  // Two rounded rates can shift profit by up to one cent in either direction.
  // Check the entire interval because the exact margin can decrease at a fee rounding step.
  const firstPrice = Math.max(1, Math.ceil((fixedCosts - 1) * basisPointsPerUnit / priceBpsRemaining));
  const lastPrice = Math.min(maxAmountCents, Math.ceil((fixedCosts + 1) * basisPointsPerUnit / priceBpsRemaining));
  for (let price = firstPrice; price <= lastPrice; price++) {
    const marketplaceFeeCents = applyRate(price, rule.commissionBps) + rule.fixedFeeCents;
    const { netProfitCents } = settlement(parsed.data, price, marketplaceFeeCents, rule.shippingEstimateCents);
    if (!belowMinimumMargin(price, netProfitCents, minimumMarginBps)) {
      return breakdown(
        parsed.data, price, estimatedFees(price, rule),
        rule.shippingEstimateCents, ruleSource(rule),
      );
    }
  }
  return failure("PRECO_SUGERIDO_INVIAVEL");
}
