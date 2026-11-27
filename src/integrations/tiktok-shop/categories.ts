export type TikTokCategoryOption = {
  id: string;
  label: string;
  parentId: string | null;
  leaf: boolean;
};

export function normalizeCategoryList(raw: unknown): TikTokCategoryOption[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as { categories?: unknown }).categories)
      ? (raw as { categories: unknown[] }).categories
      : raw && typeof raw === "object" && Array.isArray((raw as { category_list?: unknown }).category_list)
        ? (raw as { category_list: unknown[] }).category_list
        : [];

  const options: TikTokCategoryOption[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as {
      id?: unknown;
      category_id?: unknown;
      parent_id?: unknown;
      parent_category_id?: unknown;
      local_name?: unknown;
      name?: unknown;
      is_leaf?: unknown;
    };
    const rawId = row.id ?? row.category_id;
    if (rawId === undefined || rawId === null) continue;
    // Large TikTok IDs stay as strings (never coerce to Number).
    const id = String(rawId);
    if (!id) continue;
    const label =
      (typeof row.local_name === "string" && row.local_name.trim())
      || (typeof row.name === "string" && row.name.trim())
      || id;
    const parentRaw = row.parent_id ?? row.parent_category_id;
    const parentId =
      parentRaw === undefined || parentRaw === null || String(parentRaw) === "0"
        ? null
        : String(parentRaw);
    options.push({
      id,
      label,
      parentId,
      leaf: row.is_leaf === true,
    });
  }
  return options;
}

/** Leaf categories only (publishable), optional case-insensitive name/id filter. */
export function filterPublishableCategories(
  categories: TikTokCategoryOption[],
  query?: string,
): TikTokCategoryOption[] {
  const leaves = categories.filter((row) => row.leaf);
  const q = query?.trim().toLowerCase();
  if (!q) return leaves;
  return leaves.filter(
    (row) => row.label.toLowerCase().includes(q) || row.id.includes(q),
  );
}
