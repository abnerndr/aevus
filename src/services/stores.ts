import "server-only";

import { and, asc, eq } from "drizzle-orm";

import { getDb } from "@/db/client";
import { stores } from "@/db/schema";
import { getChannelGuide } from "@/integrations/guides";
import { getMarketplaceAdapter, marketplaceChannels } from "@/integrations/registry";
import type { MarketplaceChannel } from "@/integrations/types";
import type { ChannelIntegration, StorePublic } from "@/schemas/stores";

const statusLabels = {
  connected: "Conectado",
  disconnected: "Desconectado",
  pending: "Pendente",
  error: "Erro",
} as const;

function toPublic(row: typeof stores.$inferSelect): StorePublic {
  return {
    id: row.id,
    channel: row.channel,
    shopName: row.shopName,
    externalShopId: row.externalShopId,
    status: row.status,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listOwnerStores(ownerId: string): Promise<StorePublic[]> {
  const rows = await getDb()
    .select()
    .from(stores)
    .where(eq(stores.ownerId, ownerId))
    .orderBy(asc(stores.channel), asc(stores.shopName));
  return rows.map(toPublic);
}

export async function listChannelIntegrations(ownerId: string): Promise<ChannelIntegration[]> {
  const ownerStores = await listOwnerStores(ownerId);
  const byChannel = new Map<MarketplaceChannel, StorePublic>();
  for (const store of ownerStores) {
    const current = byChannel.get(store.channel);
    if (!current || storePriority(store.status) >= storePriority(current.status)) {
      byChannel.set(store.channel, store);
    }
  }

  return marketplaceChannels.map((channel) => {
    const adapter = getMarketplaceAdapter(channel);
    const guide = getChannelGuide(channel);
    const store = byChannel.get(channel) ?? null;
    const status = store?.status ?? "disconnected";
    return {
      channel,
      title: guide.title,
      adapterAvailable: adapter.available,
      status,
      statusLabel: statusLabels[status],
      store,
      guide: {
        summary: guide.summary,
        prerequisites: guide.prerequisites,
        permissions: guide.permissions,
        steps: guide.steps,
        docsPath: guide.docsPath,
      },
    };
  });
}

function storePriority(status: StorePublic["status"]) {
  switch (status) {
    case "connected":
      return 4;
    case "pending":
      return 3;
    case "error":
      return 2;
    default:
      return 1;
  }
}

export async function getStoreForOwner(
  ownerId: string,
  storeId: string,
): Promise<StorePublic | null> {
  const [row] = await getDb()
    .select()
    .from(stores)
    .where(and(eq(stores.ownerId, ownerId), eq(stores.id, storeId)))
    .limit(1);
  return row ? toPublic(row) : null;
}

export async function upsertPendingStore(input: {
  ownerId: string;
  channel: MarketplaceChannel;
  shopName: string;
  externalShopId?: string | null;
}): Promise<StorePublic> {
  const existing = await getDb()
    .select()
    .from(stores)
    .where(
      and(
        eq(stores.ownerId, input.ownerId),
        eq(stores.channel, input.channel),
        input.externalShopId
          ? eq(stores.externalShopId, input.externalShopId)
          : eq(stores.shopName, input.shopName),
      ),
    )
    .limit(1);

  if (existing[0]) {
    const [row] = await getDb()
      .update(stores)
      .set({
        shopName: input.shopName,
        status: "pending",
        updatedAt: new Date(),
      })
      .where(and(eq(stores.id, existing[0].id), eq(stores.ownerId, input.ownerId)))
      .returning();
    return toPublic(row);
  }

  const [row] = await getDb()
    .insert(stores)
    .values({
      ownerId: input.ownerId,
      channel: input.channel,
      shopName: input.shopName,
      externalShopId: input.externalShopId ?? null,
      status: "pending",
    })
    .returning();
  return toPublic(row);
}

export async function markStoreStatus(
  ownerId: string,
  storeId: string,
  status: StorePublic["status"],
): Promise<StorePublic | null> {
  const [row] = await getDb()
    .update(stores)
    .set({ status, updatedAt: new Date() })
    .where(and(eq(stores.ownerId, ownerId), eq(stores.id, storeId)))
    .returning();
  return row ? toPublic(row) : null;
}
