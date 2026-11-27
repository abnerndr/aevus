import type { NextRequest } from "next/server";

import { apiSuccess } from "@/lib/api-response";
import { invalidPayloadResponse, withSession } from "@/lib/auth/route";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import { dashboardPeriodQuerySchema } from "@/schemas/dashboard";
import { getDashboardSummary } from "@/services/dashboard";
import type { DashboardPeriodDays } from "@/services/dashboard-period";

export function GET(request: NextRequest) {
  return withSession(request, async (user, sessionId) => {
    const rawPeriod = request.nextUrl.searchParams.get("period") ?? "30";
    const query = dashboardPeriodQuerySchema.safeParse({ period: rawPeriod });
    if (!query.success) return invalidPayloadResponse();

    const summary = await getDashboardSummary(
      user.id,
      query.data.period as DashboardPeriodDays,
    );

    return apiSuccess(summary, {
      headers: { [sessionIdentityHeader]: sessionId },
    });
  });
}
