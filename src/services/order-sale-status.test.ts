import { describe, expect, it } from "vitest";

import {
  isCancelledOrReturnStatus,
  isConfirmableSaleStatus,
} from "./order-sale-status";

describe("order sale status mapping", () => {
  it("confirms explicit paid/ready statuses per channel", () => {
    expect(isConfirmableSaleStatus("mercado_livre", "paid")).toBe(true);
    expect(isConfirmableSaleStatus("shopee", "READY_TO_SHIP")).toBe(true);
    expect(isConfirmableSaleStatus("tiktok_shop", "AWAITING_SHIPMENT")).toBe(true);
  });

  it("rejects unpaid and unknown statuses", () => {
    expect(isConfirmableSaleStatus("mercado_livre", "payment_required")).toBe(false);
    expect(isConfirmableSaleStatus("shopee", "UNPAID")).toBe(false);
    expect(isConfirmableSaleStatus("tiktok_shop", "UNPAID")).toBe(false);
    expect(isConfirmableSaleStatus("mercado_livre", "something_new")).toBe(false);
  });

  it("identifies cancelled/return statuses for inventory docs", () => {
    expect(isCancelledOrReturnStatus("mercado_livre", "cancelled")).toBe(true);
    expect(isCancelledOrReturnStatus("shopee", "CANCELLED")).toBe(true);
    expect(isCancelledOrReturnStatus("tiktok_shop", "CANCELLED")).toBe(true);
    expect(isCancelledOrReturnStatus("mercado_livre", "paid")).toBe(false);
  });
});
