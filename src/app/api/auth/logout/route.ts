import type { NextRequest } from "next/server";

import { apiSuccess } from "@/lib/api-response";
import { handleCookieApi, unauthorizedResponse } from "@/lib/auth/route";
import { revokeSession, sessionCookieName, setSessionCookie } from "@/lib/auth/session";

export function POST(request: NextRequest) {
  return handleCookieApi(request, async () => {
    const revoked = await revokeSession(request.cookies.get(sessionCookieName)?.value);
    return setSessionCookie(revoked ? apiSuccess({ signedOut: true }) : unauthorizedResponse());
  });
}
