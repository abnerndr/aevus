import type { NextRequest } from "next/server";
import { z } from "zod";

import { apiSuccess } from "@/lib/api-response";
import { invalidPayloadResponse, parseJsonBody, withSession } from "@/lib/auth/route";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import { emitInvoiceBatch } from "@/services/invoices";

const bodySchema = z.strictObject({
  orderIds: z.array(z.uuid()).min(1, "Informe ao menos um pedido.").max(50),
});

export function POST(request: NextRequest) {
  return withSession(
    request,
    async (user, sessionId) => {
      const parsed = await parseJsonBody(request, bodySchema);
      if (!parsed.success) return invalidPayloadResponse();

      const results = await emitInvoiceBatch({
        ownerId: user.id,
        orderIds: parsed.data.orderIds,
      });

      const failed = results.filter((entry) => !entry.ok).length;
      return apiSuccess(
        { results, failed, total: results.length },
        { headers: { [sessionIdentityHeader]: sessionId } },
      );
    },
    { requireSessionIdentity: true },
  );
}
