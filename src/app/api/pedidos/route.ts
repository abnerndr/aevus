import type { NextRequest } from "next/server";

import { apiSuccess } from "@/lib/api-response";
import { invalidPayloadResponse, withSession } from "@/lib/auth/route";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import { orderListQuerySchema } from "@/schemas/orders";
import { listOrders } from "@/services/orders";

export function GET(request: NextRequest) {
  return withSession(request, async (user, sessionId) => {
    const query = orderListQuerySchema.safeParse({
      channel: request.nextUrl.searchParams.get("channel") ?? undefined,
      status: request.nextUrl.searchParams.get("status") ?? undefined,
    });
    if (!query.success) return invalidPayloadResponse();

    return apiSuccess(await listOrders(user.id, query.data), {
      headers: { [sessionIdentityHeader]: sessionId },
    });
  });
}
