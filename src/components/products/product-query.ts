export const productQueryKeys = {
  all: (sessionId: string) => ["products", sessionId] as const,
  list: (sessionId: string, q: string, stock: string) =>
    [...productQueryKeys.all(sessionId), "list", { q, stock }] as const,
  detail: (sessionId: string, productId: string) =>
    [...productQueryKeys.all(sessionId), "detail", productId] as const,
};

export const feeRuleQueryKeys = {
  all: (sessionId: string) => ["fee-rules", sessionId] as const,
  list: (sessionId: string, channel?: string) =>
    [...feeRuleQueryKeys.all(sessionId), "list", channel ?? "all"] as const,
};

export const preferencesQueryKey = (sessionId: string) =>
  ["general-preferences", sessionId] as const;
