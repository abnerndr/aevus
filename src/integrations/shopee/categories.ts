export type ShopeeCategoryOption = {
  id: string;
  label: string;
  parentId: string | null;
  leaf: boolean;
};

export function normalizeCategoryList(raw: unknown): ShopeeCategoryOption[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as { category_list?: unknown }).category_list)
      ? (raw as { category_list: unknown[] }).category_list
      : [];

  const options: ShopeeCategoryOption[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as {
      category_id?: unknown;
      parent_category_id?: unknown;
      display_category_name?: unknown;
      original_category_name?: unknown;
      has_children?: unknown;
    };
    if (row.category_id === undefined || row.category_id === null) continue;
    const id = String(row.category_id);
    if (!id) continue;
    const label =
      (typeof row.display_category_name === "string" && row.display_category_name.trim())
      || (typeof row.original_category_name === "string" && row.original_category_name.trim())
      || id;
    const parentId =
      row.parent_category_id === undefined
      || row.parent_category_id === null
      || Number(row.parent_category_id) === 0
        ? null
        : String(row.parent_category_id);
    options.push({
      id,
      label,
      parentId,
      leaf: row.has_children !== true,
    });
  }
  return options;
}

/** Leaf categories only (publishable), optional case-insensitive name/id filter. */
export function filterPublishableCategories(
  categories: ShopeeCategoryOption[],
  query?: string,
): ShopeeCategoryOption[] {
  const leaves = categories.filter((row) => row.leaf);
  const q = query?.trim().toLowerCase();
  if (!q) return leaves;
  return leaves.filter(
    (row) => row.label.toLowerCase().includes(q) || row.id.includes(q),
  );
}
