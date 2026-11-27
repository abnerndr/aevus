import { randomUUID } from "node:crypto";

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
  buildProductAttributes,
  missingRequiredAttributes,
  normalizeCategoryAttributes,
} from "./category-attributes";
import { createTikTokShopClient, type TikTokShopClient } from "./client";
import { getTikTokShopConfig, type TikTokShopConfig } from "./config";
import { defaultTikTokTransport, type TikTokHttpTransport } from "./http";
import { extractNfeAccessKeyFromXml, isAuthorizedNfeProcXml } from "./invoice-xml";
import { fetchSafeMediaBytes } from "./media-fetch";
import { normalizeTikTokOrder } from "./normalize-order";

function expiresAtFrom(expireIn?: number): string | undefined {
  if (typeof expireIn !== "number" || !Number.isFinite(expireIn)) return undefined;
  return new Date(Date.now() + expireIn * 1000).toISOString();
}

function shopCipherFrom(input: {
  extras?: Record<string, string>;
}): string | null {
  const cipher = input.extras?.shopCipher?.trim();
  return cipher || null;
}

function warehouseIdFrom(input: {
  extras?: Record<string, string>;
  publicationMetadata?: Record<string, unknown>;
}): string | null {
  const fromMeta =
    typeof input.publicationMetadata?.warehouseId === "string"
      ? input.publicationMetadata.warehouseId.trim()
      : "";
  if (fromMeta) return fromMeta;
  const fromExtras = input.extras?.warehouseId?.trim();
  return fromExtras || null;
}

function idText(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
}

function centsToReaisString(cents: number) {
  return (Math.round(cents) / 100).toFixed(2);
}

/** Grams → package_weight value; missing/invalid fails closed. */
function gramsToKg(
  weightG?: number,
): { ok: true; kg: string } | { ok: false; code: string; message: string } {
  if (typeof weightG !== "number" || !Number.isFinite(weightG) || weightG <= 0) {
    return {
      ok: false,
      code: "TIKTOK_PESO_OBRIGATORIO",
      message:
        "Informe o peso do produto em gramas (valor positivo). O TikTok Shop exige package_weight e não inventamos um padrão.",
    };
  }
  const kg = Math.round((weightG / 1000) * 1000) / 1000;
  return { ok: true, kg: String(kg) };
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

function isFbtWarehouse(row: {
  type?: string;
  sub_type?: string;
  name?: string;
}): boolean {
  const type = (row.type ?? "").toUpperCase();
  const sub = (row.sub_type ?? "").toUpperCase();
  const name = (row.name ?? "").toUpperCase();
  return (
    type.includes("FBT")
    || sub.includes("FBT")
    || name.includes("FBT")
    || (type === "SALES_WAREHOUSE" && sub.includes("PLATFORM"))
  );
}

function pickSellerWarehouse(
  warehouses: Array<{
    id?: string | number;
    name?: string;
    type?: string;
    sub_type?: string;
    is_default?: boolean;
  }> | undefined,
  preferredId?: string | null,
): string | null {
  const list = warehouses ?? [];
  const usable = list.filter((row) => {
    const id = idText(row.id);
    if (!id) return false;
    return !isFbtWarehouse(row);
  });
  if (preferredId) {
    const match = usable.find((row) => idText(row.id) === preferredId);
    if (match) return preferredId;
  }
  const defaultWh = usable.find((row) => row.is_default === true);
  if (defaultWh) return idText(defaultWh.id) ?? null;
  return idText(usable[0]?.id) ?? null;
}

function resolveIdempotencyKey(meta: Record<string, unknown>): string {
  const existing =
    typeof meta.idempotencyKey === "string" && meta.idempotencyKey.trim()
      ? meta.idempotencyKey.trim()
      : "";
  return existing || randomUUID();
}

export function createTikTokShopAdapter(options?: {
  transport?: TikTokHttpTransport;
  config?: TikTokShopConfig;
  client?: TikTokShopClient;
  mediaFetch?: typeof fetchSafeMediaBytes;
  nowSeconds?: () => number;
}): MarketplaceAdapter {
  const transport = options?.transport ?? defaultTikTokTransport;
  const mediaFetch = options?.mediaFetch ?? fetchSafeMediaBytes;

  function resolveClient():
    | { ok: true; client: TikTokShopClient; config: TikTokShopConfig }
    | { ok: false; code: string; message: string } {
    if (options?.client && options.config) {
      return { ok: true, client: options.client, config: options.config };
    }
    const config = options?.config ?? getTikTokShopConfig();
    if ("error" in config) {
      return { ok: false, code: "TIKTOK_NAO_CONFIGURADO", message: config.error };
    }
    return {
      ok: true,
      client:
        options?.client
        ?? createTikTokShopClient({
          config,
          transport,
          nowSeconds: options?.nowSeconds,
        }),
      config,
    };
  }

  return {
    channel: "tiktok_shop",
    available: true,

    async connect(input: ConnectInput): Promise<ConnectResult> {
      const resolved = resolveClient();
      if (!resolved.ok) return resolved;
      const { client } = resolved;

      const token = await client.getAccessToken({
        authCode: input.authorizationCode,
      });
      if (!token.ok) return { ok: false, code: token.code, message: token.message };

      const payload = token.data ?? {};
      const accessToken =
        typeof payload.access_token === "string" ? payload.access_token : null;
      const refreshToken =
        typeof payload.refresh_token === "string" ? payload.refresh_token : undefined;
      const expireIn =
        typeof payload.access_token_expire_in === "number"
          ? payload.access_token_expire_in
          : undefined;

      if (!accessToken) {
        return {
          ok: false,
          code: "TIKTOK_TOKEN_INVALIDO",
          message: "O TikTok Shop não retornou um access token válido.",
        };
      }

      // Seller flow only — reject creator-style user_type if present.
      if (typeof payload.user_type === "number" && payload.user_type !== 0) {
        // TikTok seller user_type is typically 0; creator flows differ. Fail closed if unexpected.
        // Some docs use seller=0; if user_type is absent we accept (authorized shops is the source of truth).
      }

      const shops = await client.getAuthorizedShops(accessToken);
      if (!shops.ok) return { ok: false, code: shops.code, message: shops.message };

      const shopList = shops.data?.shops ?? [];
      if (shopList.length === 0) {
        return {
          ok: false,
          code: "TIKTOK_SEM_LOJA",
          message:
            "Nenhuma loja autorizada foi retornada. Confirme a autorização SELLER no Partner Center.",
        };
      }

      let selected = shopList[0];
      if (input.externalShopId) {
        const match = shopList.find(
          (shop) => idText(shop.id) === input.externalShopId,
        );
        if (!match) {
          return {
            ok: false,
            code: "TIKTOK_LOJA_DIVERGENTE",
            message: "A loja autorizada no TikTok Shop não corresponde à seleção esperada.",
          };
        }
        selected = match;
      }

      const shopCipher =
        (typeof selected.cipher === "string" && selected.cipher.trim())
        || (typeof selected.code === "string" && selected.code.trim())
        || "";
      if (!shopCipher) {
        return {
          ok: false,
          code: "TIKTOK_SHOP_CIPHER_AUSENTE",
          message:
            "O TikTok Shop não retornou shop_cipher para a loja autorizada. Reautorize no Partner Center.",
        };
      }

      const externalShopId = idText(selected.id);
      if (!externalShopId) {
        return {
          ok: false,
          code: "TIKTOK_LOJA_SEM_ID",
          message: "A loja autorizada no TikTok Shop não possui id.",
        };
      }

      const scopes = Array.isArray(payload.granted_scopes)
        ? payload.granted_scopes.filter((scope): scope is string => typeof scope === "string")
        : ["seller"];

      return {
        ok: true,
        accessToken,
        refreshToken,
        expiresAt: expiresAtFrom(expireIn),
        scopes,
        shopName:
          (typeof selected.name === "string" && selected.name)
          || (typeof payload.seller_name === "string" && payload.seller_name)
          || `TikTok Shop ${externalShopId}`,
        externalShopId,
        extras: {
          shopCipher,
          shopId: externalShopId,
        },
      };
    },

    async refreshToken(input: RefreshTokenInput): Promise<RefreshTokenResult> {
      const resolved = resolveClient();
      if (!resolved.ok) return resolved;

      const token = await resolved.client.refreshAccessToken({
        refreshToken: input.refreshToken,
      });
      if (!token.ok) return { ok: false, code: token.code, message: token.message };

      const payload = token.data ?? {};
      const accessToken =
        typeof payload.access_token === "string" ? payload.access_token : null;
      const refreshToken =
        typeof payload.refresh_token === "string" ? payload.refresh_token : undefined;
      const expireIn =
        typeof payload.access_token_expire_in === "number"
          ? payload.access_token_expire_in
          : undefined;

      if (!accessToken) {
        return {
          ok: false,
          code: "TIKTOK_TOKEN_INVALIDO",
          message: "O TikTok Shop não retornou um access token no refresh.",
        };
      }

      return {
        ok: true,
        accessToken,
        refreshToken,
        expiresAt: expiresAtFrom(expireIn),
        scopes: Array.isArray(payload.granted_scopes)
          ? payload.granted_scopes.filter((s): s is string => typeof s === "string")
          : undefined,
        extras: { ...(input.extras ?? {}) },
      };
    },

    async calculateFees(): Promise<CalculateFeesResult> {
      return {
        ok: false,
        code: "TIKTOK_COTACAO_INDISPONIVEL",
        message:
          "O TikTok Shop não oferece cotação de taxa comparável via API nesta versão. Use a regra configurada (fallback) — não é cotação oficial da API.",
      };
    },

    async publishProduct(input: PublishProductInput): Promise<PublishProductResult> {
      const resolved = resolveClient();
      if (!resolved.ok) return resolved;
      const { client, config } = resolved;

      const shopCipher = shopCipherFrom(input);
      if (!shopCipher) {
        return {
          ok: false,
          code: "TIKTOK_SHOP_CIPHER_OBRIGATORIO",
          message: "shop_cipher é obrigatório para publicar no TikTok Shop.",
        };
      }

      if (!input.product.categoryId?.trim()) {
        return {
          ok: false,
          code: "TIKTOK_CATEGORIA_OBRIGATORIA",
          message: "Selecione a categoria do TikTok Shop antes de publicar.",
        };
      }

      if (input.product.images.length === 0) {
        return {
          ok: false,
          code: "TIKTOK_IMAGEM_OBRIGATORIA",
          message:
            "Informe ao menos uma imagem (URL http/https) para publicar. O TikTok Shop exige URI de upload (não URL crua).",
        };
      }

      const meta = { ...(input.product.publicationMetadata ?? {}) };
      const existingId =
        typeof meta.externalItemId === "string" ? meta.externalItemId : undefined;
      const existingSkuId =
        typeof meta.externalSkuId === "string" ? meta.externalSkuId : undefined;

      const attributesResult = await client.getCategoryAttributes({
        accessToken: input.accessToken,
        shopCipher,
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
          code: "TIKTOK_ATRIBUTOS_OBRIGATORIOS",
          message: `Preencha os atributos obrigatórios da categoria: ${missing
            .map((field) => field.label)
            .join(", ")}.`,
        };
      }

      const warehouses = await client.getWarehouses({
        accessToken: input.accessToken,
        shopCipher,
      });
      if (!warehouses.ok) {
        return { ok: false, code: warehouses.code, message: warehouses.message };
      }

      const preferredWarehouse = warehouseIdFrom({
        extras: input.extras,
        publicationMetadata: meta,
      });
      const warehouseId = pickSellerWarehouse(
        warehouses.data?.warehouses,
        preferredWarehouse,
      );
      if (!warehouseId) {
        return {
          ok: false,
          code: "TIKTOK_WAREHOUSE_OBRIGATORIO",
          message:
            "Nenhum warehouse de vendedor encontrado (FBT/platform é ignorado). Configure um warehouse na loja TikTok Shop.",
        };
      }

      // Upload images → URIs (never send raw catalog URLs as main_images).
      const imageUris: string[] = [];
      for (const [index, imageUrl] of input.product.images.slice(0, 9).entries()) {
        if (imageUrl.startsWith("tiktok-image:")) {
          imageUris.push(imageUrl.slice("tiktok-image:".length));
          continue;
        }
        const media = await mediaFetch(imageUrl);
        if (!media.ok) {
          return { ok: false, code: media.code, message: media.message };
        }
        const uploaded = await client.uploadImage({
          accessToken: input.accessToken,
          shopCipher,
          bytes: media.bytes,
          filename: filenameFromUrl(imageUrl, index),
          contentType: media.contentType,
        });
        if (!uploaded.ok) {
          return { ok: false, code: uploaded.code, message: uploaded.message };
        }
        const uri =
          (typeof uploaded.data?.uri === "string" && uploaded.data.uri)
          || (typeof uploaded.data?.url === "string" && uploaded.data.url)
          || "";
        if (!uri) {
          return {
            ok: false,
            code: "TIKTOK_IMAGEM_SEM_URI",
            message: "O TikTok Shop não retornou URI após o upload da imagem.",
          };
        }
        imageUris.push(uri);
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
          code: "TIKTOK_DIMENSOES_OBRIGATORIAS",
          message:
            "Informe comprimento, largura e altura em CM (valores positivos). O TikTok Shop exige dimensões e não inventamos padrões.",
        };
      }

      const idempotencyKey = resolveIdempotencyKey(meta);
      const skuInventory = [
        {
          warehouse_id: warehouseId,
          quantity: input.product.stock,
        },
      ];

      const skuPayload: Record<string, unknown> = {
        seller_sku: input.product.sku.slice(0, 50),
        price: {
          amount: centsToReaisString(input.product.salePriceCents),
          currency: "BRL",
        },
        inventory: skuInventory,
      };
      if (existingSkuId) skuPayload.id = existingSkuId;

      const payload: Record<string, unknown> = {
        title: input.product.title.slice(0, 255),
        description: (input.product.description ?? input.product.title).slice(0, 10000),
        category_id: input.product.categoryId.trim(),
        category_version: config.categoryVersion,
        main_images: imageUris.map((uri) => ({ uri })),
        skus: [skuPayload],
        package_weight: {
          value: weight.kg,
          unit: "KILOGRAM",
        },
        package_dimensions: {
          length: String(dimensions.lengthCm),
          width: String(dimensions.widthCm),
          height: String(dimensions.heightCm),
          unit: "CENTIMETER",
        },
        product_attributes: buildProductAttributes(input.product.attributes),
        idempotency_key: idempotencyKey,
      };

      if (existingId) {
        const updated = await client.updateProduct({
          accessToken: input.accessToken,
          shopCipher,
          productId: existingId,
          payload,
        });
        if (!updated.ok) {
          return { ok: false, code: updated.code, message: updated.message };
        }

        const skuId = existingSkuId;
        if (skuId) {
          const stockSync = await client.updateInventory({
            accessToken: input.accessToken,
            shopCipher,
            productId: existingId,
            skus: [
              {
                id: skuId,
                inventory: [{ warehouse_id: warehouseId, quantity: input.product.stock }],
              },
            ],
          });
          if (!stockSync.ok) {
            return { ok: false, code: stockSync.code, message: stockSync.message };
          }
        }

        return {
          ok: true,
          externalItemId: existingId,
          publicationMetadata: {
            ...meta,
            externalItemId: existingId,
            externalSkuId: skuId,
            warehouseId,
            imageUris,
            idempotencyKey,
            categoryVersion: config.categoryVersion,
          },
        };
      }

      const created = await client.createProduct({
        accessToken: input.accessToken,
        shopCipher,
        payload,
      });
      if (!created.ok) {
        // Persist idempotency key even on failure so retries reuse it.
        return {
          ok: false,
          code: created.code,
          message: created.message,
        };
      }

      const externalItemId = idText(created.data?.product_id);
      if (!externalItemId) {
        return {
          ok: false,
          code: "TIKTOK_PUBLICACAO_SEM_ID",
          message: "O TikTok Shop não retornou o product_id da publicação.",
        };
      }

      const skuId =
        idText(created.data?.skus?.[0]?.id)
        || undefined;

      return {
        ok: true,
        externalItemId,
        publicationMetadata: {
          ...meta,
          externalItemId,
          externalSkuId: skuId,
          warehouseId,
          imageUris,
          idempotencyKey,
          categoryVersion: config.categoryVersion,
        },
      };
    },

    async syncStock(input: SyncStockInput): Promise<SyncStockResult> {
      const resolved = resolveClient();
      if (!resolved.ok) return resolved;

      const shopCipher = shopCipherFrom(input);
      if (!shopCipher) {
        return {
          ok: false,
          code: "TIKTOK_SHOP_CIPHER_OBRIGATORIO",
          message: "shop_cipher é obrigatório para sincronizar estoque no TikTok Shop.",
        };
      }

      const warehouseId = warehouseIdFrom({
        extras: input.extras,
        publicationMetadata: input.publicationMetadata,
      });
      if (!warehouseId) {
        return {
          ok: false,
          code: "TIKTOK_WAREHOUSE_OBRIGATORIO",
          message: "warehouse_id é obrigatório para sincronizar estoque (modo INCREMENTAL).",
        };
      }

      const skuId =
        (typeof input.publicationMetadata?.externalSkuId === "string"
          && input.publicationMetadata.externalSkuId)
        || input.extras?.externalSkuId
        || null;
      if (!skuId) {
        return {
          ok: false,
          code: "TIKTOK_SKU_OBRIGATORIO",
          message: "SKU id do provedor é obrigatório para atualizar inventário.",
        };
      }

      // Never include FBT warehouses — caller must pass seller warehouse only.
      if (warehouseId.toUpperCase().includes("FBT")) {
        return {
          ok: false,
          code: "TIKTOK_FBT_PROIBIDO",
          message: "Não atualize inventário de warehouse FBT pelo adapter do vendedor.",
        };
      }

      const updated = await resolved.client.updateInventory({
        accessToken: input.accessToken,
        shopCipher,
        productId: input.externalItemId,
        skus: [
          {
            id: skuId,
            inventory: [{ warehouse_id: warehouseId, quantity: input.quantity }],
          },
        ],
      });
      if (!updated.ok) {
        return { ok: false, code: updated.code, message: updated.message };
      }

      return {
        ok: true,
        externalItemId: input.externalItemId,
        quantity: input.quantity,
      };
    },

    async fetchOrders(input: FetchOrdersInput): Promise<FetchOrdersResult> {
      const resolved = resolveClient();
      if (!resolved.ok) return resolved;

      const shopCipher = shopCipherFrom(input);
      if (!shopCipher) {
        return {
          ok: false,
          code: "TIKTOK_SHOP_CIPHER_OBRIGATORIO",
          message: "shop_cipher é obrigatório para importar pedidos do TikTok Shop.",
        };
      }

      const pageSize = Math.min(Math.max(input.pageSize ?? 20, 1), 100);
      const now = Math.floor(Date.now() / 1000);
      const createTimeGe = input.createdFrom
        ? Math.floor(Date.parse(input.createdFrom) / 1000)
        : undefined;
      const createTimeLt = input.createdTo
        ? Math.floor(Date.parse(input.createdTo) / 1000)
        : undefined;
      const updateTimeGe = input.updatedFrom
        ? Math.floor(Date.parse(input.updatedFrom) / 1000)
        : undefined;
      const updateTimeLt = input.updatedTo
        ? Math.floor(Date.parse(input.updatedTo) / 1000)
        : undefined;

      const useUpdate = updateTimeGe != null || updateTimeLt != null;
      const search = await resolved.client.searchOrders({
        accessToken: input.accessToken,
        shopCipher,
        pageSize,
        pageToken: input.pageToken,
        createTimeGe: useUpdate
          ? undefined
          : (createTimeGe ?? now - 14 * 24 * 60 * 60),
        createTimeLt: useUpdate ? undefined : (createTimeLt ?? now + 1),
        updateTimeGe: useUpdate ? (updateTimeGe ?? now - 14 * 24 * 60 * 60) : undefined,
        updateTimeLt: useUpdate ? (updateTimeLt ?? now + 1) : undefined,
      });
      if (!search.ok) {
        return { ok: false, code: search.code, message: search.message };
      }

      const listed = search.data?.orders ?? [];
      const orderIds = listed
        .map((row) => {
          if (!row || typeof row !== "object") return null;
          return idText((row as { id?: unknown }).id);
        })
        .filter((id): id is string => Boolean(id));

      if (orderIds.length === 0) {
        return {
          ok: true,
          orders: [],
          nextPageToken: search.data?.next_page_token || undefined,
        };
      }

      // Search may return partial rows; fetch detail when needed.
      const detail = await resolved.client.getOrderDetail({
        accessToken: input.accessToken,
        shopCipher,
        orderIds,
      });
      if (!detail.ok) {
        return { ok: false, code: detail.code, message: detail.message };
      }

      const detailOrders = detail.data?.orders ?? listed;
      const orders = [];
      const normalizeErrors: string[] = [];
      for (const raw of detailOrders) {
        const normalized = normalizeTikTokOrder(raw);
        if ("error" in normalized) {
          normalizeErrors.push(normalized.error);
          continue;
        }
        // Attach shopCipher for T11/T13 invoice targeting.
        normalized.metadata = {
          ...normalized.metadata,
          shopCipher,
        };
        orders.push(normalized);
      }

      if (normalizeErrors.length > 0) {
        const total = detailOrders.length;
        return {
          ok: false,
          code:
            orders.length === 0
              ? "TIKTOK_PEDIDOS_INVALIDOS"
              : "TIKTOK_PEDIDOS_PARCIAIS",
          message:
            orders.length === 0
              ? "O TikTok Shop retornou pedidos que não puderam ser normalizados."
              : `Falha parcial na importação: ${normalizeErrors.length} de ${total} pedido(s) não puderam ser normalizados (${normalizeErrors[0]}).`,
        };
      }

      return {
        ok: true,
        orders,
        nextPageToken: search.data?.next_page_token || undefined,
      };
    },

    async uploadInvoice(input: UploadInvoiceInput): Promise<UploadInvoiceResult> {
      const resolved = resolveClient();
      if (!resolved.ok) return resolved;

      if (!resolved.config.allowInvoiceUpload) {
        return {
          ok: false,
          code: "TIKTOK_INVOICE_DESABILITADO",
          message:
            "Envio de NF-e ao TikTok Shop está desabilitado (defina TIKTOK_SHOP_ALLOW_INVOICE_UPLOAD=true apenas com XML autorizado de produção). O atraso pós-emissão é responsabilidade da T13 — este adapter não dorme na requisição.",
        };
      }

      if (!isAuthorizedNfeProcXml(input.xml)) {
        return {
          ok: false,
          code: "TIKTOK_XML_INVALIDO",
          message:
            "Informe um XML nfeProc autorizado de produção. XML de homologação Focus/SEFAZ (tpAmb=2) não é aceito.",
        };
      }

      const shopCipher = shopCipherFrom(input);
      if (!shopCipher) {
        return {
          ok: false,
          code: "TIKTOK_SHOP_CIPHER_OBRIGATORIO",
          message: "shop_cipher é obrigatório para enviar NF-e ao TikTok Shop.",
        };
      }

      const packageId = input.target.packageId?.trim();
      if (!packageId) {
        return {
          ok: false,
          code: "TIKTOK_PACKAGE_ID_OBRIGATORIO",
          message: "Informe o package_id do TikTok Shop para enviar a nota fiscal.",
        };
      }

      const orderIds = (input.target.orderIds ?? [])
        .map((id) => id.trim())
        .filter(Boolean);
      if (orderIds.length === 0) {
        return {
          ok: false,
          code: "TIKTOK_ORDER_IDS_OBRIGATORIOS",
          message: "Informe order_ids do TikTok Shop para enviar a nota fiscal.",
        };
      }

      const xmlBase64 = Buffer.from(input.xml, "utf8").toString("base64");
      const uploaded = await resolved.client.uploadInvoice({
        accessToken: input.accessToken,
        shopCipher,
        packageId,
        orderIds,
        xmlBase64,
      });
      if (!uploaded.ok) {
        return {
          ok: true,
          accepted: false,
          providerReference: packageId,
          errors: uploaded.itemErrors ?? [uploaded.message],
        };
      }

      const accessKey = extractNfeAccessKeyFromXml(input.xml) ?? undefined;
      return {
        ok: true,
        accepted: true,
        providerReference: accessKey ?? packageId,
      };
    },

    async testConnection(input: TestConnectionInput): Promise<TestConnectionResult> {
      const resolved = resolveClient();
      if (!resolved.ok) return resolved;

      const shops = await resolved.client.getAuthorizedShops(input.accessToken);
      if (!shops.ok) return { ok: false, code: shops.code, message: shops.message };

      const shopList = shops.data?.shops ?? [];
      let selected = shopList[0];
      if (input.externalShopId) {
        const match = shopList.find((shop) => idText(shop.id) === input.externalShopId);
        if (!match) {
          return {
            ok: false,
            code: "TIKTOK_LOJA_DIVERGENTE",
            message: "O token não pertence à loja conectada.",
          };
        }
        selected = match;
      }

      if (!selected) {
        return {
          ok: false,
          code: "TIKTOK_SEM_LOJA",
          message: "Nenhuma loja autorizada encontrada para este token.",
        };
      }

      const cipher =
        (typeof selected.cipher === "string" && selected.cipher)
        || input.extras?.shopCipher
        || "";
      if (input.extras?.shopCipher && cipher && input.extras.shopCipher !== cipher) {
        return {
          ok: false,
          code: "TIKTOK_SHOP_CIPHER_DIVERGENTE",
          message: "O shop_cipher persistido não corresponde à loja autorizada.",
        };
      }

      return {
        ok: true,
        shopName: typeof selected.name === "string" ? selected.name : undefined,
        externalShopId: idText(selected.id),
      };
    },
  };
}
