import "server-only";

import { getDb } from "@/db/client";
import { jsonObject, toInputJson } from "@/db/json";
import type { ListingSyncStatus, Prisma } from "@/generated/prisma/client";

export type ProductListingRecord = {
  id: string;
  ownerId: string;
  productId: string;
  storeId: string;
  externalItemId: string | null;
  listingType: string;
  categoryId: string | null;
  attributes: Record<string, unknown>;
  publicationMetadata: Record<string, unknown>;
  salePriceCents: number;
  estimatedFeeCents: number | null;
  netProfitCents: number | null;
  syncStatus: ListingSyncStatus;
  stockSyncDesiredQuantity: number | null;
  stockSyncVersion: number;
  stockSyncStatus: ListingSyncStatus;
  stockSyncError: string | null;
};

function serialize(row: {
  id: string;
  ownerId: string;
  productId: string;
  storeId: string;
  externalItemId: string | null;
  listingType: string;
  categoryId: string | null;
  attributes: Prisma.JsonValue;
  publicationMetadata: Prisma.JsonValue;
  salePriceCents: number;
  estimatedFeeCents: number | null;
  netProfitCents: number | null;
  syncStatus: ListingSyncStatus;
  stockSyncDesiredQuantity: number | null;
  stockSyncVersion: number;
  stockSyncStatus: ListingSyncStatus;
  stockSyncError: string | null;
}): ProductListingRecord {
  return {
    ...row,
    attributes: jsonObject(row.attributes),
    publicationMetadata: jsonObject(row.publicationMetadata),
  };
}

export async function getListingForProductStore(
  ownerId: string,
  productId: string,
  storeId: string,
): Promise<ProductListingRecord | null> {
  const row = await getDb().productListing.findFirst({
    where: { ownerId, productId, storeId },
  });
  return row ? serialize(row) : null;
}

export async function upsertProductListing(input: {
  ownerId: string;
  productId: string;
  storeId: string;
  listingType: string;
  categoryId?: string | null;
  attributes?: Record<string, unknown>;
  publicationMetadata?: Record<string, unknown>;
  salePriceCents: number;
  estimatedFeeCents?: number | null;
  netProfitCents?: number | null;
  externalItemId?: string | null;
  syncStatus?: ListingSyncStatus;
}): Promise<ProductListingRecord> {
  const data = {
    listingType: input.listingType,
    categoryId: input.categoryId ?? null,
    attributes: toInputJson(input.attributes ?? {}),
    publicationMetadata: toInputJson(input.publicationMetadata ?? {}),
    salePriceCents: input.salePriceCents,
    estimatedFeeCents: input.estimatedFeeCents ?? null,
    netProfitCents: input.netProfitCents ?? null,
    externalItemId: input.externalItemId ?? null,
    syncStatus: input.syncStatus ?? "pending",
  } satisfies Prisma.ProductListingUpdateInput;

  const row = await getDb().productListing.upsert({
    where: { productId_storeId: { productId: input.productId, storeId: input.storeId } },
    create: { ownerId: input.ownerId, productId: input.productId, storeId: input.storeId, ...data },
    update: data,
  });

  return serialize(row);
}
