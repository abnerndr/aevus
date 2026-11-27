import type { NextRequest } from "next/server";

import { apiError, apiSuccess } from "@/lib/api-response";
import { invalidPayloadResponse, withSession } from "@/lib/auth/route";
import { getMarketplaceAdapter } from "@/integrations/registry";
import { unavailableMessage } from "@/integrations/unavailable";
import { marketplaceChannelSchema } from "@/schemas/fee-rules";
import { writeSyncLog } from "@/services/sync-logs";

type RouteContext = { params: Promise<{ channel: string }> };

export function POST(request: NextRequest, context: RouteContext) {
  return withSession(request, async (user) => {
    const { channel: rawChannel } = await context.params;
    const channel = marketplaceChannelSchema.safeParse(rawChannel);
    if (!channel.success) return invalidPayloadResponse();

    const adapter = getMarketplaceAdapter(channel.data);
    if (!adapter.available) {
      const message = unavailableMessage(channel.data);
      await writeSyncLog({
        ownerId: user.id,
        channel: channel.data,
        action: "connect",
        status: "error",
        payloadSummary: { actionId: "connect", status: "unavailable" },
        errorDetail: message,
      });
      return apiError({ code: "ADAPTER_INDISPONIVEL", message }, { status: 503 });
    }

    // Concrete OAuth start is implemented with each provider (T08–T10).
    return apiSuccess({ started: true as const });
  }, { requireSessionIdentity: true });
}
