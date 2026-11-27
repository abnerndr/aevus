const moneyFormat = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

const percentFormat = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 2,
});

export function formatCents(cents: number) {
  return moneyFormat.format(cents / 100);
}

export function centsToInput(cents: number) {
  return (cents / 100).toFixed(2).replace(".", ",");
}

export function bpsToPercentInput(bps: number) {
  return percentFormat.format(bps / 100);
}

export function formatMarginBps(bps: number | null) {
  return bps === null ? "—" : `${percentFormat.format(bps / 100)}%`;
}

export const channelLabels = {
  mercado_livre: "Mercado Livre",
  shopee: "Shopee",
  tiktok_shop: "TikTok Shop",
} as const;

export const listingTypeSuggestions = {
  mercado_livre: ["classic", "premium"],
  shopee: ["standard"],
  tiktok_shop: ["standard"],
} as const;
