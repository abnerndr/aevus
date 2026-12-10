import { z } from "zod";

import { marketplaceChannelSchema } from "@/schemas/fee-rules";

export const storeStatusSchema = z.enum({
  pending: "pending",
  connected: "connected",
  disconnected: "disconnected",
  error: "error",
});

export const storePublicSchema = z.object({
  id: z.uuid(),
  channel: marketplaceChannelSchema,
  shopName: z.string(),
  externalShopId: z.string().nullable(),
  status: storeStatusSchema,
  updatedAt: z.string(),
});

export const channelIntegrationSchema = z.object({
  channel: marketplaceChannelSchema,
  title: z.string(),
  adapterAvailable: z.boolean(),
  status: z.enum({
    connected: "connected",
    disconnected: "disconnected",
    pending: "pending",
    error: "error",
  }),
  statusLabel: z.string(),
  store: storePublicSchema.nullable(),
  guide: z.object({
    summary: z.string(),
    prerequisites: z.array(z.string()),
    permissions: z.array(z.string()),
    steps: z.array(z.object({ title: z.string(), detail: z.string() })),
    officialLinks: z.array(
      z.object({
        label: z.string(),
        url: z.string().url(),
      }),
    ),
    docsPath: z.string(),
  }),
});

export const channelActionSchema = z.object({
  channel: marketplaceChannelSchema,
});

export const syncLogPublicSchema = z.object({
  id: z.uuid(),
  storeId: z.uuid().nullable(),
  channel: marketplaceChannelSchema.nullable(),
  action: z.string(),
  status: z.string(),
  payloadSummary: z.record(z.string(), z.unknown()).nullable(),
  errorDetail: z.string().nullable(),
  createdAt: z.string(),
});

export type StorePublic = z.infer<typeof storePublicSchema>;
export type ChannelIntegration = z.infer<typeof channelIntegrationSchema>;
export type SyncLogPublic = z.infer<typeof syncLogPublicSchema>;
