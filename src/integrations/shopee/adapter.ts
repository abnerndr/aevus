import type {
  CalculateFeesResult,
  ConnectInput,
  ConnectResult,
  FetchOrdersInput,
  FetchOrdersResult,
  MarketplaceAdapter,
  PublishProductInput,
  PublishProductResult,
  RefreshTokenInput,
  RefreshTokenResult,
  SyncStockInput,
  SyncStockResult,
  TestConnectionInput,
  TestConnectionResult,
  UploadInvoiceInput,
  UploadInvoiceResult,
} from "../types";
import {
  buildAttributeList,
  missingRequiredAttributes,
  normalizeCategoryAttributes,
} from "./category-attributes";
import { createShopeeClient, type ShopeeClient } from "./client";
import { getShopeeConfig, type ShopeeConfig } from "./config";
import { defaultShopeeTransport, type ShopeeHttpTransport } from "./http";
import { extractNfeAccessKeyFromXml, isAuthorizedNfeProcXml } from "./invoice-xml";
import { parseLogisticInfoMeta, pickEnabledLogistics } from "./logistics";
import { fetchSafeMediaBytes } from "./media-fetch";
import { normalizeShopeeOrder } from "./normalize-order";

function expiresAtFrom(expireIn?: number): string | undefined {
  if (typeof expireIn !== "number" || !Number.isFinite(expireIn)) return undefined;
  return new Date(Date.now() + expireIn * 1000).toISOString();
}

function shopIdFrom(input: {
  externalShopId?: string;
  extras?: Record<string, string>;
}): string | null {
  const fromExtras = input.extras?.shopId?.trim();
  if (fromExtras) return fromExtras;
  const fromExternal = input.externalShopId?.trim();
  return fromExternal || null;
}

function centsToReais(cents: number) {
  return Math.round(cents) / 100;
}

/** Convert grams → KG; missing/invalid weight fails closed (never fabricate). */
function gramsToKg(
  weightG?: number,
): { ok: true; kg: number } | { ok: false; code: string; message: string } {
  if (typeof weightG !== "number" || !Number.isFinite(weightG) || weightG <= 0) {
    return {
      ok: false,
      code: "SHOPEE_PESO_OBRIGATORIO",
      message:
        "Informe o peso do produto em gramas (valor positivo). A Shopee exige peso em KG e não inventamos um padrão.",
    };
  }
  return { ok: true, kg: Math.round((weightG / 1000) * 1000) / 1000 };
}

function extractImageIds(data: unknown): string[] {
  if (!data || typeof data !== "object") return [];
  const record = data as Record<string, unknown>;
  const info = record.image_info as { image_id?: string } | undefined;
  if (info?.image_id) return [String(info.image_id)];
  const list = record.image_info_list;
  if (Array.isArray(list)) {
    return list.flatMap((entry) => {
      if (!entry || typeof entry !== "object") return [];
      const nested = (entry as { image_info?: { image_id?: string } }).image_info;
      return nested?.image_id ? [String(nested.image_id)] : [];
    });
  }
  return [];
}

function filenameFromUrl(url: string, index: number): string {
  try {
    const path = new URL(url).pathname;
    const base = path.split("/").pop() || `image-${index}.jpg`;
    return base.includes(".") ? base : `${base}.jpg`;
  } catch {
    return `image-${index}.jpg`;
  }
}

export function createShopeeAdapter(options?: {
  transport?: ShopeeHttpTransport;
  config?: ShopeeConfig;
  client?: ShopeeClient;
  mediaFetch?: typeof fetchSafeMediaBytes;
  nowSeconds?: () => number;
}): MarketplaceAdapter {
  const transport = options?.transport ?? defaultShopeeTransport;
  const mediaFetch = options?.mediaFetch ?? fetchSafeMediaBytes;

  function resolveClient():
    | { ok: true; client: ShopeeClient; config: ShopeeConfig }
    | { ok: false; code: string; message: string } {
    if (options?.client && options.config) {
      return { ok: true, client: options.client, config: options.config };
    }
    const config = options?.config ?? getShopeeConfig();
    if ("error" in config) {
      return { ok: false, code: "SHOPEE_NAO_CONFIGURADO", message: config.error };
    }
    return {
      ok: true,
      client:
        options?.client
        ?? createShopeeClient({
          config,
          transport,
          nowSeconds: options?.nowSeconds,
        }),
      config,
    };
  }

  return {
    channel: "shopee",
    available: true,

    async connect(input: ConnectInput): Promise<ConnectResult> {
      const resolved = resolveClient();
      if (!resolved.ok) return resolved;
      const { client } = resolved;

      const shopId = input.externalShopId?.trim();
      if (!shopId) {
        return {
          ok: false,
          code: "SHOPEE_SHOP_ID_OBRIGATORIO",
          message: "O callback da Shopee precisa informar shop_id junto com o code.",
        };
      }

      const token = await client.getAccessToken({
        code: input.authorizationCode,
        shopId,
      });
      if (!token.ok) return { ok: false, code: token.code, message: token.message };

      // Auth endpoints return tokens at the top level (expire_in).
      const payload = token.raw;
      const accessToken =
        (typeof payload.access_token === "string" && payload.access_token)
        || (typeof token.data?.access_token === "string" ? token.data.access_token : null);
      const refreshToken =
        (typeof payload.refresh_token === "string" && payload.refresh_token)
        || (typeof token.data?.refresh_token === "string" ? token.data.refresh_token : undefined);
      const expireIn =
        typeof payload.expire_in === "number"
          ? payload.expire_in
          : typeof token.data?.expire_in === "number"
            ? token.data.expire_in
            : undefined;

      if (!accessToken) {
        return {
          ok: false,
          code: "SHOPEE_TOKEN_INVALIDO",
          message: "A Shopee não retornou um access token válido.",
        };
      }

      const shop = await client.getShopInfo(accessToken, shopId);
      if (!shop.ok) return { ok: false, code: shop.code, message: shop.message };

      const resolvedShopId = String(shop.data?.shop_id ?? shopId);
      if (input.externalShopId && input.externalShopId !== resolvedShopId) {
        return {
          ok: false,
          code: "SHOPEE_LOJA_DIVERGENTE",
          message: "A loja autorizada na Shopee não corresponde ao shop_id esperado.",
        };
      }

      return {
        ok: true,
        accessToken,
        refreshToken,
        expiresAt: expiresAtFrom(expireIn),
        scopes: ["seller"],
        shopName: shop.data?.shop_name ?? `Shopee ${resolvedShopId}`,
        externalShopId: resolvedShopId,
        extras: { shopId: resolvedShopId },
      };
    },

    async refreshToken(input: RefreshTokenInput): Promise<RefreshTokenResult> {
      const resolved = resolveClient();
      if (!resolved.ok) return resolved;

      const shopId = shopIdFrom(input);
      if (!shopId) {
        return {
          ok: false,
          code: "SHOPEE_SHOP_ID_OBRIGATORIO",
          message: "shop_id é obrigatório para renovar o token da Shopee.",
        };
      }

      const token = await resolved.client.refreshAccessToken({
        refreshToken: input.refreshToken,
        shopId,
      });
      if (!token.ok) return { ok: false, code: token.code, message: token.message };

      const payload = token.raw;
      const accessToken =
        (typeof payload.access_token === "string" && payload.access_token)
        || (typeof token.data?.access_token === "string" ? token.data.access_token : null);
      const refreshToken =
        (typeof payload.refresh_token === "string" && payload.refresh_token)
        || (typeof token.data?.refresh_token === "string" ? token.data.refresh_token : undefined);
      const expireIn =
        typeof payload.expire_in === "number"
          ? payload.expire_in
          : typeof token.data?.expire_in === "number"
            ? token.data.expire_in
            : undefined;

      if (!accessToken) {
        return {
          ok: false,
          code: "SHOPEE_TOKEN_INVALIDO",
          message: "A Shopee não retornou um access token no refresh.",
        };
      }

      return {
        ok: true,
        accessToken,
        refreshToken,
        expiresAt: expiresAtFrom(expireIn),
        extras: { ...(input.extras ?? {}), shopId },
      };
    },

    async calculateFees(): Promise<CalculateFeesResult> {
      return {
        ok: false,
        code: "SHOPEE_COTACAO_INDISPONIVEL",
        message:
          "A Shopee não oferece cotação de taxa comparável via OpenAPI nesta versão. Use a regra configurada (fallback) — não é cotação oficial da API.",
      };
    },

    async publishProduct(input: PublishProductInput): Promise<PublishProductResult> {
      const resolved = resolveClient();
      if (!resolved.ok) return resolved;
      const { client } = resolved;

      const shopId = shopIdFrom(input);
      if (!shopId) {
        return {
          ok: false,
          code: "SHOPEE_SHOP_ID_OBRIGATORIO",
          message: "shop_id é obrigatório para publicar na Shopee.",
        };
      }

      if (!input.product.categoryId?.trim()) {
        return {
          ok: false,
          code: "SHOPEE_CATEGORIA_OBRIGATORIA",
          message: "Selecione a categoria da Shopee antes de publicar.",
        };
      }

      if (input.product.images.length === 0) {
        return {
          ok: false,
          code: "SHOPEE_IMAGEM_OBRIGATORIA",
          message: "Informe ao menos uma imagem (URL http/https) para publicar. A Shopee exige image_id (não URL crua).",
        };
      }

      const meta = input.product.publicationMetadata ?? {};
      const existingId =
        typeof meta.externalItemId === "string" ? meta.externalItemId : undefined;

      const attributesResult = await client.getCategoryAttributes({
        accessToken: input.accessToken,
        shopId,
        categoryId: input.product.categoryId.trim(),
      });
      if (!attributesResult.ok) {
        return {
          ok: false,
          code: attributesResult.code,
          message: attributesResult.message,
        };
      }
      const fields = normalizeCategoryAttributes(attributesResult.data);
      const missing = missingRequiredAttributes(fields, input.product.attributes);
      if (missing.length > 0) {
        return {
          ok: false,
          code: "SHOPEE_ATRIBUTOS_OBRIGATORIOS",
          message: `Preencha os atributos obrigatórios da categoria: ${missing
            .map((field) => field.label)
            .join(", ")}.`,
        };
      }

      const locationId =
        (typeof meta.locationId === "string" && meta.locationId)
        || input.extras?.locationId
        || undefined;

      // Upload images → IDs (never send raw URLs as image_id).
      const imageIds: string[] = [];
      for (const [index, imageUrl] of input.product.images.slice(0, 9).entries()) {
        if (imageUrl.startsWith("shopee-image:")) {
          imageIds.push(imageUrl.slice("shopee-image:".length));
          continue;
        }
        const media = await mediaFetch(imageUrl);
        if (!media.ok) {
          return { ok: false, code: media.code, message: media.message };
        }
        const uploaded = await client.uploadImage({
          accessToken: input.accessToken,
          shopId,
          bytes: media.bytes,
          filename: filenameFromUrl(imageUrl, index),
          contentType: media.contentType,
        });
        if (!uploaded.ok) {
          return { ok: false, code: uploaded.code, message: uploaded.message };
        }
        if (uploaded.warning) {
          return {
            ok: false,
            code: "SHOPEE_UPLOAD_PARCIAL",
            message: `Upload de imagem com aviso da Shopee (falha parcial): ${uploaded.warning}`,
          };
        }
        const ids = extractImageIds(uploaded.data);
        if (ids.length === 0) {
          return {
            ok: false,
            code: "SHOPEE_IMAGEM_SEM_ID",
            message: "A Shopee não retornou image_id após o upload.",
          };
        }
        imageIds.push(...ids);
      }

      const fromMeta = parseLogisticInfoMeta(meta.logisticInfo);
      let logisticInfo = fromMeta ?? [];
      if (!fromMeta) {
        const channels = await client.getChannelList(input.accessToken, shopId);
        if (!channels.ok) {
          return { ok: false, code: channels.code, message: channels.message };
        }
        if (channels.warning) {
          return {
            ok: false,
            code: "SHOPEE_LOGISTICA_PARCIAL",
            message: `Consulta de logística com aviso da Shopee (falha parcial): ${channels.warning}`,
          };
        }
        logisticInfo = pickEnabledLogistics(channels.data?.logistics_channel_list);
      }

      if (logisticInfo.length === 0) {
        return {
          ok: false,
          code: "SHOPEE_LOGISTICA_OBRIGATORIA",
          message:
            "Nenhuma logística habilitada encontrada. Ative canais de envio na Shopee ou selecione logisticInfo na publicação.",
        };
      }

      const weight = gramsToKg(input.product.weightG);
      if (!weight.ok) return weight;

      const dimensions = input.product.dimensions;
      if (
        !dimensions
        || !Number.isFinite(dimensions.lengthCm)
        || !Number.isFinite(dimensions.widthCm)
        || !Number.isFinite(dimensions.heightCm)
        || dimensions.lengthCm <= 0
        || dimensions.widthCm <= 0
        || dimensions.heightCm <= 0
      ) {
        return {
          ok: false,
          code: "SHOPEE_DIMENSOES_OBRIGATORIAS",
          message:
            "Informe comprimento, largura e altura em CM (valores positivos). A Shopee exige dimensões e não inventamos padrões.",
        };
      }

      const sellerStock: Array<{ stock: number; location_id?: string }> = [
        locationId
          ? { stock: input.product.stock, location_id: locationId }
          : { stock: input.product.stock },
      ];

      const payload: Record<string, unknown> = {
        item_name: input.product.title.slice(0, 120),
        description: (input.product.description ?? input.product.title).slice(0, 3000),
        weight: weight.kg,
        category_id: Number(input.product.categoryId) || input.product.categoryId,
        image: { image_id_list: imageIds },
        logistic_info: logisticInfo,
        condition: "NEW",
        item_status: "NORMAL",
        original_price: centsToReais(input.product.salePriceCents),
        seller_stock: sellerStock,
        attribute_list: buildAttributeList(input.product.attributes),
        dimension: {
          package_length: dimensions.lengthCm,
          package_width: dimensions.widthCm,
          package_height: dimensions.heightCm,
        },
      };

      if (existingId) {
        payload.item_id = Number(existingId) || existingId;
        const updated = await client.updateItem({
          accessToken: input.accessToken,
          shopId,
          payload,
        });
        if (!updated.ok) return { ok: false, code: updated.code, message: updated.message };
        if (updated.warning) {
          return {
            ok: false,
            code: "SHOPEE_ATUALIZACAO_PARCIAL",
            message: `Atualização com aviso da Shopee (falha parcial): ${updated.warning}`,
          };
        }

        const priceSync = await client.updatePrice({
          accessToken: input.accessToken,
          shopId,
          itemId: existingId,
          price: centsToReais(input.product.salePriceCents),
        });
        if (!priceSync.ok) {
          return { ok: false, code: priceSync.code, message: priceSync.message };
        }

        const stockSync = await client.updateStock({
          accessToken: input.accessToken,
          shopId,
          itemId: existingId,
          stock: input.product.stock,
          locationId,
        });
        if (!stockSync.ok) {
          return { ok: false, code: stockSync.code, message: stockSync.message };
        }

        return {
          ok: true,
          externalItemId: existingId,
          publicationMetadata: {
            ...meta,
            externalItemId: existingId,
            imageIdList: imageIds,
            locationId,
            logisticInfo,
            weightKg: weight.kg,
          },
        };
      }

      const created = await client.addItem({
        accessToken: input.accessToken,
        shopId,
        payload,
      });
      if (!created.ok) return { ok: false, code: created.code, message: created.message };
      if (created.warning) {
        return {
          ok: false,
          code: "SHOPEE_PUBLICACAO_PARCIAL",
          message: `Publicação com aviso da Shopee (falha parcial): ${created.warning}`,
        };
      }

      const externalItemId = String(created.data?.item_id ?? "");
      if (!externalItemId) {
        return {
          ok: false,
          code: "SHOPEE_PUBLICACAO_SEM_ID",
          message: "A Shopee não retornou o item_id da publicação.",
        };
      }

      return {
        ok: true,
        externalItemId,
        publicationMetadata: {
          ...meta,
          externalItemId,
          imageIdList: imageIds,
          locationId,
          logisticInfo,
          weightKg: weight.kg,
        },
      };
    },

    async syncStock(input: SyncStockInput): Promise<SyncStockResult> {
      const resolved = resolveClient();
      if (!resolved.ok) return resolved;

      const shopId = shopIdFrom(input);
      if (!shopId) {
        return {
          ok: false,
          code: "SHOPEE_SHOP_ID_OBRIGATORIO",
          message: "shop_id é obrigatório para sincronizar estoque na Shopee.",
        };
      }

      const locationId =
        (typeof input.publicationMetadata?.locationId === "string"
          && input.publicationMetadata.locationId)
        || input.extras?.locationId
        || undefined;

      const updated = await resolved.client.updateStock({
        accessToken: input.accessToken,
        shopId,
        itemId: input.externalItemId,
        stock: input.quantity,
        locationId,
      });
      if (!updated.ok) return { ok: false, code: updated.code, message: updated.message };
      if (updated.warning) {
        return {
          ok: false,
          code: "SHOPEE_ESTOQUE_PARCIAL",
          message: `Atualização de estoque com aviso da Shopee (falha parcial): ${updated.warning}`,
        };
      }

      return { ok: true, externalItemId: input.externalItemId, quantity: input.quantity };
    },

    async fetchOrders(input: FetchOrdersInput): Promise<FetchOrdersResult> {
      const resolved = resolveClient();
      if (!resolved.ok) return resolved;

      const shopId = shopIdFrom(input);
      if (!shopId) {
        return {
          ok: false,
          code: "SHOPEE_SHOP_ID_OBRIGATORIO",
          message: "shop_id é obrigatório para importar pedidos da Shopee.",
        };
      }

      const pageSize = Math.min(Math.max(input.pageSize ?? 20, 1), 100);
      const now = Math.floor(Date.now() / 1000);
      const timeFrom = input.createdFrom
        ? Math.floor(Date.parse(input.createdFrom) / 1000)
        : input.updatedFrom
          ? Math.floor(Date.parse(input.updatedFrom) / 1000)
          : now - 14 * 24 * 60 * 60;
      const timeTo = input.createdTo
        ? Math.floor(Date.parse(input.createdTo) / 1000)
        : input.updatedTo
          ? Math.floor(Date.parse(input.updatedTo) / 1000)
          : now;
      const timeRangeField = input.updatedFrom || input.updatedTo ? "update_time" : "create_time";

      const list = await resolved.client.getOrderList({
        accessToken: input.accessToken,
        shopId,
        timeFrom,
        timeTo,
        pageSize,
        cursor: input.pageToken,
        timeRangeField,
      });
      if (!list.ok) return { ok: false, code: list.code, message: list.message };
      if (list.warning) {
        return {
          ok: false,
          code: "SHOPEE_PEDIDOS_PARCIAIS",
          message: `Listagem de pedidos com aviso da Shopee (falha parcial): ${list.warning}`,
        };
      }

      const snList = (list.data?.order_list ?? [])
        .map((row) => (typeof row.order_sn === "string" ? row.order_sn : null))
        .filter((sn): sn is string => Boolean(sn));

      if (snList.length === 0) {
        return {
          ok: true,
          orders: [],
          nextPageToken: list.data?.more ? list.data.next_cursor : undefined,
        };
      }

      const detail = await resolved.client.getOrderDetail({
        accessToken: input.accessToken,
        shopId,
        orderSnList: snList,
      });
      if (!detail.ok) return { ok: false, code: detail.code, message: detail.message };
      if (detail.warning) {
        return {
          ok: false,
          code: "SHOPEE_PEDIDOS_PARCIAIS",
          message: `Detalhe de pedidos com aviso da Shopee (falha parcial): ${detail.warning}`,
        };
      }

      const orders = [];
      const normalizeErrors: string[] = [];
      for (const raw of detail.data?.order_list ?? []) {
        const normalized = normalizeShopeeOrder(raw);
        if ("error" in normalized) {
          normalizeErrors.push(normalized.error);
          continue;
        }
        orders.push(normalized);
      }

      if (normalizeErrors.length > 0) {
        const total = (detail.data?.order_list ?? []).length;
        return {
          ok: false,
          code:
            orders.length === 0
              ? "SHOPEE_PEDIDOS_INVALIDOS"
              : "SHOPEE_PEDIDOS_PARCIAIS",
          message:
            orders.length === 0
              ? "A Shopee retornou pedidos que não puderam ser normalizados."
              : `Falha parcial na importação: ${normalizeErrors.length} de ${total} pedido(s) não puderam ser normalizados (${normalizeErrors[0]}).`,
        };
      }

      return {
        ok: true,
        orders,
        nextPageToken: list.data?.more ? list.data.next_cursor || undefined : undefined,
      };
    },

    async uploadInvoice(input: UploadInvoiceInput): Promise<UploadInvoiceResult> {
      const resolved = resolveClient();
      if (!resolved.ok) return resolved;

      if (!resolved.config.allowInvoiceUpload) {
        return {
          ok: false,
          code: "SHOPEE_INVOICE_DESABILITADO",
          message:
            "Envio de NF-e à Shopee está desabilitado (defina SHOPEE_ALLOW_INVOICE_UPLOAD=true apenas com XML autorizado de produção). O atraso de 5 minutos pós-emissão é responsabilidade da T13 — este adapter não dorme na requisição.",
        };
      }

      if (!isAuthorizedNfeProcXml(input.xml)) {
        return {
          ok: false,
          code: "SHOPEE_XML_INVALIDO",
          message:
            "Informe um XML nfeProc autorizado de produção. XML de homologação Focus/SEFAZ (tpAmb=2) não é aceito.",
        };
      }

      const shopId = shopIdFrom(input);
      if (!shopId) {
        return {
          ok: false,
          code: "SHOPEE_SHOP_ID_OBRIGATORIO",
          message: "shop_id é obrigatório para enviar NF-e à Shopee.",
        };
      }

      const orderSn = input.target.orderSn?.trim();
      if (!orderSn) {
        return {
          ok: false,
          code: "SHOPEE_ORDER_SN_OBRIGATORIO",
          message: "Informe o order_sn da Shopee para enviar a nota fiscal.",
        };
      }

      // Multipart XML + order_sn + file_type=4. Do NOT sleep 5 minutes here (T13 owns delay/retry).
      const uploaded = await resolved.client.uploadInvoiceDoc({
        accessToken: input.accessToken,
        shopId,
        orderSn,
        xml: input.xml,
      });
      if (!uploaded.ok) {
        return { ok: false, code: uploaded.code, message: uploaded.message };
      }
      if (uploaded.warning) {
        return {
          ok: true,
          accepted: false,
          providerReference: orderSn,
          errors: [uploaded.warning],
        };
      }

      const accessKey = extractNfeAccessKeyFromXml(input.xml) ?? undefined;
      return {
        ok: true,
        accepted: true,
        providerReference: accessKey ?? orderSn,
      };
    },

    async testConnection(input: TestConnectionInput): Promise<TestConnectionResult> {
      const resolved = resolveClient();
      if (!resolved.ok) return resolved;

      const shopId = shopIdFrom(input);
      if (!shopId) {
        return {
          ok: false,
          code: "SHOPEE_SHOP_ID_OBRIGATORIO",
          message: "shop_id é obrigatório para testar a conexão Shopee.",
        };
      }

      const shop = await resolved.client.getShopInfo(input.accessToken, shopId);
      if (!shop.ok) return { ok: false, code: shop.code, message: shop.message };

      const externalShopId = String(shop.data?.shop_id ?? shopId);
      if (input.externalShopId && input.externalShopId !== externalShopId) {
        return {
          ok: false,
          code: "SHOPEE_LOJA_DIVERGENTE",
          message: "O token não pertence à loja conectada.",
        };
      }

      return {
        ok: true,
        shopName: shop.data?.shop_name,
        externalShopId,
      };
    },
  };
}
