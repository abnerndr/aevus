export type ShopeeConfig = {
  partnerId: string;
  partnerKey: string;
  redirectUri: string;
  apiBaseUrl: string;
  authBaseUrl: string;
  /** When true, authorized production NF-e XML may be uploaded. Homolog Focus XML is never accepted. */
  allowInvoiceUpload: boolean;
};

export function getShopeeConfig(
  env: NodeJS.ProcessEnv = process.env,
): ShopeeConfig | { error: string } {
  const partnerId = env.SHOPEE_PARTNER_ID?.trim();
  const partnerKey = env.SHOPEE_PARTNER_KEY?.trim();
  const appUrl = env.APP_URL?.trim();

  if (!partnerId || !partnerKey) {
    return {
      error:
        "Configure SHOPEE_PARTNER_ID e SHOPEE_PARTNER_KEY no servidor para conectar a Shopee.",
    };
  }

  if (!appUrl) {
    return {
      error: "Configure APP_URL para gerar a URL de callback da Shopee.",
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
    return { error: "APP_URL inválida para o callback da Shopee." };
  }

  const sandbox = (env.SHOPEE_SANDBOX ?? "").trim() === "true";
  const allowInvoiceUpload = (env.SHOPEE_ALLOW_INVOICE_UPLOAD ?? "").trim() === "true";

  const defaultApi = sandbox
    ? "https://openplatform.sandbox.test-stable.shopee.sg"
    : "https://partner.shopeemobile.com";
  const defaultAuth = sandbox
    ? "https://open.sandbox.test-stable.shopee.com.br/auth"
    : "https://open.shopee.com.br/auth";

  return {
    partnerId,
    partnerKey,
    redirectUri: `${origin}/api/integracoes/shopee/callback`,
    apiBaseUrl: (env.SHOPEE_API_BASE_URL?.trim() || defaultApi).replace(/\/$/, ""),
    authBaseUrl: (env.SHOPEE_AUTH_BASE_URL?.trim() || defaultAuth).replace(/\/$/, ""),
    allowInvoiceUpload,
  };
}

export function isShopeeConfigured(env: NodeJS.ProcessEnv = process.env) {
  return !("error" in getShopeeConfig(env));
}

export function buildShopeeAuthorizationUrl(input: {
  config: ShopeeConfig;
  state: string;
}): string {
  const url = new URL(input.config.authBaseUrl);
  url.searchParams.set("partner_id", input.config.partnerId);
  url.searchParams.set("auth_type", "seller");
  url.searchParams.set("redirect_uri", input.config.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("state", input.state);
  return url.toString();
}
