import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { createTikTokShopAdapter } from "./adapter";
import { createTikTokShopClient } from "./client";
import type { TikTokShopConfig } from "./config";
import type { TikTokHttpRequest, TikTokHttpResponse, TikTokHttpTransport } from "./http";
import { isAuthorizedNfeProcXml } from "./invoice-xml";
import {
  missingRequiredAttributes,
  normalizeCategoryAttributes,
} from "./category-attributes";
import { normalizeTikTokOrder } from "./normalize-order";
import { buildTikTokSignBase, signTikTokRequest } from "./sign";

const config: TikTokShopConfig = {
  appKey: "appkey123",
  appSecret: "test_app_secret_xyz",
  serviceId: "service-seller-1",
  redirectUri: "https://app.example.test/api/integracoes/tiktok_shop/callback",
  apiBaseUrl: "https://open-api.tiktok.test",
  authBaseUrl: "https://auth.tiktok.test",
  authorizeBaseUrl: "https://services.tiktok.test/open/authorize",
  categoryVersion: "v1",
  allowInvoiceUpload: true,
};

/**
 * Hand-derived fixed HMAC vectors (independent of the signer under test).
 * Generated offline from the official Partner Center algorithm sample.
 */
const FIXED_WITH_BODY =
  "140d9033334e2364edf098542714d8413b9f2eea398fa413c34a2688b3bcf192";
const FIXED_NO_BODY =
  "2662d9c83bd4f5d86acf41d614e46f6271459cfb267fa2048ea9bed49913e910";
const FIXED_TAMPER_TS =
  "c8bca6134c0066992331076b0dc05cdc952de224f87382d90e1caf80e262c5ae";
const FIXED_TAMPER_BODY =
  "7c34146025d03ae3315dbc8aa238362186646fc6782c056cf202d496b040f545";

function jsonResponse(
  status: number,
  body: unknown,
  headerMap: Record<string, string> = {},
): TikTokHttpResponse {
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
  handler: (request: TikTokHttpRequest) => TikTokHttpResponse | Promise<TikTokHttpResponse>,
): TikTokHttpTransport {
  return async (request) => handler(request);
}

describe("TikTok Shop HMAC-SHA256 signatures", () => {
  it("matches fixed body/query vectors and rejects tampering", () => {
    const path = "/product/202309/products";
    const query = {
      app_key: "appkey123",
      shop_cipher: "cipherABC",
      timestamp: "1600000000",
    };
    const body = '{"title":"Produto"}';

    const base = buildTikTokSignBase({
      appSecret: "test_app_secret_xyz",
      path,
      query,
      body,
    });
    expect(base).toBe(
      "test_app_secret_xyz/product/202309/productsapp_keyappkey123shop_ciphercipherABCtimestamp1600000000{\"title\":\"Produto\"}test_app_secret_xyz",
    );

    expect(
      signTikTokRequest({
        appSecret: "test_app_secret_xyz",
        path,
        query,
        body,
      }),
    ).toBe(FIXED_WITH_BODY);

    expect(
      signTikTokRequest({
        appSecret: "test_app_secret_xyz",
        path,
        query,
      }),
    ).toBe(FIXED_NO_BODY);

    expect(
      signTikTokRequest({
        appSecret: "test_app_secret_xyz",
        path,
        query: { ...query, timestamp: "1600000001" },
        body,
      }),
    ).toBe(FIXED_TAMPER_TS);

    expect(
      signTikTokRequest({
        appSecret: "test_app_secret_xyz",
        path,
        query,
        body: '{"title":"Tampered"}',
      }),
    ).toBe(FIXED_TAMPER_BODY);

    expect(FIXED_WITH_BODY).not.toBe(FIXED_NO_BODY);
    expect(FIXED_WITH_BODY).not.toBe(FIXED_TAMPER_BODY);
  });

  it("excludes sign and access_token from the base string", () => {
    const without = buildTikTokSignBase({
      appSecret: "sec",
      path: "/x",
      query: { app_key: "a", timestamp: "1" },
    });
    const withExcluded = buildTikTokSignBase({
      appSecret: "sec",
      path: "/x",
      query: {
        app_key: "a",
        timestamp: "1",
        sign: "should-ignore",
        access_token: "should-ignore",
      },
    });
    expect(withExcluded).toBe(without);
  });
});

describe("TikTok Shop HTTP contracts", () => {
  it("exchanges authorized_code and persists shop_cipher from authorized shops", async () => {
    const transport = mockTransport((request) => {
      if (request.url.includes("/api/v2/token/get")) {
        expect(request.method).toBe("GET");
        expect(request.url).toContain("grant_type=authorized_code");
        expect(request.url).toContain("auth_code=code-1");
        expect(request.url).toContain("app_secret=");
        expect(request.headers?.["x-tts-access-token"]).toBeUndefined();
        return jsonResponse(200, {
          code: 0,
          data: {
            access_token: "access-1",
            refresh_token: "refresh-1",
            access_token_expire_in: 86400,
            granted_scopes: ["seller.product.write"],
            seller_name: "Loja BR",
          },
        });
      }
      if (request.url.includes("/authorization/202309/shops")) {
        expect(request.headers?.["x-tts-access-token"]).toBe("access-1");
        expect(request.url).toContain("sign=");
        expect(request.url).toContain("timestamp=");
        return jsonResponse(200, {
          code: 0,
          data: {
            shops: [
              {
                id: "9007199254740993",
                name: "Loja TikTok",
                cipher: "ROW_cipher_abc",
                region: "BR",
              },
            ],
          },
        });
      }
      throw new Error(`unexpected ${request.url}`);
    });

    const adapter = createTikTokShopAdapter({
      transport,
      config,
      nowSeconds: () => 1600000000,
    });
    const result = await adapter.connect({
      authorizationCode: "code-1",
      redirectUri: config.redirectUri,
      state: "state-1",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.accessToken).toBe("access-1");
    expect(result.refreshToken).toBe("refresh-1");
    expect(result.externalShopId).toBe("9007199254740993");
    expect(result.extras?.shopCipher).toBe("ROW_cipher_abc");
    expect(result.extras?.shopId).toBe("9007199254740993");
  });

  it("refreshes with grant_type=refresh_token and rotating tokens", async () => {
    const transport = mockTransport((request) => {
      expect(request.url).toContain("/api/v2/token/refresh");
      expect(request.url).toContain("grant_type=refresh_token");
      expect(request.url).toContain("refresh_token=refresh-old");
      return jsonResponse(200, {
        code: 0,
        data: {
          access_token: "access-new",
          refresh_token: "refresh-new",
          access_token_expire_in: 7200,
        },
      });
    });

    const adapter = createTikTokShopAdapter({
      transport,
      config,
      nowSeconds: () => 1600000000,
    });
    const result = await adapter.refreshToken({
      refreshToken: "refresh-old",
      extras: { shopCipher: "ROW_cipher_abc" },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.accessToken).toBe("access-new");
    expect(result.refreshToken).toBe("refresh-new");
    expect(result.extras?.shopCipher).toBe("ROW_cipher_abc");
  });

  it("treats code0 with per-item inventory errors as failure", async () => {
    const transport = mockTransport((request) => {
      expect(request.url).toContain("/inventory/update");
      const body = JSON.parse(String(request.body));
      expect(body.sku_warehouse_stock_update_mode).toBe("INCREMENTAL");
      return jsonResponse(200, {
        code: 0,
        data: {
          errors: [{ code: "WAREHOUSE_INVALID", message: "sku warehouse mismatch" }],
        },
      });
    });

    const adapter = createTikTokShopAdapter({
      transport,
      config,
      nowSeconds: () => 1600000000,
    });
    const result = await adapter.syncStock({
      accessToken: "access-1",
      extras: { shopCipher: "cipher", warehouseId: "wh-1" },
      externalItemId: "prod-1",
      quantity: 4,
      publicationMetadata: { externalSkuId: "sku-1", warehouseId: "wh-1" },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("TIKTOK_ITENS_ERRO");
    expect(result.message).toMatch(/sku warehouse mismatch/i);
  });

  it("publishes with uploaded image URI, warehouse SKU and idempotency_key", async () => {
    const mediaFetch = vi.fn(async () => ({
      ok: true as const,
      bytes: Buffer.from([0xff, 0xd8, 0xff]),
      contentType: "image/jpeg",
    }));

    let createBody: Record<string, unknown> | undefined;
    const transport = mockTransport((request) => {
      if (request.url.includes("/categories/") && request.url.includes("/attributes")) {
        return jsonResponse(200, { code: 0, data: { attributes: [] } });
      }
      if (request.url.includes("/logistics/202309/warehouses")) {
        return jsonResponse(200, {
          code: 0,
          data: {
            warehouses: [
              { id: "fbt-1", name: "FBT Hub", type: "FBT", is_default: true },
              { id: "wh-seller", name: "Seller WH", type: "SALES_WAREHOUSE", is_default: false },
            ],
          },
        });
      }
      if (request.url.includes("/product/202309/images/upload")) {
        expect(request.body).toBeInstanceOf(FormData);
        return jsonResponse(200, { code: 0, data: { uri: "tos://img/abc" } });
      }
      if (request.url.includes("/product/202309/products") && request.method === "POST") {
        createBody = JSON.parse(String(request.body)) as Record<string, unknown>;
        expect(createBody.category_version).toBe("v1");
        expect(createBody.idempotency_key).toBe("idem-fixed-1");
        expect(createBody.main_images).toEqual([{ uri: "tos://img/abc" }]);
        const skus = createBody.skus as Array<Record<string, unknown>>;
        expect(skus[0].inventory).toEqual([
          { warehouse_id: "wh-seller", quantity: 3 },
        ]);
        return jsonResponse(200, {
          code: 0,
          data: {
            product_id: "9007199254741001",
            skus: [{ id: "9007199254741002", seller_sku: "SKU-1" }],
          },
        });
      }
      throw new Error(`unexpected ${request.method} ${request.url}`);
    });

    const adapter = createTikTokShopAdapter({
      transport,
      config,
      mediaFetch,
      nowSeconds: () => 1600000000,
    });
    const result = await adapter.publishProduct({
      accessToken: "access-1",
      extras: { shopCipher: "cipher" },
      product: {
        sku: "SKU-1",
        title: "Produto",
        salePriceCents: 1990,
        stock: 3,
        images: ["https://cdn.example.test/a.jpg"],
        weightG: 500,
        dimensions: { lengthCm: 10, widthCm: 10, heightCm: 5 },
        categoryId: "600001",
        listingType: "tiktok_shop",
        publicationMetadata: { idempotencyKey: "idem-fixed-1" },
      },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.externalItemId).toBe("9007199254741001");
    expect(result.publicationMetadata.externalSkuId).toBe("9007199254741002");
    expect(result.publicationMetadata.warehouseId).toBe("wh-seller");
    expect(result.publicationMetadata.idempotencyKey).toBe("idem-fixed-1");
    expect(createBody).toBeTruthy();
  });

  it("rejects missing required category attributes", async () => {
    const transport = mockTransport((request) => {
      if (request.url.includes("/attributes")) {
        return jsonResponse(200, {
          code: 0,
          data: {
            attributes: [
              {
                id: "10001",
                name: "Brand",
                is_required: true,
                values: [{ id: "1", name: "Aevus" }],
              },
            ],
          },
        });
      }
      throw new Error(`unexpected ${request.url}`);
    });

    const adapter = createTikTokShopAdapter({
      transport,
      config,
      nowSeconds: () => 1600000000,
    });
    const result = await adapter.publishProduct({
      accessToken: "access-1",
      extras: { shopCipher: "cipher" },
      product: {
        sku: "SKU-1",
        title: "Produto",
        salePriceCents: 1990,
        stock: 1,
        images: ["tiktok-image:tos://x"],
        weightG: 100,
        dimensions: { lengthCm: 1, widthCm: 1, heightCm: 1 },
        categoryId: "600001",
        listingType: "tiktok_shop",
      },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("TIKTOK_ATRIBUTOS_OBRIGATORIOS");
  });

  it("uploads invoice as Base64 XML with package_id and inspects per-invoice errors", async () => {
    const key = "352601ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789AB";
    const xml =
      `<?xml version="1.0"?><nfeProc><NFe><infNFe Id="NFe${key}"><ide><tpAmb>1</tpAmb></ide></infNFe></NFe><protNFe><infProt><chNFe>${key}</chNFe></infProt></protNFe></nfeProc>`;
    expect(isAuthorizedNfeProcXml(xml)).toBe(true);

    const transport = mockTransport((request) => {
      expect(request.url).toContain("/fulfillment/202502/invoice/upload");
      const body = JSON.parse(String(request.body));
      expect(body.invoices[0].package_id).toBe("pkg-1");
      expect(body.invoices[0].order_ids).toEqual(["ord-1"]);
      expect(body.invoices[0].file_type).toBe("XML");
      expect(body.invoices[0].file).toBe(Buffer.from(xml, "utf8").toString("base64"));
      return jsonResponse(200, {
        code: 0,
        data: {
          errors: [{ package_id: "pkg-1", message: "invoice already uploaded" }],
        },
      });
    });

    const adapter = createTikTokShopAdapter({
      transport,
      config,
      nowSeconds: () => 1600000000,
    });
    const result = await adapter.uploadInvoice({
      accessToken: "access-1",
      extras: { shopCipher: "cipher" },
      xml,
      target: { packageId: "pkg-1", orderIds: ["ord-1"] },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.accepted).toBe(false);
    expect(result.errors?.[0]).toMatch(/invoice already uploaded/i);
  });

  it("paginates orders by provider time windows and preserves package/payment IDs", async () => {
    const transport = mockTransport((request) => {
      if (request.url.includes("/order/202309/orders/search")) {
        const body = JSON.parse(String(request.body));
        expect(body.create_time_ge).toBeTypeOf("number");
        expect(request.url).toContain("page_token=tok-1");
        return jsonResponse(200, {
          code: 0,
          data: {
            next_page_token: "tok-2",
            orders: [{ id: "9007199254742001" }],
          },
        });
      }
      if (request.url.includes("/order/202309/orders")) {
        expect(request.url).toContain("ids=9007199254742001");
        return jsonResponse(200, {
          code: 0,
          data: {
            orders: [
              {
                id: "9007199254742001",
                status: "AWAITING_SHIPMENT",
                create_time: 1700000000,
                update_time: 1700001000,
                payment: {
                  total_amount: "89.90",
                  currency: "BRL",
                  seller_discount: "5.00",
                  shipping_fee: "12.50",
                },
                packages: [{ id: "pkg-99" }],
                need_upload_invoice: true,
                cpf: "12345678901",
                cpf_name: "Comprador",
                line_items: [
                  {
                    id: "line-1",
                    product_id: "prod-1",
                    sku_id: "sku-1",
                    product_name: "Camiseta",
                    quantity: 1,
                    sale_price: "89.90",
                  },
                ],
                recipient_address: {
                  name: "Comprador",
                  phone_number: "11999999999",
                  city: "São Paulo",
                  state: "SP",
                  postal_code: "01000-000",
                },
              },
            ],
          },
        });
      }
      throw new Error(`unexpected ${request.url}`);
    });

    const adapter = createTikTokShopAdapter({
      transport,
      config,
      nowSeconds: () => 1600000000,
    });
    const result = await adapter.fetchOrders({
      accessToken: "access-1",
      extras: { shopCipher: "cipher-x" },
      pageToken: "tok-1",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.nextPageToken).toBe("tok-2");
    expect(result.orders).toHaveLength(1);
    expect(result.orders[0].externalOrderId).toBe("9007199254742001");
    expect(result.orders[0].discountCents).toBe(500);
    expect(result.orders[0].freightCents).toBe(1250);
    expect(result.orders[0].metadata.packageIds).toEqual(["pkg-99"]);
    expect(result.orders[0].metadata.shopCipher).toBe("cipher-x");
    expect(result.orders[0].recipient?.name).toBe("Comprador");
    expect(result.orders[0].providerStatus).toBe("AWAITING_SHIPMENT");
  });

  it("labels fee quote as configured fallback (no live quote)", async () => {
    const adapter = createTikTokShopAdapter({ config, transport: mockTransport(() => jsonResponse(200, { code: 0 })) });
    const result = await adapter.calculateFees({
      context: {
        channel: "tiktok_shop",
        listingType: "standard",
        categoryId: null,
        weightG: 100,
        dimensions: { lengthCm: 10, widthCm: 10, heightCm: 5 },
      },
      salePriceCents: 1990,
      accessToken: "x",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("TIKTOK_COTACAO_INDISPONIVEL");
    expect(result.message).toMatch(/regra configurada|fallback/i);
  });

  it("fails closed on normalize errors without silent success", async () => {
    const transport = mockTransport((request) => {
      if (request.url.includes("/orders/search")) {
        return jsonResponse(200, {
          code: 0,
          data: { orders: [{ id: "bad-1" }, { id: "ok-1" }] },
        });
      }
      if (request.url.includes("/order/202309/orders")) {
        return jsonResponse(200, {
          code: 0,
          data: {
            orders: [
              { id: "bad-1", status: "X", create_time: 1 },
              {
                id: "ok-1",
                status: "AWAITING_SHIPMENT",
                create_time: 1700000000,
                line_items: [
                  {
                    id: "l1",
                    product_id: "p1",
                    quantity: 1,
                    sale_price: "10.00",
                  },
                ],
                payment: { total_amount: "10.00" },
              },
            ],
          },
        });
      }
      throw new Error(`unexpected ${request.url}`);
    });

    const adapter = createTikTokShopAdapter({
      transport,
      config,
      nowSeconds: () => 1600000000,
    });
    const result = await adapter.fetchOrders({
      accessToken: "access-1",
      extras: { shopCipher: "cipher" },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("TIKTOK_PEDIDOS_PARCIAIS");
  });

  it("is available with injected transport", () => {
    const adapter = createTikTokShopAdapter({
      transport: mockTransport(() => jsonResponse(200, { code: 0 })),
      config,
    });
    expect(adapter.available).toBe(true);
    expect(adapter.channel).toBe("tiktok_shop");
  });
});

describe("TikTok normalize helpers", () => {
  it("keeps large IDs as strings and maps attributes", () => {
    const normalized = normalizeTikTokOrder({
      id: "9007199254740993",
      status: "COMPLETED",
      create_time: 1700000000,
      payment: { total_amount: "10.00" },
      line_items: [
        {
          id: "line-1",
          product_id: "9007199254740994",
          quantity: 1,
          sale_price: "10.00",
        },
      ],
    });
    expect("error" in normalized).toBe(false);
    if ("error" in normalized) return;
    expect(normalized.externalOrderId).toBe("9007199254740993");
    expect(normalized.lines[0].externalItemId).toBe("9007199254740994");

    const fields = normalizeCategoryAttributes({
      attributes: [
        {
          id: "1000",
          name: "Marca",
          is_required: true,
          values: [{ id: "1", name: "Aevus" }],
        },
      ],
    });
    expect(missingRequiredAttributes(fields, {})).toHaveLength(1);
    expect(missingRequiredAttributes(fields, { "1000": "Aevus" })).toHaveLength(0);
  });

  it("does not map platform_discount as marketplaceFeeCents; fee stays unknown without commission fields", () => {
    const normalized = normalizeTikTokOrder({
      id: "9007199254740993",
      status: "AWAITING_SHIPMENT",
      create_time: 1700000000,
      payment: {
        total_amount: "50.00",
        seller_discount: "2.00",
        platform_discount: "7.50",
        shipping_fee: "8.00",
      },
      line_items: [
        {
          id: "line-1",
          product_id: "prod-1",
          quantity: 1,
          sale_price: "50.00",
        },
      ],
    });
    expect("error" in normalized).toBe(false);
    if ("error" in normalized) return;
    expect(normalized.marketplaceFeeCents).toBeUndefined();
    expect(normalized.discountCents).toBe(200);
    expect(normalized.freightCents).toBe(800);
    expect((normalized.metadata.payment as { platform_discount: string }).platform_discount).toBe("7.50");
  });

  it("maps commission_fee to marketplaceFeeCents when present", () => {
    const normalized = normalizeTikTokOrder({
      id: "9007199254740993",
      status: "AWAITING_SHIPMENT",
      create_time: 1700000000,
      payment: {
        total_amount: "50.00",
        platform_discount: "7.50",
        commission_fee: "3.25",
      },
      line_items: [
        {
          id: "line-1",
          product_id: "prod-1",
          quantity: 1,
          sale_price: "50.00",
        },
      ],
    });
    expect("error" in normalized).toBe(false);
    if ("error" in normalized) return;
    expect(normalized.marketplaceFeeCents).toBe(325);
  });
});

describe("TikTok client signing headers", () => {
  it("sends x-tts-access-token and seconds timestamp on shop APIs", async () => {
    const transport = mockTransport((request) => {
      expect(request.headers?.["x-tts-access-token"]).toBe("tok");
      expect(request.url).toContain("timestamp=1600000000");
      expect(request.url).toContain("sign=");
      expect(request.url).not.toContain("access_token=");
      return jsonResponse(200, { code: 0, data: { shops: [] } });
    });
    const client = createTikTokShopClient({
      config,
      transport,
      nowSeconds: () => 1600000000,
    });
    const result = await client.getAuthorizedShops("tok");
    expect(result.ok).toBe(true);
  });
});
