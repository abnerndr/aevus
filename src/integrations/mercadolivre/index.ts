import { createMercadoLivreAdapter } from "./adapter";

/** Concrete Mercado Livre OAuth/API adapter (T08). */
export const mercadoLivreAdapter = createMercadoLivreAdapter();

export { createMercadoLivreAdapter } from "./adapter";
export { getMercadoLivreConfig, isMercadoLivreConfigured } from "./config";
export { createMercadoLivreClient } from "./client";
export { defaultMlTransport } from "./http";
export type { MlHttpTransport, MlHttpRequest, MlHttpResponse } from "./http";
export {
  normalizeMercadoLivreOrder,
  parseOrdersNotificationResource,
  ORDERS_RESOURCE_PATTERN,
} from "./normalize-order";
export {
  extractNfeAccessKeyFromXml,
  isAuthorizedNfeProcXml,
  normalizeNfeAccessKey,
} from "./invoice-xml";
export {
  missingRequiredAttributes,
  normalizeCategoryAttributes,
} from "./category-attributes";
export type { SellerAttributeField } from "./category-attributes";
