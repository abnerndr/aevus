import type { DashboardPeriodDays } from "@/services/dashboard-period";

export const dashboardQueryKeys = {
  all: (sessionId: string) => ["dashboard", sessionId] as const,
  summary: (sessionId: string, period: DashboardPeriodDays) =>
    [...dashboardQueryKeys.all(sessionId), "summary", period] as const,
};
