-- Ссылки для подключения Claude к данным CRM (только чтение), как коннектор УЭС.
-- Хранится только хэш ссылки; собственник может выдать новую или отключить.
CREATE TABLE IF NOT EXISTS "mcp_tokens" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "owner_user_id" varchar NOT NULL REFERENCES "users"("id"),
  "name" text NOT NULL,
  "token_hash" text NOT NULL,
  "token_hint" text,
  "created_at" timestamp DEFAULT now(),
  "last_used_at" timestamp,
  "revoked_at" timestamp
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "mcp_tokens_token_hash_idx" ON "mcp_tokens" ("token_hash");
