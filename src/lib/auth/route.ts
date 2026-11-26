import "server-only";

import type { NextRequest, NextResponse } from "next/server";
import type { ZodType } from "zod";

import { apiError } from "@/lib/api-response";

import { findSessionUser, sessionCookieName, type SessionUser } from "./session";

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
  action: (user: SessionUser) => Promise<NextResponse>,
) {
  return handleCookieApi(request, async () => {
    const user = await findSessionUser(request.cookies.get(sessionCookieName)?.value);
    return user ? action(user) : unauthorizedResponse();
  });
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
