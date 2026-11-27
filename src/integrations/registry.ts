import { mercadoLivreAdapter } from "./mercadolivre";
import { shopeeAdapter } from "./shopee";
import { tiktokShopAdapter } from "./tiktok-shop";
import type { MarketplaceAdapter, MarketplaceChannel } from "./types";

const adapters: Record<MarketplaceChannel, MarketplaceAdapter> = {
  mercado_livre: mercadoLivreAdapter,
  shopee: shopeeAdapter,
  tiktok_shop: tiktokShopAdapter,
};

export const marketplaceChannels = Object.keys(adapters) as MarketplaceChannel[];

export function getMarketplaceAdapter(channel: MarketplaceChannel): MarketplaceAdapter {
  return adapters[channel];
}

export function listMarketplaceAdapters(): MarketplaceAdapter[] {
  return marketplaceChannels.map((channel) => adapters[channel]);
}
