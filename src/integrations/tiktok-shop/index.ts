import { createTikTokShopAdapter } from "./adapter";

/** Concrete TikTok Shop OAuth/API adapter (T10). */
export const tiktokShopAdapter = createTikTokShopAdapter();

export { createTikTokShopAdapter } from "./adapter";
export {
  getTikTokShopConfig,
  isTikTokShopConfigured,
  buildTikTokShopAuthorizationUrl,
} from "./config";
export { createTikTokShopClient } from "./client";
export { defaultTikTokTransport } from "./http";
export type { TikTokHttpTransport, TikTokHttpRequest, TikTokHttpResponse } from "./http";
export { buildTikTokSignBase, signTikTokRequest } from "./sign";
export { normalizeTikTokOrder } from "./normalize-order";
export {
  extractNfeAccessKeyFromXml,
  isAuthorizedNfeProcXml,
  normalizeNfeAccessKey,
} from "./invoice-xml";
export {
  missingRequiredAttributes,
  normalizeCategoryAttributes,
  buildProductAttributes,
} from "./category-attributes";
export type { SellerAttributeField } from "./category-attributes";
export {
  normalizeCategoryList,
  filterPublishableCategories,
} from "./categories";
export type { TikTokCategoryOption } from "./categories";
export { fetchSafeMediaBytes } from "./media-fetch";
