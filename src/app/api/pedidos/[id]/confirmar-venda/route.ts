import type { NextRequest } from "next/server";

import { apiError, apiSuccess } from "@/lib/api-response";
import { withSession } from "@/lib/auth/route";
import { claimOrderStock } from "@/services/order-stock";

type RouteContext = { params: Promise<{ id: string }> };

const statusByCode: Record<string, number> = {
  PEDIDO_NAO_ENCONTRADO: 404,
  STATUS_NAO_CONFIRMADO: 409,
  ESTOQUE_JA_APLICADO: 409,
  ITENS_SEM_MAPEAMENTO: 409,
  ESTOQUE_INSUFICIENTE: 409,
  CANAL_DESCONHECIDO: 409,
};

export function POST(request: NextRequest, context: RouteContext) {
  return withSession(request, async (user) => {
    const { id } = await context.params;
    const result = await claimOrderStock({ ownerId: user.id, orderId: id });
    if (!result.ok) {
      return apiError(
        { code: result.code, message: result.message, details: result.details },
        { status: statusByCode[result.code] ?? 400 },
      );
    }
    return apiSuccess(result);
  }, { requireSessionIdentity: true });
}
