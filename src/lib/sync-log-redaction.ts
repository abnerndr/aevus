const SENSITIVE_KEY =
  /^(authorization|access[_-]?token|refresh[_-]?token|token|code|auth[_-]?code|client[_-]?secret|partner[_-]?key|app[_-]?secret|password|xml|nfe[_-]?xml|invoice[_-]?xml|cpf|cnpj|tax[_-]?id|document|address|street|number|complement|neighborhood|full[_-]?address)$/i;

const TOKENISH = /Bearer\s+[A-Za-z0-9._\-+=\/]+/gi;
const CALLBACK_CODE = /\b(?:code|auth_code)=([A-Za-z0-9._\-]+)/gi;
const CPF = /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g;
const CNPJ = /\b\d{2}\.?[A-Za-z0-9]{3}\.?[A-Za-z0-9]{3}\/?[A-Za-z0-9]{4}-?\d{2}\b/g;
const XML_BLOCK = /<\?xml[\s\S]*?<\/nfeProc>/gi;
const XML_TAG = /<(?:nfeProc|NFe|infNFe)\b[\s\S]*?>/gi;

export const syncLogSummaryAllowlist = [
  "actionId",
  "externalOrderId",
  "externalItemId",
  "externalShopId",
  "shipmentId",
  "orderSn",
  "packageId",
  "orderIds",
  "pageToken",
  "quantity",
  "salePriceCents",
  "status",
  "httpStatus",
  "providerCode",
  "count",
] as const;

export type SyncLogSummaryKey = (typeof syncLogSummaryAllowlist)[number];

function redactString(value: string): string {
  return value
    .replace(TOKENISH, "Bearer [REDACTED]")
    .replace(CALLBACK_CODE, (match, code) => match.replace(code, "[REDACTED]"))
    .replace(XML_BLOCK, "[XML_REDACTED]")
    .replace(XML_TAG, "[XML_REDACTED]")
    .replace(CPF, "[CPF_REDACTED]")
    .replace(CNPJ, "[CNPJ_REDACTED]");
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function redactUnknown(value: unknown): unknown {
  if (typeof value === "string") return redactString(value);
  if (Array.isArray(value)) return value.map(redactUnknown);
  if (!isPlainObject(value)) return value;

  const out: Record<string, unknown> = {};
  for (const [key, nested] of Object.entries(value)) {
    if (SENSITIVE_KEY.test(key)) {
      out[key] = "[REDACTED]";
      continue;
    }
    out[key] = redactUnknown(nested);
  }
  return out;
}

/** Keep only allowlisted summary keys, then redact residual secrets in values. */
export function sanitizeSyncLogSummary(
  summary: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!summary) return null;

  const allow = new Set<string>(syncLogSummaryAllowlist);
  const filtered: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(summary)) {
    if (!allow.has(key)) continue;
    filtered[key] = redactUnknown(value);
  }
  return Object.keys(filtered).length > 0 ? filtered : null;
}

export function sanitizeSyncLogError(detail: string | null | undefined): string | null {
  if (!detail) return null;
  const redacted = redactString(detail).trim();
  return redacted.length > 0 ? redacted : null;
}
