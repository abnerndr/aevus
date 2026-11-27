ALTER TABLE "product_listings" ADD COLUMN "stock_sync_desired_quantity" integer;--> statement-breakpoint
ALTER TABLE "product_listings" ADD COLUMN "stock_sync_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "product_listings" ADD COLUMN "stock_sync_status" "listing_sync_status" DEFAULT 'synced' NOT NULL;--> statement-breakpoint
ALTER TABLE "product_listings" ADD COLUMN "stock_sync_error" text;--> statement-breakpoint
CREATE INDEX "listings_stock_sync_pending_idx" ON "product_listings" USING btree ("owner_id","stock_sync_status");--> statement-breakpoint
ALTER TABLE "product_listings" ADD CONSTRAINT "listings_stock_sync_desired_nonnegative" CHECK ("product_listings"."stock_sync_desired_quantity" IS NULL OR "product_listings"."stock_sync_desired_quantity" >= 0);