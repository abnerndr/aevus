import type { NextRequest } from "next/server";

import { apiError, apiSuccess } from "@/lib/api-response";
import { invalidPayloadResponse, parseJsonBody, withSession } from "@/lib/auth/route";
import { retryStockSyncBodySchema } from "@/schemas/orders";
import { flushPendingStockSyncs, retryListingStockSync } from "@/services/order-stock";

export function POST(request: NextRequest) {
  return withSession(request, async (user) => {
    const parsed = await parseJsonBody(request, retryStockSyncBodySchema);
    if (!parsed.success) return invalidPayloadResponse();

    if (parsed.data.listingId) {
      const result = await retryListingStockSync({
        ownerId: user.id,
        listingId: parsed.data.listingId,
      });
      if (!result.ok) {
        return apiError(
          { code: result.code, message: result.message },
          { status: 404 },
        );
      }
      return apiSuccess(result);
    }

    const flushed = await flushPendingStockSyncs(user.id);
    return apiSuccess({ mode: "flush_pending" as const, ...flushed });
  }, { requireSessionIdentity: true });
}
