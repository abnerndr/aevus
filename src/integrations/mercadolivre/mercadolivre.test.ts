import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { createMercadoLivreAdapter } from "./adapter";
import { createMercadoLivreClient } from "./client";
import type { MercadoLivreConfig } from "./config";
import type { MlHttpRequest, MlHttpResponse, MlHttpTransport } from "./http";
import {
  extractNfeAccessKeyFromXml,
  isAuthorizedNfeProcXml,
  normalizeNfeAccessKey,
} from "./invoice-xml";
import {
  missingRequiredAttributes,
  normalizeCategoryAttributes,
} from "./category-attributes";
import {
  normalizeMercadoLivreOrder,
  parseOrdersNotificationResource,
} from "./normalize-order";
import { processMercadoLivreNotification } from "./webhook";

const config: MercadoLivreConfig = {
  appId: "app-123",
  clientSecret: "secret-xyz",
  redirectUri: "https://app.example.test/api/integracoes/mercado_livre/callback",
  apiBaseUrl: "https://api.mercadolibre.test",
  authBaseUrl: "https://auth.mercadolivre.test",
  siteId: "MLB",
  allowInvoiceUpload: true,
};

function jsonResponse(
  status: number,
  body: unknown,
  headerMap: Record<string, string> = {},
): MlHttpResponse {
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

function mockTransport(handler: (request: MlHttpRequest) => MlHttpResponse | Promise<MlHttpResponse>): MlHttpTransport {
  return async (request) => handler(request);
}

describe("Mercado Livre HTTP contracts", () => {
  it("exchanges authorization code and loads seller profile", async () => {
    const transport = mockTransport((request) => {
      if (request.url.includes("/oauth/token")) {
        expect(request.method).toBe("POST");
        expect(String(request.body)).toContain("grant_type=authorization_code");
        expect(String(request.body)).not.toContain("undefined");
        return jsonResponse(200, {
          access_token: "access-1",
          refresh_token: "refresh-1",
          expires_in: 3600,
          scope: "read write",
          user_id: 99,
        });
      }
      if (request.url.endsWith("/users/99") || request.url.endsWith("/users/me")) {
        return jsonResponse(200, { id: 99, nickname: "LOJA_ML", tags: ["normal"] });
      }
      throw new Error(`unexpected ${request.url}`);
    });

    const adapter = createMercadoLivreAdapter({ transport, config });
    const result = await adapter.connect({
      authorizationCode: "code-1",
      redirectUri: config.redirectUri,
      state: "state-1",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.accessToken).toBe("access-1");
    expect(result.refreshToken).toBe("refresh-1");
    expect(result.externalShopId).toBe("99");
    expect(result.shopName).toBe("LOJA_ML");
  });

  it("quotes listing_prices without double-counting fixed fee", async () => {
    const transport = mockTransport((request) => {
      expect(request.url).toContain("/sites/MLB/listing_prices");
      expect(request.url).toContain("price=100");
      return jsonResponse(200, [
        {
          listing_type_id: "gold_special",
          sale_fee_amount: 13.5,
          sale_fee_details: { fixed_fee: 6, percentage_fee: 11 },
        },
      ]);
    });

    const adapter = createMercadoLivreAdapter({ transport, config });
    const result = await adapter.calculateFees({
      accessToken: "token",
      salePriceCents: 10000,
      context: {
        channel: "mercado_livre",
        listingType: "classic",
        categoryId: "MLB123",
      },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.quote.marketplaceFeeCents).toBe(1350);
    expect(result.quote.fixedFeeCents).toBe(600);
    expect(result.quote.commissionBps).toBe(1100);
  });

  it("does not send available_quantity for warehouse_management sellers", async () => {
    const bodies: unknown[] = [];
    const transport = mockTransport((request) => {
      if (request.url.endsWith("/users/me")) {
        return jsonResponse(200, {
          id: 1,
          nickname: "WH",
          tags: ["warehouse_management", "multiwarehouse"],
        });
      }
      if (request.url.includes("/categories/MLB1/attributes")) {
        return jsonResponse(200, [
          { id: "BRAND", name: "Marca", tags: { required: true }, value_type: "string" },
        ]);
      }
      if (request.url.endsWith("/items/multiwarehouse")) {
        bodies.push(JSON.parse(String(request.body)));
        return jsonResponse(200, { id: "MLB999", user_product_id: "UP1", permalink: "https://x" });
      }
      throw new Error(request.url);
    });

    const adapter = createMercadoLivreAdapter({ transport, config });
    const result = await adapter.publishProduct({
      accessToken: "token",
      product: {
        sku: "SKU1",
        title: "Produto teste",
        salePriceCents: 5000,
        stock: 7,
        images: ["https://cdn.example.test/a.jpg"],
        categoryId: "MLB1",
        listingType: "classic",
        attributes: { BRAND: "Acme" },
        publicationMetadata: { warehouseStoreId: "store-1" },
      },
    });

    expect(result.ok).toBe(true);
    expect(bodies[0]).toMatchObject({
      stock_locations: [{ store_id: "store-1", quantity: 7 }],
    });
    expect(bodies[0]).not.toHaveProperty("available_quantity");
  });

  it("syncStock uses seller_warehouse API with x-version for warehouse sellers", async () => {
    const calls: MlHttpRequest[] = [];
    const transport = mockTransport((request) => {
      calls.push(request);
      if (request.url.includes("/stock") && request.method === "GET") {
        return jsonResponse(200, { version: "42" });
      }
      if (request.method === "PUT" && request.url.includes("seller_warehouse")) {
        expect(request.headers?.["x-version"]).toBe("42");
        return jsonResponse(200, { ok: true });
      }
      throw new Error(request.url);
    });

    const adapter = createMercadoLivreAdapter({ transport, config });
    const result = await adapter.syncStock({
      accessToken: "token",
      externalItemId: "MLB1",
      quantity: 3,
      publicationMetadata: {
        warehouseManagement: true,
        userProductId: "UP9",
        warehouseStoreId: "S1",
      },
    });

    expect(result.ok).toBe(true);
    expect(calls.some((call) => call.method === "PUT")).toBe(true);
  });

  it("syncStock uses header-only x-version on PUT (not hardcoded 1)", async () => {
    const calls: MlHttpRequest[] = [];
    const transport = mockTransport((request) => {
      calls.push(request);
      if (request.url.includes("/stock") && request.method === "GET") {
        // Live API: version only on response header — empty body must not force "1".
        return jsonResponse(200, {}, { "X-Version": "99" });
      }
      if (request.method === "PUT" && request.url.includes("seller_warehouse")) {
        return jsonResponse(200, { ok: true });
      }
      throw new Error(request.url);
    });

    const adapter = createMercadoLivreAdapter({ transport, config });
    const result = await adapter.syncStock({
      accessToken: "token",
      externalItemId: "MLB1",
      quantity: 4,
      publicationMetadata: {
        warehouseManagement: true,
        userProductId: "UP9",
        warehouseStoreId: "S1",
      },
    });

    expect(result.ok).toBe(true);
    const put = calls.find((call) => call.method === "PUT");
    expect(put?.headers?.["x-version"]).toBe("99");
    expect(put?.headers?.["x-version"]).not.toBe("1");
  });

  it("requests category attributes and rejects publish when required ones are missing", async () => {
    const attributeUrls: string[] = [];
    const transport = mockTransport((request) => {
      if (request.url.endsWith("/users/me")) {
        return jsonResponse(200, { id: 1, nickname: "Seller", tags: [] });
      }
      if (request.url.includes("/categories/") && request.url.includes("/attributes")) {
        attributeUrls.push(request.url);
        return jsonResponse(200, [
          { id: "BRAND", name: "Marca", tags: { required: true }, value_type: "string" },
          { id: "COLOR", name: "Cor", tags: { required: false }, value_type: "string" },
        ]);
      }
      throw new Error(`unexpected ${request.url}`);
    });

    const adapter = createMercadoLivreAdapter({ transport, config });
    const result = await adapter.publishProduct({
      accessToken: "token",
      product: {
        sku: "SKU2",
        title: "Sem marca",
        salePriceCents: 1000,
        stock: 1,
        images: ["https://cdn.example.test/b.jpg"],
        categoryId: "MLB55",
        listingType: "classic",
        attributes: { COLOR: "Azul" },
      },
    });

    expect(attributeUrls.some((url) => url.includes("/categories/MLB55/attributes"))).toBe(true);
    expect(result).toMatchObject({
      ok: false,
      code: "ML_ATRIBUTOS_OBRIGATORIOS",
    });
    if (result.ok) return;
    expect(result.message).toMatch(/Marca/);
  });

  it("rejects homologation XML and requires allow flag for invoice upload", async () => {
    const homolog = `<?xml version="1.0"?><nfeProc><NFe><infNFe Id="NFe352601ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789AB"><ide><tpAmb>2</tpAmb></ide></infNFe></NFe></nfeProc>`;
    const adapterOff = createMercadoLivreAdapter({
      transport: mockTransport(() => jsonResponse(200, {})),
      config: { ...config, allowInvoiceUpload: false },
    });
    const blocked = await adapterOff.uploadInvoice({
      accessToken: "t",
      xml: homolog,
      target: { shipmentId: "ship-1" },
    });
    expect(blocked).toMatchObject({ ok: false, code: "ML_INVOICE_DESABILITADO" });

    const adapterOn = createMercadoLivreAdapter({
      transport: mockTransport(() => jsonResponse(200, {})),
      config,
    });
    const invalid = await adapterOn.uploadInvoice({
      accessToken: "t",
      xml: homolog,
      target: { shipmentId: "ship-1" },
    });
    expect(invalid).toMatchObject({ ok: false, code: "ML_XML_INVALIDO" });
  });

  it("uploads production nfeProc XML to shipment invoice_data endpoint", async () => {
    const key = "352601ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789AB";
    const xml = `<?xml version="1.0"?><nfeProc><NFe><infNFe Id="NFe${key}"><ide><tpAmb>1</tpAmb></ide></infNFe></NFe></nfeProc>`;
    const transport = mockTransport((request) => {
      expect(request.method).toBe("POST");
      expect(request.url).toContain("/shipments/ship-9/invoice_data/");
      expect(request.url).toContain("siteId=MLB");
      expect(request.headers?.["Content-Type"]).toBe("application/xml");
      expect(request.body).toContain("nfeProc");
      return jsonResponse(200, { status: "accepted" });
    });
    const adapter = createMercadoLivreAdapter({ transport, config });
    const result = await adapter.uploadInvoice({
      accessToken: "t",
      xml,
      target: { shipmentId: "ship-9" },
    });
    expect(result).toMatchObject({ ok: true, accepted: true, providerReference: key });
  });
});

describe("Mercado Livre order normalization and notifications", () => {
  it("allowlists only /orders/{id} resources", () => {
    expect(parseOrdersNotificationResource("/orders/123")).toBe("123");
    expect(parseOrdersNotificationResource("/orders/123/payments")).toBeNull();
    expect(parseOrdersNotificationResource("https://evil.test/orders/1")).toBeNull();
    expect(parseOrdersNotificationResource("/items/1")).toBeNull();
  });

  it("normalizes canonical order preserving shipment and financial fields", () => {
    const normalized = normalizeMercadoLivreOrder({
      id: 555,
      status: "paid",
      date_created: "2026-03-01T10:00:00.000Z",
      last_updated: "2026-03-01T11:00:00.000Z",
      total_amount: 120.5,
      currency_id: "BRL",
      shipping: { id: 777, cost: 15.2, receiver_address: { receiver_name: "Dest", city: { name: "SP" }, state: { name: "SP" }, zip_code: "01000-000" } },
      buyer: { nickname: "buyer1" },
      payments: [{ id: 9, marketplace_fee: 10.1 }],
      order_items: [
        {
          id: "line-1",
          quantity: 2,
          unit_price: 50,
          item: { id: "MLB1", title: "Item", variation_id: "V1" },
        },
      ],
    });

    expect("error" in normalized).toBe(false);
    if ("error" in normalized) return;
    expect(normalized.externalOrderId).toBe("555");
    expect(normalized.totalAmountCents).toBe(12050);
    expect(normalized.freightCents).toBe(1520);
    expect(normalized.marketplaceFeeCents).toBe(1010);
    expect(normalized.metadata.shipmentIds).toEqual(["777"]);
    expect(normalized.lines[0]).toMatchObject({
      externalItemId: "MLB1",
      externalVariationId: "V1",
      quantity: 2,
      unitPriceCents: 5000,
    });
    expect(normalized.buyer?.taxId).toBeUndefined();
  });
});

describe("NF-e access key alpha-safe helpers", () => {
  it("accepts alphanumeric 44-char keys and optional NFe prefix", () => {
    const key = "352601ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789AB";
    expect(normalizeNfeAccessKey(`NFe${key}`)).toBe(key);
    expect(normalizeNfeAccessKey("123")).toBeNull();
    expect(extractNfeAccessKeyFromXml(`<infNFe Id="NFe${key}">`)).toBe(key);
    expect(isAuthorizedNfeProcXml(`<nfeProc><infNFe Id="NFe${key}"><tpAmb>1</tpAmb></infNFe></nfeProc>`)).toBe(true);
    expect(isAuthorizedNfeProcXml(`<nfeProc><tpAmb>2</tpAmb><infNFe Id="NFe${key}"></infNFe></nfeProc>`)).toBe(false);
  });
});

describe("client refresh token form", () => {
  it("posts refresh_token grant without logging secrets in URL", async () => {
    const transport = mockTransport((request) => {
      expect(request.url).toBe("https://api.mercadolibre.test/oauth/token");
      expect(String(request.body)).toContain("grant_type=refresh_token");
      expect(String(request.body)).toContain("refresh_token=old-refresh");
      return jsonResponse(200, {
        access_token: "new-access",
        refresh_token: "new-refresh",
        expires_in: 1000,
      });
    });
    const client = createMercadoLivreClient({ config, transport });
    const result = await client.refreshAccessToken("old-refresh");
    expect(result.ok).toBe(true);
  });
});

describe("createMercadoLivreAdapter availability", () => {
  it("is available even when used with injected transport", () => {
    const adapter = createMercadoLivreAdapter({
      transport: mockTransport(() => jsonResponse(500, {})),
      config,
    });
    expect(adapter.available).toBe(true);
    expect(adapter.channel).toBe("mercado_livre");
  });
});

describe("category attributes seller helpers", () => {
  it("normalizes Portuguese labels and reports missing required fields", () => {
    const fields = normalizeCategoryAttributes([
      { id: "BRAND", name: "Marca", tags: { required: true }, value_type: "string" },
      {
        id: "SIZE",
        name: "Tamanho",
        tags: { catalog_required: true },
        value_type: "list",
        values: [{ id: "S", name: "Pequeno" }],
      },
      { id: "COLOR", name: "Cor", tags: {}, value_type: "string" },
    ]);
    expect(fields.filter((field) => field.required).map((field) => field.label)).toEqual([
      "Marca",
      "Tamanho",
    ]);
    expect(missingRequiredAttributes(fields, { BRAND: "Acme" }).map((field) => field.id)).toEqual([
      "SIZE",
    ]);
  });
});

describe("webhook application_id verification", () => {
  it("rejects missing and mismatched application_id when ML_APP_ID is configured", async () => {
    vi.stubEnv("ML_APP_ID", "app-123");
    vi.stubEnv("ML_CLIENT_SECRET", "secret-xyz");
    vi.stubEnv("APP_URL", "https://app.example.test");

    const missing = await processMercadoLivreNotification({
      topic: "orders_v2",
      resource: "/orders/1",
      user_id: 99,
    });
    expect(missing).toMatchObject({ ok: false, code: "ML_APP_AUSENTE", httpStatus: 400 });

    const mismatched = await processMercadoLivreNotification({
      topic: "orders_v2",
      resource: "/orders/1",
      user_id: 99,
      application_id: "other-app",
    });
    expect(mismatched).toMatchObject({ ok: false, code: "ML_APP_DIVERGENTE", httpStatus: 403 });

    vi.unstubAllEnvs();
  });

  it("fails closed when Mercado Livre app id is not configured", async () => {
    vi.stubEnv("ML_APP_ID", "");
    vi.stubEnv("ML_CLIENT_SECRET", "");
    vi.stubEnv("APP_URL", "https://app.example.test");

    const result = await processMercadoLivreNotification({
      topic: "orders_v2",
      resource: "/orders/1",
      user_id: 99,
      application_id: "app-123",
    });
    expect(result).toMatchObject({ ok: false, code: "ML_NAO_CONFIGURADO", httpStatus: 503 });
    if (result.ok) return;
    expect(result.message).toMatch(/ML_APP_ID|CLIENT_SECRET|Configure/i);

    vi.unstubAllEnvs();
  });
});

// silence unused in case tree-shaking complains in some runners
void vi;
