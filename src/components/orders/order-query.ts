export const orderQueryKeys = {
  all: (sessionId: string) => ["orders", sessionId] as const,
  list: (sessionId: string, channel: string, status: string) =>
    [...orderQueryKeys.all(sessionId), "list", { channel, status }] as const,
  detail: (sessionId: string, orderId: string) =>
    [...orderQueryKeys.all(sessionId), "detail", orderId] as const,
};
