-- Migration: сотрудники, должности с правами и табло цеха (как роли и табло в УЭС).
-- Date: 2026-12-08
-- Idempotent: только новые таблицы и пустые колонки. Заказы, долги и документы не меняются.
-- Существующие пользователи остаются владельцами со всеми правами (owner_id = NULL).

CREATE TABLE IF NOT EXISTS "positions" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "owner_user_id" varchar NOT NULL REFERENCES "users"("id"),
  "name" text NOT NULL,
  "rights" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamp DEFAULT now(),
  "updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "owner_id" varchar REFERENCES "users"("id");
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "position_id" varchar REFERENCES "positions"("id");
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "is_active" boolean NOT NULL DEFAULT true;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "last_login_at" timestamp;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "shop_devices" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "owner_user_id" varchar NOT NULL REFERENCES "users"("id"),
  "name" text NOT NULL,
  "code_hash" text NOT NULL,
  "code_hint" text,
  "created_at" timestamp DEFAULT now(),
  "last_seen_at" timestamp,
  "revoked_at" timestamp
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "shop_devices_code_hash_idx" ON "shop_devices" ("code_hash");
--> statement-breakpoint
ALTER TABLE "audit_logs" ADD COLUMN IF NOT EXISTS "actor_id" varchar;
--> statement-breakpoint
ALTER TABLE "audit_logs" ADD COLUMN IF NOT EXISTS "actor_name" text;
--> statement-breakpoint
ALTER TABLE "order_sashes" ADD COLUMN IF NOT EXISTS "production_ready_by" text;
