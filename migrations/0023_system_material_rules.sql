-- Правила расхода для систем: припуски на раскрой ткани и работа цеха за изделие.
-- Пустое значение = значение по умолчанию в коде (6 см, 20 см, 150 ₽).
-- Только добавление колонок: существующие строки и суммы не меняются.
ALTER TABLE "systems" ADD COLUMN IF NOT EXISTS "fabric_width_allowance_cm" decimal(10, 2);
--> statement-breakpoint
ALTER TABLE "systems" ADD COLUMN IF NOT EXISTS "fabric_height_allowance_cm" decimal(10, 2);
--> statement-breakpoint
ALTER TABLE "systems" ADD COLUMN IF NOT EXISTS "workshop_cost" decimal(12, 2);
