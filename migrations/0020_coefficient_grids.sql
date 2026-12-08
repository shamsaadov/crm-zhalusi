-- Migration: таблица коэффициентов из кода (server/data/coefficients.json) в базу,
-- чтобы её можно было смотреть и менять в «Справочники → Коэффициенты».
-- Date: 2026-12-08
-- Idempotent: только создаёт новую таблицу. Заказы, долги и документы не трогает.
-- Начальные данные загружает сервер при запуске из coefficients.json, если таблица пустая.

CREATE TABLE IF NOT EXISTS "coefficient_grids" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "system_key" text NOT NULL,
  "category" text NOT NULL,
  "valid_from" date NOT NULL,
  "widths" jsonb NOT NULL,
  "heights" jsonb NOT NULL,
  "values" jsonb NOT NULL,
  "created_at" timestamp DEFAULT now(),
  "updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "coefficient_grids_key_idx" ON "coefficient_grids" ("system_key", "category", "valid_from");
