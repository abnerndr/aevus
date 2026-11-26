import { describe, expect, it } from "vitest";

import { generalPreferencesFormSchema, generalPreferencesSchema } from "./general-preferences";

describe("general preferences percentage fields", () => {
  it("parses comma and point decimals to exact integer basis points", () => {
    const payload = generalPreferencesFormSchema.parse({
      minimumMargin: " 10,25 ", defaultTaxRate: "0.29",
    });
    expect(payload).toEqual({ minimumMarginBps: 1025, defaultTaxRateBps: 29 });
    expect(generalPreferencesSchema.safeParse(payload).success).toBe(true);
  });

  it.each(["", " ", "-1", "100,01", "0,001", "1e2", "2,5%", "1,234.56"])(
    "rejects %j as an editable percentage",
    (value) => {
      expect(generalPreferencesFormSchema.safeParse({
        minimumMargin: value, defaultTaxRate: "10",
      }).success).toBe(false);
    },
  );

  it("accepts zero and one hundred percent", () => {
    expect(generalPreferencesFormSchema.parse({
      minimumMargin: "0", defaultTaxRate: "100,00",
    })).toEqual({ minimumMarginBps: 0, defaultTaxRateBps: 10000 });
  });
});
