import { z } from "zod";

export const publishProductFormSchema = z.strictObject({
  storeId: z.uuid("Informe uma loja válida."),
  listingType: z.string().trim().min(1, "Informe o tipo de anúncio.").max(64),
  categoryId: z.string().trim().min(1, "Informe a categoria do Mercado Livre.").max(64),
  salePrice: z.string().trim().regex(/^\d+(?:[.,]\d{1,2})?$/, "Informe o preço de venda."),
  attributes: z.record(z.string(), z.string()).optional(),
  warehouseStoreId: z.string().trim().max(64).optional(),
  networkNodeId: z.string().trim().max(64).optional(),
  logisticType: z.string().trim().max(64).optional(),
  externalItemId: z.string().trim().max(64).optional(),
});

export type PublishProductFormInput = z.infer<typeof publishProductFormSchema>;
