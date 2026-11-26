import { z } from "zod";

import {
  amountCentsSchema,
  feeRuleKeySchema,
  feeRuleSchema,
  listingTypeSchema,
  rateBpsSchema,
} from "@/schemas/fee-rules";

type TaxRegime = (typeof import("@/db/schema").taxRegime.enumValues)[number];

const taxRegimeSchema = z.enum({
  MEI: "MEI",
  SIMPLES_NACIONAL: "SIMPLES_NACIONAL",
} satisfies { [Regime in TaxRegime]: Regime }, "Selecione um regime tributário válido.");

const dimensionSchema = z.number("Informe uma dimensão válida em centímetros.")
  .positive("As dimensões precisam ser maiores que zero.");

export const pricingContextSchema = feeRuleKeySchema.extend({
  storeId: z.uuid("Informe uma loja válida.").optional(),
  logisticType: listingTypeSchema.optional(),
  shippingMode: listingTypeSchema.optional(),
  weightG: amountCentsSchema.optional(),
  dimensions: z.object({
    lengthCm: dimensionSchema,
    widthCm: dimensionSchema,
    heightCm: dimensionSchema,
  }).optional(),
});

export const marketplaceFeeQuoteSchema = z.object({
  context: pricingContextSchema,
  salePriceCents: amountCentsSchema,
  marketplaceFeeCents: amountCentsSchema,
  commissionBps: rateBpsSchema.optional(),
  fixedFeeCents: amountCentsSchema.optional(),
  shippingEstimateCents: amountCentsSchema.optional(),
}).refine(
  (quote) => quote.fixedFeeCents === undefined || quote.fixedFeeCents <= quote.marketplaceFeeCents,
  { path: ["fixedFeeCents"], message: "A taxa fixa precisa estar incluída na taxa total da cotação." },
);

export const reversePricingInputSchema = z.object({
  context: pricingContextSchema,
  costPriceCents: amountCentsSchema,
  taxRegime: taxRegimeSchema,
  taxRateBps: rateBpsSchema,
  minimumMarginBps: rateBpsSchema,
  rule: feeRuleSchema.optional(),
});

export const pricingInputSchema = reversePricingInputSchema.extend({
  salePriceCents: amountCentsSchema,
  quote: marketplaceFeeQuoteSchema.optional(),
});

export type PricingContext = z.infer<typeof pricingContextSchema>;
export type MarketplaceFeeQuote = z.infer<typeof marketplaceFeeQuoteSchema>;
export type ReversePricingInput = z.infer<typeof reversePricingInputSchema>;
export type PricingInput = z.infer<typeof pricingInputSchema>;
