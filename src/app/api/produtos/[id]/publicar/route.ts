import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";
import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import { invalidPayloadResponse, parseJsonBody, withSession } from "@/lib/auth/route";
import { getMarketplaceAdapter } from "@/integrations/registry";
import type { MarketplaceChannel } from "@/integrations/types";
import { getProduct } from "@/services/products";
import {
  getListingForProductStore,
  upsertProductListing,
} from "@/services/product-listings";
import { ensureFreshMarketplaceCredentials } from "@/services/marketplace-token";
import { getStoreForOwner } from "@/services/stores";
import { writeSyncLog } from "@/services/sync-logs";

type RouteContext = { params: Promise<{ id: string }> };

const publishableChannels = new Set<MarketplaceChannel>([
  "mercado_livre",
  "shopee",
  "tiktok_shop",
]);

const publishBodySchema = z.strictObject({
  storeId: z.uuid("Informe uma loja válida."),
  listingType: z.string().trim().min(1, "Informe o tipo de anúncio.").max(64),
  categoryId: z.string().trim().min(1, "Informe a categoria do marketplace.").max(64),
  salePriceCents: z.number().int().nonnegative().optional(),
  attributes: z.record(z.string(), z.unknown()).optional(),
  publicationMetadata: z.record(z.string(), z.unknown()).optional(),
  externalItemId: z.string().trim().min(1).max(64).optional(),
});

export function POST(request: NextRequest, context: RouteContext) {
  return withSession(request, async (user) => {
    const { id: productId } = await context.params;
    const parsed = await parseJsonBody(request, publishBodySchema);
    if (!parsed.success) return invalidPayloadResponse();

    const product = await getProduct(user.id, productId);
    if (!product) {
      return apiError(
        { code: "PRODUTO_NAO_ENCONTRADO", message: "Produto não encontrado." },
        { status: 404 },
      );
    }

    const store = await getStoreForOwner(user.id, parsed.data.storeId);
    if (!store || !publishableChannels.has(store.channel)) {
      return apiError(
        {
          code: "LOJA_INVALIDA",
          message: "Selecione uma loja Mercado Livre, Shopee ou TikTok Shop conectada.",
        },
        { status: 409 },
      );
    }
    if (store.status !== "connected") {
      return apiError(
        { code: "LOJA_NAO_CONECTADA", message: "Conecte a loja antes de publicar." },
        { status: 409 },
      );
    }

    const channel = store.channel;
    const credentials = await ensureFreshMarketplaceCredentials({
      ownerId: user.id,
      storeId: store.id,
      channel,
    });
    if (!credentials.ok) {
      await writeSyncLog({
        ownerId: user.id,
        storeId: store.id,
        channel,
        action: "publish_product",
        status: "error",
        payloadSummary: { actionId: "publish_product", status: "credentials_failed" },
        errorDetail: credentials.message,
      });
      return apiError(
        { code: credentials.code, message: credentials.message },
        { status: 502 },
      );
    }

    const existing = await getListingForProductStore(user.id, productId, store.id);
    const externalItemId = parsed.data.externalItemId
      ?? existing?.externalItemId
      ?? undefined;

    const extras = {
      ...credentials.credentials.extras,
      ...(store.externalShopId && channel === "shopee"
        ? { shopId: store.externalShopId }
        : {}),
    };

    const mergedMetadata: Record<string, unknown> = {
      ...(existing?.publicationMetadata ?? {}),
      ...(parsed.data.publicationMetadata ?? {}),
      ...(externalItemId ? { externalItemId } : {}),
    };

    // TikTok create retries must reuse the same shop-unique idempotency_key.
    if (channel === "tiktok_shop") {
      const existingKey =
        typeof mergedMetadata.idempotencyKey === "string"
          ? mergedMetadata.idempotencyKey.trim()
          : "";
      if (!existingKey) mergedMetadata.idempotencyKey = randomUUID();
    }

    const adapter = getMarketplaceAdapter(channel);
    const published = await adapter.publishProduct({
      accessToken: credentials.credentials.accessToken,
      extras,
      product: {
        sku: product.sku,
        title: product.title,
        description: product.description ?? undefined,
        salePriceCents: parsed.data.salePriceCents ?? product.basePriceCents,
        stock: product.stock,
        images: product.images,
        weightG: product.weightG ?? undefined,
        dimensions: product.dimensions ?? undefined,
        ncm: product.ncm ?? undefined,
        categoryId: parsed.data.categoryId,
        listingType: parsed.data.listingType,
        attributes: parsed.data.attributes ?? existing?.attributes,
        publicationMetadata: mergedMetadata,
      },
    });

    if (!published.ok) {
      await upsertProductListing({
        ownerId: user.id,
        productId,
        storeId: store.id,
        listingType: parsed.data.listingType,
        categoryId: parsed.data.categoryId,
        attributes: parsed.data.attributes,
        publicationMetadata: mergedMetadata,
        salePriceCents: parsed.data.salePriceCents ?? product.basePriceCents,
        externalItemId: existing?.externalItemId ?? null,
        syncStatus: "error",
      });
      await writeSyncLog({
        ownerId: user.id,
        storeId: store.id,
        channel,
        action: "publish_product",
        status: "error",
        payloadSummary: {
          actionId: "publish_product",
          status: "failed",
          productId,
        },
        errorDetail: published.message,
      });
      return apiError({ code: published.code, message: published.message }, { status: 502 });
    }

    const listing = await upsertProductListing({
      ownerId: user.id,
      productId,
      storeId: store.id,
      listingType: parsed.data.listingType,
      categoryId: parsed.data.categoryId,
      attributes: parsed.data.attributes,
      publicationMetadata: published.publicationMetadata,
      salePriceCents: parsed.data.salePriceCents ?? product.basePriceCents,
      externalItemId: published.externalItemId,
      syncStatus: "synced",
    });

    await writeSyncLog({
      ownerId: user.id,
      storeId: store.id,
      channel,
      action: "publish_product",
      status: "success",
      payloadSummary: {
        actionId: "publish_product",
        status: "synced",
        productId,
        externalItemId: published.externalItemId,
      },
    });

    return apiSuccess({
      listingId: listing.id,
      externalItemId: published.externalItemId,
      publicationMetadata: published.publicationMetadata,
      syncStatus: listing.syncStatus,
    });
  }, { requireSessionIdentity: true });
}
