-- «Под заказ» в строке поступления: ткань куплена под конкретный заказ, и он
-- спишет её по её собственной цене. Пусто = обычный приход на склад.
-- Только добавление колонки: прежние поступления не меняются.
ALTER TABLE "warehouse_receipt_items" ADD COLUMN IF NOT EXISTS "order_id" varchar REFERENCES "orders"("id") ON DELETE SET NULL;
