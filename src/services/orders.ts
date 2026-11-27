import "server-only";

import { and, eq } from "drizzle-orm";

import { getDb } from "@/db/client";
import { orderItems, orders } from "@/db/schema";
import type { NormalizedOrder } from "@/integrations/types";

export type UpsertOrderResult = {
  orderId: string;
  created: boolean;
  externalOrderId: string;
};

function buyerDataFromNormalized(order: NormalizedOrder): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  if (order.buyer) data.buyer = order.buyer;
  if (order.recipient) data.recipient = order.recipient;
  if (order.currency) data.currency = order.currency;
  return data;
}

/**
 * Idempotent upsert by (storeId, externalOrderId). Preserves provider metadata for T11/T13.
 */
export async function upsertNormalizedOrder(input: {
  ownerId: string;
  storeId: string;
  order: NormalizedOrder;
}): Promise<UpsertOrderResult> {
  const { order } = input;
  const providerCreatedAt = order.providerCreatedAt ? new Date(order.providerCreatedAt) : null;
  const providerUpdatedAt = order.providerUpdatedAt ? new Date(order.providerUpdatedAt) : null;

  return getDb().transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: orders.id })
      .from(orders)
      .where(
        and(
          eq(orders.storeId, input.storeId),
          eq(orders.externalOrderId, order.externalOrderId),
        ),
      )
      .limit(1);

    let orderId: string;
    let created = false;

    if (existing) {
      orderId = existing.id;
      await tx
        .update(orders)
        .set({
          buyerData: buyerDataFromNormalized(order),
          totalAmountCents: order.totalAmountCents,
          marketplaceFeeCents: order.marketplaceFeeCents ?? null,
          discountCents: order.discountCents ?? null,
          freightCents: order.freightCents ?? null,
          status: order.providerStatus,
          providerCreatedAt,
          providerUpdatedAt,
          metadata: order.metadata,
          updatedAt: new Date(),
        })
        .where(and(eq(orders.id, orderId), eq(orders.ownerId, input.ownerId)));
    } else {
      const [inserted] = await tx
        .insert(orders)
        .values({
          ownerId: input.ownerId,
          storeId: input.storeId,
          externalOrderId: order.externalOrderId,
          buyerData: buyerDataFromNormalized(order),
          totalAmountCents: order.totalAmountCents,
          marketplaceFeeCents: order.marketplaceFeeCents ?? null,
          discountCents: order.discountCents ?? null,
          freightCents: order.freightCents ?? null,
          status: order.providerStatus,
          providerCreatedAt,
          providerUpdatedAt,
          metadata: order.metadata,
        })
        .returning({ id: orders.id });
      orderId = inserted.id;
      created = true;
    }

    for (const line of order.lines) {
      await tx
        .insert(orderItems)
        .values({
          ownerId: input.ownerId,
          orderId,
          externalLineId: line.externalLineId,
          externalItemId: line.externalItemId,
          externalVariationId: line.externalVariationId ?? null,
          title: line.title ?? null,
          quantity: line.quantity,
          unitPriceCents: line.unitPriceCents,
        })
        .onConflictDoUpdate({
          target: [orderItems.orderId, orderItems.externalLineId],
          set: {
            externalItemId: line.externalItemId,
            externalVariationId: line.externalVariationId ?? null,
            title: line.title ?? null,
            quantity: line.quantity,
            unitPriceCents: line.unitPriceCents,
          },
        });
    }

    return { orderId, created, externalOrderId: order.externalOrderId };
  });
}
