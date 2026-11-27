import type { NextRequest } from "next/server";
import { z } from "zod";

import { quoteMarketplaceFees } from "@/integrations/fee-quote-seam";
import { apiError, apiSuccess } from "@/lib/api-response";
import { invalidPayloadResponse, parseJsonBody, withSession } from "@/lib/auth/route";
import { amountCentsSchema, marketplaceChannelSchema } from "@/schemas/fee-rules";
import { pricingContextSchema } from "@/schemas/pricing";
import { ensureFreshMarketplaceCredentials } from "@/services/marketplace-token";
import { getStoreForOwner, listOwnerStores } from "@/services/stores";

type RouteContext = { params: Promise<{ channel: string }> };

const quoteBodySchema = z.strictObject({
  storeId: z.uuid("Informe uma loja válida.").optional(),
  salePriceCents: amountCentsSchema,
  context: pricingContextSchema.omit({ channel: true }),
});

export function POST(request: NextRequest, context: RouteContext) {
  return withSession(request, async (user) => {
    const { channel: rawChannel } = await context.params;
    const channel = marketplaceChannelSchema.safeParse(rawChannel);
    if (!channel.success) return invalidPayloadResponse();

    const parsed = await parseJsonBody(request, quoteBodySchema);
    if (!parsed.success) return invalidPayloadResponse();

    const stores = await listOwnerStores(user.id);
    const store = parsed.data.storeId
      ? await getStoreForOwner(user.id, parsed.data.storeId)
      : stores.find((item) => item.channel === channel.data && item.status === "connected") ?? null;

    if (!store || store.channel !== channel.data || store.status !== "connected") {
      return apiError(
        {
          code: "LOJA_NAO_CONECTADA",
          message: "Conecte a loja deste canal para obter cotação ao vivo da API.",
        },
        { status: 409 },
      );
    }

    const credentials = await ensureFreshMarketplaceCredentials({
      ownerId: user.id,
      storeId: store.id,
      channel: channel.data,
    });
    if (!credentials.ok) {
      return apiError(
        { code: credentials.code, message: credentials.message },
        { status: 502 },
      );
    }

    const quote = await quoteMarketplaceFees({
      channel: channel.data,
      context: {
        ...parsed.data.context,
        channel: channel.data,
        storeId: store.id,
      },
      salePriceCents: parsed.data.salePriceCents,
      accessToken: credentials.credentials.accessToken,
      extras: credentials.credentials.extras,
    });

    if ("ok" in quote && quote.ok === false) {
      return apiError(
        {
          code: quote.code,
          message: `${quote.message} O simulador deve usar a regra configurada como fallback.`,
        },
        { status: 502 },
      );
    }

    return apiSuccess({ quote, source: "api" as const });
  }, { requireSessionIdentity: true });
}
