import type { MercadoLivreConfig } from "./config";
import type { MlHttpTransport } from "./http";

export type MlApiError = {
  ok: false;
  code: string;
  message: string;
  status?: number;
  body?: unknown;
};

export type MlApiSuccess<T> = {
  ok: true;
  data: T;
  status: number;
  headers: { get(name: string): string | null };
};

export type MlApiResult<T> = MlApiSuccess<T> | MlApiError;

type RequestOptions = {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  path: string;
  accessToken?: string;
  query?: Record<string, string | number | undefined | null>;
  form?: Record<string, string>;
  json?: unknown;
  xml?: string;
  headers?: Record<string, string>;
};

function buildUrl(base: string, path: string, query?: RequestOptions["query"]) {
  const url = new URL(path.startsWith("http") ? path : `${base}${path.startsWith("/") ? path : `/${path}`}`);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === "") continue;
      url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

function portugueseApiError(status: number, body: unknown): string {
  if (body && typeof body === "object") {
    const record = body as Record<string, unknown>;
    const message = record.message ?? record.error_description ?? record.error;
    if (typeof message === "string" && message.trim()) {
      return `Mercado Livre respondeu com erro: ${message.trim()}`;
    }
  }
  if (status === 401 || status === 403) {
    return "A autorização do Mercado Livre expirou ou foi revogada. Reconecte a loja.";
  }
  if (status === 404) {
    return "Recurso não encontrado no Mercado Livre.";
  }
  if (status === 409) {
    return "Conflito de versão no Mercado Livre. Atualize os metadados e tente novamente.";
  }
  return `Falha na API do Mercado Livre (HTTP ${status}).`;
}

export function createMercadoLivreClient(input: {
  config: MercadoLivreConfig;
  transport: MlHttpTransport;
}) {
  const { config, transport } = input;

  async function request<T = unknown>(options: RequestOptions): Promise<MlApiResult<T>> {
    const headers: Record<string, string> = { ...(options.headers ?? {}) };
    let body: string | URLSearchParams | undefined;

    if (options.accessToken) {
      headers.Authorization = `Bearer ${options.accessToken}`;
    }

    if (options.form) {
      body = new URLSearchParams(options.form);
      headers["Content-Type"] = "application/x-www-form-urlencoded";
    } else if (options.xml !== undefined) {
      body = options.xml;
      headers["Content-Type"] = "application/xml";
    } else if (options.json !== undefined) {
      body = JSON.stringify(options.json);
      headers["Content-Type"] = "application/json";
    }

    try {
      const response = await transport({
        method: options.method ?? "GET",
        url: buildUrl(config.apiBaseUrl, options.path, options.query),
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
          code: "ML_API_ERRO",
          message: portugueseApiError(response.status, parsed),
          status: response.status,
          body: parsed,
        };
      }

      return {
        ok: true,
        data: parsed as T,
        status: response.status,
        headers: response.headers,
      };
    } catch {
      return {
        ok: false,
        code: "ML_REDE",
        message: "Não foi possível contatar a API do Mercado Livre. Tente novamente.",
      };
    }
  }

  return {
    config,
    request,
    async exchangeAuthorizationCode(input: {
      code: string;
      redirectUri: string;
    }) {
      return request<{
        access_token: string;
        token_type?: string;
        expires_in?: number;
        scope?: string;
        user_id?: number | string;
        refresh_token?: string;
      }>({
        method: "POST",
        path: "/oauth/token",
        form: {
          grant_type: "authorization_code",
          client_id: config.appId,
          client_secret: config.clientSecret,
          code: input.code,
          redirect_uri: input.redirectUri,
        },
      });
    },
    async refreshAccessToken(refreshToken: string) {
      return request<{
        access_token: string;
        token_type?: string;
        expires_in?: number;
        scope?: string;
        user_id?: number | string;
        refresh_token?: string;
      }>({
        method: "POST",
        path: "/oauth/token",
        form: {
          grant_type: "refresh_token",
          client_id: config.appId,
          client_secret: config.clientSecret,
          refresh_token: refreshToken,
        },
      });
    },
    async getUser(accessToken: string, userId: string | number = "me") {
      return request<{
        id: number;
        nickname?: string;
        tags?: string[];
      }>({
        path: `/users/${userId}`,
        accessToken,
      });
    },
    async getListingPrices(input: {
      accessToken: string;
      price: number;
      categoryId?: string | null;
      listingTypeId?: string | null;
      logisticType?: string | null;
    }) {
      return request<Array<{
        listing_type_id?: string;
        listing_type_name?: string;
        sale_fee_amount?: number;
        sale_fee_details?: { fixed_fee?: number; percentage_fee?: number };
        currency_id?: string;
      }>>({
        path: `/sites/${config.siteId}/listing_prices`,
        accessToken: input.accessToken,
        query: {
          price: input.price,
          category_id: input.categoryId ?? undefined,
          listing_type_id: input.listingTypeId ?? undefined,
          logistic_type: input.logisticType ?? undefined,
        },
      });
    },
    async getOrder(accessToken: string, orderId: string) {
      return request<Record<string, unknown>>({
        path: `/orders/${orderId}`,
        accessToken,
      });
    },
    async createItem(accessToken: string, payload: Record<string, unknown>) {
      return request<Record<string, unknown>>({
        method: "POST",
        path: "/items",
        accessToken,
        json: payload,
      });
    },
    async createMultiwarehouseItem(accessToken: string, payload: Record<string, unknown>) {
      return request<Record<string, unknown>>({
        method: "POST",
        path: "/items/multiwarehouse",
        accessToken,
        json: payload,
      });
    },
    async updateItem(accessToken: string, itemId: string, payload: Record<string, unknown>) {
      return request<Record<string, unknown>>({
        method: "PUT",
        path: `/items/${itemId}`,
        accessToken,
        json: payload,
      });
    },
    async updateUserProductStock(input: {
      accessToken: string;
      userProductId: string;
      locations: Array<{ store_id: string; network_node_id?: string; quantity: number }>;
      version: string;
    }) {
      return request<Record<string, unknown>>({
        method: "PUT",
        path: `/user-products/${input.userProductId}/stock/type/seller_warehouse`,
        accessToken: input.accessToken,
        headers: { "x-version": input.version },
        json: { locations: input.locations },
      });
    },
    async getUserProductStock(accessToken: string, userProductId: string) {
      return request<Record<string, unknown>>({
        path: `/user-products/${userProductId}/stock`,
        accessToken,
      });
    },
    async uploadShipmentInvoice(input: {
      accessToken: string;
      shipmentId: string;
      xml: string;
    }) {
      return request<unknown>({
        method: "POST",
        path: `/shipments/${input.shipmentId}/invoice_data/`,
        accessToken: input.accessToken,
        query: { siteId: config.siteId },
        xml: input.xml,
      });
    },
    async getCategoryAttributes(accessToken: string, categoryId: string) {
      return request<Array<Record<string, unknown>>>({
        path: `/categories/${categoryId}/attributes`,
        accessToken,
      });
    },
  };
}

export type MercadoLivreClient = ReturnType<typeof createMercadoLivreClient>;
