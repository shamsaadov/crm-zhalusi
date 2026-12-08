-- Migration: уведомления дилерам в WhatsApp через Wappi (как в УЭС).
-- Date: 2026-12-08
-- Idempotent: безопасно выполнять повторно.

CREATE TABLE IF NOT EXISTS "whatsapp_settings" (
  "user_id" varchar PRIMARY KEY REFERENCES "users"("id"),
  "profile_id" text,
  "token" text,
  "enabled" boolean NOT NULL DEFAULT false,
  "events" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "signature" text,
  "status" text,
  "phone" text,
  "last_error" text,
  "checked_at" timestamp,
  "updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "whatsapp_messages" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" varchar NOT NULL REFERENCES "users"("id"),
  "dealer_id" varchar REFERENCES "dealers"("id"),
  "phone" text NOT NULL,
  "event" text NOT NULL,
  "text" text NOT NULL,
  "status" text NOT NULL,
  "error" text,
  "created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "whatsapp_messages_user_created_idx" ON "whatsapp_messages" ("user_id", "created_at" DESC);
