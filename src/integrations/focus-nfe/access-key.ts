/**
 * Alpha-safe NF-e access key helpers (NT 2026.004 / SERPRO FAQ).
 * 44 characters may include letters; never strip non-digits or require /^\d{44}$/.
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

export function isHomologationXml(xml: string): boolean {
  return /tpAmb>\s*2\s*</i.test(xml);
}
