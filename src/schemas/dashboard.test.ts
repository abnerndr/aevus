import { describe, expect, it } from "vitest";

import { dashboardPeriodQuerySchema } from "./dashboard";

describe("dashboardPeriodQuerySchema", () => {
  it("accepts 7, 30 and 90", () => {
    expect(dashboardPeriodQuerySchema.parse({ period: "7" }).period).toBe(7);
    expect(dashboardPeriodQuerySchema.parse({ period: 30 }).period).toBe(30);
    expect(dashboardPeriodQuerySchema.parse({ period: "90" }).period).toBe(90);
  });

  it("rejects other periods", () => {
    expect(dashboardPeriodQuerySchema.safeParse({ period: "15" }).success).toBe(false);
    expect(dashboardPeriodQuerySchema.safeParse({ period: "abc" }).success).toBe(false);
  });
});
