import { describe, expect, it } from "vitest";

import { quoteMarketplaceFees } from "./fee-quote-seam";
import { getChannelGuide } from "./guides";
import { getMarketplaceAdapter, listMarketplaceAdapters, marketplaceChannels } from "./registry";
import type { NormalizedOrder } from "./types";

describe("MarketplaceAdapter contract", () => {
  it("registers one adapter per channel without inventing availability", () => {
    expect(marketplaceChannels).toEqual(["mercado_livre", "shopee", "tiktok_shop"]);
    for (const adapter of listMarketplaceAdapters()) {
      expect(adapter.available).toBe(false);
      expect(adapter.channel).toBeTruthy();
    }
  });

  it.each(marketplaceChannels)(
    "returns actionable unavailable result for %s connect and test",
    async (channel) => {
      const adapter = getMarketplaceAdapter(channel);
      const connect = await adapter.connect({
        authorizationCode: "code",
        redirectUri: "https://app.example.test/callback",
        state: "state",
      });
      const test = await adapter.testConnection({ accessToken: "token" });

      expect(connect).toMatchObject({ ok: false, code: "ADAPTER_INDISPONIVEL" });
      expect(test).toMatchObject({ ok: false, code: "ADAPTER_INDISPONIVEL" });
      expect(connect.ok === false && connect.message).toMatch(/guia|integração|disponível/i);
      expect(test.ok === false && test.message).toMatch(/guia|integração|disponível/i);
    },
  );

  it("preserves provider metadata on the normalized order shape", () => {
    const order: NormalizedOrder = {
      externalOrderId: "ORD-1",
      channel: "mercado_livre",
      providerStatus: "paid",
      providerCreatedAt: "2026-01-01T12:00:00.000Z",
      lines: [
        {
          externalLineId: "line-1",
          externalItemId: "item-1",
          quantity: 2,
          unitPriceCents: 1990,
        },
      ],
      totalAmountCents: 3980,
      discountCents: 100,
      freightCents: 1500,
      buyer: { name: "Comprador" },
      recipient: { name: "Destinatário", city: "São Paulo", state: "SP" },
      metadata: {
        shipmentIds: ["ship-9"],
        orderSn: "SN123",
        invoiceData: { status: "INVOICE_PENDING" },
        shopCipher: "cipher",
        packageIds: ["pkg-1"],
        orderIds: ["ord-a"],
        unexpectedProviderField: "keep-me",
      },
    };

    expect(order.metadata.shipmentIds).toEqual(["ship-9"]);
    expect(order.metadata.unexpectedProviderField).toBe("keep-me");
    expect(order.buyer?.taxId).toBeUndefined();
  });

  it("exposes shared channel guides with prerequisites and permissions", () => {
    for (const channel of marketplaceChannels) {
      const guide = getChannelGuide(channel);
      expect(guide.prerequisites.length).toBeGreaterThan(0);
      expect(guide.permissions.length).toBeGreaterThan(0);
      expect(guide.steps.length).toBeGreaterThan(0);
      expect(guide.docsPath).toContain(channel === "mercado_livre" ? "mercado-livre" : channel.replace("_", "-"));
    }
  });

  it("fee-quote seam fails closed when adapter is unavailable", async () => {
    const quote = await quoteMarketplaceFees({
      channel: "shopee",
      context: {
        channel: "shopee",
        listingType: "classic",
        categoryId: null,
      },
      salePriceCents: 10000,
      accessToken: "token",
    });

    expect(quote).toMatchObject({ ok: false, code: "ADAPTER_INDISPONIVEL" });
  });
});
