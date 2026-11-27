import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { getTikTokShopConfig } from "@/integrations/tiktok-shop/config";
import { getMarketplaceAdapter } from "@/integrations/registry";
import { findSession, sessionCookieName } from "@/lib/auth/session";
import { consumeOAuthState } from "@/services/oauth-states";
import { saveMarketplaceCredentials } from "@/services/marketplace-credentials";
import { writeSyncLog } from "@/services/sync-logs";

function redirectToIntegracoes(request: NextRequest, query: Record<string, string>) {
  const appUrl = process.env.APP_URL?.trim() || request.nextUrl.origin;
  const url = new URL("/integracoes", appUrl);
  for (const [key, value] of Object.entries(query)) {
    url.searchParams.set(key, value);
  }
  return NextResponse.redirect(url);
}

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const error = request.nextUrl.searchParams.get("error");

  if (error) {
    return redirectToIntegracoes(request, {
      tiktok: "error",
      reason: "authorization_denied",
    });
  }

  if (!code || !state) {
    return redirectToIntegracoes(request, {
      tiktok: "error",
      reason: "missing_code",
    });
  }

  const session = await findSession(request.cookies.get(sessionCookieName)?.value);
  if (!session) {
    return redirectToIntegracoes(request, {
      tiktok: "error",
      reason: "session",
    });
  }

  const oauth = await consumeOAuthState({
    state,
    channel: "tiktok_shop",
    ownerId: session.user.id,
    sessionId: session.id,
  });

  if (!oauth) {
    await writeSyncLog({
      ownerId: session.user.id,
      channel: "tiktok_shop",
      action: "connect",
      status: "error",
      payloadSummary: { actionId: "connect", status: "oauth_state_rejected" },
      errorDetail: "State OAuth inválido, expirado ou já utilizado.",
    });
    return redirectToIntegracoes(request, {
      tiktok: "error",
      reason: "state",
    });
  }

  const config = getTikTokShopConfig();
  if ("error" in config) {
    return redirectToIntegracoes(request, {
      tiktok: "error",
      reason: "config",
    });
  }

  const adapter = getMarketplaceAdapter("tiktok_shop");
  const connected = await adapter.connect({
    authorizationCode: code,
    redirectUri: config.redirectUri,
    state,
  });

  if (!connected.ok) {
    if (oauth.storeId) {
      const { markStoreStatus } = await import("@/services/stores");
      await markStoreStatus(session.user.id, oauth.storeId, "error");
    }
    await writeSyncLog({
      ownerId: session.user.id,
      storeId: oauth.storeId,
      channel: "tiktok_shop",
      action: "connect",
      status: "error",
      payloadSummary: { actionId: "connect", status: "token_exchange_failed" },
      errorDetail: connected.message,
    });
    return redirectToIntegracoes(request, {
      tiktok: "error",
      reason: "token",
    });
  }

  const storeId = oauth.storeId;
  if (!storeId) {
    return redirectToIntegracoes(request, {
      tiktok: "error",
      reason: "store",
    });
  }

  const { getDb } = await import("@/db/client");
  const { stores } = await import("@/db/schema");
  const { and, eq } = await import("drizzle-orm");

  await getDb()
    .update(stores)
    .set({
      shopName: connected.shopName,
      externalShopId: connected.externalShopId,
      status: "connected",
      updatedAt: new Date(),
    })
    .where(and(eq(stores.id, storeId), eq(stores.ownerId, session.user.id)));

  await saveMarketplaceCredentials({
    storeId,
    ownerId: session.user.id,
    accessToken: connected.accessToken,
    refreshToken: connected.refreshToken ?? null,
    expiresAt: connected.expiresAt ? new Date(connected.expiresAt) : null,
    scopes: connected.scopes,
    extras: connected.extras,
  });

  await writeSyncLog({
    ownerId: session.user.id,
    storeId,
    channel: "tiktok_shop",
    action: "connect",
    status: "success",
    payloadSummary: {
      actionId: "connect",
      status: "connected",
      externalShopId: connected.externalShopId,
    },
  });

  return redirectToIntegracoes(request, {
    tiktok: "connected",
  });
}
