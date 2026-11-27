import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type PgTableExtraConfigValue,
} from "drizzle-orm/pg-core";

export const marketplaceChannel = pgEnum("marketplace_channel", [
  "mercado_livre",
  "shopee",
  "tiktok_shop",
]);
export const storeStatus = pgEnum("store_status", ["pending", "connected", "disconnected", "error"]);
export const listingSyncStatus = pgEnum("listing_sync_status", ["pending", "synced", "error"]);
export const taxRegime = pgEnum("tax_regime", ["MEI", "SIMPLES_NACIONAL"]);
export const invoiceStatus = pgEnum("invoice_status", ["pending", "authorized", "rejected", "cancelled"]);
export const invoiceDeliveryStatus = pgEnum("invoice_delivery_status", [
  "none",
  "pending",
  "scheduled",
  "delivered",
  "failed",
  "blocked_homolog",
]);
export const userTheme = pgEnum("user_theme", ["system", "light", "dark"]);

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("users_email_lower_key").on(sql`lower(${table.email})`)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: uuid("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("sessions_owner_idx").on(table.ownerId)],
);


export const oauthStates = pgTable(
  "oauth_states",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    state: text("state").notNull(),
    ownerId: uuid("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id").notNull().references(() => sessions.id, { onDelete: "cascade" }),
    channel: marketplaceChannel("channel").notNull(),
    storeId: uuid("store_id"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("oauth_states_state_key").on(table.state),
    index("oauth_states_owner_idx").on(table.ownerId),
    index("oauth_states_expires_idx").on(table.expiresAt),
  ],
);

export const userPreferences = pgTable(
  "user_preferences",
  {
    ownerId: uuid("owner_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
    theme: userTheme("theme").notNull().default("system"),
    minimumMarginBps: integer("minimum_margin_bps").notNull().default(0),
    defaultTaxRateBps: integer("default_tax_rate_bps").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check("user_preferences_minimum_margin_range", sql`${table.minimumMarginBps} BETWEEN 0 AND 10000`),
    check("user_preferences_default_tax_rate_range", sql`${table.defaultTaxRateBps} BETWEEN 0 AND 10000`),
  ],
);

export const stores = pgTable(
  "stores",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: uuid("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    channel: marketplaceChannel("channel").notNull(),
    shopName: text("shop_name").notNull(),
    externalShopId: text("external_shop_id"),
    status: storeStatus("status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("stores_id_owner_key").on(table.id, table.ownerId),
    unique("stores_owner_channel_shop_key").on(table.ownerId, table.channel, table.externalShopId),
  ],
);

export const marketplaceCredentials = pgTable(
  "marketplace_credentials",
  {
    storeId: uuid("store_id").primaryKey(),
    ownerId: uuid("owner_id").notNull(),
    accessTokenEnc: text("access_token_enc").notNull(),
    refreshTokenEnc: text("refresh_token_enc"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    scopes: text("scopes").array().notNull().default([]),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      name: "credentials_store_owner_fk",
      columns: [table.storeId, table.ownerId],
      foreignColumns: [stores.id, stores.ownerId],
    }).onDelete("cascade"),
    index("credentials_owner_idx").on(table.ownerId),
  ],
);

export type ProductDimensions = { lengthCm: number; widthCm: number; heightCm: number };

export const products = pgTable(
  "products",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: uuid("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    sku: text("sku").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    costPriceCents: integer("cost_price_cents").notNull(),
    basePriceCents: integer("base_price_cents").notNull(),
    stock: integer("stock").notNull().default(0),
    ncm: text("ncm"),
    origin: text("origin"),
    weightG: integer("weight_g"),
    dimensions: jsonb("dimensions").$type<ProductDimensions>(),
    images: text("images").array().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("products_id_owner_key").on(table.id, table.ownerId),
    unique("products_owner_sku_key").on(table.ownerId, table.sku),
    check("products_stock_nonnegative", sql`${table.stock} >= 0`),
    check("products_prices_nonnegative", sql`${table.costPriceCents} >= 0 AND ${table.basePriceCents} >= 0`),
    check("products_weight_nonnegative", sql`${table.weightG} >= 0`),
  ],
);

export const productListings = pgTable(
  "product_listings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: uuid("owner_id").notNull(),
    productId: uuid("product_id").notNull(),
    storeId: uuid("store_id").notNull(),
    externalItemId: text("external_item_id"),
    listingType: text("listing_type").notNull(),
    categoryId: text("category_id"),
    attributes: jsonb("attributes").$type<Record<string, unknown>>().notNull().default({}),
    publicationMetadata: jsonb("publication_metadata").$type<Record<string, unknown>>().notNull().default({}),
    salePriceCents: integer("sale_price_cents").notNull(),
    estimatedFeeCents: integer("estimated_fee_cents"),
    netProfitCents: integer("net_profit_cents"),
    syncStatus: listingSyncStatus("sync_status").notNull().default("pending"),
    /** Desired absolute quantity to push to the marketplace; null when never queued. */
    stockSyncDesiredQuantity: integer("stock_sync_desired_quantity"),
    /** Monotonic generation — only the latest version may mark synced after a network call. */
    stockSyncVersion: integer("stock_sync_version").notNull().default(0),
    stockSyncStatus: listingSyncStatus("stock_sync_status").notNull().default("synced"),
    stockSyncError: text("stock_sync_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      name: "listings_product_owner_fk",
      columns: [table.productId, table.ownerId],
      foreignColumns: [products.id, products.ownerId],
    }).onDelete("cascade"),
    foreignKey({
      name: "listings_store_owner_fk",
      columns: [table.storeId, table.ownerId],
      foreignColumns: [stores.id, stores.ownerId],
    }).onDelete("cascade"),
    unique("listings_product_store_key").on(table.productId, table.storeId),
    unique("listings_store_external_item_key").on(table.storeId, table.externalItemId),
    index("listings_owner_idx").on(table.ownerId),
    index("listings_stock_sync_pending_idx").on(table.ownerId, table.stockSyncStatus),
    check("listings_amounts_nonnegative", sql`${table.salePriceCents} >= 0 AND ${table.estimatedFeeCents} >= 0`),
    check(
      "listings_stock_sync_desired_nonnegative",
      sql`${table.stockSyncDesiredQuantity} IS NULL OR ${table.stockSyncDesiredQuantity} >= 0`,
    ),
  ],
);

export const feeRules = pgTable(
  "fee_rules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: uuid("owner_id").references(() => users.id, { onDelete: "cascade" }),
    channel: marketplaceChannel("channel").notNull(),
    listingType: text("listing_type").notNull(),
    categoryId: text("category_id"),
    commissionBps: integer("commission_bps").notNull(),
    fixedFeeCents: integer("fixed_fee_cents").notNull(),
    shippingEstimateCents: integer("shipping_estimate_cents").notNull(),
    exampleLabel: text("example_label"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("fee_rules_owner_channel_type_category_key")
      .on(table.ownerId, table.channel, table.listingType, table.categoryId)
      .nullsNotDistinct(),
    check("fee_rules_commission_range", sql`${table.commissionBps} BETWEEN 0 AND 10000`),
    check("fee_rules_amounts_nonnegative", sql`${table.fixedFeeCents} >= 0 AND ${table.shippingEstimateCents} >= 0`),
    check("fee_rules_example_label_scope", sql`(${table.ownerId} IS NULL) = (${table.exampleLabel} IS NOT NULL)`),
  ],
);

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: uuid("owner_id").notNull(),
    storeId: uuid("store_id").notNull(),
    externalOrderId: text("external_order_id").notNull(),
    buyerData: jsonb("buyer_data").$type<Record<string, unknown>>().notNull(),
    totalAmountCents: integer("total_amount_cents").notNull(),
    marketplaceFeeCents: integer("marketplace_fee_cents"),
    discountCents: integer("discount_cents"),
    freightCents: integer("freight_cents"),
    status: text("status").notNull(),
    invoiceId: uuid("invoice_id"),
    stockAppliedAt: timestamp("stock_applied_at", { withTimezone: true }),
    providerCreatedAt: timestamp("provider_created_at", { withTimezone: true }),
    providerUpdatedAt: timestamp("provider_updated_at", { withTimezone: true }),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  // An explicit return type breaks the type-inference cycle with invoices.
  (table): PgTableExtraConfigValue[] => [
    foreignKey({
      name: "orders_store_owner_fk",
      columns: [table.storeId, table.ownerId],
      foreignColumns: [stores.id, stores.ownerId],
    }).onDelete("cascade"),
    foreignKey({
      name: "orders_active_invoice_fk",
      columns: [table.invoiceId, table.id, table.ownerId],
      foreignColumns: [invoices.id, invoices.orderId, invoices.ownerId],
    }),
    unique("orders_id_owner_key").on(table.id, table.ownerId),
    unique("orders_store_external_order_key").on(table.storeId, table.externalOrderId),
    index("orders_owner_idx").on(table.ownerId),
    check("orders_amounts_nonnegative", sql`${table.totalAmountCents} >= 0 AND ${table.marketplaceFeeCents} >= 0`),
  ],
);

export const orderItems = pgTable(
  "order_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: uuid("owner_id").notNull(),
    orderId: uuid("order_id").notNull(),
    productId: uuid("product_id"),
    externalLineId: text("external_line_id").notNull(),
    externalItemId: text("external_item_id").notNull(),
    externalVariationId: text("external_variation_id"),
    title: text("title"),
    quantity: integer("quantity").notNull(),
    unitPriceCents: integer("unit_price_cents").notNull(),
    unitCostCents: integer("unit_cost_cents"),
  },
  (table) => [
    foreignKey({
      name: "order_items_order_owner_fk",
      columns: [table.orderId, table.ownerId],
      foreignColumns: [orders.id, orders.ownerId],
    }).onDelete("cascade"),
    foreignKey({
      name: "order_items_product_owner_fk",
      columns: [table.productId, table.ownerId],
      foreignColumns: [products.id, products.ownerId],
    }),
    unique("order_items_order_external_line_key").on(table.orderId, table.externalLineId),
    index("order_items_owner_idx").on(table.ownerId),
    index("order_items_product_idx").on(table.productId),
    check("order_items_quantity_positive", sql`${table.quantity} > 0`),
    check("order_items_prices_nonnegative", sql`${table.unitPriceCents} >= 0 AND ${table.unitCostCents} >= 0`),
  ],
);

export type FiscalAddress = {
  street: string;
  number: string;
  neighborhood: string;
  city: string;
  state: string;
  postalCode: string;
  municipalityCode: string;
  complement?: string;
};

export const fiscalProfiles = pgTable("fiscal_profiles", {
  ownerId: uuid("owner_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  cnpj: text("cnpj").notNull(),
  razaoSocial: text("razao_social").notNull(),
  ie: text("ie"),
  taxRegime: taxRegime("tax_regime").notNull(),
  crt: integer("crt").notNull(),
  defaultCfop: text("default_cfop").notNull(),
  defaultCsosn: text("default_csosn").notNull(),
  address: jsonb("address").$type<FiscalAddress>().notNull(),
  certificateA1Enc: text("certificate_a1_enc"),
  certificatePasswordEnc: text("certificate_password_enc"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const focusIssuers = pgTable("focus_issuers", {
  ownerId: uuid("owner_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  focusCompanyId: text("focus_company_id").notNull(),
  cnpj: text("cnpj").notNull(),
  environment: text("environment").notNull(),
  emissionTokenEnc: text("emission_token_enc").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const invoices = pgTable(
  "invoices",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: uuid("owner_id").notNull(),
    orderId: uuid("order_id").notNull(),
    providerRef: text("provider_ref"),
    accessKey: text("access_key"),
    number: text("number"),
    series: text("series"),
    status: invoiceStatus("status").notNull().default("pending"),
    xmlUrl: text("xml_url"),
    danfeUrl: text("danfe_url"),
    errorMessage: text("error_message"),
    deliveryStatus: invoiceDeliveryStatus("delivery_status").notNull().default("none"),
    deliveryDueAt: timestamp("delivery_due_at", { withTimezone: true }),
    deliveryAttempts: integer("delivery_attempts").notNull().default(0),
    deliveryError: text("delivery_error"),
    cancellationAllowed: boolean("cancellation_allowed"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      name: "invoices_order_owner_fk",
      columns: [table.orderId, table.ownerId],
      foreignColumns: [orders.id, orders.ownerId],
    }).onDelete("cascade"),
    unique("invoices_id_order_owner_key").on(table.id, table.orderId, table.ownerId),
    index("invoices_owner_order_idx").on(table.ownerId, table.orderId),
    uniqueIndex("invoices_owner_provider_ref_key")
      .on(table.ownerId, table.providerRef)
      .where(sql`${table.providerRef} is not null`),
    index("invoices_delivery_due_idx").on(table.deliveryStatus, table.deliveryDueAt),
  ],
);

export const syncLogs = pgTable(
  "sync_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: uuid("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    storeId: uuid("store_id"),
    channel: marketplaceChannel("channel"),
    action: text("action").notNull(),
    status: text("status").notNull(),
    payloadSummary: jsonb("payload_summary").$type<Record<string, unknown>>(),
    errorDetail: text("error_detail"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      name: "sync_logs_store_owner_fk",
      columns: [table.storeId, table.ownerId],
      foreignColumns: [stores.id, stores.ownerId],
    }).onDelete("cascade"),
    index("sync_logs_owner_created_idx").on(table.ownerId, table.createdAt),
    index("sync_logs_store_idx").on(table.storeId),
  ],
);
