export type TikTokShopConfig = {
  appKey: string;
  appSecret: string;
  serviceId: string;
  redirectUri: string;
  apiBaseUrl: string;
  authBaseUrl: string;
  authorizeBaseUrl: string;
  /** Brazil category tree version (v1). */
  categoryVersion: "v1";
  /** When true, authorized production NF-e XML may be uploaded. Homolog Focus XML is never accepted. */
  allowInvoiceUpload: boolean;
};

export function getTikTokShopConfig(
  env: NodeJS.ProcessEnv = process.env,
): TikTokShopConfig | { error: string } {
  const appKey = env.TIKTOK_SHOP_APP_KEY?.trim();
  const appSecret = env.TIKTOK_SHOP_APP_SECRET?.trim();
  const serviceId = env.TIKTOK_SHOP_SERVICE_ID?.trim();
  const appUrl = env.APP_URL?.trim();

  if (!appKey || !appSecret || !serviceId) {
    return {
      error:
        "Configure TIKTOK_SHOP_APP_KEY, TIKTOK_SHOP_APP_SECRET e TIKTOK_SHOP_SERVICE_ID no servidor para conectar o TikTok Shop.",
    };
  }

  if (!appUrl) {
    return {
      error: "Configure APP_URL para gerar a URL de callback do TikTok Shop.",
    };
  }

  let origin: string;
  try {
    const parsed = new URL(appUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { error: "APP_URL precisa ter origem HTTP ou HTTPS." };
    }
    origin = parsed.origin;
  } catch {
    return { error: "APP_URL inválida para o callback do TikTok Shop." };
  }

  const allowInvoiceUpload =
    (env.TIKTOK_SHOP_ALLOW_INVOICE_UPLOAD ?? "").trim() === "true";

  return {
    appKey,
    appSecret,
    serviceId,
    redirectUri: `${origin}/api/integracoes/tiktok_shop/callback`,
    apiBaseUrl: (
      env.TIKTOK_SHOP_API_BASE_URL?.trim()
      || "https://open-api.tiktokglobalshop.com"
    ).replace(/\/$/, ""),
    authBaseUrl: (
      env.TIKTOK_SHOP_AUTH_BASE_URL?.trim() || "https://auth.tiktok-shops.com"
    ).replace(/\/$/, ""),
    authorizeBaseUrl: (
      env.TIKTOK_SHOP_AUTHORIZE_BASE_URL?.trim()
      || "https://services.tiktokshop.com/open/authorize"
    ).replace(/\/$/, ""),
    categoryVersion: "v1",
    allowInvoiceUpload,
  };
}

export function isTikTokShopConfigured(env: NodeJS.ProcessEnv = process.env) {
  return !("error" in getTikTokShopConfig(env));
}

/**
 * Seller authorization URL (NOT creator flow).
 * Uses service_id — never app_key/user_type mixes from creator OAuth.
 */
export function buildTikTokShopAuthorizationUrl(input: {
  config: TikTokShopConfig;
  state: string;
}): string {
  const url = new URL(input.config.authorizeBaseUrl);
  url.searchParams.set("service_id", input.config.serviceId);
  url.searchParams.set("state", input.state);
  return url.toString();
}
