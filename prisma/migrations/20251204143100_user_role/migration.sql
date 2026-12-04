CREATE TYPE "public"."user_role" AS ENUM ('admin', 'seller');

ALTER TABLE "users" ADD COLUMN "role" "user_role" NOT NULL DEFAULT 'seller';
