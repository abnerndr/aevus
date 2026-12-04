import "server-only";

import { getDb } from "@/db/client";
import { getCredentialCipher } from "@/lib/credential-crypto";

/**
 * Secure credential persistence for all channels in `marketplace_credentials`.
 * Tokens stay in access/refresh columns; provider extras (e.g. shop_cipher) are
 * encrypted as JSON in the same row via a versioned envelope on accessTokenEnc
 * when extras exist, without a second credential table.
 *
 * Envelope (accessTokenEnc plaintext):
 * - legacy/raw token string (no extras)
 * - `{"v":1,"accessToken":"...","extras":{"shopCipher":"..."}}`
 */
const envelopeVersion = 1 as const;

type CredentialEnvelope = {
  v: typeof envelopeVersion;
  accessToken: string;
  extras?: Record<string, string>;
};

export type StoredMarketplaceCredentials = {
  storeId: string;
  ownerId: string;
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date | null;
  scopes: string[];
  extras: Record<string, string>;
};

function encodeAccessPayload(accessToken: string, extras: Record<string, string> | undefined) {
  if (!extras || Object.keys(extras).length === 0) return accessToken;
  const envelope: CredentialEnvelope = { v: envelopeVersion, accessToken, extras };
  return JSON.stringify(envelope);
}

function decodeAccessPayload(plaintext: string): { accessToken: string; extras: Record<string, string> } {
  if (!plaintext.startsWith("{")) {
    return { accessToken: plaintext, extras: {} };
  }

  try {
    const parsed = JSON.parse(plaintext) as CredentialEnvelope;
    if (parsed?.v === envelopeVersion && typeof parsed.accessToken === "string") {
      return {
        accessToken: parsed.accessToken,
        extras: parsed.extras && typeof parsed.extras === "object" ? parsed.extras : {},
      };
    }
  } catch {
    // Fall through — treat as raw token.
  }

  return { accessToken: plaintext, extras: {} };
}

export async function saveMarketplaceCredentials(input: {
  storeId: string;
  ownerId: string;
  accessToken: string;
  refreshToken?: string | null;
  expiresAt?: Date | null;
  scopes?: string[];
  extras?: Record<string, string>;
}): Promise<void> {
  const cipher = getCredentialCipher();
  const accessTokenEnc = cipher.encrypt(encodeAccessPayload(input.accessToken, input.extras));
  const refreshTokenEnc =
    input.refreshToken == null || input.refreshToken === ""
      ? null
      : cipher.encrypt(input.refreshToken);
  const data = {
    accessTokenEnc,
    refreshTokenEnc,
    expiresAt: input.expiresAt ?? null,
    scopes: input.scopes ?? [],
    ownerId: input.ownerId,
  };

  await getDb().marketplaceCredential.upsert({
    where: { storeId: input.storeId },
    create: { storeId: input.storeId, ...data },
    update: data,
  });
}

export async function loadMarketplaceCredentials(
  ownerId: string,
  storeId: string,
): Promise<StoredMarketplaceCredentials | null> {
  const row = await getDb().marketplaceCredential.findFirst({
    where: { ownerId, storeId },
  });
  if (!row) return null;

  const cipher = getCredentialCipher();
  const { accessToken, extras } = decodeAccessPayload(
    cipher.decrypt(row.accessTokenEnc).toString("utf8"),
  );
  const refreshToken = row.refreshTokenEnc
    ? cipher.decrypt(row.refreshTokenEnc).toString("utf8")
    : null;

  return {
    storeId: row.storeId,
    ownerId: row.ownerId,
    accessToken,
    refreshToken,
    expiresAt: row.expiresAt,
    scopes: row.scopes,
    extras,
  };
}
