import type { NextRequest } from "next/server";
import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import { invalidPayloadResponse, withSession } from "@/lib/auth/route";
import { normalizeCategoryAttributes } from "@/integrations/mercadolivre/category-attributes";
import { createMercadoLivreClient } from "@/integrations/mercadolivre/client";
import { getMercadoLivreConfig } from "@/integrations/mercadolivre/config";
import { defaultMlTransport } from "@/integrations/mercadolivre/http";
import { ensureFreshMarketplaceCredentials } from "@/services/marketplace-token";
import { getStoreForOwner } from "@/services/stores";

const querySchema = z.object({
  storeId: z.uuid("Informe uma loja válida."),
  categoryId: z
    .string()
    .trim()
    .min(1, "Informe a categoria do Mercado Livre.")
    .max(64, "Informe a categoria do Mercado Livre."),
});

/**
 * Loads category attributes for the connected ML store so the publish UI can
 * render required fields with Portuguese labels. Requires a connected store
 * (credentials); without ML app config or connection, returns a clear PT error.
 */
export function GET(request: NextRequest) {
  return withSession(request, async (user) => {
    const url = new URL(request.url);
    const parsed = querySchema.safeParse({
      storeId: url.searchParams.get("storeId") ?? "",
      categoryId: url.searchParams.get("categoryId") ?? "",
    });
    if (!parsed.success) return invalidPayloadResponse();

    const config = getMercadoLivreConfig();
    if ("error" in config) {
      return apiError(
        {
          code: "ML_NAO_CONFIGURADO",
          message:
            `${config.error} Conecte o aplicativo (ML_APP_ID / ML_CLIENT_SECRET) e a loja antes de consultar atributos.`,
        },
        { status: 503 },
      );
    }

    const store = await getStoreForOwner(user.id, parsed.data.storeId);
    if (!store || store.channel !== "mercado_livre") {
      return apiError(
        { code: "LOJA_INVALIDA", message: "Selecione uma loja Mercado Livre conectada." },
        { status: 409 },
      );
    }
    if (store.status !== "connected") {
      return apiError(
        {
          code: "LOJA_NAO_CONECTADA",
          message:
            "Conecte a loja Mercado Livre em Minhas Lojas para consultar atributos da categoria.",
        },
        { status: 409 },
      );
    }

    const credentials = await ensureFreshMarketplaceCredentials({
      ownerId: user.id,
      storeId: store.id,
      channel: "mercado_livre",
    });
    if (!credentials.ok) {
      return apiError(
        { code: credentials.code, message: credentials.message },
        { status: 502 },
      );
    }

    const client = createMercadoLivreClient({
      config,
      transport: defaultMlTransport,
    });
    const attributes = await client.getCategoryAttributes(
      credentials.credentials.accessToken,
      parsed.data.categoryId,
    );
    if (!attributes.ok) {
      return apiError(
        { code: attributes.code, message: attributes.message },
        { status: 502 },
      );
    }

    const fields = normalizeCategoryAttributes(attributes.data);
    return apiSuccess({
      categoryId: parsed.data.categoryId,
      attributes: fields,
      required: fields.filter((field) => field.required),
    });
  }, { requireSessionIdentity: true });
}
