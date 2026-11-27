import type { NextRequest } from "next/server";

import { apiSuccess } from "@/lib/api-response";
import { withSession } from "@/lib/auth/route";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import { listChannelIntegrations } from "@/services/stores";
import { listSyncLogs } from "@/services/sync-logs";

export function GET(request: NextRequest) {
  return withSession(request, async (user, sessionId) => {
    const includeLogs = request.nextUrl.searchParams.get("logs") === "1";
    const channels = await listChannelIntegrations(user.id);
    const logs = includeLogs ? await listSyncLogs(user.id, { limit: 20 }) : undefined;

    return apiSuccess(
      { channels, ...(logs ? { logs } : {}) },
      { headers: { [sessionIdentityHeader]: sessionId } },
    );
  });
}
