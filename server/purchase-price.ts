/**
 * Порядок приходов для цены «последней закупки»: последний в списке — самый важный.
 *
 * storage.getWarehouseReceipts отдаёт приходы от новых к старым, поэтому простое
 * «взять последний в цикле» давало цену ПЕРВОЙ закупки. Здесь — от старых к новым,
 * а корректировки инвентаризации (приход без поставщика) стоят перед закупками:
 * их цена — средняя со склада, настоящую закупочную она не перебивает.
 */
export function oldestFirstForPrice<
  T extends { date: string | null; createdAt?: Date | string | null; supplierId?: string | null }
>(receipts: T[]): T[] {
  const time = (r: T) => (r.createdAt ? new Date(r.createdAt).getTime() : 0);
  return [...receipts].sort(
    (a, b) =>
      Number(!!a.supplierId) - Number(!!b.supplierId) ||
      (a.date ?? "").localeCompare(b.date ?? "") ||
      time(a) - time(b)
  );
}
