import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { createShopeeAdapter } from "./adapter";
import { createShopeeClient } from "./client";
import type { ShopeeConfig } from "./config";
import type { ShopeeHttpRequest, ShopeeHttpResponse, ShopeeHttpTransport } from "./http";
import { isAuthorizedNfeProcXml } from "./invoice-xml";
import {
  missingRequiredAttributes,
  normalizeCategoryAttributes,
} from "./category-attributes";
import { normalizeShopeeOrder } from "./normalize-order";
import {
  buildPublicSignBase,
  buildShopSignBase,
  signPublicRequest,
  signShopRequest,
} from "./sign";

const config: ShopeeConfig = {
  partnerId: "12345",
  partnerKey: "test_partner_key_xyz",
  redirectUri: "https://app.example.test/api/integracoes/shopee/callback",
  apiBaseUrl: "https://partner.shopee.test",
  authBaseUrl: "https://open.shopee.test/auth",
  allowInvoiceUpload: true,
};

/** Hand-derived fixed HMAC vectors (independent of the signer under test). */
const FIXED_PUBLIC_HEX =
  "1e51aefa17b6274799228a48664e59f679c9033015453f911ed87654b0c59293";
const FIXED_SHOP_HEX =
  "3ae530ec8b9dc1eccb49aea3e728116a0ff679e71023e05f88a39534fae4695f";

function jsonResponse(
  status: number,
  body: unknown,
  headerMap: Record<string, string> = {},
): ShopeeHttpResponse {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return {
    status,
    headers: {
      get(name: string) {
        const target = name.toLowerCase();
        for (const [key, value] of Object.entries(headerMap)) {
          if (key.toLowerCase() === target) return value;
        }
        return null;
      },
    },
    text: async () => text,
    json: async () => (typeof body === "string" ? JSON.parse(body) : body),
  };
}

function mockTransport(
  handler: (request: ShopeeHttpRequest) => ShopeeHttpResponse | Promise<ShopeeHttpResponse>,
): ShopeeHttpTransport {
  return async (request) => handler(request);
}

describe("Shopee HMAC-SHA256 signatures", () => {
  it("matches fixed public and shop vectors", () => {
    const publicBase = buildPublicSignBase(12345, "/api/v2/auth/token/get", 1600000000);
    expect(publicBase).toBe("12345/api/v2/auth/token/get1600000000");
    expect(
      signPublicRequest({
        partnerId: 12345,
        partnerKey: "test_partner_key_xyz",
        path: "/api/v2/auth/token/get",
        timestamp: 1600000000,
      }),
    ).toBe(FIXED_PUBLIC_HEX);

    const shopBase = buildShopSignBase(
      12345,
      "/api/v2/product/get_item_list",
      1600000000,
      "access-token-abc",
      67890,
    );
    expect(shopBase).toBe(
      "12345/api/v2/product/get_item_list1600000000access-token-abc67890",
    );
    expect(
      signShopRequest({
        partnerId: 12345,
        partnerKey: "test_partner_key_xyz",
        path: "/api/v2/product/get_item_list",
        timestamp: 1600000000,
        accessToken: "access-token-abc",
        shopId: 67890,
      }),
    ).toBe(FIXED_SHOP_HEX);
  });

  it("changes digest when path or body-related shop inputs change", () => {
    const a = signShopRequest({
      partnerId: 12345,
      partnerKey: "test_partner_key_xyz",
      path: "/api/v2/product/get_item_list",
      timestamp: 1600000000,
      accessToken: "access-token-abc",
      shopId: 67890,
    });
    const b = signShopRequest({
      partnerId: 12345,
      partnerKey: "test_partner_key_xyz",
      path: "/api/v2/product/get_item_list",
      timestamp: 1600000000,
      accessToken: "tampered-token",
      shopId: 67890,
    });
    expect(a).not.toBe(b);
    expect(a).toBe(FIXED_SHOP_HEX);
  });
});

describe("Shopee HTTP contracts", () => {
  it("exchanges code with public signature and loads shop info", async () => {
    const transport = mockTransport((request) => {
      if (request.url.includes("/api/v2/auth/token/get")) {
        expect(request.method).toBe("POST");
        expect(request.url).toContain("partner_id=12345");
        expect(request.url).toContain("sign=");
        expect(request.url).not.toContain("access_token=");
        const body = JSON.parse(String(request.body));
        expect(body.code).toBe("code-1");
        expect(body.shop_id).toBe(67890);
        return jsonResponse(200, {
          error: "",
          message: "",
          access_token: "access-1",
          refresh_token: "refresh-1",
          expire_in: 14400,
          shop_id: 67890,
          request_id: "req-1",
        });
      }
      if (request.url.includes("/api/v2/shop/get_shop_info")) {
        expect(request.url).toContain("access_token=access-1");
        expect(request.url).toContain("shop_id=67890");
        return jsonResponse(200, {
          error: "",
          response: { shop_name: "Loja BR", shop_id: 67890, region: "BR" },
        });
      }
      throw new Error(`unexpected ${request.url}`);
    });

    const adapter = createShopeeAdapter({
      transport,
      config,
      nowSeconds: () => 1600000000,
    });
    const result = await adapter.connect({
      authorizationCode: "code-1",
      redirectUri: config.redirectUri,
      state: "state-1",
      externalShopId: "67890",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.accessToken).toBe("access-1");
    expect(result.refreshToken).toBe("refresh-1");
    expect(result.externalShopId).toBe("67890");
    expect(result.extras?.shopId).toBe("67890");
    expect(result.expiresAt).toBeTruthy();
  });

  it("refreshes with public signature and rotating tokens", async () => {
    const transport = mockTransport((request) => {
      expect(request.url).toContain("/api/v2/auth/access_token/get");
      expect(request.url).not.toContain("access_token=");
      const body = JSON.parse(String(request.body));
      expect(body.refresh_token).toBe("refresh-old");
      expect(body.shop_id).toBe(67890);
      return jsonResponse(200, {
        error: "",
        access_token: "access-new",
        refresh_token: "refresh-new",
        expire_in: 7200,
      });
    });

    const adapter = createShopeeAdapter({ transport, config, nowSeconds: () => 1600000000 });
    const result = await adapter.refreshToken({
      refreshToken: "refresh-old",
      extras: { shopId: "67890" },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.accessToken).toBe("access-new");
    expect(result.refreshToken).toBe("refresh-new");
  });

  it("treats nonempty provider error on HTTP 200 as failure", async () => {
    const transport = mockTransport(() =>
      jsonResponse(200, {
        error: "error_auth",
        message: "Invalid access_token",
        request_id: "x",
      }),
    );
    const client = createShopeeClient({
      config,
      transport,
      nowSeconds: () => 1600000000,
    });
    const result = await client.getShopInfo("bad", 1);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("SHOPEE_PROVIDER_ERRO");
    expect(result.message).toMatch(/Invalid access_token|error_auth/i);
  });

  it("treats warning as partial failure on publish", async () => {
    const mediaFetch = vi.fn(async () => ({
      ok: true as const,
      bytes: Buffer.from([0xff, 0xd8, 0xff]),
      contentType: "image/jpeg",
    }));

    const transport = mockTransport((request) => {
      if (request.url.includes("/api/v2/product/get_attributes")) {
        return jsonResponse(200, {
          error: "",
          response: { attribute_list: [] },
        });
      }
      if (request.url.includes("/api/v2/media_space/upload_image")) {
        return jsonResponse(200, {
          error: "",
          response: { image_info: { image_id: "img-1" } },
        });
      }
      if (request.url.includes("/api/v2/logistics/get_channel_list")) {
        return jsonResponse(200, {
          error: "",
          response: {
            logistics_channel_list: [{ logistics_channel_id: 9001, enabled: true }],
          },
        });
      }
      if (request.url.includes("/api/v2/product/add_item")) {
        const body = JSON.parse(String(request.body));
        expect(body.image.image_id_list).toEqual(["img-1"]);
        expect(body.seller_stock).toEqual([{ stock: 3 }]);
        expect(body.weight).toBe(0.5);
        expect(body.condition).toBe("NEW");
        expect(body).not.toHaveProperty("normal_stock");
        return jsonResponse(200, {
          error: "",
          warning: "partial logistics failure",
          response: { item_id: 555 },
        });
      }
      throw new Error(`unexpected ${request.url}`);
    });

    const adapter = createShopeeAdapter({
      transport,
      config,
      mediaFetch,
      nowSeconds: () => 1600000000,
    });
    const result = await adapter.publishProduct({
      accessToken: "access-1",
      extras: { shopId: "67890" },
      product: {
        sku: "SKU-1",
        title: "Produto",
        salePriceCents: 1990,
        stock: 3,
        images: ["https://cdn.example.test/a.jpg"],
        weightG: 500,
        dimensions: { lengthCm: 10, widthCm: 10, heightCm: 5 },
        categoryId: "100017",
        listingType: "shopee",
      },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("SHOPEE_PUBLICACAO_PARCIAL");
  });

  it("uploads invoice as multipart with file_type 4 and does not sleep", async () => {
    const key = "352601ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789AB";
    const xml =
      `<?xml version="1.0"?><nfeProc><NFe><infNFe Id="NFe${key}"><ide><tpAmb>1</tpAmb></ide></infNFe></NFe><protNFe><infProt><chNFe>${key}</chNFe></infProt></protNFe></nfeProc>`;
    expect(key).toHaveLength(44);
    expect(isAuthorizedNfeProcXml(xml)).toBe(true);

    let sawMultipart = false;
    const transport = mockTransport((request) => {
      expect(request.url).toContain("/api/v2/order/upload_invoice_doc");
      expect(request.body).toBeInstanceOf(FormData);
      const form = request.body as FormData;
      expect(form.get("order_sn")).toBe("SN123");
      expect(form.get("file_type")).toBe("4");
      expect(form.get("file")).toBeTruthy();
      sawMultipart = true;
      return jsonResponse(200, { error: "", response: {} });
    });

    const started = Date.now();
    const adapter = createShopeeAdapter({ transport, config, nowSeconds: () => 1600000000 });
    const result = await adapter.uploadInvoice({
      accessToken: "access-1",
      extras: { shopId: "67890" },
      xml,
      target: { orderSn: "SN123" },
    });
    expect(Date.now() - started).toBeLessThan(2000);
    expect(sawMultipart).toBe(true);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.accepted).toBe(true);
  });

  it("paginates orders and preserves discounts, freight and invoice_data", async () => {
    const transport = mockTransport((request) => {
      if (request.url.includes("/api/v2/order/get_order_list")) {
        expect(request.url).toContain("cursor=");
        return jsonResponse(200, {
          error: "",
          response: {
            more: true,
            next_cursor: "cursor-2",
            order_list: [{ order_sn: "SN-1" }],
          },
        });
      }
      if (request.url.includes("/api/v2/order/get_order_detail")) {
        expect(request.url).toContain("invoice_data");
        return jsonResponse(200, {
          error: "",
          response: {
            order_list: [
              {
                order_sn: "SN-1",
                order_status: "READY_TO_SHIP",
                create_time: 1700000000,
                update_time: 1700001000,
                total_amount: 89.9,
                seller_discount: 5,
                buyer_paid_shipping_fee: 12.5,
                currency: "BRL",
                invoice_data: { status: "INVOICE_PENDING" },
                item_list: [
                  {
                    item_id: 11,
                    model_id: 22,
                    item_name: "Camiseta",
                    model_quantity_purchased: 1,
                    model_discounted_price: 89.9,
                  },
                ],
              },
            ],
          },
        });
      }
      throw new Error(`unexpected ${request.url}`);
    });

    const adapter = createShopeeAdapter({ transport, config, nowSeconds: () => 1600000000 });
    const result = await adapter.fetchOrders({
      accessToken: "access-1",
      extras: { shopId: "67890" },
      pageToken: "cursor-1",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.nextPageToken).toBe("cursor-2");
    expect(result.orders).toHaveLength(1);
    expect(result.orders[0].discountCents).toBe(500);
    expect(result.orders[0].freightCents).toBe(1250);
    expect(result.orders[0].metadata.invoiceData).toEqual({ status: "INVOICE_PENDING" });
    expect(result.orders[0].buyer?.taxId).toBeUndefined();
  });

  it("is available with injected transport", () => {
    const adapter = createShopeeAdapter({
      transport: mockTransport(() => jsonResponse(200, { error: "" })),
      config,
    });
    expect(adapter.available).toBe(true);
    expect(adapter.channel).toBe("shopee");
  });
});

describe("Shopee SSRF-safe media fetch", () => {
  it("rejects private, loopback and link-local URLs", async () => {
    const { fetchSafeMediaBytes } = await import("./media-fetch");
    for (const url of [
      "http://127.0.0.1/img.jpg",
      "http://localhost/img.jpg",
      "http://169.254.169.254/latest/meta-data",
      "http://10.0.0.5/a.png",
      "http://[::1]/a.png",
    ]) {
      const result = await fetchSafeMediaBytes(url);
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(result.code).toMatch(/SHOPEE_MEDIA_/);
    }
  });
});

describe("Shopee normalize helpers", () => {
  it("keeps masked fields unknown and maps attributes", () => {
    const normalized = normalizeShopeeOrder({
      order_sn: "SN-9",
      order_status: "COMPLETED",
      create_time: 1700000000,
      total_amount: 10,
      item_list: [
        {
          item_id: 1,
          model_quantity_purchased: 1,
          model_discounted_price: 10,
        },
      ],
    });
    expect("error" in normalized).toBe(false);
    if ("error" in normalized) return;
    expect(normalized.buyer).toBeUndefined();
    expect(normalized.recipient).toBeUndefined();

    const fields = normalizeCategoryAttributes({
      attribute_list: [
        {
          attribute_id: 1000,
          display_attribute_name: "Marca",
          is_mandatory: true,
          attribute_value_list: [{ value_id: 1, display_value_name: "Aevus" }],
        },
      ],
    });
    expect(missingRequiredAttributes(fields, {})).toHaveLength(1);
    expect(missingRequiredAttributes(fields, { "1000": "Aevus" })).toHaveLength(0);
  });

  it("maps Shopee TEXT_FILED typo to TEXT_FIELD for UI", () => {
    const fields = normalizeCategoryAttributes({
      attribute_list: [
        {
          attribute_id: 42,
          display_attribute_name: "Texto",
          input_type: "TEXT_FILED",
          is_mandatory: false,
        },
        {
          attribute_id: 43,
          display_attribute_name: "Livre",
          is_mandatory: false,
        },
      ],
    });
    expect(fields.map((f) => f.valueType)).toEqual(["TEXT_FIELD", "TEXT_FIELD"]);
  });
});

function publishTransport(overrides?: {
  channels?: Array<Record<string, unknown>>;
  onAddItem?: (body: Record<string, unknown>) => void;
}): ShopeeHttpTransport {
  const channels = overrides?.channels ?? [
    { logistics_channel_id: 9001, enabled: true, force_enable: false, mask_channel_id: 0 },
  ];
  return mockTransport((request) => {
    if (request.url.includes("/api/v2/product/get_attributes")) {
      return jsonResponse(200, { error: "", response: { attribute_list: [] } });
    }
    if (request.url.includes("/api/v2/logistics/get_channel_list")) {
      return jsonResponse(200, {
        error: "",
        response: { logistics_channel_list: channels },
      });
    }
    if (request.url.includes("/api/v2/product/add_item")) {
      const body = JSON.parse(String(request.body)) as Record<string, unknown>;
      overrides?.onAddItem?.(body);
      return jsonResponse(200, { error: "", response: { item_id: 777 } });
    }
    throw new Error(`unexpected ${request.url}`);
  });
}

const basePublishProduct = {
  sku: "SKU-1",
  title: "Produto",
  salePriceCents: 1990,
  stock: 3,
  images: ["shopee-image:img-1"],
  weightG: 500,
  dimensions: { lengthCm: 10, widthCm: 10, heightCm: 5 },
  categoryId: "100017",
  listingType: "shopee",
};

describe("Shopee publish fail-closed corrections (T09 R1)", () => {
  it("only includes seller-enabled logistics (enabled or force_enable), never id-only", async () => {
    let captured: Record<string, unknown> | undefined;
    const adapter = createShopeeAdapter({
      transport: publishTransport({
        channels: [
          {
            logistics_channel_id: 1,
            enabled: false,
            force_enable: false,
            mask_channel_id: 0,
          },
          {
            logistics_channel_id: 2,
            enabled: true,
            force_enable: false,
            mask_channel_id: 0,
          },
          {
            logistics_channel_id: 3,
            enabled: false,
            force_enable: true,
            mask_channel_id: 99,
          },
          {
            logistics_channel_id: 4,
            enabled: false,
            force_enable: false,
            mask_channel_id: 50,
          },
        ],
        onAddItem: (body) => {
          captured = body;
        },
      }),
      config,
      nowSeconds: () => 1600000000,
    });

    const result = await adapter.publishProduct({
      accessToken: "access-1",
      extras: { shopId: "67890" },
      product: basePublishProduct,
    });
    expect(result.ok).toBe(true);
    expect(captured?.logistic_info).toEqual([
      { logistic_id: 2, enabled: true },
      { logistic_id: 3, enabled: true },
    ]);
  });

  it("fails closed when no seller-enabled logistics exist", async () => {
    const adapter = createShopeeAdapter({
      transport: publishTransport({
        channels: [
          {
            logistics_channel_id: 9,
            enabled: false,
            force_enable: false,
            mask_channel_id: 1,
          },
        ],
      }),
      config,
      nowSeconds: () => 1600000000,
    });
    const result = await adapter.publishProduct({
      accessToken: "access-1",
      extras: { shopId: "67890" },
      product: basePublishProduct,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("SHOPEE_LOGISTICA_OBRIGATORIA");
  });

  it("uses logisticInfo from publicationMetadata when provided by UI", async () => {
    let captured: Record<string, unknown> | undefined;
    const adapter = createShopeeAdapter({
      transport: publishTransport({
        channels: [
          {
            logistics_channel_id: 9001,
            enabled: true,
            force_enable: false,
            mask_channel_id: 0,
          },
        ],
        onAddItem: (body) => {
          captured = body;
        },
      }),
      config,
      nowSeconds: () => 1600000000,
    });
    const result = await adapter.publishProduct({
      accessToken: "access-1",
      extras: { shopId: "67890" },
      product: {
        ...basePublishProduct,
        publicationMetadata: {
          logisticInfo: [{ logistic_id: 4242, enabled: true }],
        },
      },
    });
    expect(result.ok).toBe(true);
    expect(captured?.logistic_info).toEqual([{ logistic_id: 4242, enabled: true }]);
  });

  it("fails closed when weight is missing or invalid (no fabricated 0.3 kg)", async () => {
    const adapter = createShopeeAdapter({
      transport: publishTransport(),
      config,
      nowSeconds: () => 1600000000,
    });
    for (const weightG of [undefined, 0, -1] as const) {
      const result = await adapter.publishProduct({
        accessToken: "access-1",
        extras: { shopId: "67890" },
        product: { ...basePublishProduct, weightG },
      });
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(result.code).toBe("SHOPEE_PESO_OBRIGATORIO");
      expect(result.message).toMatch(/peso/i);
    }
  });

  it("fails closed when dimensions are missing", async () => {
    const adapter = createShopeeAdapter({
      transport: publishTransport(),
      config,
      nowSeconds: () => 1600000000,
    });
    const result = await adapter.publishProduct({
      accessToken: "access-1",
      extras: { shopId: "67890" },
      product: { ...basePublishProduct, dimensions: undefined },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("SHOPEE_DIMENSOES_OBRIGATORIAS");
  });
});

describe("Shopee order import partial failures (T09 R1)", () => {
  it("does not return silent success when some orders fail normalize", async () => {
    const transport = mockTransport((request) => {
      if (request.url.includes("/api/v2/order/get_order_list")) {
        return jsonResponse(200, {
          error: "",
          response: {
            more: false,
            order_list: [{ order_sn: "SN-OK" }, { order_sn: "SN-BAD" }],
          },
        });
      }
      if (request.url.includes("/api/v2/order/get_order_detail")) {
        return jsonResponse(200, {
          error: "",
          response: {
            order_list: [
              {
                order_sn: "SN-OK",
                order_status: "READY_TO_SHIP",
                create_time: 1700000000,
                total_amount: 10,
                item_list: [
                  {
                    item_id: 1,
                    model_quantity_purchased: 1,
                    model_discounted_price: 10,
                  },
                ],
              },
              {
                // missing order_sn / required fields → normalize failure
                order_status: "READY_TO_SHIP",
                create_time: 1700000000,
                total_amount: 10,
                item_list: [],
              },
            ],
          },
        });
      }
      throw new Error(`unexpected ${request.url}`);
    });

    const adapter = createShopeeAdapter({ transport, config, nowSeconds: () => 1600000000 });
    const result = await adapter.fetchOrders({
      accessToken: "access-1",
      extras: { shopId: "67890" },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toMatch(/SHOPEE_PEDIDOS_/);
    expect(result.message).toMatch(/normaliz/i);
  });

  it("treats provider warning on order list/detail as failure", async () => {
    const transport = mockTransport((request) => {
      if (request.url.includes("/api/v2/order/get_order_list")) {
        return jsonResponse(200, {
          error: "",
          warning: "order list truncated",
          response: { more: false, order_list: [{ order_sn: "SN-1" }] },
        });
      }
      throw new Error(`unexpected ${request.url}`);
    });
    const adapter = createShopeeAdapter({ transport, config, nowSeconds: () => 1600000000 });
    const result = await adapter.fetchOrders({
      accessToken: "access-1",
      extras: { shopId: "67890" },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("SHOPEE_PEDIDOS_PARCIAIS");
    expect(result.message).toMatch(/aviso|parcial|warning/i);
  });
});
