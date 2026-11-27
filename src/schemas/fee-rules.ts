import { z } from "zod";

type MarketplaceChannel = (typeof import("@/db/schema").marketplaceChannel.enumValues)[number];

export const marketplaceChannelSchema = z.enum({
  mercado_livre: "mercado_livre",
  shopee: "shopee",
  tiktok_shop: "tiktok_shop",
} satisfies { [Channel in MarketplaceChannel]: Channel }, "Selecione um canal válido.");

export const maxAmountCents = 2_147_483_647;
export const basisPointsPerUnit = 10_000;

export const amountCentsSchema = z.number("Informe um valor em centavos.")
  .int("Informe um número inteiro de centavos.")
  .min(0, "Informe um valor a partir de zero.")
  .max(maxAmountCents, "O valor em centavos ultrapassa o limite permitido.");

export const rateBpsSchema = z.number("Informe um percentual válido.")
  .int("Use até duas casas decimais no percentual.")
  .min(0, "Informe um percentual de 0 a 100.")
  .max(basisPointsPerUnit, "Informe um percentual de 0 a 100.");

export const listingTypeSchema = z.string("Informe o tipo de anúncio.")
  .trim()
  .min(1, "Informe o tipo de anúncio.")
  .max(128, "Use até 128 caracteres no tipo de anúncio.")
  .refine((value) => !value.includes("\0"), "Informe um tipo de anúncio válido.");

const categoryIdSchema = z.string("Informe uma categoria válida.")
  .trim()
  .min(1, "Informe uma categoria válida.")
  .max(128, "Use até 128 caracteres na categoria.")
  .refine((value) => !value.includes("\0"), "Informe uma categoria válida.")
  .nullable();

export const feeRuleKeySchema = z.object({
  channel: marketplaceChannelSchema,
  listingType: listingTypeSchema,
  categoryId: categoryIdSchema,
});

const feeRuleFields = {
  ...feeRuleKeySchema.shape,
  commissionBps: rateBpsSchema,
  fixedFeeCents: amountCentsSchema,
  shippingEstimateCents: amountCentsSchema,
};

export const feeRuleInputSchema = z.strictObject(feeRuleFields);

export const feeRuleIdSchema = z.uuid("Informe uma regra de taxa válida.");

export const feeRuleSchema = z.object({ ...feeRuleFields, id: feeRuleIdSchema }).and(z.discriminatedUnion("source", [
  z.object({ source: z.literal("custom"), exampleLabel: z.null() }),
  z.object({ source: z.literal("example"), exampleLabel: z.string() }),
]));

export type FeeRuleKey = z.infer<typeof feeRuleKeySchema>;
export type FeeRuleInput = z.infer<typeof feeRuleInputSchema>;
export type FeeRule = z.infer<typeof feeRuleSchema>;

const percentageInputSchema = z.string()
  .trim()
  .regex(/^\d{1,3}(?:[,.]\d{1,2})?$/, "Informe um percentual com até duas casas decimais.")
  .transform((value) => {
    const [whole, fraction = ""] = value.split(/[,.]/);
    return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  })
  .pipe(rateBpsSchema);

const moneyInputSchema = z.string()
  .trim()
  .regex(/^\d+(?:[.,]\d{1,2})?$/, "Informe um valor com até duas casas decimais.")
  .transform((value) => {
    const [whole, decimals = ""] = value.replace(",", ".").split(".");
    return Number(whole) * 100 + Number(decimals.padEnd(2, "0"));
  })
  .pipe(amountCentsSchema);

export const feeRuleFormSchema = z.object({
  channel: marketplaceChannelSchema,
  listingType: listingTypeSchema,
  categoryId: z.string().trim().max(128, "Use até 128 caracteres na categoria.")
    .refine((value) => !value.includes("\0"), "Informe uma categoria válida.")
    .transform((value) => value || null),
  commissionPercent: percentageInputSchema,
  fixedFee: moneyInputSchema,
  shippingEstimate: moneyInputSchema,
}).transform(({ channel, listingType, categoryId, commissionPercent, fixedFee, shippingEstimate }) => ({
  channel,
  listingType,
  categoryId,
  commissionBps: commissionPercent,
  fixedFeeCents: fixedFee,
  shippingEstimateCents: shippingEstimate,
})).pipe(feeRuleInputSchema);

export type FeeRuleFormInput = z.input<typeof feeRuleFormSchema>;
