import type { MarketplaceFeeQuote, PricingContext } from "@/schemas/pricing";

import { getMarketplaceAdapter } from "./registry";
import type { AdapterFailure, MarketplaceChannel } from "./types";

/**
 * Seam between the product fee simulator (T06) and live marketplace quotes (T08–T10).
 *
 * Intended wiring when a store is connected and its adapter is available:
 * 1. Resolve the store channel + decrypted credentials (access token + extras).
 * 2. Call `quoteMarketplaceFees` with the same PricingContext/sale price used in the simulator.
 * 3. Pass the returned `MarketplaceFeeQuote` into `calculatePricing` / `suggestPrice`.
 * 4. If the adapter is unavailable or the quote fails, keep using the configured fee-rule fallback
 *    already handled by `@/services/pricing` (do not invent a successful live quote).
 *
 * This helper stays free of DB/crypto so unit tests and the simulator can stub adapters.
 */
export async function quoteMarketplaceFees(input: {
  channel: MarketplaceChannel;
  context: PricingContext;
  salePriceCents: number;
  accessToken: string;
  extras?: Record<string, string>;
}): Promise<MarketplaceFeeQuote | AdapterFailure> {
  const adapter = getMarketplaceAdapter(input.channel);
  const result = await adapter.calculateFees({
    context: input.context,
    salePriceCents: input.salePriceCents,
    accessToken: input.accessToken,
    extras: input.extras,
  });

  if (!result.ok) return result;
  return result.quote;
}
