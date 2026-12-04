import "server-only";

import { getDb } from "@/db/client";
import { isForeignKeyViolation, isUniqueViolation } from "@/db/postgres-error";
import { toInputJson } from "@/db/json";
import { Prisma } from "@/generated/prisma/client";
import type { ConnectedStore, Product, ProductInput, ProductListQuery } from "@/schemas/products";

const productSelection = {
  id: true,
  sku: true,
  title: true,
  description: true,
  costPriceCents: true,
  basePriceCents: true,
  stock: true,
  ncm: true,
  origin: true,
  weightG: true,
  dimensions: true,
  images: true,
  createdAt: true,
  updatedAt: true,
} as const;

function dimensionsOf(value: Prisma.JsonValue): Product["dimensions"] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as { lengthCm?: unknown; widthCm?: unknown; heightCm?: unknown };
  if (
    typeof row.lengthCm !== "number"
    || typeof row.widthCm !== "number"
    || typeof row.heightCm !== "number"
  ) {
    return null;
  }
  return { lengthCm: row.lengthCm, widthCm: row.widthCm, heightCm: row.heightCm };
}

function serializeProduct(row: {
  id: string;
  sku: string;
  title: string;
  description: string | null;
  costPriceCents: number;
  basePriceCents: number;
  stock: number;
  ncm: string | null;
  origin: string | null;
  weightG: number | null;
  dimensions: Prisma.JsonValue;
  images: string[];
  createdAt: Date;
  updatedAt: Date;
}): Product {
  return {
    ...row,
    dimensions: dimensionsOf(row.dimensions),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function productData(input: ProductInput) {
  return {
    ...input,
    dimensions: input.dimensions ? toInputJson(input.dimensions) : Prisma.DbNull,
  };
}

export async function listProducts(ownerId: string, query: ProductListQuery): Promise<Product[]> {
  const rows = await getDb().product.findMany({
    where: {
      ownerId,
      ...(query.stock === "in_stock" ? { stock: { gt: 0 } } : {}),
      ...(query.stock === "out_of_stock" ? { stock: 0 } : {}),
      ...(query.q
        ? {
          OR: [
            { sku: { contains: query.q, mode: "insensitive" } },
            { title: { contains: query.q, mode: "insensitive" } },
          ],
        }
        : {}),
    },
    select: productSelection,
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
  });
  return rows.map(serializeProduct);
}

export async function getProduct(ownerId: string, id: string): Promise<Product | null> {
  const row = await getDb().product.findFirst({
    where: { ownerId, id },
    select: productSelection,
  });
  return row ? serializeProduct(row) : null;
}

export async function createProduct(ownerId: string, input: ProductInput): Promise<Product | null> {
  try {
    const row = await getDb().product.create({
      data: { ownerId, ...productData(input) },
      select: productSelection,
    });
    return serializeProduct(row);
  } catch (error) {
    if (isUniqueViolation(error, "products_owner_sku_key")) return null;
    throw error;
  }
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
    const result = await getDb().product.updateMany({
      where: { ownerId, id },
      data: productData(input),
    });
    if (result.count === 0) return { status: "not_found" };
    const row = await getDb().product.findFirst({ where: { ownerId, id }, select: productSelection });
    return row ? { status: "updated", product: serializeProduct(row) } : { status: "not_found" };
  } catch (error) {
    if (isUniqueViolation(error, "products_owner_sku_key")) return { status: "conflict" };
    throw error;
  }
}

export type ProductDeletion =
  | { status: "deleted"; id: string }
  | { status: "not_found" }
  | { status: "historical_reference" };

export async function deleteProduct(ownerId: string, id: string): Promise<ProductDeletion> {
  try {
    const result = await getDb().product.deleteMany({ where: { ownerId, id } });
    return result.count === 1 ? { status: "deleted", id } : { status: "not_found" };
  } catch (error) {
    if (isForeignKeyViolation(error, "order_items_product_owner_fk")) {
      return { status: "historical_reference" };
    }
    throw error;
  }
}

export async function listConnectedStores(ownerId: string): Promise<ConnectedStore[]> {
  return getDb().store.findMany({
    where: { ownerId, status: "connected" },
    select: { id: true, channel: true, shopName: true },
    orderBy: [{ channel: "asc" }, { shopName: "asc" }],
  });
}
