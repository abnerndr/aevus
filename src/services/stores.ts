import "server-only";

import { getDb } from "@/db/client";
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

function toPublic(row: {
  id: string;
  channel: StorePublic["channel"];
  shopName: string;
  externalShopId: string | null;
  status: StorePublic["status"];
  updatedAt: Date;
}): StorePublic {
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
  const rows = await getDb().store.findMany({
    where: { ownerId },
    orderBy: [{ channel: "asc" }, { shopName: "asc" }],
  });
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
        officialLinks: guide.officialLinks,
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
  const row = await getDb().store.findFirst({ where: { ownerId, id: storeId } });
  return row ? toPublic(row) : null;
}

export async function upsertPendingStore(input: {
  ownerId: string;
  channel: MarketplaceChannel;
  shopName: string;
  externalShopId?: string | null;
}): Promise<StorePublic> {
  const existing = await getDb().store.findFirst({
    where: {
      ownerId: input.ownerId,
      channel: input.channel,
      ...(input.externalShopId
        ? { externalShopId: input.externalShopId }
        : { shopName: input.shopName }),
    },
  });

  if (existing) {
    const row = await getDb().store.update({
      where: { id: existing.id },
      data: { shopName: input.shopName, status: "pending" },
    });
    return toPublic(row);
  }

  const row = await getDb().store.create({
    data: {
      ownerId: input.ownerId,
      channel: input.channel,
      shopName: input.shopName,
      externalShopId: input.externalShopId ?? null,
      status: "pending",
    },
  });
  return toPublic(row);
}

export async function markStoreStatus(
  ownerId: string,
  storeId: string,
  status: StorePublic["status"],
): Promise<StorePublic | null> {
  const result = await getDb().store.updateMany({
    where: { ownerId, id: storeId },
    data: { status },
  });
  if (result.count === 0) return null;
  const row = await getDb().store.findFirst({ where: { ownerId, id: storeId } });
  return row ? toPublic(row) : null;
}

export async function markStoreConnected(input: {
  ownerId: string;
  storeId: string;
  shopName: string;
  externalShopId: string;
}) {
  await getDb().store.updateMany({
    where: { id: input.storeId, ownerId: input.ownerId },
    data: {
      shopName: input.shopName,
      externalShopId: input.externalShopId,
      status: "connected",
    },
  });
}
