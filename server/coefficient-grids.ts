// Таблица коэффициентов в базе (Справочники → Коэффициенты).
// Раньше таблица была только в коде (server/data/coefficients.json). Теперь:
//   • при первом запуске, если в базе пусто, таблица из кода переносится в базу как есть;
//   • расчёт (server/coefficients.ts) берёт действующую версию из базы — по каждой системе
//     и категории последнюю с «действует с» ≤ сегодня (по Москве);
//   • правка в справочнике сразу обновляет расчёт; уже сохранённые заказы не пересчитываются.

import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "./db";
import { coefficientGrids, type CoefficientGrid } from "@shared/schema";
import { BUNDLED_COEFFICIENTS, setCoefficientData, type CoefficientData } from "./coefficients";

/** Дата версии, перенесённой из кода: «действует с начала». */
export const INITIAL_VALID_FROM = "2000-01-01";

const moscowToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Moscow" }).format(new Date());

/** Порядок категорий как в исходной таблице: E, затем 1, 2, 3… */
export function compareCategories(a: string, b: string) {
  const rank = (c: string) => (c.toUpperCase() === "E" ? -1 : Number.isFinite(Number(c)) ? Number(c) : 1000);
  return rank(a) - rank(b) || a.localeCompare(b, "ru");
}

/** Действующие версии: по каждой паре система/категория — последняя с validFrom ≤ день. */
export function activeGrids(rows: CoefficientGrid[], day = moscowToday()) {
  const best = new Map<string, CoefficientGrid>();
  for (const row of rows) {
    if (row.validFrom > day) continue;
    const key = `${row.systemKey}\u0000${row.category}`;
    const current = best.get(key);
    if (!current || row.validFrom > current.validFrom) best.set(key, row);
  }
  return Array.from(best.values());
}

export function buildCoefficientData(rows: CoefficientGrid[], day = moscowToday()): CoefficientData {
  const systemOrder = Object.keys(BUNDLED_COEFFICIENTS.products);
  const active = activeGrids(rows, day).sort((a, b) => {
    const sa = systemOrder.indexOf(a.systemKey);
    const sb = systemOrder.indexOf(b.systemKey);
    return (
      (sa < 0 ? 1000 : sa) - (sb < 0 ? 1000 : sb) ||
      a.systemKey.localeCompare(b.systemKey) ||
      compareCategories(a.category, b.category)
    );
  });
  const data: CoefficientData = { products: {} };
  for (const g of active) {
    const product = (data.products[g.systemKey] ??= { categories: {} });
    product.categories[g.category] = { widths: g.widths, heights: g.heights, values: g.values };
  }
  return data;
}

let refreshing: Promise<void> | null = null;

/** Перечитать таблицу из базы и подставить в расчёт. */
export async function refreshCoefficientCache() {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    try {
      const rows = await db.select().from(coefficientGrids);
      if (rows.length === 0) return; // базы ещё нет — работает таблица из кода
      setCoefficientData(buildCoefficientData(rows));
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

/** Первый запуск: перенести таблицу из кода в базу (только если в базе пусто). */
async function seedFromBundled() {
  const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(coefficientGrids);
  if (Number(count) > 0) return 0;
  let inserted = 0;
  for (const [systemKey, product] of Object.entries(BUNDLED_COEFFICIENTS.products)) {
    for (const [category, grid] of Object.entries(product.categories)) {
      const result = await db
        .insert(coefficientGrids)
        .values({
          systemKey,
          category,
          validFrom: INITIAL_VALID_FROM,
          widths: grid.widths,
          heights: grid.heights,
          values: grid.values,
        })
        .onConflictDoNothing()
        .returning({ id: coefficientGrids.id });
      inserted += result.length;
    }
  }
  return inserted;
}

export async function initCoefficientGrids() {
  try {
    const seeded = await seedFromBundled();
    if (seeded) console.log(`[Coefficients] Таблица перенесена из кода в базу: ${seeded} сеток`);
    await refreshCoefficientCache();
  } catch (error) {
    // Расчёт продолжает работать по таблице из кода.
    console.error("[Coefficients] Не удалось загрузить таблицу из базы:", error);
  }
  // Раз в час — чтобы версия с новой датой «действует с» включилась сама.
  setInterval(() => {
    refreshCoefficientCache().catch((e) => console.error("[Coefficients] refresh error:", e));
  }, 60 * 60 * 1000).unref();
}

// ---------- проверка данных из справочника ----------

export class GridValidationError extends Error {}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

function axis(value: unknown, name: string) {
  if (!Array.isArray(value) || value.length === 0) throw new GridValidationError(`${name}: нет значений`);
  if (value.length > 100) throw new GridValidationError(`${name}: слишком много значений`);
  const nums = value.map((v) => round3(Number(v)));
  nums.forEach((n, i) => {
    if (!Number.isFinite(n) || n <= 0 || n > 20) throw new GridValidationError(`${name}: неверное значение «${value[i]}»`);
    if (i > 0 && n <= nums[i - 1]) throw new GridValidationError(`${name}: значения должны идти по возрастанию (${nums[i - 1]} → ${n})`);
  });
  return nums;
}

export function validateGrid(input: { widths: unknown; heights: unknown; values: unknown }) {
  const widths = axis(input.widths, "Ширины");
  const heights = axis(input.heights, "Высоты");
  if (!Array.isArray(input.values) || input.values.length !== heights.length) {
    throw new GridValidationError(`Строк в таблице должно быть ${heights.length} — по числу высот`);
  }
  const values = input.values.map((row, i) => {
    if (!Array.isArray(row) || row.length !== widths.length) {
      throw new GridValidationError(`Строка высоты ${heights[i]} м: должно быть ${widths.length} значений`);
    }
    return row.map((v, j) => {
      const n = typeof v === "number" ? v : Number(String(v).replace(",", "."));
      if (v === null || v === "" || !Number.isFinite(n) || n < 0 || n > 1_000_000) {
        throw new GridValidationError(`Пустая или неверная ячейка: высота ${heights[i]} м × ширина ${widths[j]} м`);
      }
      return n;
    });
  });
  return { widths, heights, values };
}

export function validateKey(systemKey: unknown, category: unknown, validFrom: unknown) {
  const sk = String(systemKey ?? "").trim();
  const cat = String(category ?? "").trim();
  const from = String(validFrom ?? "").trim();
  if (!/^[a-z0-9_]{2,40}$/.test(sk)) throw new GridValidationError("Ключ системы: латиница в нижнем регистре, цифры и «_», например uni1_zebra");
  if (!/^[0-9A-Za-zА-Яа-яЁё_-]{1,10}$/.test(cat)) throw new GridValidationError("Категория: до 10 букв или цифр без пробелов");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || Number.isNaN(Date.parse(from))) throw new GridValidationError("Неверная дата «действует с»");
  return { systemKey: sk, category: cat, validFrom: from };
}

// ---------- чтение и запись ----------

export async function listGrids() {
  const rows = await db.select().from(coefficientGrids).orderBy(asc(coefficientGrids.systemKey), asc(coefficientGrids.validFrom));
  const today = moscowToday();
  const activeIds = new Set(activeGrids(rows, today).map((r) => r.id));
  return {
    today,
    grids: rows
      .map((r) => ({
        id: r.id,
        systemKey: r.systemKey,
        category: r.category,
        validFrom: r.validFrom,
        width: { min: r.widths[0], max: r.widths[r.widths.length - 1], count: r.widths.length },
        height: { min: r.heights[0], max: r.heights[r.heights.length - 1], count: r.heights.length },
        state: activeIds.has(r.id) ? "active" : r.validFrom > today ? "planned" : "old",
        updatedAt: r.updatedAt,
      }))
      .sort((a, b) => a.systemKey.localeCompare(b.systemKey) || compareCategories(a.category, b.category) || a.validFrom.localeCompare(b.validFrom)),
  };
}

export async function getGrid(id: string) {
  const [row] = await db.select().from(coefficientGrids).where(eq(coefficientGrids.id, id));
  return row ?? null;
}

async function assertFree(key: { systemKey: string; category: string; validFrom: string }, exceptId?: string) {
  const [row] = await db
    .select({ id: coefficientGrids.id })
    .from(coefficientGrids)
    .where(
      and(
        eq(coefficientGrids.systemKey, key.systemKey),
        eq(coefficientGrids.category, key.category),
        eq(coefficientGrids.validFrom, key.validFrom),
      ),
    );
  if (row && row.id !== exceptId) {
    throw new GridValidationError(`Для ${key.systemKey}, категория ${key.category} уже есть версия с этой датой`);
  }
}

export async function createGrid(input: Record<string, unknown>) {
  const key = validateKey(input.systemKey, input.category, input.validFrom);
  const grid = validateGrid({ widths: input.widths, heights: input.heights, values: input.values });
  await assertFree(key);
  const [row] = await db.insert(coefficientGrids).values({ ...key, ...grid }).returning();
  await refreshCoefficientCache();
  return row;
}

export async function updateGrid(id: string, input: Record<string, unknown>) {
  const current = await getGrid(id);
  if (!current) return null;
  const key = validateKey(current.systemKey, current.category, input.validFrom ?? current.validFrom);
  const grid = validateGrid({
    widths: input.widths ?? current.widths,
    heights: input.heights ?? current.heights,
    values: input.values ?? current.values,
  });
  await assertFree(key, id);
  const [row] = await db
    .update(coefficientGrids)
    .set({ validFrom: key.validFrom, ...grid, updatedAt: new Date() })
    .where(eq(coefficientGrids.id, id))
    .returning();
  await refreshCoefficientCache();
  return row;
}

export async function deleteGrid(id: string) {
  const current = await getGrid(id);
  if (!current) return null;
  const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(coefficientGrids);
  if (Number(count) <= 1) throw new GridValidationError("Нельзя удалить последнюю таблицу");
  await db.delete(coefficientGrids).where(eq(coefficientGrids.id, id));
  await refreshCoefficientCache();
  return current;
}
