/**
 * Seller-facing helpers for Mercado Livre category attributes (MLB).
 * Labels come from the API `name` field (Portuguese for site MLB).
 */

export type MlCategoryAttributeRaw = {
  id?: unknown;
  name?: unknown;
  value_type?: unknown;
  values?: unknown;
  tags?: unknown;
};

export type SellerAttributeField = {
  id: string;
  /** Portuguese label from ML (`name`). */
  label: string;
  required: boolean;
  valueType: string;
  options: Array<{ id: string; label: string }>;
};

export function isRequiredAttributeTags(tags: unknown): boolean {
  if (!tags || typeof tags !== "object") return false;
  const record = tags as Record<string, unknown>;
  return record.required === true || record.catalog_required === true;
}

export function normalizeCategoryAttributes(
  raw: unknown,
): SellerAttributeField[] {
  if (!Array.isArray(raw)) return [];

  const fields: SellerAttributeField[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const attr = entry as MlCategoryAttributeRaw;
    const id = typeof attr.id === "string" ? attr.id.trim() : "";
    if (!id) continue;
    const label =
      typeof attr.name === "string" && attr.name.trim()
        ? attr.name.trim()
        : id;
    const valueType =
      typeof attr.value_type === "string" && attr.value_type.trim()
        ? attr.value_type.trim()
        : "string";

    const options: Array<{ id: string; label: string }> = [];
    if (Array.isArray(attr.values)) {
      for (const value of attr.values) {
        if (!value || typeof value !== "object") continue;
        const row = value as { id?: unknown; name?: unknown };
        const optionId = row.id !== undefined && row.id !== null ? String(row.id) : "";
        if (!optionId) continue;
        const optionLabel =
          typeof row.name === "string" && row.name.trim()
            ? row.name.trim()
            : optionId;
        options.push({ id: optionId, label: optionLabel });
      }
    }

    fields.push({
      id,
      label,
      required: isRequiredAttributeTags(attr.tags),
      valueType,
      options,
    });
  }

  return fields;
}

export function attributeValueIsFilled(value: unknown): boolean {
  if (value == null) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (typeof value === "number" || typeof value === "boolean") return true;
  if (typeof value === "object") {
    const record = value as { value_id?: unknown; value_name?: unknown };
    if (record.value_id != null && String(record.value_id).trim()) return true;
    if (record.value_name != null && String(record.value_name).trim()) return true;
  }
  return false;
}

/**
 * Returns required attribute fields that are missing from the seller-provided map.
 */
export function missingRequiredAttributes(
  fields: SellerAttributeField[],
  values: Record<string, unknown> | null | undefined,
): SellerAttributeField[] {
  const provided = values ?? {};
  return fields.filter(
    (field) => field.required && !attributeValueIsFilled(provided[field.id]),
  );
}
