export type ShopeeLogisticInfo = {
  logistic_id: number;
  enabled: boolean;
};

/**
 * Seller-enabled channels: `enabled` or `force_enable`.
 * Having an id / mask_channel_id alone is NOT enough (mask is parent checkout id).
 */
export function pickEnabledLogistics(
  rows: Array<Record<string, unknown>> | undefined | null,
): ShopeeLogisticInfo[] {
  if (!Array.isArray(rows)) return [];
  const out: ShopeeLogisticInfo[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const sellerEnabled = row.enabled === true || row.force_enable === true;
    if (!sellerEnabled) continue;
    const id = Number(row.logistics_channel_id ?? row.logistic_id);
    if (!Number.isFinite(id) || id <= 0) continue;
    out.push({ logistic_id: id, enabled: true });
  }
  return out;
}

export function parseLogisticInfoMeta(value: unknown): ShopeeLogisticInfo[] | null {
  if (!Array.isArray(value)) return null;
  const out: ShopeeLogisticInfo[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    const id = Number(row.logistic_id ?? row.logistics_channel_id);
    if (!Number.isFinite(id) || id <= 0) continue;
    if (row.enabled === false) continue;
    out.push({ logistic_id: id, enabled: true });
  }
  return out;
}
