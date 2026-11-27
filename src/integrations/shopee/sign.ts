import { createHmac } from "node:crypto";

/**
 * Shopee Open Platform v2 signatures (developer-guide/16).
 * Public APIs (auth token/refresh): partner_id + path + timestamp
 * Shop APIs: partner_id + path + timestamp + access_token + shop_id
 * HMAC-SHA256 keyed with partner_key → lowercase hex.
 */

export function buildPublicSignBase(
  partnerId: string | number,
  path: string,
  timestamp: number,
): string {
  return `${partnerId}${path}${timestamp}`;
}

export function buildShopSignBase(
  partnerId: string | number,
  path: string,
  timestamp: number,
  accessToken: string,
  shopId: string | number,
): string {
  return `${partnerId}${path}${timestamp}${accessToken}${shopId}`;
}

export function signShopeeBase(base: string, partnerKey: string): string {
  return createHmac("sha256", partnerKey).update(base).digest("hex");
}

export function signPublicRequest(input: {
  partnerId: string | number;
  partnerKey: string;
  path: string;
  timestamp: number;
}): string {
  return signShopeeBase(
    buildPublicSignBase(input.partnerId, input.path, input.timestamp),
    input.partnerKey,
  );
}

export function signShopRequest(input: {
  partnerId: string | number;
  partnerKey: string;
  path: string;
  timestamp: number;
  accessToken: string;
  shopId: string | number;
}): string {
  return signShopeeBase(
    buildShopSignBase(
      input.partnerId,
      input.path,
      input.timestamp,
      input.accessToken,
      input.shopId,
    ),
    input.partnerKey,
  );
}
