CREATE TYPE "public"."invoice_status" AS ENUM('pending', 'authorized', 'rejected', 'cancelled');
CREATE TYPE "public"."listing_sync_status" AS ENUM('pending', 'synced', 'error');
CREATE TYPE "public"."marketplace_channel" AS ENUM('mercado_livre', 'shopee', 'tiktok_shop');
CREATE TYPE "public"."store_status" AS ENUM('pending', 'connected', 'disconnected', 'error');
CREATE TYPE "public"."tax_regime" AS ENUM('MEI', 'SIMPLES_NACIONAL');
CREATE TYPE "public"."user_theme" AS ENUM('system', 'light', 'dark');
CREATE TABLE "fee_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid,
	"channel" "marketplace_channel" NOT NULL,
	"listing_type" text NOT NULL,
	"category_id" text,
	"commission_bps" integer NOT NULL,
	"fixed_fee_cents" integer NOT NULL,
	"shipping_estimate_cents" integer NOT NULL,
	"example_label" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fee_rules_owner_channel_type_category_key" UNIQUE NULLS NOT DISTINCT("owner_id","channel","listing_type","category_id"),
	CONSTRAINT "fee_rules_commission_range" CHECK ("fee_rules"."commission_bps" BETWEEN 0 AND 10000),
	CONSTRAINT "fee_rules_amounts_nonnegative" CHECK ("fee_rules"."fixed_fee_cents" >= 0 AND "fee_rules"."shipping_estimate_cents" >= 0),
	CONSTRAINT "fee_rules_example_label_scope" CHECK (("fee_rules"."owner_id" IS NULL) = ("fee_rules"."example_label" IS NOT NULL))
);

CREATE TABLE "fiscal_profiles" (
	"owner_id" uuid PRIMARY KEY NOT NULL,
	"cnpj" text NOT NULL,
	"razao_social" text NOT NULL,
	"ie" text,
	"tax_regime" "tax_regime" NOT NULL,
	"crt" integer NOT NULL,
	"default_cfop" text NOT NULL,
	"default_csosn" text NOT NULL,
	"address" jsonb NOT NULL,
	"certificate_a1_enc" text,
	"certificate_password_enc" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"provider_ref" text,
	"access_key" text,
	"number" text,
	"series" text,
	"status" "invoice_status" DEFAULT 'pending' NOT NULL,
	"xml_url" text,
	"danfe_url" text,
	"error_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoices_id_order_owner_key" UNIQUE("id","order_id","owner_id")
);

CREATE TABLE "marketplace_credentials" (
	"store_id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"access_token_enc" text NOT NULL,
	"refresh_token_enc" text,
	"expires_at" timestamp with time zone,
	"scopes" text[] DEFAULT '{}' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "order_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"product_id" uuid,
	"external_line_id" text NOT NULL,
	"external_item_id" text NOT NULL,
	"external_variation_id" text,
	"title" text,
	"quantity" integer NOT NULL,
	"unit_price_cents" integer NOT NULL,
	"unit_cost_cents" integer,
	CONSTRAINT "order_items_order_external_line_key" UNIQUE("order_id","external_line_id"),
	CONSTRAINT "order_items_quantity_positive" CHECK ("order_items"."quantity" > 0),
	CONSTRAINT "order_items_prices_nonnegative" CHECK ("order_items"."unit_price_cents" >= 0 AND "order_items"."unit_cost_cents" >= 0)
);

CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"external_order_id" text NOT NULL,
	"buyer_data" jsonb NOT NULL,
	"total_amount_cents" integer NOT NULL,
	"marketplace_fee_cents" integer,
	"status" text NOT NULL,
	"invoice_id" uuid,
	"stock_applied_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "orders_id_owner_key" UNIQUE("id","owner_id"),
	CONSTRAINT "orders_store_external_order_key" UNIQUE("store_id","external_order_id"),
	CONSTRAINT "orders_amounts_nonnegative" CHECK ("orders"."total_amount_cents" >= 0 AND "orders"."marketplace_fee_cents" >= 0)
);

CREATE TABLE "product_listings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"external_item_id" text,
	"listing_type" text NOT NULL,
	"category_id" text,
	"attributes" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"publication_metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"sale_price_cents" integer NOT NULL,
	"estimated_fee_cents" integer,
	"net_profit_cents" integer,
	"sync_status" "listing_sync_status" DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "listings_product_store_key" UNIQUE("product_id","store_id"),
	CONSTRAINT "listings_store_external_item_key" UNIQUE("store_id","external_item_id"),
	CONSTRAINT "listings_amounts_nonnegative" CHECK ("product_listings"."sale_price_cents" >= 0 AND "product_listings"."estimated_fee_cents" >= 0)
);

CREATE TABLE "products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"sku" text NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"cost_price_cents" integer NOT NULL,
	"base_price_cents" integer NOT NULL,
	"stock" integer DEFAULT 0 NOT NULL,
	"ncm" text,
	"origin" text,
	"weight_g" integer,
	"dimensions" jsonb,
	"images" text[] DEFAULT '{}' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "products_id_owner_key" UNIQUE("id","owner_id"),
	CONSTRAINT "products_owner_sku_key" UNIQUE("owner_id","sku"),
	CONSTRAINT "products_stock_nonnegative" CHECK ("products"."stock" >= 0),
	CONSTRAINT "products_prices_nonnegative" CHECK ("products"."cost_price_cents" >= 0 AND "products"."base_price_cents" >= 0),
	CONSTRAINT "products_weight_nonnegative" CHECK ("products"."weight_g" >= 0)
);

CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sessions_token_hash_unique" UNIQUE("token_hash")
);

CREATE TABLE "stores" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"channel" "marketplace_channel" NOT NULL,
	"shop_name" text NOT NULL,
	"external_shop_id" text,
	"status" "store_status" DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stores_id_owner_key" UNIQUE("id","owner_id"),
	CONSTRAINT "stores_owner_channel_shop_key" UNIQUE("owner_id","channel","external_shop_id")
);

CREATE TABLE "sync_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"store_id" uuid,
	"channel" "marketplace_channel",
	"action" text NOT NULL,
	"status" text NOT NULL,
	"payload_summary" jsonb,
	"error_detail" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "user_preferences" (
	"owner_id" uuid PRIMARY KEY NOT NULL,
	"theme" "user_theme" DEFAULT 'system' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "fee_rules" ADD CONSTRAINT "fee_rules_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "fiscal_profiles" ADD CONSTRAINT "fiscal_profiles_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_order_owner_fk" FOREIGN KEY ("order_id","owner_id") REFERENCES "public"."orders"("id","owner_id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "marketplace_credentials" ADD CONSTRAINT "credentials_store_owner_fk" FOREIGN KEY ("store_id","owner_id") REFERENCES "public"."stores"("id","owner_id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_owner_fk" FOREIGN KEY ("order_id","owner_id") REFERENCES "public"."orders"("id","owner_id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_product_owner_fk" FOREIGN KEY ("product_id","owner_id") REFERENCES "public"."products"("id","owner_id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "orders" ADD CONSTRAINT "orders_store_owner_fk" FOREIGN KEY ("store_id","owner_id") REFERENCES "public"."stores"("id","owner_id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "orders" ADD CONSTRAINT "orders_active_invoice_fk" FOREIGN KEY ("invoice_id","id","owner_id") REFERENCES "public"."invoices"("id","order_id","owner_id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "product_listings" ADD CONSTRAINT "listings_product_owner_fk" FOREIGN KEY ("product_id","owner_id") REFERENCES "public"."products"("id","owner_id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "product_listings" ADD CONSTRAINT "listings_store_owner_fk" FOREIGN KEY ("store_id","owner_id") REFERENCES "public"."stores"("id","owner_id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "products" ADD CONSTRAINT "products_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "stores" ADD CONSTRAINT "stores_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "sync_logs" ADD CONSTRAINT "sync_logs_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "sync_logs" ADD CONSTRAINT "sync_logs_store_owner_fk" FOREIGN KEY ("store_id","owner_id") REFERENCES "public"."stores"("id","owner_id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
CREATE INDEX "invoices_owner_order_idx" ON "invoices" USING btree ("owner_id","order_id");
CREATE INDEX "credentials_owner_idx" ON "marketplace_credentials" USING btree ("owner_id");
CREATE INDEX "order_items_owner_idx" ON "order_items" USING btree ("owner_id");
CREATE INDEX "order_items_product_idx" ON "order_items" USING btree ("product_id");
CREATE INDEX "orders_owner_idx" ON "orders" USING btree ("owner_id");
CREATE INDEX "listings_owner_idx" ON "product_listings" USING btree ("owner_id");
CREATE INDEX "sessions_owner_idx" ON "sessions" USING btree ("owner_id");
CREATE INDEX "sync_logs_owner_created_idx" ON "sync_logs" USING btree ("owner_id","created_at");
CREATE INDEX "sync_logs_store_idx" ON "sync_logs" USING btree ("store_id");
CREATE UNIQUE INDEX "users_email_lower_key" ON "users" USING btree (lower("email"));

ALTER TABLE "user_preferences" ADD COLUMN "minimum_margin_bps" integer DEFAULT 0 NOT NULL;
ALTER TABLE "user_preferences" ADD COLUMN "default_tax_rate_bps" integer DEFAULT 0 NOT NULL;
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_minimum_margin_range" CHECK ("user_preferences"."minimum_margin_bps" BETWEEN 0 AND 10000);
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_default_tax_rate_range" CHECK ("user_preferences"."default_tax_rate_bps" BETWEEN 0 AND 10000);

CREATE TABLE "oauth_states" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"state" text NOT NULL,
	"owner_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"channel" "marketplace_channel" NOT NULL,
	"store_id" uuid,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "oauth_states" ADD CONSTRAINT "oauth_states_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "oauth_states" ADD CONSTRAINT "oauth_states_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;
CREATE UNIQUE INDEX "oauth_states_state_key" ON "oauth_states" USING btree ("state");
CREATE INDEX "oauth_states_owner_idx" ON "oauth_states" USING btree ("owner_id");
CREATE INDEX "oauth_states_expires_idx" ON "oauth_states" USING btree ("expires_at");
ALTER TABLE "orders" ADD COLUMN "discount_cents" integer;
ALTER TABLE "orders" ADD COLUMN "freight_cents" integer;
ALTER TABLE "orders" ADD COLUMN "provider_created_at" timestamp with time zone;
ALTER TABLE "orders" ADD COLUMN "provider_updated_at" timestamp with time zone;
ALTER TABLE "orders" ADD COLUMN "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL;

ALTER TABLE "product_listings" ADD COLUMN "stock_sync_desired_quantity" integer;
ALTER TABLE "product_listings" ADD COLUMN "stock_sync_version" integer DEFAULT 0 NOT NULL;
ALTER TABLE "product_listings" ADD COLUMN "stock_sync_status" "listing_sync_status" DEFAULT 'synced' NOT NULL;
ALTER TABLE "product_listings" ADD COLUMN "stock_sync_error" text;
CREATE INDEX "listings_stock_sync_pending_idx" ON "product_listings" USING btree ("owner_id","stock_sync_status");
ALTER TABLE "product_listings" ADD CONSTRAINT "listings_stock_sync_desired_nonnegative" CHECK ("product_listings"."stock_sync_desired_quantity" IS NULL OR "product_listings"."stock_sync_desired_quantity" >= 0);

CREATE TYPE "public"."invoice_delivery_status" AS ENUM(
  'none',
  'pending',
  'scheduled',
  'delivered',
  'failed',
  'blocked_homolog'
);
CREATE TABLE "focus_issuers" (
  "owner_id" uuid PRIMARY KEY NOT NULL,
  "focus_company_id" text NOT NULL,
  "cnpj" text NOT NULL,
  "environment" text NOT NULL,
  "emission_token_enc" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE "focus_issuers"
  ADD CONSTRAINT "focus_issuers_owner_fk"
  FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id")
  ON DELETE cascade ON UPDATE no action;
ALTER TABLE "invoices"
  ADD COLUMN "delivery_status" "invoice_delivery_status" DEFAULT 'none' NOT NULL;
ALTER TABLE "invoices"
  ADD COLUMN "delivery_due_at" timestamp with time zone;
ALTER TABLE "invoices"
  ADD COLUMN "delivery_attempts" integer DEFAULT 0 NOT NULL;
ALTER TABLE "invoices"
  ADD COLUMN "delivery_error" text;
ALTER TABLE "invoices"
  ADD COLUMN "cancellation_allowed" boolean;
CREATE UNIQUE INDEX "invoices_owner_provider_ref_key"
  ON "invoices" ("owner_id", "provider_ref")
  WHERE "provider_ref" IS NOT NULL;
CREATE INDEX "invoices_delivery_due_idx"
  ON "invoices" ("delivery_status", "delivery_due_at");
