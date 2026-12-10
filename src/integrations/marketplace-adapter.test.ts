import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { quoteMarketplaceFees } from "./fee-quote-seam";
import { getChannelGuide } from "./guides";
import { getMarketplaceAdapter, listMarketplaceAdapters, marketplaceChannels } from "./registry";
import type { NormalizedOrder } from "./types";

describe("MarketplaceAdapter contract", () => {
  it("registers one adapter per channel; ML, Shopee and TikTok available", () => {
    expect(marketplaceChannels).toEqual(["mercado_livre", "shopee", "tiktok_shop"]);
    expect(getMarketplaceAdapter("mercado_livre").available).toBe(true);
    expect(getMarketplaceAdapter("shopee").available).toBe(true);
    expect(getMarketplaceAdapter("tiktok_shop").available).toBe(true);
    expect(listMarketplaceAdapters()).toHaveLength(3);
  });

  it("TikTok connect fails closed with Portuguese message when credentials are missing", async () => {
    const previousKey = process.env.TIKTOK_SHOP_APP_KEY;
    const previousSecret = process.env.TIKTOK_SHOP_APP_SECRET;
    const previousService = process.env.TIKTOK_SHOP_SERVICE_ID;
    delete process.env.TIKTOK_SHOP_APP_KEY;
    delete process.env.TIKTOK_SHOP_APP_SECRET;
    delete process.env.TIKTOK_SHOP_SERVICE_ID;

    const { createTikTokShopAdapter } = await import("./tiktok-shop/adapter");
    const adapter = createTikTokShopAdapter();
    const result = await adapter.connect({
      authorizationCode: "code",
      redirectUri: "https://app.example.test/callback",
      state: "state",
    });
    expect(result).toMatchObject({ ok: false, code: "TIKTOK_NAO_CONFIGURADO" });
    expect(result.ok === false && result.message).toMatch(
      /TIKTOK_SHOP_APP_KEY|APP_SECRET|SERVICE_ID|Configure/i,
    );

    if (previousKey === undefined) delete process.env.TIKTOK_SHOP_APP_KEY;
    else process.env.TIKTOK_SHOP_APP_KEY = previousKey;
    if (previousSecret === undefined) delete process.env.TIKTOK_SHOP_APP_SECRET;
    else process.env.TIKTOK_SHOP_APP_SECRET = previousSecret;
    if (previousService === undefined) delete process.env.TIKTOK_SHOP_SERVICE_ID;
    else process.env.TIKTOK_SHOP_SERVICE_ID = previousService;
  });

  it("Shopee connect fails closed with Portuguese message when credentials are missing", async () => {
    const previousId = process.env.SHOPEE_PARTNER_ID;
    const previousKey = process.env.SHOPEE_PARTNER_KEY;
    delete process.env.SHOPEE_PARTNER_ID;
    delete process.env.SHOPEE_PARTNER_KEY;

    const { createShopeeAdapter } = await import("./shopee/adapter");
    const adapter = createShopeeAdapter();
    const result = await adapter.connect({
      authorizationCode: "code",
      redirectUri: "https://app.example.test/callback",
      state: "state",
      externalShopId: "1",
    });
    expect(result).toMatchObject({ ok: false, code: "SHOPEE_NAO_CONFIGURADO" });
    expect(result.ok === false && result.message).toMatch(/SHOPEE_PARTNER_ID|PARTNER_KEY|Configure/i);

    if (previousId === undefined) delete process.env.SHOPEE_PARTNER_ID;
    else process.env.SHOPEE_PARTNER_ID = previousId;
    if (previousKey === undefined) delete process.env.SHOPEE_PARTNER_KEY;
    else process.env.SHOPEE_PARTNER_KEY = previousKey;
  });

  it("ML connect fails closed with Portuguese message when credentials are missing", async () => {
    const previousId = process.env.ML_APP_ID;
    const previousSecret = process.env.ML_CLIENT_SECRET;
    delete process.env.ML_APP_ID;
    delete process.env.ML_CLIENT_SECRET;

    const { createMercadoLivreAdapter } = await import("./mercadolivre/adapter");
    const adapter = createMercadoLivreAdapter();
    const result = await adapter.connect({
      authorizationCode: "code",
      redirectUri: "https://app.example.test/callback",
      state: "state",
    });
    expect(result).toMatchObject({ ok: false, code: "ML_NAO_CONFIGURADO" });
    expect(result.ok === false && result.message).toMatch(/ML_APP_ID|CLIENT_SECRET|Configure/i);

    if (previousId === undefined) delete process.env.ML_APP_ID;
    else process.env.ML_APP_ID = previousId;
    if (previousSecret === undefined) delete process.env.ML_CLIENT_SECRET;
    else process.env.ML_CLIENT_SECRET = previousSecret;
  });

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

  it("exposes shared channel guides with prerequisites, permissions and official links", () => {
    for (const channel of marketplaceChannels) {
      const guide = getChannelGuide(channel);
      expect(guide.prerequisites.length).toBeGreaterThan(0);
      expect(guide.permissions.length).toBeGreaterThan(0);
      expect(guide.steps.length).toBeGreaterThan(0);
      expect(guide.officialLinks.length).toBeGreaterThan(0);
      for (const link of guide.officialLinks) {
        expect(link.url).toMatch(/^https:\/\//);
        expect(link.label.length).toBeGreaterThan(0);
      }
      expect(guide.prerequisites.some((item) => /plataforma|operador/i.test(item))).toBe(true);
      expect(guide.docsPath).toContain(channel === "mercado_livre" ? "mercado-livre" : channel.replace("_", "-"));
    }
  });

  it("fee-quote seam returns honest TikTok fallback when API quote is unavailable", async () => {
    const quote = await quoteMarketplaceFees({
      channel: "tiktok_shop",
      context: {
        channel: "tiktok_shop",
        listingType: "classic",
        categoryId: null,
      },
      salePriceCents: 10000,
      accessToken: "token",
    });

    expect(quote).toMatchObject({ ok: false, code: "TIKTOK_COTACAO_INDISPONIVEL" });
  });

  it("fee-quote seam returns honest Shopee fallback when API quote is unavailable", async () => {
    const quote = await quoteMarketplaceFees({
      channel: "shopee",
      context: {
        channel: "shopee",
        listingType: "classic",
        categoryId: null,
      },
      salePriceCents: 10000,
      accessToken: "token",
      extras: { shopId: "1" },
    });

    expect(quote).toMatchObject({ ok: false, code: "SHOPEE_COTACAO_INDISPONIVEL" });
  });
});
