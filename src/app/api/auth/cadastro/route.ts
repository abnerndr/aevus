import type { NextRequest } from "next/server";

import { apiError, apiSuccess } from "@/lib/api-response";
import { handleCookieApi, invalidPayloadResponse, parseJsonBody } from "@/lib/auth/route";
import { registerAccount, sessionCookieName, setSessionCookie } from "@/lib/auth/session";
import { registrationSchema } from "@/schemas/auth";

export function POST(request: NextRequest) {
  return handleCookieApi(request, async () => {
    const input = await parseJsonBody(request, registrationSchema);
    if (!input.success) return invalidPayloadResponse();

    const account = await registerAccount(input.data, request.cookies.get(sessionCookieName)?.value);
    if (!account) {
      return apiError(
        { code: "EMAIL_CADASTRADO", message: "Já existe uma conta com este e-mail." },
        { status: 409 },
      );
    }

    return setSessionCookie(apiSuccess(account.user, { status: 201 }), account.session);
  });
}
