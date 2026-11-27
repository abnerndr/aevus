/**
 * Alpha-safe NF-e access key helpers.
 * Official SERPRO FAQ: CNPJ (14) and access key (44) may contain letters.
 * Never strip non-digits or require /^\d{44}$/.
 */

const ACCESS_KEY_PATTERN = /^[A-Za-z0-9]{44}$/;

export function normalizeNfeAccessKey(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const withoutPrefix = trimmed.replace(/^NFe/i, "");
  if (!ACCESS_KEY_PATTERN.test(withoutPrefix)) return null;
  return withoutPrefix;
}

export function extractNfeAccessKeyFromXml(xml: string): string | null {
  const idMatch = xml.match(/\bId\s*=\s*["']NFe([A-Za-z0-9]{44})["']/i);
  if (idMatch?.[1]) return normalizeNfeAccessKey(idMatch[1]);
  const chNFe = xml.match(/<chNFe>\s*([A-Za-z0-9]{44})\s*<\/chNFe>/i);
  if (chNFe?.[1]) return normalizeNfeAccessKey(chNFe[1]);
  return null;
}

export function isAuthorizedNfeProcXml(xml: string): boolean {
  const trimmed = xml.trim();
  if (!trimmed.includes("<nfeProc") && !trimmed.includes("<NFe")) return false;
  if (/tpAmb>\s*2\s*</i.test(trimmed)) {
    // SEFAZ homologation environment — never treat as production ML invoice.
    return false;
  }
  return Boolean(extractNfeAccessKeyFromXml(trimmed));
}
