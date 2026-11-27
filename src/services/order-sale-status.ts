import type { MarketplaceChannel } from "@/integrations/types";

/**
 * Explicit provider statuses that mean the sale is confirmed enough to
 * decrement internal stock. Unknown / unpaid / cancelled statuses stay out.
 */
const CONFIRMED_SALE_STATUSES: Record<MarketplaceChannel, ReadonlySet<string>> = {
  mercado_livre: new Set([
    "paid",
    "confirmed",
    "ready_to_ship",
    "partially_paid",
    "shipped",
    "delivered",
  ]),
  shopee: new Set([
    "READY_TO_SHIP",
    "PROCESSED",
    "SHIPPED",
    "COMPLETED",
    "INVOICE_PENDING",
  ]),
  tiktok_shop: new Set([
    "AWAITING_SHIPMENT",
    "PARTIALLY_SHIPPING",
    "AWAITING_COLLECTION",
    "IN_TRANSIT",
    "DELIVERED",
    "COMPLETED",
  ]),
};

/** Statuses that cancel/return inventory should NOT auto-restore in T11 (documented). */
const CANCELLED_OR_RETURN_STATUSES: Record<MarketplaceChannel, ReadonlySet<string>> = {
  mercado_livre: new Set(["cancelled", "invalid"]),
  shopee: new Set(["CANCELLED", "IN_CANCEL", "TO_RETURN", "TO_CONFIRM_RECEIVE"]),
  tiktok_shop: new Set(["CANCELLED", "COMPLETED_RETURN"]),
};

export function isConfirmableSaleStatus(
  channel: MarketplaceChannel,
  providerStatus: string,
): boolean {
  return CONFIRMED_SALE_STATUSES[channel].has(providerStatus);
}

export function isCancelledOrReturnStatus(
  channel: MarketplaceChannel,
  providerStatus: string,
): boolean {
  return CANCELLED_OR_RETURN_STATUSES[channel].has(providerStatus);
}

export function confirmableStatusesFor(channel: MarketplaceChannel): string[] {
  return [...CONFIRMED_SALE_STATUSES[channel]].sort();
}
