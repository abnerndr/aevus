export const integrationQueryKeys = {
  all: (sessionId: string) => ["integracoes", sessionId] as const,
};
