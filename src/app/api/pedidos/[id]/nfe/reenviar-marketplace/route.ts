import type { NextRequest } from "next/server";

import { apiError, apiSuccess } from "@/lib/api-response";
import { withSession } from "@/lib/auth/route";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import { deliverInvoiceToMarketplace, getInvoiceByOrder } from "@/services/invoices";

type Params = { params: Promise<{ id: string }> };

export function POST(request: NextRequest, { params }: Params) {
  return withSession(
    request,
    async (user, sessionId) => {
      const { id: orderId } = await params;
      const invoice = await getInvoiceByOrder(user.id, orderId);
      if (!invoice) {
        return apiError(
          { code: "NFE_NAO_ENCONTRADA", message: "Este pedido ainda não tem NF-e." },
          { status: 404 },
        );
      }

      const result = await deliverInvoiceToMarketplace({
        ownerId: user.id,
        invoiceId: invoice.id,
        force: true,
      });

      if (!result.ok) {
        return apiError(
          { code: result.code, message: result.message },
          { status: result.code === "ENTREGA_BLOQUEADA_HOMOLOG" ? 409 : 422 },
        );
      }

      const refreshed = await getInvoiceByOrder(user.id, orderId);
      return apiSuccess(refreshed, {
        headers: { [sessionIdentityHeader]: sessionId },
      });
    },
    { requireSessionIdentity: true },
  );
}
