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

/** Keep large TikTok IDs as strings — never Number(). */
function idText(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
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

function partyFromRecipient(order: Record<string, unknown>): NormalizedOrderParty | undefined {
  const recipient =
    asRecord(order.recipient_address)
    || asRecord(order.shipping_address)
    || asRecord(asRecord(order.recipient)?.address)
    || asRecord(order.recipient);
  if (!recipient) return undefined;

  const party: NormalizedOrderParty = {};
  const name =
    text(recipient.name)
    || text(recipient.full_address_name)
    || text(order.cpf_name)
    || text(asRecord(order.recipient)?.name);
  if (name) party.name = name;

  const taxId =
    text(recipient.tax_id)
    || text(recipient.cpf)
    || text(order.cpf)
    || text(order.buyer_cpf);
  if (taxId) party.taxId = taxId;

  const phone = text(recipient.phone_number) || text(recipient.phone);
  if (phone) party.phone = phone;
  const city = text(recipient.city) || text(asRecord(recipient.district_info)?.city);
  if (city) party.city = city;
  const state = text(recipient.state) || text(recipient.region_code);
  if (state) party.state = state;
  const postalCode = text(recipient.postal_code) || text(recipient.zipcode);
  if (postalCode) party.postalCode = postalCode;
  const country = text(recipient.region_code) || text(recipient.country);
  if (country) party.country = country;

  return Object.keys(party).length ? party : undefined;
}

function partyFromBuyer(order: Record<string, unknown>): NormalizedOrderParty | undefined {
  const buyer = asRecord(order.buyer_info) || asRecord(order.buyer);
  const party: NormalizedOrderParty = {};
  const name = text(buyer?.buyer_nickname) || text(buyer?.name) || text(order.buyer_email);
  if (name) party.name = name;
  const email = text(buyer?.email) || text(order.buyer_email);
  if (email) party.email = email;
  const taxId = text(order.cpf) || text(buyer?.tax_id);
  if (taxId) party.taxId = taxId;
  return Object.keys(party).length ? party : undefined;
}

function normalizeLines(order: Record<string, unknown>): NormalizedOrderLine[] {
  const items = asArray(order.line_items).length
    ? asArray(order.line_items)
    : asArray(order.item_list);
  return items.flatMap((raw, index) => {
    const item = asRecord(raw);
    if (!item) return [];
    const quantity =
      typeof item.quantity === "number"
        ? item.quantity
        : Number(item.quantity ?? item.sku_count ?? 1);
    const unitPriceCents =
      moneyToCents(item.sale_price)
      || moneyToCents(asRecord(item.sale_price)?.amount)
      || moneyToCents(item.original_price)
      || moneyToCents(asRecord(item.original_price)?.amount);
    const externalItemId =
      idText(item.product_id) || idText(item.item_id) || idText(item.sku_id);
    if (!externalItemId || !Number.isFinite(quantity) || quantity <= 0 || unitPriceCents === undefined) {
      return [];
    }
    const line: NormalizedOrderLine = {
      externalLineId:
        idText(item.id)
        || idText(item.order_line_id)
        || `${externalItemId}:${index}`,
      externalItemId,
      quantity,
      unitPriceCents,
    };
    const variationId = idText(item.sku_id);
    if (variationId) line.externalVariationId = variationId;
    const title = text(item.product_name) || text(item.sku_name) || text(item.seller_sku);
    if (title) line.title = title;
    return [line];
  });
}

function collectPackageIds(order: Record<string, unknown>): string[] {
  const packages = asArray(order.packages);
  const ids: string[] = [];
  for (const entry of packages) {
    const row = asRecord(entry);
    const id = idText(row?.id) || idText(row?.package_id);
    if (id) ids.push(id);
  }
  return ids;
}

/**
 * Normalize a TikTok Shop order detail payload.
 * Masked buyer/recipient fields stay omitted — never invent placeholders.
 * Preserve package/order IDs, payment breakdown and raw status for T11/T13.
 * Unknown additive status values must not crash import (kept as providerStatus).
 */
export function normalizeTikTokOrder(
  raw: unknown,
): NormalizedOrder | { error: string } {
  const order = asRecord(raw);
  if (!order) return { error: "Pedido TikTok Shop inválido (payload vazio)." };

  const orderId = idText(order.id) || idText(order.order_id);
  if (!orderId) return { error: "Pedido TikTok Shop sem id." };

  const providerStatus =
    text(order.status) || text(order.order_status) || "UNKNOWN";
  const providerCreatedAt =
    unixToIso(order.create_time) || unixToIso(order.created_at);
  if (!providerCreatedAt) {
    return { error: "Pedido TikTok Shop sem create_time." };
  }

  const lines = normalizeLines(order);
  if (lines.length === 0) {
    return { error: "Pedido TikTok Shop sem itens válidos." };
  }

  const payment = asRecord(order.payment) || asRecord(order.payment_info);
  const totalAmountCents =
    moneyToCents(payment?.total_amount)
    || moneyToCents(asRecord(payment?.total_amount)?.amount)
    || moneyToCents(order.total_amount)
    || lines.reduce((sum, line) => sum + line.unitPriceCents * line.quantity, 0);

  const discountCents =
    moneyToCents(payment?.seller_discount)
    || moneyToCents(asRecord(payment?.seller_discount)?.amount)
    || moneyToCents(order.seller_discount);

  const freightCents =
    moneyToCents(payment?.shipping_fee)
    || moneyToCents(asRecord(payment?.shipping_fee)?.amount)
    || moneyToCents(order.shipping_fee);

  // platform_discount is a buyer/platform subsidy, not the seller marketplace fee.
  // Keep it in metadata.payment only. Map real commission/fee fields when present;
  // otherwise leave marketplaceFeeCents unknown (null at persist).
  const marketplaceFeeCents =
    moneyToCents(payment?.commission_fee)
    || moneyToCents(asRecord(payment?.commission_fee)?.amount)
    || moneyToCents(payment?.seller_fee)
    || moneyToCents(asRecord(payment?.seller_fee)?.amount)
    || moneyToCents(payment?.fee)
    || moneyToCents(asRecord(payment?.fee)?.amount)
    || moneyToCents(order.commission_fee)
    || moneyToCents(order.seller_fee);

  const packageIds = collectPackageIds(order);
  const metadata: Record<string, unknown> = {
    orderIds: [orderId],
  };
  if (packageIds.length) metadata.packageIds = packageIds;
  if (payment) metadata.payment = payment;
  if (order.packages !== undefined) metadata.packages = order.packages;
  if (order.need_upload_invoice !== undefined) {
    metadata.needUploadInvoice = order.need_upload_invoice;
  }
  if (order.cpf !== undefined) metadata.cpf = order.cpf;
  if (order.cpf_name !== undefined) metadata.cpfName = order.cpf_name;
  if (order.currency !== undefined) metadata.currency = order.currency;

  for (const [key, value] of Object.entries(order)) {
    if (
      key === "line_items"
      || key === "item_list"
      || key === "id"
      || key === "order_id"
      || key === "status"
      || key === "order_status"
      || key === "create_time"
      || key === "update_time"
      || key === "payment"
      || key === "packages"
      || key === "recipient_address"
      || key === "shipping_address"
      || key === "buyer_info"
    ) {
      continue;
    }
    if (!(key in metadata)) metadata[key] = value;
  }

  const normalized: NormalizedOrder = {
    externalOrderId: orderId,
    channel: "tiktok_shop",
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
  const currency =
    text(order.currency)
    || text(asRecord(payment?.total_amount)?.currency)
    || text(payment?.currency);
  if (currency) normalized.currency = currency;

  const buyer = partyFromBuyer(order);
  if (buyer) normalized.buyer = buyer;
  const recipient = partyFromRecipient(order);
  if (recipient) normalized.recipient = recipient;

  return normalized;
}
