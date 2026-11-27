export type FocusEnvironment = "homologacao" | "producao";

export type FocusNfeConfig = {
  /** Administrative master token for /empresas only. Never use for NFe emission. */
  masterToken: string | null;
  environment: FocusEnvironment;
  webhookSecret: string | null;
  emissionBaseUrl: string;
  /** Empresas API lives on production host even when emitting in homologacao. */
  companiesBaseUrl: string;
};

export function resolveFocusEnvironment(raw: string | undefined): FocusEnvironment {
  const value = (raw ?? "homologacao").trim().toLowerCase();
  return value === "producao" ? "producao" : "homologacao";
}

export function loadFocusNfeConfig(
  env: Record<string, string | undefined> = process.env,
): FocusNfeConfig {
  const environment = resolveFocusEnvironment(env.FOCUS_NFE_ENVIRONMENT);
  // Prefer explicit master token; FOCUS_NFE_TOKEN kept as legacy alias for master only.
  const masterToken =
    (env.FOCUS_NFE_MASTER_TOKEN ?? env.FOCUS_NFE_TOKEN ?? "").trim() || null;
  const webhookSecret = (env.FOCUS_NFE_WEBHOOK_SECRET ?? "").trim() || null;
  return {
    masterToken,
    environment,
    webhookSecret,
    emissionBaseUrl:
      environment === "producao"
        ? "https://api.focusnfe.com.br/v2"
        : "https://homologacao.focusnfe.com.br/v2",
    companiesBaseUrl: "https://api.focusnfe.com.br/v2",
  };
}

export function focusBasicAuthHeader(token: string): string {
  return `Basic ${Buffer.from(`${token}:`, "utf8").toString("base64")}`;
}

export function isFocusDownloadOrigin(url: string, config: FocusNfeConfig): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  const allowed = new Set([
    "homologacao.focusnfe.com.br",
    "api.focusnfe.com.br",
    new URL(config.emissionBaseUrl).host,
  ]);
  return allowed.has(parsed.host);
}
