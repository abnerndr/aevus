import type { ShopeeConfig } from "./config";
import type { ShopeeHttpTransport } from "./http";
import { signPublicRequest, signShopRequest } from "./sign";

export type ShopeeApiError = {
  ok: false;
  code: string;
  message: string;
  status?: number;
  body?: unknown;
  warning?: string;
};

export type ShopeeApiSuccess<T> = {
  ok: true;
  data: T;
  status: number;
  warning?: string;
  requestId?: string;
  raw: Record<string, unknown>;
};

export type ShopeeApiResult<T> = ShopeeApiSuccess<T> | ShopeeApiError;

type CommonQuery = {
  partner_id: string;
  timestamp: number;
  sign: string;
  access_token?: string;
  shop_id?: string;
};

type RequestOptions = {
  method?: "GET" | "POST";
  path: string;
  /** Shop APIs require access token + shop id in the shop signature. */
  accessToken?: string;
  shopId?: string | number;
  /** When true, uses public signature (auth token/refresh). */
  publicSign?: boolean;
  query?: Record<string, string | number | undefined | null>;
  json?: unknown;
  formData?: FormData;
  now?: number;
};

function buildUrl(base: string, path: string, query: CommonQuery & Record<string, string | number>) {
  const url = new URL(`${base}${path.startsWith("/") ? path : `/${path}`}`);
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue;
    url.searchParams.set(key, String(value));
  }
  return url.toString();
}

function portugueseApiError(status: number, body: unknown): string {
  if (body && typeof body === "object") {
    const record = body as Record<string, unknown>;
    const message = record.message ?? record.error;
    if (typeof message === "string" && message.trim()) {
      return `Shopee respondeu com erro: ${message.trim()}`;
    }
  }
  if (status === 401 || status === 403) {
    return "A autorização da Shopee expirou ou foi revogada. Reconecte a loja.";
  }
  return `Falha na API da Shopee (HTTP ${status}).`;
}

function providerErrorMessage(body: Record<string, unknown>): string | null {
  const error = body.error;
  if (typeof error === "string" && error.trim()) {
    const message =
      typeof body.message === "string" && body.message.trim()
        ? body.message.trim()
        : error.trim();
    return `Shopee respondeu com erro: ${message}`;
  }
  return null;
}

function providerWarning(body: Record<string, unknown>): string | undefined {
  const warning = body.warning;
  if (typeof warning === "string" && warning.trim()) return warning.trim();
  return undefined;
}

export function createShopeeClient(input: {
  config: ShopeeConfig;
  transport: ShopeeHttpTransport;
  /** Injectable clock for deterministic signature fixtures. */
  nowSeconds?: () => number;
}) {
  const { config, transport } = input;
  const nowSeconds = input.nowSeconds ?? (() => Math.floor(Date.now() / 1000));

  async function request<T = unknown>(options: RequestOptions): Promise<ShopeeApiResult<T>> {
    const timestamp = options.now ?? nowSeconds();
    const path = options.path.startsWith("/") ? options.path : `/${options.path}`;
    const usePublic = options.publicSign === true || !options.accessToken;

    const sign = usePublic
      ? signPublicRequest({
          partnerId: config.partnerId,
          partnerKey: config.partnerKey,
          path,
          timestamp,
        })
      : signShopRequest({
          partnerId: config.partnerId,
          partnerKey: config.partnerKey,
          path,
          timestamp,
          accessToken: options.accessToken!,
          shopId: options.shopId ?? "",
        });

    const common: CommonQuery & Record<string, string | number> = {
      partner_id: config.partnerId,
      timestamp,
      sign,
      ...(options.query
        ? Object.fromEntries(
            Object.entries(options.query).filter(
              ([, value]) => value !== undefined && value !== null && value !== "",
            ),
          )
        : {}),
    };

    if (!usePublic && options.accessToken) {
      common.access_token = options.accessToken;
      common.shop_id = String(options.shopId ?? "");
    }

    const headers: Record<string, string> = {};
    let body: string | FormData | undefined;

    if (options.formData) {
      body = options.formData;
      // Let the runtime set multipart boundary — do not force application/json.
    } else if (options.json !== undefined) {
      body = JSON.stringify(options.json);
      headers["Content-Type"] = "application/json";
    }

    try {
      const response = await transport({
        method: options.method ?? (options.json !== undefined || options.formData ? "POST" : "GET"),
        url: buildUrl(config.apiBaseUrl, path, common),
        headers,
        body,
      });
      const text = await response.text();
      let parsed: unknown = undefined;
      if (text) {
        try {
          parsed = JSON.parse(text) as unknown;
        } catch {
          parsed = text;
        }
      }

      if (response.status < 200 || response.status >= 300) {
        return {
          ok: false,
          code: "SHOPEE_API_ERRO",
          message: portugueseApiError(response.status, parsed),
          status: response.status,
          body: parsed,
        };
      }

      const record =
        parsed && typeof parsed === "object" && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : {};

      // Empty error = success; nonempty provider error is a failure even on HTTP 200.
      const providerError = providerErrorMessage(record);
      if (providerError) {
        return {
          ok: false,
          code: "SHOPEE_PROVIDER_ERRO",
          message: providerError,
          status: response.status,
          body: parsed,
          warning: providerWarning(record),
        };
      }

      const warning = providerWarning(record);
      // Auth token endpoints return tokens at the top level; business APIs nest under response.
      const data = (
        "response" in record ? (record.response as T) : (parsed as T)
      );

      return {
        ok: true,
        data,
        status: response.status,
        warning,
        requestId: typeof record.request_id === "string" ? record.request_id : undefined,
        raw: record,
      };
    } catch {
      return {
        ok: false,
        code: "SHOPEE_REDE",
        message: "Não foi possível contatar a API da Shopee. Tente novamente.",
      };
    }
  }

  return {
    config,
    request,

    async getAccessToken(input: { code: string; shopId: string | number }) {
      return request<{
        access_token?: string;
        refresh_token?: string;
        expire_in?: number;
        shop_id?: number | string;
        partner_id?: number | string;
        merchant_id_list?: unknown;
        shop_id_list?: unknown;
      }>({
        method: "POST",
        path: "/api/v2/auth/token/get",
        publicSign: true,
        json: {
          code: input.code,
          partner_id: Number(config.partnerId) || config.partnerId,
          shop_id: Number(input.shopId) || input.shopId,
        },
      });
    },

    async refreshAccessToken(input: { refreshToken: string; shopId: string | number }) {
      return request<{
        access_token?: string;
        refresh_token?: string;
        expire_in?: number;
        shop_id?: number | string;
      }>({
        method: "POST",
        path: "/api/v2/auth/access_token/get",
        publicSign: true,
        json: {
          refresh_token: input.refreshToken,
          partner_id: Number(config.partnerId) || config.partnerId,
          shop_id: Number(input.shopId) || input.shopId,
        },
      });
    },

    async getShopInfo(accessToken: string, shopId: string | number) {
      return request<{
        shop_name?: string;
        region?: string;
        status?: string;
        shop_id?: number | string;
      }>({
        path: "/api/v2/shop/get_shop_info",
        accessToken,
        shopId,
      });
    },

    async getCategoryAttributes(input: {
      accessToken: string;
      shopId: string | number;
      categoryId: string | number;
      language?: string;
    }) {
      return request<{ attribute_list?: unknown[] }>({
        path: "/api/v2/product/get_attributes",
        accessToken: input.accessToken,
        shopId: input.shopId,
        query: {
          category_id: input.categoryId,
          language: input.language ?? "pt-br",
        },
      });
    },

    async getCategoryList(input: {
      accessToken: string;
      shopId: string | number;
      language?: string;
    }) {
      return request<{ category_list?: unknown[] }>({
        path: "/api/v2/product/get_category",
        accessToken: input.accessToken,
        shopId: input.shopId,
        query: { language: input.language ?? "pt-br" },
      });
    },

    async getChannelList(accessToken: string, shopId: string | number) {
      return request<{ logistics_channel_list?: Array<Record<string, unknown>> }>({
        path: "/api/v2/logistics/get_channel_list",
        accessToken,
        shopId,
      });
    },

    async uploadImage(input: {
      accessToken: string;
      shopId: string | number;
      bytes: Buffer;
      filename: string;
      contentType: string;
    }) {
      const form = new FormData();
      const blob = new Blob([new Uint8Array(input.bytes)], { type: input.contentType });
      form.append("image", blob, input.filename);
      return request<{ image_info?: { image_id?: string }; image_info_list?: Array<{ image_info?: { image_id?: string } }> }>({
        method: "POST",
        path: "/api/v2/media_space/upload_image",
        accessToken: input.accessToken,
        shopId: input.shopId,
        formData: form,
      });
    },

    async addItem(input: {
      accessToken: string;
      shopId: string | number;
      payload: Record<string, unknown>;
    }) {
      return request<{ item_id?: number | string }>({
        method: "POST",
        path: "/api/v2/product/add_item",
        accessToken: input.accessToken,
        shopId: input.shopId,
        json: input.payload,
      });
    },

    async updateItem(input: {
      accessToken: string;
      shopId: string | number;
      payload: Record<string, unknown>;
    }) {
      return request<Record<string, unknown>>({
        method: "POST",
        path: "/api/v2/product/update_item",
        accessToken: input.accessToken,
        shopId: input.shopId,
        json: input.payload,
      });
    },

    async updatePrice(input: {
      accessToken: string;
      shopId: string | number;
      itemId: string | number;
      price: number;
    }) {
      return request<Record<string, unknown>>({
        method: "POST",
        path: "/api/v2/product/update_price",
        accessToken: input.accessToken,
        shopId: input.shopId,
        json: {
          item_id: Number(input.itemId) || input.itemId,
          price_list: [{ model_id: 0, original_price: input.price }],
        },
      });
    },

    async updateStock(input: {
      accessToken: string;
      shopId: string | number;
      itemId: string | number;
      stock: number;
      locationId?: string;
    }) {
      const sellerStock: Array<{ stock: number; location_id?: string }> = [
        input.locationId
          ? { stock: input.stock, location_id: input.locationId }
          : { stock: input.stock },
      ];
      return request<Record<string, unknown>>({
        method: "POST",
        path: "/api/v2/product/update_stock",
        accessToken: input.accessToken,
        shopId: input.shopId,
        json: {
          item_id: Number(input.itemId) || input.itemId,
          stock_list: [
            {
              model_id: 0,
              seller_stock: sellerStock,
            },
          ],
        },
      });
    },

    async getOrderList(input: {
      accessToken: string;
      shopId: string | number;
      timeFrom: number;
      timeTo: number;
      pageSize?: number;
      cursor?: string;
      timeRangeField?: "create_time" | "update_time";
      orderStatus?: string;
    }) {
      return request<{
        order_list?: Array<{ order_sn?: string }>;
        more?: boolean;
        next_cursor?: string;
      }>({
        path: "/api/v2/order/get_order_list",
        accessToken: input.accessToken,
        shopId: input.shopId,
        query: {
          time_range_field: input.timeRangeField ?? "create_time",
          time_from: input.timeFrom,
          time_to: input.timeTo,
          page_size: input.pageSize ?? 50,
          cursor: input.cursor ?? "",
          order_status: input.orderStatus,
        },
      });
    },

    async getOrderDetail(input: {
      accessToken: string;
      shopId: string | number;
      orderSnList: string[];
    }) {
      return request<{ order_list?: unknown[] }>({
        path: "/api/v2/order/get_order_detail",
        accessToken: input.accessToken,
        shopId: input.shopId,
        query: {
          order_sn_list: input.orderSnList.join(","),
          // Request fiscal / recipient optional fields when available.
          response_optional_fields:
            "buyer_user_id,buyer_username,estimated_shipping_fee,recipient_address,actual_shipping_fee,buyer_paid_shipping_fee,goods_to_declare,note,note_update_time,item_list,payment_method,invoice_data,checkout_shipping_carrier,package_list,total_amount,seller_discount,order_chargeable_weight_gram",
        },
      });
    },

    async uploadInvoiceDoc(input: {
      accessToken: string;
      shopId: string | number;
      orderSn: string;
      xml: string;
      filename?: string;
    }) {
      const form = new FormData();
      const blob = new Blob([input.xml], { type: "application/xml" });
      form.append("file", blob, input.filename ?? "nfe.xml");
      form.append("order_sn", input.orderSn);
      form.append("file_type", "4");
      return request<Record<string, unknown>>({
        method: "POST",
        path: "/api/v2/order/upload_invoice_doc",
        accessToken: input.accessToken,
        shopId: input.shopId,
        formData: form,
      });
    },
  };
}

export type ShopeeClient = ReturnType<typeof createShopeeClient>;
