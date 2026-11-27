/**
 * Reuse alpha-safe NF-e helpers (shared rules with ML/Shopee).
 * Homologation Focus/SEFAZ (tpAmb=2) must never be treated as production invoice.
 */
export {
  extractNfeAccessKeyFromXml,
  isAuthorizedNfeProcXml,
  normalizeNfeAccessKey,
} from "../shopee/invoice-xml";
