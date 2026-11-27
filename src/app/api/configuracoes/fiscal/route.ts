import type { NextRequest } from "next/server";

import { apiError, apiSuccess } from "@/lib/api-response";
import { invalidPayloadResponse, parseJsonBody, withSession } from "@/lib/auth/route";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import { CertificateA1Error } from "@/lib/certificate-a1";
import { getFiscalProfile, saveFiscalProfile } from "@/lib/fiscal-profile";
import { fiscalProfileSaveSchema } from "@/schemas/fiscal-profile";

export function GET(request: NextRequest) {
  return withSession(request, async (user, sessionId) => {
    const profile = await getFiscalProfile(user.id);
    return apiSuccess(profile, {
      headers: { [sessionIdentityHeader]: sessionId },
    });
  });
}

export function PUT(request: NextRequest) {
  return withSession(request, async (user) => {
    const input = await parseJsonBody(request, fiscalProfileSaveSchema);
    if (!input.success) return invalidPayloadResponse();

    try {
      const saved = await saveFiscalProfile(user.id, input.data.profile, input.data.certificate);
      return apiSuccess(saved);
    } catch (error) {
      if (error instanceof CertificateA1Error) {
        return apiError(
          { code: error.code, message: error.message },
          { status: 400 },
        );
      }
      throw error;
    }
  }, { requireSessionIdentity: true });
}
