import { createHmac } from "node:crypto";

/**
 * TikTok Shop request signing (Partner Center / common-parameters).
 * Exclude `sign` and `access_token` from query keys, sort remaining keys,
 * concatenate: app_secret + path + key1 + value1 + … + raw body (except multipart)
 * + app_secret, then HMAC-SHA256 keyed with app_secret → lowercase hex.
 */

export type SignQuery = Record<string, string | number | boolean | undefined | null>;

export function buildTikTokSignBase(input: {
  appSecret: string;
  path: string;
  query: SignQuery;
  body?: string | null;
}): string {
  const keys = Object.keys(input.query)
    .filter((key) => {
      if (key === "sign" || key === "access_token") return false;
      const value = input.query[key];
      return value !== undefined && value !== null;
    })
    .sort();

  let base = `${input.appSecret}${input.path}`;
  for (const key of keys) {
    base += `${key}${String(input.query[key])}`;
  }
  if (input.body) {
    base += input.body;
  }
  base += input.appSecret;
  return base;
}

export function signTikTokRequest(input: {
  appSecret: string;
  path: string;
  query: SignQuery;
  body?: string | null;
}): string {
  const base = buildTikTokSignBase(input);
  return createHmac("sha256", input.appSecret).update(base).digest("hex");
}
