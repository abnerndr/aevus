import "server-only";

import { getDb } from "@/db/client";
import { getMarketplaceAdapter } from "@/integrations/registry";
import type { MarketplaceChannel } from "@/integrations/types";
import { getCredentialCipher } from "@/lib/credential-crypto";

import {
  loadMarketplaceCredentials,
  saveMarketplaceCredentials,
  type StoredMarketplaceCredentials,
} from "./marketplace-credentials";

const REFRESH_SKEW_MS = 5 * 60 * 1000;

type LockedCredential = {
  storeId: string;
  ownerId: string;
  accessTokenEnc: string;
  refreshTokenEnc: string | null;
  expiresAt: Date | null;
  scopes: string[];
};

function decodeAccessPayload(plaintext: string): { accessToken: string; extras: Record<string, string> } {
  if (!plaintext.startsWith("{")) {
    return { accessToken: plaintext, extras: {} };
  }
  try {
    const parsed = JSON.parse(plaintext) as {
      v?: number;
      accessToken?: string;
      extras?: Record<string, string>;
    };
    if (parsed.v === 1 && typeof parsed.accessToken === "string") {
      return {
        accessToken: parsed.accessToken,
        extras: parsed.extras && typeof parsed.extras === "object" ? parsed.extras : {},
      };
    }
  } catch {
    // fall through
  }
  return { accessToken: plaintext, extras: {} };
}

function encodeAccessPayload(accessToken: string, extras: Record<string, string>) {
  if (Object.keys(extras).length === 0) return accessToken;
  return JSON.stringify({ v: 1, accessToken, extras });
}

/**
 * Returns valid credentials, refreshing when near expiry.
 * Uses a DB row lock so concurrent workers cannot reuse a rotated refresh token.
 */
export async function ensureFreshMarketplaceCredentials(input: {
  ownerId: string;
  storeId: string;
  channel: MarketplaceChannel;
}): Promise<
  | { ok: true; credentials: StoredMarketplaceCredentials }
  | { ok: false; code: string; message: string }
> {
  const current = await loadMarketplaceCredentials(input.ownerId, input.storeId);
  if (!current) {
    return {
      ok: false,
      code: "CREDENCIAIS_AUSENTES",
      message: "Não encontramos credenciais criptografadas para esta loja. Conecte novamente.",
    };
  }

  const expiresSoon =
    current.expiresAt != null && current.expiresAt.getTime() <= Date.now() + REFRESH_SKEW_MS;
  if (!expiresSoon) {
    return { ok: true, credentials: current };
  }

  if (!current.refreshToken) {
    return {
      ok: false,
      code: "REFRESH_AUSENTE",
      message: "O token do marketplace expirou e não há refresh token. Reconecte a loja.",
    };
  }

  const adapter = getMarketplaceAdapter(input.channel);
  if (!adapter.available) {
    return {
      ok: false,
      code: "ADAPTER_INDISPONIVEL",
      message: "O adapter deste canal ainda não está disponível.",
    };
  }

  return getDb().$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<LockedCredential[]>`
      SELECT
        store_id AS "storeId",
        owner_id AS "ownerId",
        access_token_enc AS "accessTokenEnc",
        refresh_token_enc AS "refreshTokenEnc",
        expires_at AS "expiresAt",
        scopes
      FROM marketplace_credentials
      WHERE owner_id = CAST(${input.ownerId} AS uuid)
        AND store_id = CAST(${input.storeId} AS uuid)
      FOR UPDATE
    `;

    if (!row) {
      return {
        ok: false as const,
        code: "CREDENCIAIS_AUSENTES",
        message: "Não encontramos credenciais criptografadas para esta loja. Conecte novamente.",
      };
    }

    const cipher = getCredentialCipher();
    const { accessToken, extras } = decodeAccessPayload(
      cipher.decrypt(row.accessTokenEnc).toString("utf8"),
    );
    const refreshToken = row.refreshTokenEnc
      ? cipher.decrypt(row.refreshTokenEnc).toString("utf8")
      : null;
    const expiresAt = row.expiresAt;

    if (expiresAt && expiresAt.getTime() > Date.now() + REFRESH_SKEW_MS) {
      return {
        ok: true as const,
        credentials: {
          storeId: row.storeId,
          ownerId: row.ownerId,
          accessToken,
          refreshToken,
          expiresAt,
          scopes: row.scopes ?? [],
          extras,
        },
      };
    }

    if (!refreshToken) {
      return {
        ok: false as const,
        code: "REFRESH_AUSENTE",
        message: "O token do marketplace expirou e não há refresh token. Reconecte a loja.",
      };
    }

    const refreshed = await adapter.refreshToken({
      refreshToken,
      extras,
    });

    if (!refreshed.ok) {
      return { ok: false as const, code: refreshed.code, message: refreshed.message };
    }

    const nextExtras = refreshed.extras ?? extras;
    const nextExpiresAt = refreshed.expiresAt ? new Date(refreshed.expiresAt) : null;
    const nextRefresh = refreshed.refreshToken ?? refreshToken;
    const nextScopes = refreshed.scopes ?? row.scopes ?? [];

    await tx.marketplaceCredential.update({
      where: { storeId: input.storeId },
      data: {
        accessTokenEnc: cipher.encrypt(encodeAccessPayload(refreshed.accessToken, nextExtras)),
        refreshTokenEnc: cipher.encrypt(nextRefresh),
        expiresAt: nextExpiresAt,
        scopes: nextScopes,
      },
    });

    return {
      ok: true as const,
      credentials: {
        storeId: input.storeId,
        ownerId: input.ownerId,
        accessToken: refreshed.accessToken,
        refreshToken: nextRefresh,
        expiresAt: nextExpiresAt,
        scopes: nextScopes,
        extras: nextExtras,
      },
    };
  });
}

export async function persistConnectedCredentials(input: {
  storeId: string;
  ownerId: string;
  accessToken: string;
  refreshToken?: string | null;
  expiresAt?: Date | null;
  scopes?: string[];
  extras?: Record<string, string>;
}) {
  await saveMarketplaceCredentials(input);
}
