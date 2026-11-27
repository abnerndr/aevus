import type { NextRequest } from "next/server";

import { apiError, apiSuccess } from "@/lib/api-response";
import { withSession } from "@/lib/auth/route";
import {
  filterPublishableCategories,
  normalizeCategoryList,
} from "@/integrations/shopee/categories";
import { createShopeeClient } from "@/integrations/shopee/client";
import { getShopeeConfig } from "@/integrations/shopee/config";
import { defaultShopeeTransport } from "@/integrations/shopee/http";
import { ensureFreshMarketplaceCredentials } from "@/services/marketplace-token";
import { getStoreForOwner } from "@/services/stores";

export function GET(request: NextRequest) {
  return withSession(request, async (user) => {
    const storeId = request.nextUrl.searchParams.get("storeId")?.trim();
    const query = request.nextUrl.searchParams.get("q")?.trim() ?? "";

    if (!storeId) {
      return apiError(
        {
          code: "PARAMETROS_INVALIDOS",
          message: "Informe storeId para consultar categorias da Shopee.",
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
          message: "Conecte a loja Shopee antes de consultar categorias.",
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

    const result = await client.getCategoryList({
      accessToken: credentials.credentials.accessToken,
      shopId,
    });
    if (!result.ok) {
      return apiError({ code: result.code, message: result.message }, { status: 502 });
    }
    if (result.warning) {
      return apiError(
        {
          code: "SHOPEE_CATEGORIAS_PARCIAIS",
          message: `Consulta de categorias com aviso da Shopee (falha parcial): ${result.warning}`,
        },
        { status: 502 },
      );
    }

    const categories = filterPublishableCategories(
      normalizeCategoryList(result.data),
      query,
    ).slice(0, 80);

    return apiSuccess({
      storeId,
      query,
      categories,
    });
  });
}
