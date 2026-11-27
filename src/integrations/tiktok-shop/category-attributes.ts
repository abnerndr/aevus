export type TikTokAttributeRaw = {
  id?: unknown;
  attribute_id?: unknown;
  name?: unknown;
  local_name?: unknown;
  is_requried?: unknown;
  is_required?: unknown;
  is_mandatory?: unknown;
  type?: unknown;
  value_data_type?: unknown;
  values?: unknown;
  attribute_values?: unknown;
};

export type SellerAttributeField = {
  id: string;
  label: string;
  required: boolean;
  valueType: string;
  options: Array<{ id: string; label: string }>;
};

export function normalizeCategoryAttributes(raw: unknown): SellerAttributeField[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as { attributes?: unknown }).attributes)
      ? (raw as { attributes: unknown[] }).attributes
      : raw && typeof raw === "object"
        && Array.isArray((raw as { attribute_list?: unknown }).attribute_list)
        ? (raw as { attribute_list: unknown[] }).attribute_list
        : [];

  const fields: SellerAttributeField[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const attr = entry as TikTokAttributeRaw;
    const rawId = attr.id ?? attr.attribute_id;
    if (rawId === undefined || rawId === null) continue;
    const id = String(rawId);
    if (!id) continue;
    const label =
      (typeof attr.local_name === "string" && attr.local_name.trim())
      || (typeof attr.name === "string" && attr.name.trim())
      || id;
    const valueType =
      (typeof attr.type === "string" && attr.type.trim())
      || (typeof attr.value_data_type === "string" && attr.value_data_type.trim())
      || "TEXT_FIELD";
    const required =
      attr.is_required === true
      || attr.is_requried === true
      || attr.is_mandatory === true;

    const options: Array<{ id: string; label: string }> = [];
    const values = Array.isArray(attr.values)
      ? attr.values
      : Array.isArray(attr.attribute_values)
        ? attr.attribute_values
        : [];
    for (const value of values) {
      if (!value || typeof value !== "object") continue;
      const row = value as {
        id?: unknown;
        value_id?: unknown;
        name?: unknown;
        local_name?: unknown;
      };
      const optionRaw = row.id ?? row.value_id;
      if (optionRaw === undefined || optionRaw === null) continue;
      const optionId = String(optionRaw);
      if (!optionId) continue;
      const optionLabel =
        (typeof row.local_name === "string" && row.local_name.trim())
        || (typeof row.name === "string" && row.name.trim())
        || optionId;
      options.push({ id: optionId, label: optionLabel });
    }

    fields.push({ id, label, required, valueType, options });
  }
  return fields;
}

export function attributeValueIsFilled(value: unknown): boolean {
  if (value == null) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (typeof value === "number" || typeof value === "boolean") return true;
  if (typeof value === "object") {
    const record = value as {
      id?: unknown;
      value_id?: unknown;
      name?: unknown;
      value_name?: unknown;
      values?: unknown;
    };
    if (record.id != null && String(record.id).trim()) return true;
    if (record.value_id != null && String(record.value_id).trim()) return true;
    if (typeof record.name === "string" && record.name.trim()) return true;
    if (typeof record.value_name === "string" && record.value_name.trim()) return true;
    if (Array.isArray(record.values) && record.values.length > 0) return true;
  }
  return false;
}

export function missingRequiredAttributes(
  fields: SellerAttributeField[],
  values: Record<string, unknown> | null | undefined,
): SellerAttributeField[] {
  const provided = values ?? {};
  return fields.filter(
    (field) => field.required && !attributeValueIsFilled(provided[field.id]),
  );
}

/** Build TikTok product_attributes payload from seller map. Keep IDs as strings. */
export function buildProductAttributes(
  values: Record<string, unknown> | null | undefined,
): Array<{ id: string; values: Array<Record<string, unknown>> }> {
  if (!values) return [];
  const list: Array<{ id: string; values: Array<Record<string, unknown>> }> = [];

  for (const [id, value] of Object.entries(values)) {
    if (!id || !attributeValueIsFilled(value)) continue;

    if (typeof value === "object" && value !== null) {
      const record = value as {
        id?: unknown;
        value_id?: unknown;
        name?: unknown;
        value_name?: unknown;
        values?: unknown;
      };
      if (Array.isArray(record.values)) {
        list.push({
          id,
          values: record.values as Array<Record<string, unknown>>,
        });
        continue;
      }
      const entry: Record<string, unknown> = {};
      const valueId = record.id ?? record.value_id;
      if (valueId != null) entry.id = String(valueId);
      const name =
        (typeof record.name === "string" && record.name)
        || (typeof record.value_name === "string" && record.value_name)
        || undefined;
      if (name) entry.name = name;
      list.push({ id, values: [entry] });
      continue;
    }

    if (typeof value === "number") {
      list.push({ id, values: [{ id: String(value) }] });
      continue;
    }

    list.push({ id, values: [{ name: String(value) }] });
  }

  return list;
}
