export type ShopeeAttributeRaw = {
  attribute_id?: unknown;
  original_attribute_name?: unknown;
  display_attribute_name?: unknown;
  is_mandatory?: unknown;
  input_type?: unknown;
  attribute_value_list?: unknown;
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
    : raw && typeof raw === "object" && Array.isArray((raw as { attribute_list?: unknown }).attribute_list)
      ? (raw as { attribute_list: unknown[] }).attribute_list
      : [];

  const fields: SellerAttributeField[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const attr = entry as ShopeeAttributeRaw;
    const id =
      attr.attribute_id !== undefined && attr.attribute_id !== null
        ? String(attr.attribute_id)
        : "";
    if (!id) continue;
    const label =
      (typeof attr.display_attribute_name === "string" && attr.display_attribute_name.trim())
      || (typeof attr.original_attribute_name === "string" && attr.original_attribute_name.trim())
      || id;
    const rawType =
      typeof attr.input_type === "string" && attr.input_type.trim()
        ? attr.input_type.trim()
        : "TEXT_FIELD";
    // Shopee documents TEXT_FILED (typo); normalize for UI/consumers.
    const valueType = rawType === "TEXT_FILED" ? "TEXT_FIELD" : rawType;

    const options: Array<{ id: string; label: string }> = [];
    if (Array.isArray(attr.attribute_value_list)) {
      for (const value of attr.attribute_value_list) {
        if (!value || typeof value !== "object") continue;
        const row = value as {
          value_id?: unknown;
          original_value_name?: unknown;
          display_value_name?: unknown;
        };
        const optionId =
          row.value_id !== undefined && row.value_id !== null ? String(row.value_id) : "";
        if (!optionId) continue;
        const optionLabel =
          (typeof row.display_value_name === "string" && row.display_value_name.trim())
          || (typeof row.original_value_name === "string" && row.original_value_name.trim())
          || optionId;
        options.push({ id: optionId, label: optionLabel });
      }
    }

    fields.push({
      id,
      label,
      required: attr.is_mandatory === true,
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
    const record = value as {
      value_id?: unknown;
      original_value_name?: unknown;
      value_list?: unknown;
    };
    if (record.value_id != null && String(record.value_id).trim()) return true;
    if (typeof record.original_value_name === "string" && record.original_value_name.trim()) {
      return true;
    }
    if (Array.isArray(record.value_list) && record.value_list.length > 0) return true;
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

/** Build Shopee attribute_list payload from seller map. */
export function buildAttributeList(
  values: Record<string, unknown> | null | undefined,
): Array<{ attribute_id: number; attribute_value_list: Array<Record<string, unknown>> }> {
  if (!values) return [];
  const list: Array<{
    attribute_id: number;
    attribute_value_list: Array<Record<string, unknown>>;
  }> = [];

  for (const [id, value] of Object.entries(values)) {
    const attributeId = Number(id);
    if (!Number.isFinite(attributeId)) continue;
    if (!attributeValueIsFilled(value)) continue;

    if (typeof value === "object" && value !== null) {
      const record = value as {
        value_id?: unknown;
        original_value_name?: unknown;
        value_list?: unknown;
      };
      if (Array.isArray(record.value_list)) {
        list.push({
          attribute_id: attributeId,
          attribute_value_list: record.value_list as Array<Record<string, unknown>>,
        });
        continue;
      }
      const entry: Record<string, unknown> = {};
      if (record.value_id != null) entry.value_id = Number(record.value_id) || record.value_id;
      if (typeof record.original_value_name === "string") {
        entry.original_value_name = record.original_value_name;
      }
      list.push({ attribute_id: attributeId, attribute_value_list: [entry] });
      continue;
    }

    if (typeof value === "number") {
      list.push({
        attribute_id: attributeId,
        attribute_value_list: [{ value_id: value }],
      });
      continue;
    }

    list.push({
      attribute_id: attributeId,
      attribute_value_list: [{ original_value_name: String(value) }],
    });
  }

  return list;
}
