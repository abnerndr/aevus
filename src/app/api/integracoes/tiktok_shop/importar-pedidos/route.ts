import type { NextRequest } from "next/server";
import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import { invalidPayloadResponse, parseJsonBody, withSession } from "@/lib/auth/route";
import { getMarketplaceAdapter } from "@/integrations/registry";
import { ensureFreshMarketplaceCredentials } from "@/services/marketplace-token";
import { upsertNormalizedOrder } from "@/services/orders";
import { getStoreForOwner } from "@/services/stores";
import { writeSyncLog } from "@/services/sync-logs";

const bodySchema = z.strictObject({
  storeId: z.uuid("Informe uma loja válida."),
  pageToken: z.string().trim().max(256).optional(),
  pageSize: z.number().int().min(1).max(100).optional(),
  createdFrom: z.string().datetime().optional(),
  createdTo: z.string().datetime().optional(),
  updatedFrom: z.string().datetime().optional(),
  updatedTo: z.string().datetime().optional(),
});

export function POST(request: NextRequest) {
  return withSession(request, async (user) => {
    const parsed = await parseJsonBody(request, bodySchema);
    if (!parsed.success) return invalidPayloadResponse();

    const store = await getStoreForOwner(user.id, parsed.data.storeId);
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
          message: "Conecte a loja TikTok Shop antes de importar pedidos.",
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
      await writeSyncLog({
        ownerId: user.id,
        storeId: store.id,
        channel: "tiktok_shop",
        action: "fetch_orders",
        status: "error",
        payloadSummary: { actionId: "fetch_orders", status: "credentials_failed" },
        errorDetail: credentials.message,
      });
      return apiError(
        { code: credentials.code, message: credentials.message },
        { status: 502 },
      );
    }

    const adapter = getMarketplaceAdapter("tiktok_shop");
    const extras = {
      ...credentials.credentials.extras,
      ...(store.externalShopId ? { shopId: store.externalShopId } : {}),
    };

    const fetched = await adapter.fetchOrders({
      accessToken: credentials.credentials.accessToken,
      extras,
      pageSize: parsed.data.pageSize,
      pageToken: parsed.data.pageToken,
      createdFrom: parsed.data.createdFrom,
      createdTo: parsed.data.createdTo,
      updatedFrom: parsed.data.updatedFrom,
      updatedTo: parsed.data.updatedTo,
    });

    if (!fetched.ok) {
      await writeSyncLog({
        ownerId: user.id,
        storeId: store.id,
        channel: "tiktok_shop",
        action: "fetch_orders",
        status: "error",
        payloadSummary: { actionId: "fetch_orders", status: "failed" },
        errorDetail: fetched.message,
      });
      return apiError({ code: fetched.code, message: fetched.message }, { status: 502 });
    }

    const upserts = [];
    for (const order of fetched.orders) {
      const result = await upsertNormalizedOrder({
        ownerId: user.id,
        storeId: store.id,
        order,
      });
      upserts.push(result);
    }

    await writeSyncLog({
      ownerId: user.id,
      storeId: store.id,
      channel: "tiktok_shop",
      action: "fetch_orders",
      status: "success",
      payloadSummary: {
        actionId: "fetch_orders",
        status: "imported",
        count: upserts.length,
        created: upserts.filter((row) => row.created).length,
      },
    });

    return apiSuccess({
      imported: upserts.length,
      created: upserts.filter((row) => row.created).length,
      nextPageToken: fetched.nextPageToken,
      orders: upserts.map((row) => ({
        orderId: row.orderId,
        externalOrderId: row.externalOrderId,
        created: row.created,
      })),
    });
  }, { requireSessionIdentity: true });
}
