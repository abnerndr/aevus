import type { NextRequest } from "next/server";

import { apiError, apiSuccess } from "@/lib/api-response";
import { invalidPayloadResponse, withSession } from "@/lib/auth/route";
import { getMarketplaceAdapter } from "@/integrations/registry";
import { unavailableMessage } from "@/integrations/unavailable";
import { marketplaceChannelSchema } from "@/schemas/fee-rules";
import { loadMarketplaceCredentials } from "@/services/marketplace-credentials";
import { listOwnerStores } from "@/services/stores";
import { writeSyncLog } from "@/services/sync-logs";

type RouteContext = { params: Promise<{ channel: string }> };

export function POST(request: NextRequest, context: RouteContext) {
  return withSession(request, async (user) => {
    const { channel: rawChannel } = await context.params;
    const channel = marketplaceChannelSchema.safeParse(rawChannel);
    if (!channel.success) return invalidPayloadResponse();

    const adapter = getMarketplaceAdapter(channel.data);
    const stores = await listOwnerStores(user.id);
    const store = stores.find((item) => item.channel === channel.data && item.status === "connected")
      ?? stores.find((item) => item.channel === channel.data)
      ?? null;

    if (!adapter.available) {
      const message = unavailableMessage(channel.data);
      await writeSyncLog({
        ownerId: user.id,
        storeId: store?.id,
        channel: channel.data,
        action: "test_connection",
        status: "error",
        payloadSummary: { actionId: "test_connection", status: "unavailable" },
        errorDetail: message,
      });
      return apiError({ code: "ADAPTER_INDISPONIVEL", message }, { status: 503 });
    }

    if (!store) {
      const message = "Conecte a loja antes de testar a conexão.";
      await writeSyncLog({
        ownerId: user.id,
        channel: channel.data,
        action: "test_connection",
        status: "error",
        payloadSummary: { actionId: "test_connection", status: "disconnected" },
        errorDetail: message,
      });
      return apiError({ code: "LOJA_NAO_CONECTADA", message }, { status: 409 });
    }

    const credentials = await loadMarketplaceCredentials(user.id, store.id);
    if (!credentials) {
      const message = "Não encontramos credenciais criptografadas para esta loja. Conecte novamente.";
      await writeSyncLog({
        ownerId: user.id,
        storeId: store.id,
        channel: channel.data,
        action: "test_connection",
        status: "error",
        payloadSummary: { actionId: "test_connection", status: "missing_credentials" },
        errorDetail: message,
      });
      return apiError({ code: "CREDENCIAIS_AUSENTES", message }, { status: 409 });
    }

    const result = await adapter.testConnection({
      accessToken: credentials.accessToken,
      extras: credentials.extras,
      externalShopId: store.externalShopId ?? undefined,
    });

    if (!result.ok) {
      await writeSyncLog({
        ownerId: user.id,
        storeId: store.id,
        channel: channel.data,
        action: "test_connection",
        status: "error",
        payloadSummary: {
          actionId: "test_connection",
          status: "failed",
          externalShopId: store.externalShopId ?? undefined,
        },
        errorDetail: result.message,
      });
      return apiError({ code: result.code, message: result.message }, { status: 502 });
    }

    await writeSyncLog({
      ownerId: user.id,
      storeId: store.id,
      channel: channel.data,
      action: "test_connection",
      status: "success",
      payloadSummary: {
        actionId: "test_connection",
        status: "ok",
        externalShopId: result.externalShopId ?? store.externalShopId ?? undefined,
      },
    });

    return apiSuccess({
      ok: true as const,
      shopName: result.shopName ?? store.shopName,
      externalShopId: result.externalShopId ?? store.externalShopId,
    });
  }, { requireSessionIdentity: true });
}
