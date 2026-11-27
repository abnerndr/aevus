import { z } from "zod";

import { DASHBOARD_PERIOD_DAYS } from "@/services/dashboard-period";

export const dashboardPeriodQuerySchema = z.object({
  period: z.coerce
    .number({ error: "Informe o período em dias." })
    .refine(
      (value): value is (typeof DASHBOARD_PERIOD_DAYS)[number] =>
        (DASHBOARD_PERIOD_DAYS as readonly number[]).includes(value),
      "Selecione 7, 30 ou 90 dias.",
    ),
});

export type DashboardPeriodQuery = z.infer<typeof dashboardPeriodQuerySchema>;
