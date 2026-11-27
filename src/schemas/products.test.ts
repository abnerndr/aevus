import { describe, expect, it } from "vitest";

import { productFormSchema, productInputSchema } from "./products";

const validForm = {
  sku: " SKU-001 ",
  title: " Camiseta básica ",
  description: " Algodão ",
  costPrice: "12,34",
  basePrice: "49,90",
  stock: "7",
  ncm: "61091000",
  origin: "0",
  weightG: "250",
  lengthCm: "30",
  widthCm: "20,5",
  heightCm: "2",
  images: "https://example.test/frente.jpg\nhttps://example.test/costas.jpg",
};

const expected = {
  sku: "SKU-001",
  title: "Camiseta básica",
  description: "Algodão",
  costPriceCents: 1234,
  basePriceCents: 4990,
  stock: 7,
  ncm: "61091000",
  origin: "0",
  weightG: 250,
  dimensions: { lengthCm: 30, widthCm: 20.5, heightCm: 2 },
  images: [
    "https://example.test/frente.jpg",
    "https://example.test/costas.jpg",
  ],
};

describe("productInputSchema compartilhado", () => {
  it("converte os valores do formulário para o contrato persistido", () => {
    expect(productFormSchema.parse(validForm)).toEqual(expected);
    expect(productInputSchema.parse(validForm)).toEqual(expected);
  });

  it("aceita a representação canônica da API e normaliza opcionais vazios", () => {
    const parsed = productInputSchema.parse({
      sku: "SKU-001",
      title: "Camiseta básica",
      description: "",
      costPrice: 1234,
      basePrice: 4990,
      stock: 0,
      ncm: "",
      origin: "",
      weightG: null,
      lengthCm: null,
      widthCm: null,
      heightCm: null,
      images: [],
    });

    expect(parsed).toMatchObject({
      description: null,
      costPriceCents: 1234,
      basePriceCents: 4990,
      stock: 0,
      ncm: null,
      origin: null,
      weightG: null,
      dimensions: null,
      images: [],
    });
  });

  it.each([
    [{ ...validForm, sku: " " }, "Informe o SKU do produto."],
    [{ ...validForm, ncm: "1234" }, "O NCM deve conter exatamente 8 dígitos."],
    [{ ...validForm, stock: "-1" }, "O estoque não pode ser negativo."],
    [{ ...validForm, costPrice: "12,345" }, "Informe o preço de custo com até duas casas decimais."],
    [{ ...validForm, widthCm: "" }, "Preencha comprimento, largura e altura juntos."],
    [{ ...validForm, images: "não é uma URL" }, "Informe apenas URLs válidas, uma por linha."],
  ])("rejeita entrada inválida com mensagem precisa em português", (input, message) => {
    const parsed = productFormSchema.safeParse(input);

    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((issue) => issue.message)).toContain(message);
  });

  it("não aceita ownerId enviado pelo cliente", () => {
    expect(productFormSchema.safeParse({ ...validForm, ownerId: crypto.randomUUID() }).success).toBe(false);
    expect(productInputSchema.safeParse({ ...validForm, ownerId: crypto.randomUUID() }).success).toBe(false);
  });
});
