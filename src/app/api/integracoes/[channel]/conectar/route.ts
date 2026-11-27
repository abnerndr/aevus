import type { NextRequest } from "next/server";

import { apiError, apiSuccess } from "@/lib/api-response";
import { invalidPayloadResponse, withSession } from "@/lib/auth/route";
import { getMercadoLivreConfig } from "@/integrations/mercadolivre/config";
import {
  buildShopeeAuthorizationUrl,
  getShopeeConfig,
} from "@/integrations/shopee/config";
import {
  buildTikTokShopAuthorizationUrl,
  getTikTokShopConfig,
} from "@/integrations/tiktok-shop/config";
import { getMarketplaceAdapter } from "@/integrations/registry";
import { unavailableMessage } from "@/integrations/unavailable";
import { marketplaceChannelSchema } from "@/schemas/fee-rules";
import { createOAuthState } from "@/services/oauth-states";
import { upsertPendingStore } from "@/services/stores";
import { writeSyncLog } from "@/services/sync-logs";

type RouteContext = { params: Promise<{ channel: string }> };

export function POST(request: NextRequest, context: RouteContext) {
  return withSession(request, async (user, sessionId) => {
    const { channel: rawChannel } = await context.params;
    const channel = marketplaceChannelSchema.safeParse(rawChannel);
    if (!channel.success) return invalidPayloadResponse();

    const adapter = getMarketplaceAdapter(channel.data);
    if (!adapter.available) {
      const message = unavailableMessage(channel.data);
      await writeSyncLog({
        ownerId: user.id,
        channel: channel.data,
        action: "connect",
        status: "error",
        payloadSummary: { actionId: "connect", status: "unavailable" },
        errorDetail: message,
      });
      return apiError({ code: "ADAPTER_INDISPONIVEL", message }, { status: 503 });
    }

    if (channel.data === "mercado_livre") {
      const config = getMercadoLivreConfig();
      if ("error" in config) {
        await writeSyncLog({
          ownerId: user.id,
          channel: channel.data,
          action: "connect",
          status: "error",
          payloadSummary: { actionId: "connect", status: "misconfigured" },
          errorDetail: config.error,
        });
        return apiError({ code: "ML_NAO_CONFIGURADO", message: config.error }, { status: 503 });
      }

      const store = await upsertPendingStore({
        ownerId: user.id,
        channel: "mercado_livre",
        shopName: "Mercado Livre",
      });

      const oauth = await createOAuthState({
        ownerId: user.id,
        sessionId,
        channel: "mercado_livre",
        storeId: store.id,
      });

      const authorizationUrl = new URL(`${config.authBaseUrl}/authorization`);
      authorizationUrl.searchParams.set("response_type", "code");
      authorizationUrl.searchParams.set("client_id", config.appId);
      authorizationUrl.searchParams.set("redirect_uri", config.redirectUri);
      authorizationUrl.searchParams.set("state", oauth.state);

      await writeSyncLog({
        ownerId: user.id,
        storeId: store.id,
        channel: "mercado_livre",
        action: "connect",
        status: "pending",
        payloadSummary: { actionId: "connect", status: "oauth_started" },
      });

      return apiSuccess({
        started: true as const,
        authorizationUrl: authorizationUrl.toString(),
        storeId: store.id,
      });
    }

    if (channel.data === "shopee") {
      const config = getShopeeConfig();
      if ("error" in config) {
        await writeSyncLog({
          ownerId: user.id,
          channel: channel.data,
          action: "connect",
          status: "error",
          payloadSummary: { actionId: "connect", status: "misconfigured" },
          errorDetail: config.error,
        });
        return apiError({ code: "SHOPEE_NAO_CONFIGURADO", message: config.error }, { status: 503 });
      }

      const store = await upsertPendingStore({
        ownerId: user.id,
        channel: "shopee",
        shopName: "Shopee",
      });

      const oauth = await createOAuthState({
        ownerId: user.id,
        sessionId,
        channel: "shopee",
        storeId: store.id,
      });

      const authorizationUrl = buildShopeeAuthorizationUrl({
        config,
        state: oauth.state,
      });

      await writeSyncLog({
        ownerId: user.id,
        storeId: store.id,
        channel: "shopee",
        action: "connect",
        status: "pending",
        payloadSummary: { actionId: "connect", status: "oauth_started" },
      });

      return apiSuccess({
        started: true as const,
        authorizationUrl,
        storeId: store.id,
      });
    }

    if (channel.data === "tiktok_shop") {
      const config = getTikTokShopConfig();
      if ("error" in config) {
        await writeSyncLog({
          ownerId: user.id,
          channel: channel.data,
          action: "connect",
          status: "error",
          payloadSummary: { actionId: "connect", status: "misconfigured" },
          errorDetail: config.error,
        });
        return apiError(
          { code: "TIKTOK_NAO_CONFIGURADO", message: config.error },
          { status: 503 },
        );
      }

      const store = await upsertPendingStore({
        ownerId: user.id,
        channel: "tiktok_shop",
        shopName: "TikTok Shop",
      });

      const oauth = await createOAuthState({
        ownerId: user.id,
        sessionId,
        channel: "tiktok_shop",
        storeId: store.id,
      });

      const authorizationUrl = buildTikTokShopAuthorizationUrl({
        config,
        state: oauth.state,
      });

      await writeSyncLog({
        ownerId: user.id,
        storeId: store.id,
        channel: "tiktok_shop",
        action: "connect",
        status: "pending",
        payloadSummary: { actionId: "connect", status: "oauth_started" },
      });

      return apiSuccess({
        started: true as const,
        authorizationUrl,
        storeId: store.id,
      });
    }

    return apiError(
      {
        code: "CANAL_NAO_SUPORTADO",
        message: "Canal de integração não suportado para conexão OAuth.",
      },
      { status: 400 },
    );
  }, { requireSessionIdentity: true });
}
