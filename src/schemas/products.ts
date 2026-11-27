import { z } from "zod";

import { amountCentsSchema } from "@/schemas/fee-rules";

const maxTextLength = 10_000;

function optionalText(max: number, message: string) {
  return z.string().trim().max(max, message).transform((value) => value || null);
}

function moneyFromReais(label: string) {
  const message = `Informe o ${label} com até duas casas decimais.`;
  return z.string().trim().regex(/^\d+(?:[.,]\d{1,2})?$/, message).transform((value) => {
    const [whole, decimals = ""] = value.replace(",", ".").split(".");
    return Number(whole) * 100 + Number(decimals.padEnd(2, "0"));
  }).pipe(amountCentsSchema);
}

const stockFromString = z.string().trim()
  .regex(/^-?\d+$/, "Informe um número inteiro.")
  .transform(Number)
  .pipe(z.number().int().min(0, "O estoque não pode ser negativo.").max(2_147_483_647));

const optionalPositiveFromString = z.union([
  z.literal("").transform(() => null),
  z.string().trim().regex(/^\d+(?:[.,]\d+)?$/, "Informe um número válido.")
    .transform((value) => Number(value.replace(",", ".")))
    .pipe(z.number().positive("Informe um valor maior que zero.")),
]);

const weightFromString = z.union([
  z.literal("").transform(() => null),
  z.string().trim().regex(/^\d+$/, "Informe um número inteiro.")
    .transform(Number)
    .pipe(z.number().int().positive("O peso precisa ser maior que zero.")),
]);

const imageUrlSchema = z.url("Informe apenas URLs válidas, uma por linha.");
const imagesFromText = z.string().transform((value, context) => {
  const urls = value.split(/\r?\n/).map((url) => url.trim()).filter(Boolean);
  if (urls.length > 20) {
    context.addIssue({ code: "custom", message: "Informe no máximo 20 imagens." });
    return z.NEVER;
  }
  const parsed = z.array(imageUrlSchema).safeParse(urls);
  if (!parsed.success) {
    context.addIssue({
      code: "custom",
      message: "Informe apenas URLs válidas, uma por linha.",
    });
    return z.NEVER;
  }
  return parsed.data;
});

function dimensionsRefine(
  input: { lengthCm: number | null; widthCm: number | null; heightCm: number | null },
  context: z.RefinementCtx,
) {
  const dimensions = [input.lengthCm, input.widthCm, input.heightCm];
  if (dimensions.some((value) => value !== null) && dimensions.some((value) => value === null)) {
    context.addIssue({
      code: "custom",
      path: ["lengthCm"],
      message: "Preencha comprimento, largura e altura juntos.",
    });
  }
}

function toProductInput(input: {
  sku: string;
  title: string;
  description: string | null;
  costPrice: number;
  basePrice: number;
  stock: number;
  ncm: string | null;
  origin: string | null;
  weightG: number | null;
  lengthCm: number | null;
  widthCm: number | null;
  heightCm: number | null;
  images: string[];
}) {
  return {
    sku: input.sku,
    title: input.title,
    description: input.description,
    costPriceCents: input.costPrice,
    basePriceCents: input.basePrice,
    stock: input.stock,
    ncm: input.ncm,
    origin: input.origin,
    weightG: input.weightG,
    dimensions: input.lengthCm === null || input.widthCm === null || input.heightCm === null
      ? null
      : { lengthCm: input.lengthCm, widthCm: input.widthCm, heightCm: input.heightCm },
    images: input.images,
  };
}

export const productFormSchema = z.strictObject({
  sku: z.string().trim()
    .min(1, "Informe o SKU do produto.")
    .max(64, "Use até 64 caracteres no SKU."),
  title: z.string().trim()
    .min(1, "Informe o nome do produto.")
    .max(200, "Use até 200 caracteres no nome."),
  description: optionalText(maxTextLength, "Use até 10.000 caracteres na descrição."),
  costPrice: moneyFromReais("preço de custo"),
  basePrice: moneyFromReais("preço de venda"),
  stock: stockFromString,
  ncm: z.string().trim()
    .refine((value) => value === "" || /^\d{8}$/.test(value), "O NCM deve conter exatamente 8 dígitos.")
    .transform((value) => value || null),
  origin: optionalText(64, "Use até 64 caracteres na origem."),
  weightG: weightFromString,
  lengthCm: optionalPositiveFromString,
  widthCm: optionalPositiveFromString,
  heightCm: optionalPositiveFromString,
  images: imagesFromText,
}).superRefine(dimensionsRefine).transform(toProductInput);

const productCanonicalSchema = z.strictObject({
  sku: z.string().trim()
    .min(1, "Informe o SKU do produto.")
    .max(64, "Use até 64 caracteres no SKU."),
  title: z.string().trim()
    .min(1, "Informe o nome do produto.")
    .max(200, "Use até 200 caracteres no nome."),
  description: optionalText(maxTextLength, "Use até 10.000 caracteres na descrição."),
  costPrice: amountCentsSchema,
  basePrice: amountCentsSchema,
  stock: z.number().int().min(0, "O estoque não pode ser negativo.").max(2_147_483_647),
  ncm: z.string().trim()
    .refine((value) => value === "" || /^\d{8}$/.test(value), "O NCM deve conter exatamente 8 dígitos.")
    .transform((value) => value || null),
  origin: optionalText(64, "Use até 64 caracteres na origem."),
  weightG: z.number().int().positive("O peso precisa ser maior que zero.").nullable(),
  lengthCm: z.number().positive("Informe um valor maior que zero.").nullable(),
  widthCm: z.number().positive("Informe um valor maior que zero.").nullable(),
  heightCm: z.number().positive("Informe um valor maior que zero.").nullable(),
  images: z.array(imageUrlSchema).max(20, "Informe no máximo 20 imagens."),
}).superRefine(dimensionsRefine).transform(toProductInput);

export const productPersistSchema = z.strictObject({
  sku: z.string().trim()
    .min(1, "Informe o SKU do produto.")
    .max(64, "Use até 64 caracteres no SKU."),
  title: z.string().trim()
    .min(1, "Informe o nome do produto.")
    .max(200, "Use até 200 caracteres no nome."),
  description: z.string().max(maxTextLength, "Use até 10.000 caracteres na descrição.").nullable(),
  costPriceCents: amountCentsSchema,
  basePriceCents: amountCentsSchema,
  stock: z.number().int().min(0, "O estoque não pode ser negativo.").max(2_147_483_647),
  ncm: z.string().regex(/^\d{8}$/, "O NCM deve conter exatamente 8 dígitos.").nullable(),
  origin: z.string().max(64, "Use até 64 caracteres na origem.").nullable(),
  weightG: z.number().int().positive("O peso precisa ser maior que zero.").nullable(),
  dimensions: z.object({
    lengthCm: z.number().positive("Informe um valor maior que zero."),
    widthCm: z.number().positive("Informe um valor maior que zero."),
    heightCm: z.number().positive("Informe um valor maior que zero."),
  }).nullable(),
  images: z.array(imageUrlSchema).max(20, "Informe no máximo 20 imagens."),
});

/** Aceita o payload do formulário (reais/strings) ou o contrato persistido (centavos). */
export const productInputSchema = z.union([
  productFormSchema,
  productCanonicalSchema,
  productPersistSchema,
]);

export type ProductFormInput = {
  sku: string;
  title: string;
  description: string;
  costPrice: string;
  basePrice: string;
  stock: string;
  ncm: string;
  origin: string;
  weightG: string;
  lengthCm: string;
  widthCm: string;
  heightCm: string;
  images: string;
};
export type ProductInput = z.infer<typeof productPersistSchema>;

export const productIdSchema = z.uuid("Informe um produto válido.");

export const productListQuerySchema = z.strictObject({
  q: z.string().trim().max(200, "Use até 200 caracteres na busca.").default(""),
  stock: z.enum(["all", "in_stock", "out_of_stock"], "Selecione um filtro de estoque válido.").default("all"),
});

export type Product = ProductInput & {
  id: string;
  createdAt: string;
  updatedAt: string;
};

export type ProductListQuery = z.infer<typeof productListQuerySchema>;

export type ConnectedStore = {
  id: string;
  channel: "mercado_livre" | "shopee" | "tiktok_shop";
  shopName: string;
};
