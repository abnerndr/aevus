import "server-only";

import { randomBytes } from "node:crypto";

import { and, eq, gt, isNull } from "drizzle-orm";

import { getDb } from "@/db/client";
import { oauthStates } from "@/db/schema";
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
  const [row] = await getDb()
    .insert(oauthStates)
    .values({
      state,
      ownerId: input.ownerId,
      sessionId: input.sessionId,
      channel: input.channel,
      storeId: input.storeId ?? null,
      expiresAt,
    })
    .returning();

  return {
    id: row.id,
    state: row.state,
    ownerId: row.ownerId,
    sessionId: row.sessionId,
    channel: row.channel,
    storeId: row.storeId,
    expiresAt: row.expiresAt,
  };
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
  const filters = [
    eq(oauthStates.state, input.state),
    eq(oauthStates.channel, input.channel),
    isNull(oauthStates.consumedAt),
    gt(oauthStates.expiresAt, now),
  ];
  if (input.ownerId) filters.push(eq(oauthStates.ownerId, input.ownerId));
  if (input.sessionId) filters.push(eq(oauthStates.sessionId, input.sessionId));

  const [row] = await getDb()
    .update(oauthStates)
    .set({ consumedAt: now })
    .where(and(...filters))
    .returning();

  if (!row) return null;

  return {
    id: row.id,
    state: row.state,
    ownerId: row.ownerId,
    sessionId: row.sessionId,
    channel: row.channel,
    storeId: row.storeId,
    expiresAt: row.expiresAt,
  };
}
