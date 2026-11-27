import "server-only";

import { and, asc, desc, eq, gt, or, sql } from "drizzle-orm";
import { DatabaseError } from "pg";

import { getDb } from "@/db/client";
import { products, stores } from "@/db/schema";
import type { ConnectedStore, Product, ProductInput, ProductListQuery } from "@/schemas/products";

const productFields = {
  id: products.id,
  sku: products.sku,
  title: products.title,
  description: products.description,
  costPriceCents: products.costPriceCents,
  basePriceCents: products.basePriceCents,
  stock: products.stock,
  ncm: products.ncm,
  origin: products.origin,
  weightG: products.weightG,
  dimensions: products.dimensions,
  images: products.images,
  createdAt: products.createdAt,
  updatedAt: products.updatedAt,
};

type ProductRow = Omit<Product, "createdAt" | "updatedAt"> & {
  createdAt: Date;
  updatedAt: Date;
};

function serializeProduct(row: ProductRow): Product {
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function ownedProduct(ownerId: string, id: string) {
  return and(eq(products.ownerId, ownerId), eq(products.id, id));
}

export async function listProducts(ownerId: string, query: ProductListQuery): Promise<Product[]> {
  const search = query.q
    ? or(
      sql<boolean>`position(lower(${query.q}) in lower(${products.sku})) > 0`,
      sql<boolean>`position(lower(${query.q}) in lower(${products.title})) > 0`,
    )
    : undefined;
  const stock = query.stock === "in_stock"
    ? gt(products.stock, 0)
    : query.stock === "out_of_stock"
      ? eq(products.stock, 0)
      : undefined;
  const rows = await getDb().select(productFields).from(products)
    .where(and(eq(products.ownerId, ownerId), search, stock))
    .orderBy(desc(products.updatedAt), desc(products.id));
  return rows.map((row) => serializeProduct(row as ProductRow));
}

export async function getProduct(ownerId: string, id: string): Promise<Product | null> {
  const [row] = await getDb().select(productFields).from(products).where(ownedProduct(ownerId, id));
  return row ? serializeProduct(row as ProductRow) : null;
}

export async function createProduct(ownerId: string, input: ProductInput): Promise<Product | null> {
  const [row] = await getDb().insert(products)
    .values({ ownerId, ...input })
    .onConflictDoNothing({ target: [products.ownerId, products.sku] })
    .returning(productFields);
  return row ? serializeProduct(row as ProductRow) : null;
}

export type ProductUpdate =
  | { status: "updated"; product: Product }
  | { status: "not_found" }
  | { status: "conflict" };

export async function updateProduct(
  ownerId: string,
  id: string,
  input: ProductInput,
): Promise<ProductUpdate> {
  try {
    const [row] = await getDb().update(products)
      .set({ ...input, updatedAt: new Date() })
      .where(ownedProduct(ownerId, id))
      .returning(productFields);
    return row
      ? { status: "updated", product: serializeProduct(row as ProductRow) }
      : { status: "not_found" };
  } catch (error) {
    const cause = error instanceof Error ? error.cause : undefined;
    if (cause instanceof DatabaseError && cause.code === "23505" &&
      cause.constraint === "products_owner_sku_key") {
      return { status: "conflict" };
    }
    throw error;
  }
}

export type ProductDeletion =
  | { status: "deleted"; id: string }
  | { status: "not_found" }
  | { status: "historical_reference" };

export async function deleteProduct(ownerId: string, id: string): Promise<ProductDeletion> {
  try {
    const [row] = await getDb().delete(products)
      .where(ownedProduct(ownerId, id))
      .returning({ id: products.id });
    return row ? { status: "deleted", id: row.id } : { status: "not_found" };
  } catch (error) {
    const cause = error instanceof Error ? error.cause : undefined;
    if (cause instanceof DatabaseError && cause.code === "23503" &&
      cause.constraint === "order_items_product_owner_fk") {
      return { status: "historical_reference" };
    }
    throw error;
  }
}

export async function listConnectedStores(ownerId: string): Promise<ConnectedStore[]> {
  return getDb().select({
    id: stores.id,
    channel: stores.channel,
    shopName: stores.shopName,
  }).from(stores)
    .where(and(eq(stores.ownerId, ownerId), eq(stores.status, "connected")))
    .orderBy(asc(stores.channel), asc(stores.shopName));
}
