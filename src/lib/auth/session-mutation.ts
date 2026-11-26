import { ApiRequestError } from "@/lib/api-request";

export async function withSessionMutationLock<T>(action: () => Promise<T>): Promise<T> {
  if (!navigator.locks) {
    throw new ApiRequestError(
      "Abra o aplicativo em HTTPS ou localhost com um navegador atualizado para entrar ou sair.",
      0,
    );
  }

  // Keep the lock until the response has been received and its cookie applied.
  return navigator.locks.request("aevus:session", action);
}
