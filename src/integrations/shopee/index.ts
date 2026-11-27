import { createShopeeAdapter } from "./adapter";

/** Concrete Shopee OAuth/API adapter (T09). */
export const shopeeAdapter = createShopeeAdapter();

export { createShopeeAdapter } from "./adapter";
export {
  getShopeeConfig,
  isShopeeConfigured,
  buildShopeeAuthorizationUrl,
} from "./config";
export { createShopeeClient } from "./client";
export { defaultShopeeTransport } from "./http";
export type { ShopeeHttpTransport, ShopeeHttpRequest, ShopeeHttpResponse } from "./http";
export {
  buildPublicSignBase,
  buildShopSignBase,
  signPublicRequest,
  signShopRequest,
  signShopeeBase,
} from "./sign";
export { normalizeShopeeOrder } from "./normalize-order";
export {
  extractNfeAccessKeyFromXml,
  isAuthorizedNfeProcXml,
  normalizeNfeAccessKey,
} from "./invoice-xml";
export {
  missingRequiredAttributes,
  normalizeCategoryAttributes,
  buildAttributeList,
} from "./category-attributes";
export type { SellerAttributeField } from "./category-attributes";
export {
  normalizeCategoryList,
  filterPublishableCategories,
} from "./categories";
export type { ShopeeCategoryOption } from "./categories";
export { pickEnabledLogistics, parseLogisticInfoMeta } from "./logistics";
export type { ShopeeLogisticInfo } from "./logistics";
export { fetchSafeMediaBytes } from "./media-fetch";
