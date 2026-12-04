import "server-only";

import { randomBytes } from "node:crypto";

import { getDb } from "@/db/client";
import { Prisma } from "@/generated/prisma/client";
import type { MarketplaceChannel } from "@/integrations/types";

const DEFAULT_TTL_MS = 10 * 60 * 1000;

export type OAuthStateRecord = {
  id: string;
  state: string;
  ownerId: string;
  sessionId: string;
  channel: MarketplaceChannel;
  storeId: string | null;
  expiresAt: Date;
};

export async function createOAuthState(input: {
  ownerId: string;
  sessionId: string;
  channel: MarketplaceChannel;
  storeId?: string | null;
  ttlMs?: number;
}): Promise<OAuthStateRecord> {
  const state = randomBytes(24).toString("base64url");
  const expiresAt = new Date(Date.now() + (input.ttlMs ?? DEFAULT_TTL_MS));
  const row = await getDb().oAuthState.create({
    data: {
      state,
      ownerId: input.ownerId,
      sessionId: input.sessionId,
      channel: input.channel,
      storeId: input.storeId ?? null,
      expiresAt,
    },
    select: {
      id: true,
      state: true,
      ownerId: true,
      sessionId: true,
      channel: true,
      storeId: true,
      expiresAt: true,
    },
  });

  return row;
}

/**
 * One-time consume: only the first matching unconsumed, unexpired state wins.
 * Replays and cross-owner/session mismatches return null.
 */
export async function consumeOAuthState(input: {
  state: string;
  channel: MarketplaceChannel;
  ownerId?: string;
  sessionId?: string;
}): Promise<OAuthStateRecord | null> {
  const now = new Date();
  const rows = await getDb().$queryRaw<OAuthStateRecord[]>`
    UPDATE oauth_states
    SET consumed_at = ${now}
    WHERE state = ${input.state}
      AND channel = CAST(${input.channel} AS marketplace_channel)
      AND consumed_at IS NULL
      AND expires_at > ${now}
      ${input.ownerId ? Prisma.sql`AND owner_id = CAST(${input.ownerId} AS uuid)` : Prisma.empty}
      ${input.sessionId ? Prisma.sql`AND session_id = CAST(${input.sessionId} AS uuid)` : Prisma.empty}
    RETURNING
      id,
      state,
      owner_id AS "ownerId",
      session_id AS "sessionId",
      channel,
      store_id AS "storeId",
      expires_at AS "expiresAt"
  `;

  return rows[0] ?? null;
}
