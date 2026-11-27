export type MercadoLivreConfig = {
  appId: string;
  clientSecret: string;
  redirectUri: string;
  apiBaseUrl: string;
  authBaseUrl: string;
  siteId: string;
  /** When true, production invoice XML may be uploaded. Homolog Focus XML is never accepted as production. */
  allowInvoiceUpload: boolean;
};

export function getMercadoLivreConfig(
  env: NodeJS.ProcessEnv = process.env,
): MercadoLivreConfig | { error: string } {
  const appId = env.ML_APP_ID?.trim();
  const clientSecret = env.ML_CLIENT_SECRET?.trim();
  const appUrl = env.APP_URL?.trim();

  if (!appId || !clientSecret) {
    return {
      error:
        "Configure ML_APP_ID e ML_CLIENT_SECRET no servidor para conectar o Mercado Livre.",
    };
  }

  if (!appUrl) {
    return {
      error: "Configure APP_URL para gerar a URL de callback do Mercado Livre.",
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
    return { error: "APP_URL inválida para o callback do Mercado Livre." };
  }

  const allowInvoiceUpload = (env.ML_ALLOW_INVOICE_UPLOAD ?? "").trim() === "true";

  return {
    appId,
    clientSecret,
    redirectUri: `${origin}/api/integracoes/mercado_livre/callback`,
    apiBaseUrl: (env.ML_API_BASE_URL?.trim() || "https://api.mercadolibre.com").replace(/\/$/, ""),
    authBaseUrl: (env.ML_AUTH_BASE_URL?.trim() || "https://auth.mercadolivre.com.br").replace(/\/$/, ""),
    siteId: (env.ML_SITE_ID?.trim() || "MLB").toUpperCase(),
    allowInvoiceUpload,
  };
}

export function isMercadoLivreConfigured(env: NodeJS.ProcessEnv = process.env) {
  return !("error" in getMercadoLivreConfig(env));
}
