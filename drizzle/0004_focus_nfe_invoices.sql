CREATE TYPE "public"."invoice_delivery_status" AS ENUM(
  'none',
  'pending',
  'scheduled',
  'delivered',
  'failed',
  'blocked_homolog'
);--> statement-breakpoint
CREATE TABLE "focus_issuers" (
  "owner_id" uuid PRIMARY KEY NOT NULL,
  "focus_company_id" text NOT NULL,
  "cnpj" text NOT NULL,
  "environment" text NOT NULL,
  "emission_token_enc" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "focus_issuers"
  ADD CONSTRAINT "focus_issuers_owner_fk"
  FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id")
  ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices"
  ADD COLUMN "delivery_status" "invoice_delivery_status" DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices"
  ADD COLUMN "delivery_due_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "invoices"
  ADD COLUMN "delivery_attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices"
  ADD COLUMN "delivery_error" text;--> statement-breakpoint
ALTER TABLE "invoices"
  ADD COLUMN "cancellation_allowed" boolean;--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_owner_provider_ref_key"
  ON "invoices" ("owner_id", "provider_ref")
  WHERE "provider_ref" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "invoices_delivery_due_idx"
  ON "invoices" ("delivery_status", "delivery_due_at");
