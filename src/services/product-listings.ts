import "server-only";

import { and, eq } from "drizzle-orm";

import { getDb } from "@/db/client";
import { productListings } from "@/db/schema";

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
  syncStatus: "pending" | "synced" | "error";
  stockSyncDesiredQuantity: number | null;
  stockSyncVersion: number;
  stockSyncStatus: "pending" | "synced" | "error";
  stockSyncError: string | null;
};

function serialize(row: typeof productListings.$inferSelect): ProductListingRecord {
  return {
    id: row.id,
    ownerId: row.ownerId,
    productId: row.productId,
    storeId: row.storeId,
    externalItemId: row.externalItemId,
    listingType: row.listingType,
    categoryId: row.categoryId,
    attributes: row.attributes ?? {},
    publicationMetadata: row.publicationMetadata ?? {},
    salePriceCents: row.salePriceCents,
    estimatedFeeCents: row.estimatedFeeCents,
    netProfitCents: row.netProfitCents,
    syncStatus: row.syncStatus,
    stockSyncDesiredQuantity: row.stockSyncDesiredQuantity,
    stockSyncVersion: row.stockSyncVersion,
    stockSyncStatus: row.stockSyncStatus,
    stockSyncError: row.stockSyncError,
  };
}

export async function getListingForProductStore(
  ownerId: string,
  productId: string,
  storeId: string,
): Promise<ProductListingRecord | null> {
  const [row] = await getDb()
    .select()
    .from(productListings)
    .where(
      and(
        eq(productListings.ownerId, ownerId),
        eq(productListings.productId, productId),
        eq(productListings.storeId, storeId),
      ),
    )
    .limit(1);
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
  syncStatus?: "pending" | "synced" | "error";
}): Promise<ProductListingRecord> {
  const [row] = await getDb()
    .insert(productListings)
    .values({
      ownerId: input.ownerId,
      productId: input.productId,
      storeId: input.storeId,
      listingType: input.listingType,
      categoryId: input.categoryId ?? null,
      attributes: input.attributes ?? {},
      publicationMetadata: input.publicationMetadata ?? {},
      salePriceCents: input.salePriceCents,
      estimatedFeeCents: input.estimatedFeeCents ?? null,
      netProfitCents: input.netProfitCents ?? null,
      externalItemId: input.externalItemId ?? null,
      syncStatus: input.syncStatus ?? "pending",
    })
    .onConflictDoUpdate({
      target: [productListings.productId, productListings.storeId],
      set: {
        listingType: input.listingType,
        categoryId: input.categoryId ?? null,
        attributes: input.attributes ?? {},
        publicationMetadata: input.publicationMetadata ?? {},
        salePriceCents: input.salePriceCents,
        estimatedFeeCents: input.estimatedFeeCents ?? null,
        netProfitCents: input.netProfitCents ?? null,
        externalItemId: input.externalItemId ?? null,
        syncStatus: input.syncStatus ?? "pending",
        updatedAt: new Date(),
      },
    })
    .returning();

  return serialize(row);
}
