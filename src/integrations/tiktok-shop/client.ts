import type { TikTokShopConfig } from "./config";
import type { TikTokHttpTransport } from "./http";
import { signTikTokRequest } from "./sign";

export type TikTokApiError = {
  ok: false;
  code: string;
  message: string;
  status?: number;
  body?: unknown;
  itemErrors?: string[];
};

export type TikTokApiSuccess<T> = {
  ok: true;
  data: T;
  status: number;
  requestId?: string;
  raw: Record<string, unknown>;
};

export type TikTokApiResult<T> = TikTokApiSuccess<T> | TikTokApiError;

type RequestOptions = {
  method?: "GET" | "POST" | "PUT";
  path: string;
  accessToken?: string;
  shopCipher?: string;
  query?: Record<string, string | number | undefined | null>;
  json?: unknown;
  formData?: FormData;
  /** Auth host (token get/refresh) — no shop signing / token header. */
  authHost?: boolean;
  now?: number;
};

function buildUrl(
  base: string,
  path: string,
  query: Record<string, string | number>,
) {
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
    const message = record.message ?? record.msg;
    if (typeof message === "string" && message.trim()) {
      return `TikTok Shop respondeu com erro: ${message.trim()}`;
    }
  }
  if (status === 401 || status === 403) {
    return "A autorização do TikTok Shop expirou ou foi revogada. Reconecte a loja.";
  }
  return `Falha na API do TikTok Shop (HTTP ${status}).`;
}

/** code === 0 may still contain per-item inventory/invoice errors. */
function collectItemErrors(data: unknown): string[] {
  if (!data || typeof data !== "object") return [];
  const record = data as Record<string, unknown>;
  const errors: string[] = [];

  const pushEntry = (entry: unknown) => {
    if (typeof entry === "string" && entry.trim()) {
      errors.push(entry.trim());
      return;
    }
    if (!entry || typeof entry !== "object") return;
    const row = entry as Record<string, unknown>;
    const message =
      (typeof row.message === "string" && row.message.trim())
      || (typeof row.msg === "string" && row.msg.trim())
      || (typeof row.detail === "string" && row.detail.trim())
      || (typeof row.code === "string" && row.code.trim())
      || JSON.stringify(row);
    if (message) errors.push(message);
  };

  if (Array.isArray(record.errors)) {
    for (const entry of record.errors) pushEntry(entry);
  }
  if (Array.isArray(record.extra_errors)) {
    for (const entry of record.extra_errors) pushEntry(entry);
  }
  if (Array.isArray(record.fail_packages)) {
    for (const entry of record.fail_packages) pushEntry(entry);
  }
  return errors;
}

export function createTikTokShopClient(input: {
  config: TikTokShopConfig;
  transport: TikTokHttpTransport;
  nowSeconds?: () => number;
}) {
  const { config, transport } = input;
  const nowSeconds = input.nowSeconds ?? (() => Math.floor(Date.now() / 1000));

  async function request<T = unknown>(options: RequestOptions): Promise<TikTokApiResult<T>> {
    const timestamp = options.now ?? nowSeconds();
    const path = options.path.startsWith("/") ? options.path : `/${options.path}`;
    const baseUrl = options.authHost ? config.authBaseUrl : config.apiBaseUrl;

    const headers: Record<string, string> = {};
    let body: string | FormData | undefined;
    let rawBodyForSign: string | undefined;

    if (options.formData) {
      body = options.formData;
      // Multipart is excluded from the sign payload.
    } else if (options.json !== undefined) {
      rawBodyForSign = JSON.stringify(options.json);
      body = rawBodyForSign;
      headers["Content-Type"] = "application/json";
    }

    const query: Record<string, string | number> = {
      app_key: config.appKey,
      timestamp,
      ...(options.query
        ? Object.fromEntries(
            Object.entries(options.query).filter(
              ([, value]) => value !== undefined && value !== null && value !== "",
            ),
          )
        : {}),
    };

    if (options.authHost) {
      query.app_secret = config.appSecret;
    } else {
      if (options.shopCipher) query.shop_cipher = options.shopCipher;
      const sign = signTikTokRequest({
        appSecret: config.appSecret,
        path,
        query,
        body: options.formData ? undefined : rawBodyForSign,
      });
      query.sign = sign;
      if (options.accessToken) {
        headers["x-tts-access-token"] = options.accessToken;
      }
    }

    try {
      const response = await transport({
        method:
          options.method
          ?? (options.json !== undefined || options.formData ? "POST" : "GET"),
        url: buildUrl(baseUrl, path, query),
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
          code: "TIKTOK_API_ERRO",
          message: portugueseApiError(response.status, parsed),
          status: response.status,
          body: parsed,
        };
      }

      const record =
        parsed && typeof parsed === "object" && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : {};

      // Auth token host returns data nested under `data` with code 0.
      const code = record.code;
      const codeOk = code === 0 || code === "0" || code === undefined;
      if (!codeOk) {
        const message =
          (typeof record.message === "string" && record.message.trim())
          || (typeof record.msg === "string" && record.msg.trim())
          || `código ${String(code)}`;
        return {
          ok: false,
          code: "TIKTOK_PROVIDER_ERRO",
          message: `TikTok Shop respondeu com erro: ${message}`,
          status: response.status,
          body: parsed,
        };
      }

      const data = ("data" in record ? record.data : parsed) as T;
      const itemErrors = collectItemErrors(data);
      if (itemErrors.length === 0 && data && typeof data === "object") {
        // Also inspect top-level data.errors sibling patterns.
        itemErrors.push(...collectItemErrors(record));
      }
      // Deduplicate after merging.
      const uniqueErrors = [...new Set(itemErrors)];
      if (uniqueErrors.length > 0) {
        return {
          ok: false,
          code: "TIKTOK_ITENS_ERRO",
          message: `TikTok Shop retornou erros por item (code 0): ${uniqueErrors[0]}`,
          status: response.status,
          body: parsed,
          itemErrors: uniqueErrors,
        };
      }

      return {
        ok: true,
        data,
        status: response.status,
        requestId:
          typeof record.request_id === "string" ? record.request_id : undefined,
        raw: record,
      };
    } catch {
      return {
        ok: false,
        code: "TIKTOK_REDE",
        message: "Não foi possível contatar a API do TikTok Shop. Tente novamente.",
      };
    }
  }

  return {
    config,
    request,

    async getAccessToken(input: { authCode: string }) {
      return request<{
        access_token?: string;
        refresh_token?: string;
        access_token_expire_in?: number;
        refresh_token_expire_in?: number;
        open_id?: string;
        seller_name?: string;
        seller_base_region?: string;
        user_type?: number;
        granted_scopes?: string[];
      }>({
        method: "GET",
        path: "/api/v2/token/get",
        authHost: true,
        query: {
          auth_code: input.authCode,
          grant_type: "authorized_code",
        },
      });
    },

    async refreshAccessToken(input: { refreshToken: string }) {
      return request<{
        access_token?: string;
        refresh_token?: string;
        access_token_expire_in?: number;
        refresh_token_expire_in?: number;
        open_id?: string;
        seller_name?: string;
        granted_scopes?: string[];
      }>({
        method: "GET",
        path: "/api/v2/token/refresh",
        authHost: true,
        query: {
          refresh_token: input.refreshToken,
          grant_type: "refresh_token",
        },
      });
    },

    async getAuthorizedShops(accessToken: string) {
      return request<{
        shops?: Array<{
          id?: string | number;
          name?: string;
          region?: string;
          seller_type?: string;
          cipher?: string;
          code?: string;
        }>;
      }>({
        path: "/authorization/202309/shops",
        accessToken,
      });
    },

    async getWarehouses(input: { accessToken: string; shopCipher: string }) {
      return request<{
        warehouses?: Array<{
          id?: string | number;
          name?: string;
          type?: string;
          sub_type?: string;
          is_default?: boolean;
        }>;
      }>({
        path: "/logistics/202309/warehouses",
        accessToken: input.accessToken,
        shopCipher: input.shopCipher,
      });
    },

    async getCategories(input: { accessToken: string; shopCipher: string }) {
      return request<{ categories?: unknown[]; category_list?: unknown[] }>({
        path: "/product/202309/categories",
        accessToken: input.accessToken,
        shopCipher: input.shopCipher,
        query: { category_version: config.categoryVersion },
      });
    },

    async getCategoryAttributes(input: {
      accessToken: string;
      shopCipher: string;
      categoryId: string;
    }) {
      return request<{ attributes?: unknown[]; attribute_list?: unknown[] }>({
        path: `/product/202309/categories/${encodeURIComponent(input.categoryId)}/attributes`,
        accessToken: input.accessToken,
        shopCipher: input.shopCipher,
        query: { category_version: config.categoryVersion },
      });
    },

    async uploadImage(input: {
      accessToken: string;
      shopCipher: string;
      bytes: Buffer;
      filename: string;
      contentType: string;
    }) {
      const form = new FormData();
      const blob = new Blob([new Uint8Array(input.bytes)], {
        type: input.contentType,
      });
      form.append("data", blob, input.filename);
      return request<{ uri?: string; url?: string }>({
        method: "POST",
        path: "/product/202309/images/upload",
        accessToken: input.accessToken,
        shopCipher: input.shopCipher,
        formData: form,
      });
    },

    async createProduct(input: {
      accessToken: string;
      shopCipher: string;
      payload: Record<string, unknown>;
    }) {
      return request<{
        product_id?: string | number;
        skus?: Array<{ id?: string | number; seller_sku?: string }>;
      }>({
        method: "POST",
        path: "/product/202309/products",
        accessToken: input.accessToken,
        shopCipher: input.shopCipher,
        json: input.payload,
      });
    },

    async updateProduct(input: {
      accessToken: string;
      shopCipher: string;
      productId: string;
      payload: Record<string, unknown>;
    }) {
      return request<Record<string, unknown>>({
        method: "PUT",
        path: `/product/202309/products/${encodeURIComponent(input.productId)}`,
        accessToken: input.accessToken,
        shopCipher: input.shopCipher,
        json: input.payload,
      });
    },

    async updateInventory(input: {
      accessToken: string;
      shopCipher: string;
      productId: string;
      skus: Array<{
        id: string;
        inventory: Array<{ warehouse_id: string; quantity: number }>;
      }>;
    }) {
      return request<{
        errors?: unknown[];
        extra_errors?: unknown[];
      }>({
        method: "POST",
        path: `/product/202309/products/${encodeURIComponent(input.productId)}/inventory/update`,
        accessToken: input.accessToken,
        shopCipher: input.shopCipher,
        json: {
          skus: input.skus,
          // INCREMENTAL retains other warehouse associations (never FULL wipe).
          sku_warehouse_stock_update_mode: "INCREMENTAL",
        },
      });
    },

    async searchOrders(input: {
      accessToken: string;
      shopCipher: string;
      pageSize?: number;
      pageToken?: string;
      createTimeGe?: number;
      createTimeLt?: number;
      updateTimeGe?: number;
      updateTimeLt?: number;
    }) {
      const body: Record<string, unknown> = {};
      if (input.createTimeGe != null) body.create_time_ge = input.createTimeGe;
      if (input.createTimeLt != null) body.create_time_lt = input.createTimeLt;
      if (input.updateTimeGe != null) body.update_time_ge = input.updateTimeGe;
      if (input.updateTimeLt != null) body.update_time_lt = input.updateTimeLt;

      return request<{
        orders?: unknown[];
        next_page_token?: string;
        total_count?: number;
      }>({
        method: "POST",
        path: "/order/202309/orders/search",
        accessToken: input.accessToken,
        shopCipher: input.shopCipher,
        query: {
          page_size: input.pageSize ?? 20,
          page_token: input.pageToken,
          sort_field: input.updateTimeGe != null || input.updateTimeLt != null
            ? "update_time"
            : "create_time",
          sort_order: "DESC",
        },
        json: body,
      });
    },

    async getOrderDetail(input: {
      accessToken: string;
      shopCipher: string;
      orderIds: string[];
    }) {
      return request<{ orders?: unknown[] }>({
        path: "/order/202309/orders",
        accessToken: input.accessToken,
        shopCipher: input.shopCipher,
        query: {
          ids: input.orderIds.join(","),
        },
      });
    },

    async uploadInvoice(input: {
      accessToken: string;
      shopCipher: string;
      packageId: string;
      orderIds: string[];
      xmlBase64: string;
    }) {
      return request<{
        errors?: unknown[];
        fail_packages?: unknown[];
      }>({
        method: "POST",
        path: "/fulfillment/202502/invoice/upload",
        accessToken: input.accessToken,
        shopCipher: input.shopCipher,
        json: {
          invoices: [
            {
              package_id: input.packageId,
              order_ids: input.orderIds,
              file_type: "XML",
              file: input.xmlBase64,
            },
          ],
        },
      });
    },
  };
}

export type TikTokShopClient = ReturnType<typeof createTikTokShopClient>;
