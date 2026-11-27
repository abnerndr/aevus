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

function unixToIso(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return new Date(value * 1000).toISOString();
  }
  if (typeof value === "string" && value.trim()) {
    const asNum = Number(value);
    if (Number.isFinite(asNum) && asNum > 1_000_000_000) {
      return new Date(asNum * 1000).toISOString();
    }
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) return new Date(parsed).toISOString();
  }
  return undefined;
}

function partyFromBuyer(order: Record<string, unknown>): NormalizedOrderParty | undefined {
  const party: NormalizedOrderParty = {};
  const name = text(order.buyer_username) ?? text(asRecord(order.buyer)?.username);
  if (name) party.name = name;

  const fiscal = asRecord(order.buyer_cpf_id) ?? asRecord(order.invoice_data);
  const taxId =
    text(order.buyer_cpf_id)
    ?? text(fiscal?.buyer_cpf_id)
    ?? text(fiscal?.tax_id)
    ?? text(fiscal?.cpf)
    ?? text(fiscal?.cnpj);
  if (taxId) party.taxId = taxId;

  const email = text(order.buyer_email) ?? text(asRecord(order.buyer)?.email);
  if (email) party.email = email;

  const phone = text(order.buyer_phone) ?? text(asRecord(order.buyer)?.phone);
  if (phone) party.phone = phone;

  return Object.keys(party).length ? party : undefined;
}

function partyFromRecipient(order: Record<string, unknown>): NormalizedOrderParty | undefined {
  const address =
    asRecord(order.recipient_address)
    ?? asRecord(order.shipping_address)
    ?? asRecord(asRecord(order.invoice_data)?.recipient_address);
  if (!address) return undefined;

  const party: NormalizedOrderParty = {};
  const name = text(address.name) ?? text(order.recipient_name);
  if (name) party.name = name;
  const taxId = text(address.tax_id) ?? text(address.cpf) ?? text(address.cnpj);
  if (taxId) party.taxId = taxId;
  const phone = text(address.phone);
  if (phone) party.phone = phone;
  const city = text(address.city);
  if (city) party.city = city;
  const state = text(address.state);
  if (state) party.state = state;
  const postalCode = text(address.zipcode) ?? text(address.zip_code);
  if (postalCode) party.postalCode = postalCode;
  const country = text(address.region) ?? text(address.country);
  if (country) party.country = country;

  return Object.keys(party).length ? party : undefined;
}

function normalizeLines(order: Record<string, unknown>): NormalizedOrderLine[] {
  return asArray(order.item_list).flatMap((raw, index) => {
    const item = asRecord(raw);
    if (!item) return [];
    const quantity = typeof item.model_quantity_purchased === "number"
      ? item.model_quantity_purchased
      : Number(item.model_quantity_purchased ?? item.quantity_purchased ?? item.quantity);
    const unitPriceCents =
      moneyToCents(item.model_discounted_price)
      ?? moneyToCents(item.model_original_price)
      ?? moneyToCents(item.item_price);
    const externalItemId =
      text(item.item_id) ?? (item.item_id != null ? String(item.item_id) : undefined);
    if (!externalItemId || !Number.isFinite(quantity) || quantity <= 0 || unitPriceCents === undefined) {
      return [];
    }
    const line: NormalizedOrderLine = {
      externalLineId:
        text(item.order_item_id)
        ?? text(item.item_id && item.model_id ? `${item.item_id}:${item.model_id}` : undefined)
        ?? `${externalItemId}:${index}`,
      externalItemId,
      quantity,
      unitPriceCents,
    };
    const variationId =
      text(item.model_id) ?? (item.model_id != null ? String(item.model_id) : undefined);
    if (variationId) line.externalVariationId = variationId;
    const title = text(item.item_name) ?? text(item.model_name);
    if (title) line.title = title;
    return [line];
  });
}

/**
 * Normalize a Shopee order detail payload.
 * Masked buyer/recipient fields stay omitted (unknown) — never invent placeholders.
 * Preserves discounts, buyer freight and invoice_data in metadata for T11/T13.
 */
export function normalizeShopeeOrder(
  raw: unknown,
): NormalizedOrder | { error: string } {
  const order = asRecord(raw);
  if (!order) return { error: "Pedido Shopee inválido (payload vazio)." };

  const orderSn = text(order.order_sn);
  if (!orderSn) return { error: "Pedido Shopee sem order_sn." };

  const providerStatus = text(order.order_status) ?? text(order.status) ?? "UNKNOWN";
  const providerCreatedAt =
    unixToIso(order.create_time) ?? unixToIso(order.created_at);
  if (!providerCreatedAt) {
    return { error: "Pedido Shopee sem create_time." };
  }

  const lines = normalizeLines(order);
  if (lines.length === 0) {
    return { error: "Pedido Shopee sem itens válidos." };
  }

  const totalAmountCents =
    moneyToCents(order.total_amount)
    ?? moneyToCents(asRecord(order.payment_info)?.total_amount)
    ?? lines.reduce((sum, line) => sum + line.unitPriceCents * line.quantity, 0);

  const discountCents =
    moneyToCents(order.seller_discount)
    ?? moneyToCents(order.voucher_from_seller)
    ?? moneyToCents(asRecord(order.payment_info)?.seller_discount);

  const freightCents =
    moneyToCents(order.actual_shipping_fee)
    ?? moneyToCents(order.buyer_paid_shipping_fee)
    ?? moneyToCents(order.estimated_shipping_fee)
    ?? moneyToCents(asRecord(order.payment_info)?.buyer_paid_shipping_fee);

  const marketplaceFeeCents =
    moneyToCents(order.commission_fee)
    ?? moneyToCents(asRecord(order.payment_info)?.commission_fee);

  const metadata: Record<string, unknown> = {
    orderSn,
  };

  const invoiceData = asRecord(order.invoice_data);
  if (invoiceData) metadata.invoiceData = invoiceData;

  if (order.package_list !== undefined) metadata.packageList = order.package_list;
  if (order.checkout_shipping_carrier !== undefined) {
    metadata.checkoutShippingCarrier = order.checkout_shipping_carrier;
  }
  if (order.payment_method !== undefined) metadata.paymentMethod = order.payment_method;
  if (order.currency !== undefined) metadata.currency = order.currency;
  // Preserve unexpected provider keys consumers may need later.
  for (const [key, value] of Object.entries(order)) {
    if (
      key === "item_list"
      || key === "order_sn"
      || key === "order_status"
      || key === "create_time"
      || key === "update_time"
      || key === "total_amount"
      || key === "invoice_data"
      || key === "buyer_username"
      || key === "recipient_address"
      || key === "seller_discount"
      || key === "actual_shipping_fee"
      || key === "buyer_paid_shipping_fee"
    ) {
      continue;
    }
    if (!(key in metadata)) metadata[key] = value;
  }

  const normalized: NormalizedOrder = {
    externalOrderId: orderSn,
    channel: "shopee",
    providerStatus,
    providerCreatedAt,
    lines,
    totalAmountCents,
    metadata,
  };

  const updated = unixToIso(order.update_time);
  if (updated) normalized.providerUpdatedAt = updated;
  if (discountCents !== undefined) normalized.discountCents = discountCents;
  if (freightCents !== undefined) normalized.freightCents = freightCents;
  if (marketplaceFeeCents !== undefined) normalized.marketplaceFeeCents = marketplaceFeeCents;
  const currency = text(order.currency);
  if (currency) normalized.currency = currency;

  const buyer = partyFromBuyer(order);
  if (buyer) normalized.buyer = buyer;
  const recipient = partyFromRecipient(order);
  if (recipient) normalized.recipient = recipient;

  return normalized;
}
