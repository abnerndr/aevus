import type { NextRequest } from "next/server";

import { apiError, apiSuccess } from "@/lib/api-response";
import { withSession } from "@/lib/auth/route";
import { createShopeeClient } from "@/integrations/shopee/client";
import { getShopeeConfig } from "@/integrations/shopee/config";
import { defaultShopeeTransport } from "@/integrations/shopee/http";
import { pickEnabledLogistics } from "@/integrations/shopee/logistics";
import { ensureFreshMarketplaceCredentials } from "@/services/marketplace-token";
import { getStoreForOwner } from "@/services/stores";

export function GET(request: NextRequest) {
  return withSession(request, async (user) => {
    const storeId = request.nextUrl.searchParams.get("storeId")?.trim();

    if (!storeId) {
      return apiError(
        {
          code: "PARAMETROS_INVALIDOS",
          message: "Informe storeId para consultar logística da Shopee.",
        },
        { status: 400 },
      );
    }

    const store = await getStoreForOwner(user.id, storeId);
    if (!store || store.channel !== "shopee") {
      return apiError(
        { code: "LOJA_INVALIDA", message: "Selecione uma loja Shopee conectada." },
        { status: 409 },
      );
    }
    if (store.status !== "connected") {
      return apiError(
        {
          code: "LOJA_NAO_CONECTADA",
          message: "Conecte a loja Shopee antes de consultar logística.",
        },
        { status: 409 },
      );
    }

    const credentials = await ensureFreshMarketplaceCredentials({
      ownerId: user.id,
      storeId: store.id,
      channel: "shopee",
    });
    if (!credentials.ok) {
      return apiError(
        { code: credentials.code, message: credentials.message },
        { status: 502 },
      );
    }

    const config = getShopeeConfig();
    if ("error" in config) {
      return apiError({ code: "SHOPEE_NAO_CONFIGURADO", message: config.error }, { status: 503 });
    }

    const client = createShopeeClient({ config, transport: defaultShopeeTransport });
    const shopId =
      credentials.credentials.extras.shopId
      ?? store.externalShopId
      ?? "";
    if (!shopId) {
      return apiError(
        {
          code: "SHOPEE_SHOP_ID_OBRIGATORIO",
          message: "A loja Shopee conectada não possui shop_id.",
        },
        { status: 409 },
      );
    }

    const result = await client.getChannelList(
      credentials.credentials.accessToken,
      shopId,
    );
    if (!result.ok) {
      return apiError({ code: result.code, message: result.message }, { status: 502 });
    }
    if (result.warning) {
      return apiError(
        {
          code: "SHOPEE_LOGISTICA_PARCIAL",
          message: `Consulta de logística com aviso da Shopee (falha parcial): ${result.warning}`,
        },
        { status: 502 },
      );
    }

    const rawList = result.data?.logistics_channel_list ?? [];
    const enabled = pickEnabledLogistics(rawList);
    const channels = enabled.map((row) => {
      const match = rawList.find(
        (entry) => Number(entry.logistics_channel_id ?? entry.logistic_id) === row.logistic_id,
      );
      const name =
        (typeof match?.logistics_channel_name === "string" && match.logistics_channel_name.trim())
        || String(row.logistic_id);
      return {
        logisticId: row.logistic_id,
        name,
        enabled: true,
        forceEnable: match?.force_enable === true,
      };
    });

    return apiSuccess({
      storeId,
      channels,
    });
  });
}
