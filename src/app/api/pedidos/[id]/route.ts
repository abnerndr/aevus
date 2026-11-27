import type { NextRequest } from "next/server";

import { apiError, apiSuccess } from "@/lib/api-response";
import { withSession } from "@/lib/auth/route";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import { getOrderDetail } from "@/services/orders";

type RouteContext = { params: Promise<{ id: string }> };

export function GET(request: NextRequest, context: RouteContext) {
  return withSession(request, async (user, sessionId) => {
    const { id } = await context.params;
    const order = await getOrderDetail(user.id, id);
    if (!order) {
      return apiError(
        { code: "PEDIDO_NAO_ENCONTRADO", message: "Pedido não encontrado." },
        { status: 404 },
      );
    }
    return apiSuccess(order, {
      headers: { [sessionIdentityHeader]: sessionId },
    });
  });
}
