import type { NextRequest } from "next/server";

import { apiError, apiSuccess } from "@/lib/api-response";
import { handleCookieApi, invalidPayloadResponse, parseJsonBody } from "@/lib/auth/route";
import { loginAccount, sessionCookieName, setSessionCookie } from "@/lib/auth/session";
import { loginSchema } from "@/schemas/auth";

export function POST(request: NextRequest) {
  return handleCookieApi(request, async () => {
    const input = await parseJsonBody(request, loginSchema);
    if (!input.success) return invalidPayloadResponse();

    const account = await loginAccount(input.data, request.cookies.get(sessionCookieName)?.value);
    if (!account) {
      return apiError(
        { code: "CREDENCIAIS_INVALIDAS", message: "E-mail ou senha incorretos." },
        { status: 401 },
      );
    }

    return setSessionCookie(apiSuccess(account.user), account.session);
  });
}
