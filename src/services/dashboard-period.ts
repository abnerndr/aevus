/** Canonical timezone for dashboard period labels and boundaries. */
export const DASHBOARD_TIMEZONE = "America/Sao_Paulo";

export const DASHBOARD_PERIOD_DAYS = [7, 30, 90] as const;
export type DashboardPeriodDays = (typeof DASHBOARD_PERIOD_DAYS)[number];

/**
 * Rolling window of exactly `days` × 24h ending at `now`.
 * Order filtering uses providerCreatedAt against these instants (not import createdAt).
 */
export function periodBounds(days: DashboardPeriodDays, now: Date = new Date()) {
  const end = new Date(now.getTime());
  const start = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  return { start, end, timezone: DASHBOARD_TIMEZONE };
}
