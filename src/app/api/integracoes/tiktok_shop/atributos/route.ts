import type { NextRequest } from "next/server";

import { apiError, apiSuccess } from "@/lib/api-response";
import { withSession } from "@/lib/auth/route";
import {
  missingRequiredAttributes,
  normalizeCategoryAttributes,
} from "@/integrations/tiktok-shop/category-attributes";
import { createTikTokShopClient } from "@/integrations/tiktok-shop/client";
import { getTikTokShopConfig } from "@/integrations/tiktok-shop/config";
import { defaultTikTokTransport } from "@/integrations/tiktok-shop/http";
import { ensureFreshMarketplaceCredentials } from "@/services/marketplace-token";
import { getStoreForOwner } from "@/services/stores";

export function GET(request: NextRequest) {
  return withSession(request, async (user) => {
    const storeId = request.nextUrl.searchParams.get("storeId")?.trim();
    const categoryId = request.nextUrl.searchParams.get("categoryId")?.trim();

    if (!storeId || !categoryId) {
      return apiError(
        {
          code: "PARAMETROS_INVALIDOS",
          message: "Informe storeId e categoryId para consultar atributos do TikTok Shop.",
        },
        { status: 400 },
      );
    }

    const store = await getStoreForOwner(user.id, storeId);
    if (!store || store.channel !== "tiktok_shop") {
      return apiError(
        { code: "LOJA_INVALIDA", message: "Selecione uma loja TikTok Shop conectada." },
        { status: 409 },
      );
    }
    if (store.status !== "connected") {
      return apiError(
        {
          code: "LOJA_NAO_CONECTADA",
          message: "Conecte a loja TikTok Shop antes de consultar atributos.",
        },
        { status: 409 },
      );
    }

    const credentials = await ensureFreshMarketplaceCredentials({
      ownerId: user.id,
      storeId: store.id,
      channel: "tiktok_shop",
    });
    if (!credentials.ok) {
      return apiError(
        { code: credentials.code, message: credentials.message },
        { status: 502 },
      );
    }

    const config = getTikTokShopConfig();
    if ("error" in config) {
      return apiError({ code: "TIKTOK_NAO_CONFIGURADO", message: config.error }, { status: 503 });
    }

    const shopCipher = credentials.credentials.extras.shopCipher ?? "";
    if (!shopCipher) {
      return apiError(
        {
          code: "TIKTOK_SHOP_CIPHER_OBRIGATORIO",
          message: "A loja TikTok Shop conectada não possui shop_cipher.",
        },
        { status: 409 },
      );
    }

    const client = createTikTokShopClient({ config, transport: defaultTikTokTransport });
    const result = await client.getCategoryAttributes({
      accessToken: credentials.credentials.accessToken,
      shopCipher,
      categoryId,
    });
    if (!result.ok) {
      return apiError({ code: result.code, message: result.message }, { status: 502 });
    }

    const attributes = normalizeCategoryAttributes(result.data);
    const required = missingRequiredAttributes(attributes, {});

    return apiSuccess({
      categoryId,
      categoryVersion: config.categoryVersion,
      attributes,
      required,
    });
  });
}
