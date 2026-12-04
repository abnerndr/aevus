import "server-only";

import type { NextRequest, NextResponse } from "next/server";
import type { ZodType } from "zod";

import { apiError } from "@/lib/api-response";

import { findSession, sessionCookieName, type SessionUser } from "./session";
import { sessionIdentityHeader } from "./session-identity";

export function unauthorizedResponse() {
  return apiError(
    { code: "NAO_AUTENTICADO", message: "Entre na sua conta para continuar." },
    { status: 401 },
  );
}

function hasSameOrigin(request: Request) {
  const appUrl = new URL(process.env.APP_URL ?? "");
  if (appUrl.protocol !== "https:" && appUrl.protocol !== "http:") {
    throw new Error("APP_URL precisa ter uma origem HTTP ou HTTPS.");
  }
  return request.headers.get("origin") === appUrl.origin;
}

export async function handleCookieApi(request: NextRequest, action: () => Promise<NextResponse>) {
  let response: NextResponse;
  try {
    if (request.method !== "GET" && request.method !== "HEAD" && !hasSameOrigin(request)) {
      response = apiError(
        { code: "ORIGEM_INVALIDA", message: "A solicitação precisa partir do endereço do aplicativo." },
        { status: 403 },
      );
    } else {
      response = await action();
    }
  } catch {
    console.error("Falha inesperada na API de sessão ou dados privados.");
    response = apiError(
      { code: "ERRO_INTERNO", message: "Não foi possível concluir a solicitação. Tente novamente." },
      { status: 500 },
    );
  }

  response.headers.set("Cache-Control", "no-store");
  return response;
}

export function withSession(
  request: NextRequest,
  action: (user: SessionUser, sessionId: string) => Promise<NextResponse>,
  { requireSessionIdentity = false }: { requireSessionIdentity?: boolean } = {},
) {
  return handleCookieApi(request, async () => {
    const session = await findSession(request.cookies.get(sessionCookieName)?.value);
    if (!session) return unauthorizedResponse();

    const expectedSessionId = request.headers.get(sessionIdentityHeader);
    if (requireSessionIdentity && !expectedSessionId) {
      return apiError(
        { code: "SESSAO_NAO_INFORMADA", message: "Recarregue a página para identificar a sessão." },
        { status: 428 },
      );
    }

    if (expectedSessionId !== null && session.id !== expectedSessionId) {
      return apiError(
        { code: "SESSAO_ALTERADA", message: "Sua sessão mudou. Recarregue a página para continuar." },
        { status: 409 },
      );
    }

    return action(session.user, session.id);
  });
}

export function withAdmin(
  request: NextRequest,
  action: (user: SessionUser, sessionId: string) => Promise<NextResponse>,
  options?: { requireSessionIdentity?: boolean },
) {
  return withSession(request, async (user, sessionId) => {
    if (user.role !== "admin") {
      return apiError(
        { code: "SEM_PERMISSAO", message: "Somente um administrador pode gerenciar usuários." },
        { status: 403 },
      );
    }
    return action(user, sessionId);
  }, options);
}

export async function parseJsonBody<T>(request: Request, schema: ZodType<T>) {
  const body: unknown = await request.json().catch(() => undefined);
  return schema.safeParse(body);
}

export function invalidPayloadResponse() {
  return apiError(
    { code: "DADOS_INVALIDOS", message: "Confira os dados informados e tente novamente." },
    { status: 400 },
  );
}
