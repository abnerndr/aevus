import "server-only";

import { and, desc, eq } from "drizzle-orm";

import { getDb } from "@/db/client";
import { syncLogs } from "@/db/schema";
import {
  sanitizeSyncLogError,
  sanitizeSyncLogSummary,
} from "@/lib/sync-log-redaction";
import type { SyncLogPublic } from "@/schemas/stores";

type MarketplaceChannel = (typeof import("@/db/schema").marketplaceChannel.enumValues)[number];

export type SyncLogStatus = "success" | "error" | "pending";
export type SyncLogRecord = SyncLogPublic;

export async function writeSyncLog(input: {
  ownerId: string;
  storeId?: string | null;
  channel?: MarketplaceChannel | null;
  action: string;
  status: SyncLogStatus;
  payloadSummary?: Record<string, unknown> | null;
  errorDetail?: string | null;
}): Promise<SyncLogRecord> {
  const [row] = await getDb()
    .insert(syncLogs)
    .values({
      ownerId: input.ownerId,
      storeId: input.storeId ?? null,
      channel: input.channel ?? null,
      action: input.action,
      status: input.status,
      payloadSummary: sanitizeSyncLogSummary(input.payloadSummary),
      errorDetail: sanitizeSyncLogError(input.errorDetail),
    })
    .returning();

  return toPublic(row);
}

export async function listSyncLogs(
  ownerId: string,
  options: { storeId?: string; limit?: number } = {},
): Promise<SyncLogRecord[]> {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
  const filters = [eq(syncLogs.ownerId, ownerId)];
  if (options.storeId) filters.push(eq(syncLogs.storeId, options.storeId));

  const rows = await getDb()
    .select()
    .from(syncLogs)
    .where(and(...filters))
    .orderBy(desc(syncLogs.createdAt))
    .limit(limit);

  return rows.map(toPublic);
}

function toPublic(row: typeof syncLogs.$inferSelect): SyncLogRecord {
  return {
    id: row.id,
    storeId: row.storeId,
    channel: row.channel,
    action: row.action,
    status: row.status,
    payloadSummary: row.payloadSummary,
    errorDetail: row.errorDetail,
    createdAt: row.createdAt.toISOString(),
  };
}
