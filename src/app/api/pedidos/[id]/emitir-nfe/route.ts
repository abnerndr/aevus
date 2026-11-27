import type { NextRequest } from "next/server";

import { apiError, apiSuccess } from "@/lib/api-response";
import { withSession } from "@/lib/auth/route";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import { emitInvoiceForOrder } from "@/services/invoices";

type Params = { params: Promise<{ id: string }> };

export function POST(request: NextRequest, { params }: Params) {
  return withSession(
    request,
    async (user, sessionId) => {
      const { id } = await params;
      const result = await emitInvoiceForOrder({
        ownerId: user.id,
        orderId: id,
      });

      if (!result.ok) {
        const status =
          result.code === "PEDIDO_NAO_ENCONTRADO"
            ? 404
            : result.code === "NFE_JA_AUTORIZADA"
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
