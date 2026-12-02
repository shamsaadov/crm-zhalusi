-- Migration: время создания денежного документа (колонка «Дата» в журналах ПКО/РКО как в УЭС).
-- Date: 2026-12-02
-- Idempotent: безопасно выполнять повторно.

ALTER TABLE "finance_operations" ADD COLUMN IF NOT EXISTS "created_at" timestamp;
--> statement-breakpoint
-- Старые документы: время берём из журнала изменений, где оно есть; остальным — пусто (только дата).
UPDATE "finance_operations" f SET "created_at" = a.created_at
FROM (
  SELECT entity_id, min(created_at) AS created_at
  FROM "audit_logs"
  WHERE entity_type = 'finance' AND action = 'create'
  GROUP BY entity_id
) a
WHERE a.entity_id = f.id AND f.created_at IS NULL;
--> statement-breakpoint
ALTER TABLE "finance_operations" ALTER COLUMN "created_at" SET DEFAULT now();
