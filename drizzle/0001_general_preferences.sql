ALTER TABLE "user_preferences" ADD COLUMN "minimum_margin_bps" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "default_tax_rate_bps" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_minimum_margin_range" CHECK ("user_preferences"."minimum_margin_bps" BETWEEN 0 AND 10000);--> statement-breakpoint
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_default_tax_rate_range" CHECK ("user_preferences"."default_tax_rate_bps" BETWEEN 0 AND 10000);