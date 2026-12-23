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

export interface PricedItem {
  fabricId?: string | null;
  componentId?: string | null;
  quantity?: string | number | null;
  price?: string | number | null;
  /** Заказ, под который куплен материал (строка «Под заказ» в поступлении). */
  orderId?: string | null;
}

const num = (v: string | number | null | undefined) => parseFloat(v?.toString() || "0") || 0;
const materialId = (i: PricedItem) => i.fabricId || i.componentId || null;

/**
 * Строки, по которым считается общая цена материала. Купленное под заказ в неё не
 * входит — иначе разовая дорогая закупка меняла бы цену остальным заказам.
 * Если материал покупали только под заказы, другой цены нет — берём эти строки.
 */
export function generalPriceItems<T extends PricedItem>(items: T[]): T[] {
  const hasGeneral = new Set<string>();
  for (const i of items) {
    const id = materialId(i);
    if (id && !i.orderId && num(i.price) > 0) hasGeneral.add(id);
  }
  return items.filter((i) => !i.orderId || !hasGeneral.has(materialId(i) ?? ""));
}

export interface PricePart {
  quantity: number;
  price: number;
  /** Взято из купленного под этот заказ. */
  own: boolean;
}

/**
 * Цены списания для одного заказа. Сначала расходуется купленное под него — по своей
 * цене, остальное — по последней закупке, иначе по средней, иначе по ручной цене.
 * items — от старых приходов к новым (см. oldestFirstForPrice).
 */
export function orderWriteoffPricing(items: PricedItem[], orderId: string) {
  const general = new Map<string, { last: number; value: number; qty: number }>();
  for (const i of generalPriceItems(items)) {
    const id = materialId(i);
    if (!id) continue;
    const g = general.get(id) ?? { last: 0, value: 0, qty: 0 };
    const price = num(i.price);
    if (price > 0) g.last = price;
    g.value += num(i.quantity) * price;
    g.qty += num(i.quantity);
    general.set(id, g);
  }
  const lots = new Map<string, { left: number; price: number }[]>();
  for (const i of items) {
    const id = materialId(i);
    if (!id || i.orderId !== orderId || !(num(i.price) > 0) || !(num(i.quantity) > 0)) continue;
    lots.set(id, [...(lots.get(id) ?? []), { left: num(i.quantity), price: num(i.price) }]);
  }

  return (id: string, quantity: number, manual = 0): PricePart[] => {
    const parts: PricePart[] = [];
    let rest = quantity;
    for (const lot of lots.get(id) ?? []) {
      if (rest <= 0) break;
      if (lot.left <= 0) continue;
      // Приход хранится до сотых: хвост меньше 0,01 — округление, а не нехватка.
      const take = rest - lot.left < 0.01 ? rest : lot.left;
      lot.left -= take;
      rest -= take;
      parts.push({ quantity: take, price: lot.price, own: true });
    }
    if (rest > 0 || parts.length === 0) {
      const g = general.get(id);
      const price = g?.last || (g && g.qty > 0 ? g.value / g.qty : 0) || manual || 0;
      parts.push({ quantity: rest, price, own: false });
    }
    return parts;
  };
}
