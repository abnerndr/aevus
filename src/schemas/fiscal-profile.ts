import { z } from "zod";

import { isValidCnpj, normalizeCnpj } from "@/lib/cnpj";

export const taxRegimes = ["MEI", "SIMPLES_NACIONAL"] as const;
export type TaxRegime = (typeof taxRegimes)[number];

export const csosnOptions = ["101", "102", "103", "300", "400", "500", "900"] as const;

export function crtForRegime(regime: TaxRegime) {
  return regime === "MEI" ? 4 : 1;
}

export function defaultsForRegime(regime: TaxRegime) {
  if (regime === "MEI") {
    return { defaultCfop: "5102", defaultCsosn: "102" as const, crt: 4 as const };
  }
  return { defaultCfop: "5102", defaultCsosn: "101" as const, crt: 1 as const };
}

const cnpjSchema = z.string()
  .trim()
  .transform(normalizeCnpj)
  .refine((value) => value.length === 14, "Informe um CNPJ com 14 caracteres.")
  .refine((value) => /^[0-9A-Z]{12}\d{2}$/.test(value), "Informe um CNPJ válido com letras ou números.")
  .refine(isValidCnpj, "Informe um CNPJ com dígitos verificadores válidos.");

const ufSchema = z.string()
  .trim()
  .transform((value) => value.toUpperCase())
  .refine((value) => /^[A-Z]{2}$/.test(value), "Informe a UF com 2 letras.");

const postalCodeSchema = z.string()
  .trim()
  .transform((value) => value.replace(/\D/g, ""))
  .refine((value) => /^\d{8}$/.test(value), "Informe um CEP com 8 dígitos.");

const municipalityCodeSchema = z.string()
  .trim()
  .refine((value) => /^\d{7}$/.test(value), "Informe o código IBGE do município com 7 dígitos.");

const cfopSchema = z.string()
  .trim()
  .refine((value) => /^\d{4}$/.test(value), "Informe um CFOP com 4 dígitos.");

const csosnSchema = z.enum(csosnOptions, {
  error: "Selecione um CSOSN configurável pelo vendedor ou contador.",
});

export const fiscalAddressSchema = z.strictObject({
  street: z.string().trim().min(1, "Informe o logradouro.").max(200),
  number: z.string().trim().min(1, "Informe o número.").max(20),
  neighborhood: z.string().trim().min(1, "Informe o bairro.").max(100),
  city: z.string().trim().min(1, "Informe a cidade.").max(100),
  state: ufSchema,
  postalCode: postalCodeSchema,
  municipalityCode: municipalityCodeSchema,
  complement: z.string().trim().max(100).optional(),
});

const ieSchema = z.union([
  z.null(),
  z.string().trim().max(30).transform((value) => value || null),
]);

const fiscalProfileFieldsSchema = z.strictObject({
  taxRegime: z.enum(taxRegimes),
  cnpj: cnpjSchema,
  razaoSocial: z.string().trim().min(1, "Informe a razão social.").max(200),
  ie: ieSchema,
  defaultCfop: cfopSchema,
  defaultCsosn: csosnSchema,
  address: fiscalAddressSchema,
});

export const fiscalProfileSchema = fiscalProfileFieldsSchema.transform((input) => ({
  ...input,
  crt: crtForRegime(input.taxRegime),
}));

export const fiscalProfileFormSchema = z.object({
  taxRegime: z.enum(taxRegimes),
  cnpj: z.string().trim()
    .min(1, "Informe o CNPJ.")
    .refine((value) => normalizeCnpj(value).length === 14, "Informe um CNPJ com 14 caracteres.")
    .refine((value) => /^[0-9A-Z]{12}\d{2}$/.test(normalizeCnpj(value)), "Informe um CNPJ válido com letras ou números.")
    .refine(isValidCnpj, "Informe um CNPJ com dígitos verificadores válidos."),
  razaoSocial: z.string().trim().min(1, "Informe a razão social.").max(200),
  ie: z.string().trim().max(30).optional().default(""),
  defaultCfop: z.string().trim().min(1, "Informe o CFOP padrão."),
  defaultCsosn: z.string().trim().min(1, "Informe o CSOSN padrão."),
  street: z.string().trim().min(1, "Informe o logradouro.").max(200),
  number: z.string().trim().min(1, "Informe o número.").max(20),
  neighborhood: z.string().trim().min(1, "Informe o bairro.").max(100),
  city: z.string().trim().min(1, "Informe a cidade.").max(100),
  state: z.string().trim().min(1, "Informe a UF."),
  postalCode: z.string().trim().min(1, "Informe o CEP."),
  municipalityCode: z.string().trim()
    .min(1, "Informe o código IBGE.")
    .refine((value) => /^\d{7}$/.test(value.trim()), "Informe o código IBGE do município com 7 dígitos."),
  complement: z.string().trim().max(100).optional().default(""),
  certificatePassword: z.string().optional().default(""),
}).transform((input) => {
  const complement = input.complement.trim();
  return {
    taxRegime: input.taxRegime,
    cnpj: input.cnpj,
    razaoSocial: input.razaoSocial,
    ie: input.ie || null,
    defaultCfop: input.defaultCfop,
    defaultCsosn: input.defaultCsosn,
    address: {
      street: input.street,
      number: input.number,
      neighborhood: input.neighborhood,
      city: input.city,
      state: input.state,
      postalCode: input.postalCode,
      municipalityCode: input.municipalityCode,
      ...(complement ? { complement } : {}),
    },
  };
}).pipe(fiscalProfileSchema);

export const certificateUploadSchema = z.strictObject({
  pfxBase64: z.string().min(1, "Envie o arquivo do certificado A1."),
  password: z.string().min(1, "Informe a senha do certificado A1."),
});

export const fiscalProfileSaveSchema = fiscalProfileFieldsSchema
  .extend({ certificate: certificateUploadSchema.optional() })
  .transform(({ certificate, ...input }) => ({
    profile: {
      ...input,
      crt: crtForRegime(input.taxRegime),
    },
    certificate,
  }));

export type FiscalProfileInput = z.infer<typeof fiscalProfileSchema>;
export type FiscalProfileFormInput = z.input<typeof fiscalProfileFormSchema>;
export type CertificateUploadInput = z.infer<typeof certificateUploadSchema>;

export type FiscalCertificatePublic = {
  present: boolean;
  validFrom: string | null;
  validTo: string | null;
  subjectCnpj: string | null;
  matchesProfileCnpj: boolean | null;
  structuralValidation: "ok" | "absent" | "inspection_failed";
  trustChainValidated: false;
  trustChainNote: string;
};

export type FiscalProfilePublic = FiscalProfileInput & {
  certificate: FiscalCertificatePublic;
};

export const trustChainNote =
  "A validação local confirma a estrutura do PKCS#12 (senha, chave privada e certificado). A cadeia de confiança da autoridade certificadora é verificada pelo provedor fiscal na emissão.";

export const emptyFiscalCertificate: FiscalCertificatePublic = {
  present: false,
  validFrom: null,
  validTo: null,
  subjectCnpj: null,
  matchesProfileCnpj: null,
  structuralValidation: "absent",
  trustChainValidated: false,
  trustChainNote,
};
