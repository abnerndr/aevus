import { z } from "zod";

const rateBps = z.number("Informe um percentual válido.")
  .int("Use até duas casas decimais.")
  .min(0, "Informe um percentual de 0 a 100.")
  .max(10_000, "Informe um percentual de 0 a 100.");

export const generalPreferencesSchema = z.strictObject({
  minimumMarginBps: rateBps,
  defaultTaxRateBps: rateBps,
});

const percentageField = z.string()
  .trim()
  .regex(/^\d{1,3}(?:[,.]\d{1,2})?$/, "Informe um percentual com até duas casas decimais.")
  .transform((value) => {
    const [whole, fraction = ""] = value.split(/[,.]/);
    return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  })
  .pipe(rateBps);

export const generalPreferencesFormSchema = z.object({
  minimumMargin: percentageField,
  defaultTaxRate: percentageField,
})
  .transform(({ minimumMargin, defaultTaxRate }) => ({
    minimumMarginBps: minimumMargin,
    defaultTaxRateBps: defaultTaxRate,
  }))
  .pipe(generalPreferencesSchema);

export type GeneralPreferences = z.infer<typeof generalPreferencesSchema>;
export type GeneralPreferencesFormInput = z.input<typeof generalPreferencesFormSchema>;

export const defaultGeneralPreferences: GeneralPreferences = {
  minimumMarginBps: 0,
  defaultTaxRateBps: 0,
};
