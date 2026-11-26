import type { ApiResponse } from "./api-response";

const requestFailed = "Não foi possível concluir a solicitação. Tente novamente.";

export class ApiRequestError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
  }
}

export async function requestApi<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(path, { ...init, headers });
  const body: ApiResponse<T> | null = await response.json().catch(() => null);
  if (response.ok && body?.success === true) return body.data;

  throw new ApiRequestError(
    body?.success === false ? body.error.message : requestFailed,
    response.status,
  );
}

export function apiRequestErrorMessage(error: unknown) {
  return error instanceof ApiRequestError ? error.message : requestFailed;
}
