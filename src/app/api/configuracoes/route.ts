import type { NextRequest } from "next/server";

import { apiSuccess } from "@/lib/api-response";
import { invalidPayloadResponse, parseJsonBody, withSession } from "@/lib/auth/route";
import { getGeneralPreferences, saveGeneralPreferences } from "@/lib/general-preferences";
import { generalPreferencesSchema } from "@/schemas/general-preferences";

export function GET(request: NextRequest) {
  return withSession(request, async (user) => apiSuccess(await getGeneralPreferences(user.id)));
}

export function PUT(request: NextRequest) {
  return withSession(request, async (user) => {
    const input = await parseJsonBody(request, generalPreferencesSchema);
    if (!input.success) return invalidPayloadResponse();
    return apiSuccess(await saveGeneralPreferences(user.id, input.data));
  });
}
