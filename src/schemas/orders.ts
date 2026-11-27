import { z } from "zod";

import type { MarketplaceChannel } from "@/integrations/types";

export const orderListQuerySchema = z.object({
  channel: z.enum(["mercado_livre", "shopee", "tiktok_shop"]).optional(),
  status: z.string().trim().min(1).max(64).optional(),
});

export type OrderListQuery = z.infer<typeof orderListQuerySchema>;

export const retryStockSyncBodySchema = z.object({
  listingId: z.uuid("Informe o anúncio a reprocessar.").optional(),
});

export type OrderListItem = {
  id: string;
  externalOrderId: string;
  channel: MarketplaceChannel;
  channelLabel: string;
  shopName: string;
  storeId: string;
  status: string;
  totalAmountCents: number;
  marketplaceFeeCents: number | null;
  discountCents: number | null;
  freightCents: number | null;
  stockAppliedAt: string | null;
  providerCreatedAt: string | null;
  providerUpdatedAt: string | null;
  createdAt: string;
  confirmable: boolean;
  itemCount: number;
};

export type OrderDetailItem = {
  id: string;
  productId: string | null;
  externalLineId: string;
  externalItemId: string;
  externalVariationId: string | null;
  title: string | null;
  quantity: number;
  unitPriceCents: number;
  unitCostCents: number | null;
  productSku: string | null;
  productTitle: string | null;
};

export type OrderInvoiceSummary = {
  id: string;
  status: "pending" | "authorized" | "rejected" | "cancelled";
  statusLabel: string;
  accessKey: string | null;
  errorMessage: string | null;
  deliveryStatus: string;
  deliveryError: string | null;
  deliveryDueAt: string | null;
  hasXml: boolean;
  hasDanfe: boolean;
  cancellationAllowed: boolean | null;
};

export type OrderDetail = OrderListItem & {
  buyer: Record<string, unknown> | null;
  recipient: Record<string, unknown> | null;
  metadata: Record<string, unknown>;
  items: OrderDetailItem[];
  profit: {
    kind: "known" | "unknown";
    profitCents: number | null;
    label: string;
    reason?: "fee" | "cost" | "fee_and_cost";
  };
  stockSyncErrors: Array<{
    listingId: string;
    productId: string;
    storeId: string;
    channel: MarketplaceChannel;
    error: string | null;
    status: "pending" | "synced" | "error";
  }>;
  invoice: OrderInvoiceSummary | null;
};
