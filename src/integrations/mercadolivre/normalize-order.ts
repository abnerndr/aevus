import type { NormalizedOrder, NormalizedOrderLine, NormalizedOrderParty } from "../types";

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function moneyToCents(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.round(value * 100);
  }
  if (typeof value === "string" && value.trim() && !Number.isNaN(Number(value))) {
    return Math.round(Number(value) * 100);
  }
  return undefined;
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function partyFromBuyer(order: Record<string, unknown>): NormalizedOrderParty | undefined {
  const buyer = asRecord(order.buyer);
  if (!buyer) return undefined;
  const party: NormalizedOrderParty = {};
  const name = text(buyer.nickname) ?? text(buyer.first_name);
  if (name) party.name = name;
  const billing = asRecord(order.buyer)?.billing_info ?? asRecord(order.billing_info);
  const billingRecord = asRecord(billing);
  const taxId = text(billingRecord?.doc_number) ?? text(asRecord(buyer.billing_info)?.doc_number);
  if (taxId) party.taxId = taxId;
  const email = text(buyer.email);
  if (email) party.email = email;
  const phone = asRecord(buyer.phone);
  const phoneNumber = text(phone?.number) ?? text(phone?.area_code);
  if (phoneNumber) party.phone = phoneNumber;
  return Object.keys(party).length ? party : undefined;
}

function partyFromShipping(order: Record<string, unknown>): NormalizedOrderParty | undefined {
  const shipping = asRecord(order.shipping);
  const receiver = asRecord(shipping?.receiver_address) ?? asRecord(order.receiver_address);
  if (!receiver) return undefined;
  const party: NormalizedOrderParty = {};
  const name = text(receiver.receiver_name) ?? text(asRecord(order.shipping)?.receiver_name);
  if (name) party.name = name;
  const city = text(asRecord(receiver.city)?.name) ?? text(receiver.city);
  if (city) party.city = city;
  const state = text(asRecord(receiver.state)?.name) ?? text(receiver.state);
  if (state) party.state = state;
  const postalCode = text(receiver.zip_code);
  if (postalCode) party.postalCode = postalCode;
  const country = text(asRecord(receiver.country)?.id) ?? text(receiver.country_id);
  if (country) party.country = country;
  return Object.keys(party).length ? party : undefined;
}

function normalizeLines(order: Record<string, unknown>): NormalizedOrderLine[] {
  return asArray(order.order_items).flatMap((raw, index) => {
    const item = asRecord(raw);
    if (!item) return [];
    const itemDetail = asRecord(item.item) ?? {};
    const quantity = typeof item.quantity === "number" ? item.quantity : Number(item.quantity);
    const unitPriceCents = moneyToCents(item.unit_price) ?? moneyToCents(item.full_unit_price);
    const externalItemId = text(itemDetail.id) ?? text(item.item_id);
    if (!externalItemId || !Number.isFinite(quantity) || quantity <= 0 || unitPriceCents === undefined) {
      return [];
    }
    const line: NormalizedOrderLine = {
      externalLineId: text(item.id) ?? `${externalItemId}:${index}`,
      externalItemId,
      quantity,
      unitPriceCents,
    };
    const variationId = text(itemDetail.variation_id) ?? text(item.variation_id);
    if (variationId) line.externalVariationId = variationId;
    const title = text(itemDetail.title) ?? text(item.title);
    if (title) line.title = title;
    return [line];
  });
}

function collectShipmentIds(order: Record<string, unknown>): string[] {
  const ids = new Set<string>();
  const shipping = asRecord(order.shipping);
  const shippingId = shipping?.id;
  if (shippingId !== undefined && shippingId !== null) ids.add(String(shippingId));
  for (const raw of asArray(order.shipments)) {
    const shipment = asRecord(raw);
    if (shipment?.id !== undefined && shipment.id !== null) ids.add(String(shipment.id));
  }
  return [...ids];
}

/**
 * Maps a canonical Mercado Livre order payload into the shared NormalizedOrder contract.
 * Does not invent buyer/tax fields when the provider omits them.
 */
export function normalizeMercadoLivreOrder(
  order: Record<string, unknown>,
): NormalizedOrder | { error: string } {
  const externalOrderId = order.id !== undefined && order.id !== null ? String(order.id) : "";
  if (!externalOrderId) return { error: "Pedido do Mercado Livre sem identificador." };

  const lines = normalizeLines(order);
  if (lines.length === 0) return { error: "Pedido do Mercado Livre sem itens válidos." };

  const totalAmountCents = moneyToCents(order.total_amount) ?? moneyToCents(order.paid_amount);
  if (totalAmountCents === undefined) {
    return { error: "Pedido do Mercado Livre sem valor total." };
  }

  const providerStatus = text(order.status) ?? "unknown";
  const providerCreatedAt = text(order.date_created) ?? new Date().toISOString();
  const providerUpdatedAt = text(order.last_updated) ?? text(order.date_closed);

  const payments = asArray(order.payments).map(asRecord).filter(Boolean) as Record<string, unknown>[];
  const marketplaceFeeCents = payments
    .map((payment) => moneyToCents(payment.marketplace_fee))
    .find((value) => value !== undefined);

  const discountCents = moneyToCents(order.coupon_amount) ?? moneyToCents(order.discount);
  const freightCents = moneyToCents(asRecord(order.shipping)?.cost) ?? moneyToCents(order.shipping_cost);

  const metadata: Record<string, unknown> = {
    shipmentIds: collectShipmentIds(order),
    packId: order.pack_id ?? undefined,
    paymentIds: payments
      .map((payment) => (payment.id !== undefined && payment.id !== null ? String(payment.id) : null))
      .filter((value): value is string => Boolean(value)),
    tags: Array.isArray(order.tags) ? order.tags : undefined,
    rawStatusDetail: text(order.status_detail),
  };

  const buyer = partyFromBuyer(order);
  const recipient = partyFromShipping(order);

  const normalized: NormalizedOrder = {
    externalOrderId,
    channel: "mercado_livre",
    providerStatus,
    providerCreatedAt,
    lines,
    totalAmountCents,
    metadata,
  };

  if (providerUpdatedAt) normalized.providerUpdatedAt = providerUpdatedAt;
  if (buyer) normalized.buyer = buyer;
  if (recipient) normalized.recipient = recipient;
  if (discountCents !== undefined) normalized.discountCents = discountCents;
  if (freightCents !== undefined) normalized.freightCents = freightCents;
  if (marketplaceFeeCents !== undefined) normalized.marketplaceFeeCents = marketplaceFeeCents;
  if (text(order.currency_id)) normalized.currency = text(order.currency_id);

  return normalized;
}

export const ORDERS_RESOURCE_PATTERN = /^\/orders\/(\d+)$/;

export function parseOrdersNotificationResource(resource: unknown): string | null {
  if (typeof resource !== "string") return null;
  const match = resource.trim().match(ORDERS_RESOURCE_PATTERN);
  return match?.[1] ?? null;
}
