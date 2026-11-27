import { and, eq } from "drizzle-orm";

import { getDb } from "@/db/client";
import { stores } from "@/db/schema";
import { getMercadoLivreConfig } from "@/integrations/mercadolivre/config";
import { createMercadoLivreClient } from "@/integrations/mercadolivre/client";
import { defaultMlTransport, type MlHttpTransport } from "@/integrations/mercadolivre/http";
import {
  normalizeMercadoLivreOrder,
  parseOrdersNotificationResource,
} from "@/integrations/mercadolivre/normalize-order";
import { ensureFreshMarketplaceCredentials } from "@/services/marketplace-token";
import { upsertNormalizedOrder } from "@/services/orders";
import { writeSyncLog } from "@/services/sync-logs";

export type MlNotification = {
  resource?: unknown;
  user_id?: unknown;
  topic?: unknown;
  application_id?: unknown;
  attempts?: unknown;
  sent?: unknown;
  received?: unknown;
};

export type WebhookProcessResult =
  | { ok: true; ignored?: boolean; orderId?: string; created?: boolean }
  | { ok: false; code: string; message: string; httpStatus: number };

/**
 * Webhook is only a trigger: allowlist resource path, fetch canonical order with store credentials,
 * verify seller/application, upsert idempotently. No arbitrary URL fetch. No invented shared-secret header.
 */
export async function processMercadoLivreNotification(
  notification: MlNotification,
  options?: { transport?: MlHttpTransport },
): Promise<WebhookProcessResult> {
  const config = getMercadoLivreConfig();
  if ("error" in config) {
    return { ok: false, code: "ML_NAO_CONFIGURADO", message: config.error, httpStatus: 503 };
  }

  const topic = typeof notification.topic === "string" ? notification.topic : "";
  if (topic && topic !== "orders_v2" && topic !== "orders") {
    return { ok: true, ignored: true };
  }

  const orderId = parseOrdersNotificationResource(notification.resource);
  if (!orderId) {
    return {
      ok: false,
      code: "ML_RECURSO_INVALIDO",
      message: "Notificação fora da allowlist de pedidos (/orders/{id}).",
      httpStatus: 400,
    };
  }

  const applicationId =
    notification.application_id !== undefined && notification.application_id !== null
      ? String(notification.application_id).trim()
      : "";
  if (!applicationId) {
    return {
      ok: false,
      code: "ML_APP_AUSENTE",
      message:
        "Notificação sem application_id. Com ML_APP_ID configurado, o webhook exige o identificador do aplicativo.",
      httpStatus: 400,
    };
  }
  if (applicationId !== config.appId) {
    return {
      ok: false,
      code: "ML_APP_DIVERGENTE",
      message: "application_id da notificação não corresponde ao aplicativo configurado.",
      httpStatus: 403,
    };
  }

  const userId =
    notification.user_id !== undefined && notification.user_id !== null
      ? String(notification.user_id)
      : "";
  if (!userId) {
    return {
      ok: false,
      code: "ML_VENDEDOR_AUSENTE",
      message: "Notificação sem user_id do vendedor.",
      httpStatus: 400,
    };
  }

  const [store] = await getDb()
    .select()
    .from(stores)
    .where(
      and(
        eq(stores.channel, "mercado_livre"),
        eq(stores.externalShopId, userId),
        eq(stores.status, "connected"),
      ),
    )
    .limit(1);

  if (!store) {
    return {
      ok: false,
      code: "ML_LOJA_NAO_ENCONTRADA",
      message: "Nenhuma loja conectada corresponde ao vendedor da notificação.",
      httpStatus: 404,
    };
  }

  const credentials = await ensureFreshMarketplaceCredentials({
    ownerId: store.ownerId,
    storeId: store.id,
    channel: "mercado_livre",
  });

  if (!credentials.ok) {
    await writeSyncLog({
      ownerId: store.ownerId,
      storeId: store.id,
      channel: "mercado_livre",
      action: "webhook_orders",
      status: "error",
      payloadSummary: {
        actionId: "webhook_orders",
        status: "credentials_failed",
        resourceOrderId: orderId,
      },
      errorDetail: credentials.message,
    });
    return {
      ok: false,
      code: credentials.code,
      message: credentials.message,
      httpStatus: 502,
    };
  }

  if (
    credentials.credentials.extras.applicationId
    && credentials.credentials.extras.applicationId !== config.appId
  ) {
    return {
      ok: false,
      code: "ML_APP_DIVERGENTE",
      message: "Credenciais da loja não pertencem a este aplicativo.",
      httpStatus: 403,
    };
  }

  const client = createMercadoLivreClient({
    config,
    transport: options?.transport ?? defaultMlTransport,
  });
  const orderResponse = await client.getOrder(credentials.credentials.accessToken, orderId);
  if (!orderResponse.ok) {
    await writeSyncLog({
      ownerId: store.ownerId,
      storeId: store.id,
      channel: "mercado_livre",
      action: "webhook_orders",
      status: "error",
      payloadSummary: {
        actionId: "webhook_orders",
        status: "fetch_failed",
        resourceOrderId: orderId,
      },
      errorDetail: orderResponse.message,
    });
    return {
      ok: false,
      code: orderResponse.code,
      message: orderResponse.message,
      httpStatus: 502,
    };
  }

  const sellerId = orderResponse.data.seller !== undefined
    ? String(
      typeof orderResponse.data.seller === "object" && orderResponse.data.seller
        && "id" in (orderResponse.data.seller as object)
        ? (orderResponse.data.seller as { id: unknown }).id
        : orderResponse.data.seller,
    )
    : "";

  if (sellerId && sellerId !== store.externalShopId) {
    await writeSyncLog({
      ownerId: store.ownerId,
      storeId: store.id,
      channel: "mercado_livre",
      action: "webhook_orders",
      status: "error",
      payloadSummary: {
        actionId: "webhook_orders",
        status: "seller_mismatch",
        resourceOrderId: orderId,
      },
      errorDetail: "Pedido canônico não pertence ao vendedor da loja conectada.",
    });
    return {
      ok: false,
      code: "ML_VENDEDOR_DIVERGENTE",
      message: "Pedido canônico não pertence ao vendedor da loja conectada.",
      httpStatus: 403,
    };
  }

  const normalized = normalizeMercadoLivreOrder(orderResponse.data);
  if ("error" in normalized) {
    await writeSyncLog({
      ownerId: store.ownerId,
      storeId: store.id,
      channel: "mercado_livre",
      action: "webhook_orders",
      status: "error",
      payloadSummary: {
        actionId: "webhook_orders",
        status: "normalize_failed",
        resourceOrderId: orderId,
      },
      errorDetail: normalized.error,
    });
    return {
      ok: false,
      code: "ML_PEDIDO_INVALIDO",
      message: normalized.error,
      httpStatus: 422,
    };
  }

  const upserted = await upsertNormalizedOrder({
    ownerId: store.ownerId,
    storeId: store.id,
    order: normalized,
  });

  await writeSyncLog({
    ownerId: store.ownerId,
    storeId: store.id,
    channel: "mercado_livre",
    action: "webhook_orders",
    status: "success",
    payloadSummary: {
      actionId: "webhook_orders",
      status: upserted.created ? "created" : "updated",
      externalOrderId: upserted.externalOrderId,
      shipmentCount: Array.isArray(normalized.metadata.shipmentIds)
        ? normalized.metadata.shipmentIds.length
        : 0,
    },
  });

  return {
    ok: true,
    orderId: upserted.orderId,
    created: upserted.created,
  };
}
