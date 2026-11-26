import type { NextRequest } from "next/server";

import { apiSuccess } from "@/lib/api-response";
import { unauthorizedResponse, withSession } from "@/lib/auth/route";
import { revokeSession, sessionCookieName, setSessionCookie } from "@/lib/auth/session";

export function POST(request: NextRequest) {
  return withSession(request, async () => {
    const revoked = await revokeSession(request.cookies.get(sessionCookieName)?.value);
    return revoked ? setSessionCookie(apiSuccess({ signedOut: true })) : unauthorizedResponse();
  });
}
