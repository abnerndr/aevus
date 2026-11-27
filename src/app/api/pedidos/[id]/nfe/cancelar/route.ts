import type { NextRequest } from "next/server";

import { apiError, apiSuccess } from "@/lib/api-response";
import { withSession } from "@/lib/auth/route";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import { cancelInvoiceForOrder } from "@/services/invoices";

type Params = { params: Promise<{ id: string }> };

export function POST(request: NextRequest, { params }: Params) {
  return withSession(
    request,
    async (user, sessionId) => {
      const { id: orderId } = await params;
      let body: { justificativa?: unknown } = {};
      try {
        body = (await request.json()) as { justificativa?: unknown };
      } catch {
        body = {};
      }

      const justificativa =
        typeof body.justificativa === "string" ? body.justificativa : "";

      const result = await cancelInvoiceForOrder({
        ownerId: user.id,
        orderId,
        justificativa,
      });

      if (!result.ok) {
        const status =
          result.code === "NFE_NAO_ENCONTRADA"
            ? 404
            : result.code === "CANCELAMENTO_NAO_PERMITIDO"
              || result.code === "NFE_NAO_AUTORIZADA"
              ? 409
              : 422;
        return apiError(
          { code: result.code, message: result.message, details: result.invoice ?? undefined },
          { status },
        );
      }

      return apiSuccess(result.invoice, {
        headers: { [sessionIdentityHeader]: sessionId },
      });
    },
    { requireSessionIdentity: true },
  );
}
