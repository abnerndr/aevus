import type { MarketplaceFeeQuote } from "@/schemas/pricing";

import type {
  CalculateFeesInput,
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
  missingRequiredAttributes,
  normalizeCategoryAttributes,
} from "./category-attributes";
import { createMercadoLivreClient, type MercadoLivreClient } from "./client";
import { getMercadoLivreConfig, type MercadoLivreConfig } from "./config";
import { defaultMlTransport, type MlHttpTransport } from "./http";
import { extractNfeAccessKeyFromXml, isAuthorizedNfeProcXml } from "./invoice-xml";
import { normalizeMercadoLivreOrder } from "./normalize-order";

function scopesFrom(scope?: string): string[] {
  if (!scope?.trim()) return [];
  return scope.split(/[\s,]+/).map((part) => part.trim()).filter(Boolean);
}

function expiresAtFrom(expiresIn?: number): string | undefined {
  if (typeof expiresIn !== "number" || !Number.isFinite(expiresIn)) return undefined;
  return new Date(Date.now() + expiresIn * 1000).toISOString();
}

function sellerTags(user: { tags?: string[] } | null | undefined) {
  return new Set((user?.tags ?? []).map(String));
}

function hasWarehouseManagement(tags: Set<string>) {
  return tags.has("warehouse_management") || tags.has("multiwarehouse");
}

function hasUserProductSeller(tags: Set<string>) {
  return tags.has("user_product_seller") || tags.has("user_product_listing");
}

function centsToReais(cents: number) {
  return Math.round(cents) / 100;
}

function mapListingType(listingType: string) {
  const normalized = listingType.trim().toLowerCase();
  if (normalized === "classic" || normalized === "gold_special" || normalized === "clássico") {
    return "gold_special";
  }
  if (normalized === "premium" || normalized === "gold_pro") {
    return "gold_pro";
  }
  return listingType.trim() || "gold_special";
}

function buildItemPayload(
  input: PublishProductInput["product"],
  options: {
    tags: Set<string>;
    includeQuantity: boolean;
  },
) {
  const listingTypeId = mapListingType(input.listingType);
  const price = centsToReais(input.salePriceCents);
  const pictures = input.images
    .filter((url) => /^https?:\/\//i.test(url))
    .slice(0, 12)
    .map((source) => ({ source }));

  const attributes: Array<{ id: string; value_name?: string; value_id?: string }> = [];
  if (input.attributes && typeof input.attributes === "object") {
    for (const [id, value] of Object.entries(input.attributes)) {
      if (value == null) continue;
      if (typeof value === "object" && value !== null && "value_id" in value) {
        const record = value as { value_id?: string; value_name?: string };
        attributes.push({
          id,
          value_id: record.value_id,
          value_name: record.value_name,
        });
      } else {
        attributes.push({ id, value_name: String(value) });
      }
    }
  }

  const payload: Record<string, unknown> = {
    category_id: input.categoryId,
    price,
    currency_id: "BRL",
    buying_mode: "buy_it_now",
    listing_type_id: listingTypeId,
    condition: "new",
    pictures,
  };

  if (hasUserProductSeller(options.tags)) {
    payload.family_name = input.title.slice(0, 120);
  } else {
    payload.title = input.title.slice(0, 60);
  }

  if (input.description?.trim()) {
    payload.description = { plain_text: input.description.trim().slice(0, 50000) };
  }

  if (options.includeQuantity) {
    payload.available_quantity = input.stock;
  }

  if (input.weightG || input.dimensions) {
    payload.shipping = {
      mode: "me2",
      local_pick_up: false,
      free_shipping: false,
    };
  }

  if (attributes.length > 0) {
    payload.attributes = attributes;
  }

  const meta = input.publicationMetadata ?? {};
  if (typeof meta.logisticType === "string") {
    payload.shipping = {
      ...(typeof payload.shipping === "object" && payload.shipping ? payload.shipping : {}),
      logistic_type: meta.logisticType,
    };
  }

  return payload;
}

export function createMercadoLivreAdapter(options?: {
  transport?: MlHttpTransport;
  config?: MercadoLivreConfig;
  client?: MercadoLivreClient;
}): MarketplaceAdapter {
  const transport = options?.transport ?? defaultMlTransport;

  function resolveClient():
    | { ok: true; client: MercadoLivreClient; config: MercadoLivreConfig }
    | { ok: false; code: string; message: string } {
    if (options?.client && options.config) {
      return { ok: true, client: options.client, config: options.config };
    }
    const config = options?.config ?? getMercadoLivreConfig();
    if ("error" in config) {
      return { ok: false, code: "ML_NAO_CONFIGURADO", message: config.error };
    }
    return {
      ok: true,
      client: options?.client ?? createMercadoLivreClient({ config, transport }),
      config,
    };
  }

  return {
    channel: "mercado_livre",
    available: true,

    async connect(input: ConnectInput): Promise<ConnectResult> {
      const resolved = resolveClient();
      if (!resolved.ok) return resolved;
      const { client } = resolved;

      const token = await client.exchangeAuthorizationCode({
        code: input.authorizationCode,
        redirectUri: input.redirectUri,
      });
      if (!token.ok) {
        return { ok: false, code: token.code, message: token.message };
      }

      const accessToken = token.data.access_token;
      if (!accessToken) {
        return {
          ok: false,
          code: "ML_TOKEN_INVALIDO",
          message: "O Mercado Livre não retornou um access token válido.",
        };
      }

      const user = await client.getUser(accessToken, token.data.user_id ?? "me");
      if (!user.ok) {
        return { ok: false, code: user.code, message: user.message };
      }

      const externalShopId = String(user.data.id);
      if (input.externalShopId && input.externalShopId !== externalShopId) {
        return {
          ok: false,
          code: "ML_LOJA_DIVERGENTE",
          message: "A conta autorizada no Mercado Livre não corresponde à loja esperada.",
        };
      }

      return {
        ok: true,
        accessToken,
        refreshToken: token.data.refresh_token,
        expiresAt: expiresAtFrom(token.data.expires_in),
        scopes: scopesFrom(token.data.scope),
        shopName: user.data.nickname ?? `ML ${externalShopId}`,
        externalShopId,
        extras: {
          sellerTags: (user.data.tags ?? []).join(","),
          applicationId: resolved.config.appId,
        },
      };
    },

    async refreshToken(input: RefreshTokenInput): Promise<RefreshTokenResult> {
      const resolved = resolveClient();
      if (!resolved.ok) return resolved;
      const token = await resolved.client.refreshAccessToken(input.refreshToken);
      if (!token.ok) return { ok: false, code: token.code, message: token.message };
      if (!token.data.access_token) {
        return {
          ok: false,
          code: "ML_TOKEN_INVALIDO",
          message: "O Mercado Livre não retornou um access token no refresh.",
        };
      }
      return {
        ok: true,
        accessToken: token.data.access_token,
        refreshToken: token.data.refresh_token,
        expiresAt: expiresAtFrom(token.data.expires_in),
        scopes: scopesFrom(token.data.scope),
        extras: input.extras,
      };
    },

    async calculateFees(input: CalculateFeesInput): Promise<CalculateFeesResult> {
      const resolved = resolveClient();
      if (!resolved.ok) return resolved;

      const listingTypeId = mapListingType(input.context.listingType);
      const price = centsToReais(input.salePriceCents);
      const result = await resolved.client.getListingPrices({
        accessToken: input.accessToken,
        price,
        categoryId: input.context.categoryId,
        listingTypeId,
        logisticType: input.context.logisticType,
      });

      if (!result.ok) {
        return {
          ok: false,
          code: result.code,
          message: `${result.message} Use a regra configurada como fallback — não é cotação oficial da API.`,
        };
      }

      const rows = Array.isArray(result.data) ? result.data : [];
      const match =
        rows.find((row) => row.listing_type_id === listingTypeId) ??
        rows[0];

      if (!match || typeof match.sale_fee_amount !== "number") {
        return {
          ok: false,
          code: "ML_COTACAO_INDISPONIVEL",
          message:
            "A API do Mercado Livre não retornou cotação para este contexto. O simulador deve usar a regra configurada (fallback).",
        };
      }

      const marketplaceFeeCents = Math.round(match.sale_fee_amount * 100);
      const fixedFeeCents =
        typeof match.sale_fee_details?.fixed_fee === "number"
          ? Math.round(match.sale_fee_details.fixed_fee * 100)
          : undefined;
      const percentage =
        typeof match.sale_fee_details?.percentage_fee === "number"
          ? match.sale_fee_details.percentage_fee
          : undefined;
      const commissionBps =
        percentage !== undefined ? Math.round(percentage * 100) : null;

      const quote: MarketplaceFeeQuote = {
        context: input.context,
        salePriceCents: input.salePriceCents,
        marketplaceFeeCents,
        commissionBps,
        fixedFeeCents,
      };

      return { ok: true, quote };
    },

    async publishProduct(input: PublishProductInput): Promise<PublishProductResult> {
      const resolved = resolveClient();
      if (!resolved.ok) return resolved;
      const { client } = resolved;

      if (!input.product.categoryId?.trim()) {
        return {
          ok: false,
          code: "ML_CATEGORIA_OBRIGATORIA",
          message: "Selecione a categoria do Mercado Livre antes de publicar.",
        };
      }

      if (input.product.images.length === 0) {
        return {
          ok: false,
          code: "ML_IMAGEM_OBRIGATORIA",
          message: "Informe ao menos uma imagem pública (URL http/https) para publicar.",
        };
      }

      const user = await client.getUser(input.accessToken, "me");
      if (!user.ok) return { ok: false, code: user.code, message: user.message };
      const tags = sellerTags(user.data);
      const warehouse = hasWarehouseManagement(tags);
      const existingId =
        typeof input.product.publicationMetadata?.externalItemId === "string"
          ? input.product.publicationMetadata.externalItemId
          : undefined;

      // New listings must load category attributes and fill required ones (seller-friendly UX).
      if (!existingId) {
        const categoryAttributes = await client.getCategoryAttributes(
          input.accessToken,
          input.product.categoryId.trim(),
        );
        if (!categoryAttributes.ok) {
          return {
            ok: false,
            code: categoryAttributes.code,
            message: categoryAttributes.message,
          };
        }
        const fields = normalizeCategoryAttributes(categoryAttributes.data);
        const missing = missingRequiredAttributes(fields, input.product.attributes);
        if (missing.length > 0) {
          return {
            ok: false,
            code: "ML_ATRIBUTOS_OBRIGATORIOS",
            message: `Preencha os atributos obrigatórios da categoria: ${missing
              .map((field) => field.label)
              .join(", ")}.`,
          };
        }
      }

      if (existingId) {
        const updatePayload = buildItemPayload(input.product, {
          tags,
          includeQuantity: !warehouse,
        });
        delete updatePayload.pictures;
        if (warehouse) delete updatePayload.available_quantity;

        const updated = await client.updateItem(input.accessToken, existingId, updatePayload);
        if (!updated.ok) return { ok: false, code: updated.code, message: updated.message };

        return {
          ok: true,
          externalItemId: existingId,
          publicationMetadata: {
            ...(input.product.publicationMetadata ?? {}),
            externalItemId: existingId,
            sellerTags: [...tags],
            warehouseManagement: warehouse,
            userProductId:
              updated.data.user_product_id ??
              input.product.publicationMetadata?.userProductId,
            lastPermalink: updated.data.permalink,
          },
        };
      }

      if (warehouse) {
        const meta = input.product.publicationMetadata ?? {};
        const storeId = typeof meta.warehouseStoreId === "string" ? meta.warehouseStoreId : null;
        const networkNodeId =
          typeof meta.networkNodeId === "string" ? meta.networkNodeId : undefined;
        if (!storeId) {
          return {
            ok: false,
            code: "ML_WAREHOUSE_OBRIGATORIO",
            message:
              "Sua conta usa estoque gerenciado (warehouse_management). Informe o depósito (store_id) nos metadados da publicação.",
          };
        }

        const payload = buildItemPayload(input.product, { tags, includeQuantity: false });
        payload.stock_locations = [
          {
            store_id: storeId,
            ...(networkNodeId ? { network_node_id: networkNodeId } : {}),
            quantity: input.product.stock,
          },
        ];

        const created = await client.createMultiwarehouseItem(input.accessToken, payload);
        if (!created.ok) return { ok: false, code: created.code, message: created.message };
        const externalItemId = String(created.data.id ?? "");
        if (!externalItemId) {
          return {
            ok: false,
            code: "ML_PUBLICACAO_SEM_ID",
            message: "O Mercado Livre não retornou o ID do anúncio.",
          };
        }

        return {
          ok: true,
          externalItemId,
          publicationMetadata: {
            ...meta,
            externalItemId,
            sellerTags: [...tags],
            warehouseManagement: true,
            userProductId: created.data.user_product_id,
            warehouseStoreId: storeId,
            networkNodeId,
            lastPermalink: created.data.permalink,
          },
        };
      }

      const payload = buildItemPayload(input.product, { tags, includeQuantity: true });
      const created = await client.createItem(input.accessToken, payload);
      if (!created.ok) return { ok: false, code: created.code, message: created.message };
      const externalItemId = String(created.data.id ?? "");
      if (!externalItemId) {
        return {
          ok: false,
          code: "ML_PUBLICACAO_SEM_ID",
          message: "O Mercado Livre não retornou o ID do anúncio.",
        };
      }

      return {
        ok: true,
        externalItemId,
        publicationMetadata: {
          ...(input.product.publicationMetadata ?? {}),
          externalItemId,
          sellerTags: [...tags],
          warehouseManagement: false,
          userProductId: created.data.user_product_id,
          lastPermalink: created.data.permalink,
        },
      };
    },

    async syncStock(input: SyncStockInput): Promise<SyncStockResult> {
      const resolved = resolveClient();
      if (!resolved.ok) return resolved;
      const { client } = resolved;
      const meta = input.publicationMetadata ?? {};
      const warehouse = meta.warehouseManagement === true
        || (Array.isArray(meta.sellerTags) && meta.sellerTags.includes("warehouse_management"));

      if (warehouse) {
        const userProductId =
          typeof meta.userProductId === "string" ? meta.userProductId : null;
        const storeId = typeof meta.warehouseStoreId === "string" ? meta.warehouseStoreId : null;
        if (!userProductId || !storeId) {
          return {
            ok: false,
            code: "ML_STOCK_WAREHOUSE_INCOMPLETO",
            message:
              "Metadados de depósito incompletos para sincronizar estoque warehouse_management.",
          };
        }

        const stock = await client.getUserProductStock(input.accessToken, userProductId);
        if (!stock.ok) return { ok: false, code: stock.code, message: stock.message };
        // Live multiwarehouse GET returns x-version on the response header (case-insensitive).
        // Body version/x_version remains a fixture/fallback; never invent a stale "1" when header exists.
        const headerVersion = stock.headers.get("x-version")?.trim() || "";
        const bodyVersion =
          (typeof stock.data.version === "string" && stock.data.version.trim())
          || (typeof stock.data.x_version === "string" && stock.data.x_version.trim())
          || "";
        const version = headerVersion || bodyVersion || "1";

        const updated = await client.updateUserProductStock({
          accessToken: input.accessToken,
          userProductId,
          version,
          locations: [
            {
              store_id: storeId,
              network_node_id:
                typeof meta.networkNodeId === "string" ? meta.networkNodeId : undefined,
              quantity: input.quantity,
            },
          ],
        });
        if (!updated.ok) return { ok: false, code: updated.code, message: updated.message };
        return { ok: true, externalItemId: input.externalItemId, quantity: input.quantity };
      }

      const updated = await client.updateItem(input.accessToken, input.externalItemId, {
        available_quantity: input.quantity,
      });
      if (!updated.ok) return { ok: false, code: updated.code, message: updated.message };
      return { ok: true, externalItemId: input.externalItemId, quantity: input.quantity };
    },

    async fetchOrders(input: FetchOrdersInput): Promise<FetchOrdersResult> {
      const resolved = resolveClient();
      if (!resolved.ok) return resolved;

      // MVP: explicit order ids via pageToken ("id:123") for webhook-driven fetch.
      const orderId = input.pageToken?.startsWith("id:")
        ? input.pageToken.slice(3)
        : null;
      if (!orderId) {
        return {
          ok: false,
          code: "ML_FETCH_PEDIDOS_LIMITADO",
          message:
            "A importação em lote ainda não está habilitada. Pedidos entram via notificação orders_v2.",
        };
      }

      const order = await resolved.client.getOrder(input.accessToken, orderId);
      if (!order.ok) return { ok: false, code: order.code, message: order.message };
      const normalized = normalizeMercadoLivreOrder(order.data);
      if ("error" in normalized) {
        return { ok: false, code: "ML_PEDIDO_INVALIDO", message: normalized.error };
      }
      return { ok: true, orders: [normalized] };
    },

    async uploadInvoice(input: UploadInvoiceInput): Promise<UploadInvoiceResult> {
      const resolved = resolveClient();
      if (!resolved.ok) return resolved;

      if (!resolved.config.allowInvoiceUpload) {
        return {
          ok: false,
          code: "ML_INVOICE_DESABILITADO",
          message:
            "Envio de NF-e ao Mercado Livre está desabilitado (defina ML_ALLOW_INVOICE_UPLOAD=true apenas com XML autorizado de produção).",
        };
      }

      if (!isAuthorizedNfeProcXml(input.xml)) {
        return {
          ok: false,
          code: "ML_XML_INVALIDO",
          message:
            "Informe um XML nfeProc autorizado de produção. XML de homologação Focus/SEFAZ (tpAmb=2) não é aceito pelo ML.",
        };
      }

      const shipmentId = input.target.shipmentId?.trim();
      if (!shipmentId) {
        return {
          ok: false,
          code: "ML_SHIPMENT_OBRIGATORIO",
          message: "Informe o shipmentId do Mercado Livre para enviar a nota fiscal.",
        };
      }

      const uploaded = await resolved.client.uploadShipmentInvoice({
        accessToken: input.accessToken,
        shipmentId,
        xml: input.xml,
      });
      if (!uploaded.ok) {
        return {
          ok: false,
          code: uploaded.code,
          message: uploaded.message,
          // AdapterFailure has no errors field; keep message honest.
        };
      }

      const accessKey = extractNfeAccessKeyFromXml(input.xml) ?? undefined;
      return {
        ok: true,
        accepted: true,
        providerReference: accessKey ?? shipmentId,
      };
    },

    async testConnection(input: TestConnectionInput): Promise<TestConnectionResult> {
      const resolved = resolveClient();
      if (!resolved.ok) return resolved;
      const user = await resolved.client.getUser(input.accessToken, input.externalShopId ?? "me");
      if (!user.ok) return { ok: false, code: user.code, message: user.message };

      const externalShopId = String(user.data.id);
      if (input.externalShopId && input.externalShopId !== externalShopId) {
        return {
          ok: false,
          code: "ML_LOJA_DIVERGENTE",
          message: "O token não pertence à loja conectada.",
        };
      }

      return {
        ok: true,
        shopName: user.data.nickname,
        externalShopId,
      };
    },
  };
}
