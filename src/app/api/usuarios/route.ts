import type { NextRequest } from "next/server";

import { apiError, apiSuccess } from "@/lib/api-response";
import { invalidPayloadResponse, parseJsonBody, withAdmin } from "@/lib/auth/route";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import { adminCreateUserSchema } from "@/schemas/auth";
import { createManagedUser, listManagedUsers } from "@/services/users";

export function GET(request: NextRequest) {
  return withAdmin(request, async (_user, sessionId) => apiSuccess(await listManagedUsers(), {
    headers: { [sessionIdentityHeader]: sessionId },
  }));
}

export function POST(request: NextRequest) {
  return withAdmin(request, async () => {
    const input = await parseJsonBody(request, adminCreateUserSchema);
    if (!input.success) return invalidPayloadResponse();

    const user = await createManagedUser(input.data);
    if (!user) {
      return apiError(
        { code: "EMAIL_CADASTRADO", message: "Já existe uma conta com este e-mail." },
        { status: 409 },
      );
    }

    return apiSuccess(user, { status: 201 });
  }, { requireSessionIdentity: true });
}
