import "server-only";

import { getDb } from "@/db/client";
import { jsonObject, toInputJson } from "@/db/json";
import { Prisma } from "@/generated/prisma/client";
import type { MarketplaceChannel } from "@/integrations/types";
import {
  sanitizeSyncLogError,
  sanitizeSyncLogSummary,
} from "@/lib/sync-log-redaction";
import type { SyncLogPublic } from "@/schemas/stores";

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
  const summary = sanitizeSyncLogSummary(input.payloadSummary);
  const row = await getDb().syncLog.create({
    data: {
      ownerId: input.ownerId,
      storeId: input.storeId ?? null,
      channel: input.channel ?? null,
      action: input.action,
      status: input.status,
      payloadSummary: summary ? toInputJson(summary) : Prisma.DbNull,
      errorDetail: sanitizeSyncLogError(input.errorDetail),
    },
  });

  return toPublic(row);
}

export async function listSyncLogs(
  ownerId: string,
  options: { storeId?: string; limit?: number } = {},
): Promise<SyncLogRecord[]> {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
  const rows = await getDb().syncLog.findMany({
    where: { ownerId, ...(options.storeId ? { storeId: options.storeId } : {}) },
    orderBy: { createdAt: "desc" },
    take: limit,
  });

  return rows.map(toPublic);
}

function toPublic(row: {
  id: string;
  storeId: string | null;
  channel: MarketplaceChannel | null;
  action: string;
  status: string;
  payloadSummary: Prisma.JsonValue | null;
  errorDetail: string | null;
  createdAt: Date;
}): SyncLogRecord {
  return {
    id: row.id,
    storeId: row.storeId,
    channel: row.channel,
    action: row.action,
    status: row.status,
    payloadSummary: row.payloadSummary ? jsonObject(row.payloadSummary) : null,
    errorDetail: row.errorDetail,
    createdAt: row.createdAt.toISOString(),
  };
}
