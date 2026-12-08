// Помощники справочника «Коэффициенты»: подбор ячейки (как на сервере) и чтение/запись Excel.

export interface Grid {
  id: string;
  systemKey: string;
  category: string;
  validFrom: string;
  widths: number[];
  heights: number[];
  values: number[][];
}

export interface GridMeta {
  id: string;
  systemKey: string;
  category: string;
  validFrom: string;
  width: { min: number; max: number; count: number };
  height: { min: number; max: number; count: number };
  state: "active" | "planned" | "old";
  updatedAt: string | null;
}

export const INITIAL_VALID_FROM = "2000-01-01";

/** Названия систем из исходной таблицы (листы Excel). */
export const SYSTEM_TITLES: Record<string, string> = {
  uni1_zebra: "UNI-1 зебра",
  uni1_roll: "UNI-1 рулонная",
  mini_zebra: "Мини зебра",
  mini_roll: "Мини рулонная",
};

export const systemTitle = (key: string) => SYSTEM_TITLES[key] ?? key;

export function compareCategories(a: string, b: string) {
  const rank = (c: string) => (c.toUpperCase() === "E" ? -1 : Number.isFinite(Number(c)) ? Number(c) : 1000);
  return rank(a) - rank(b) || a.localeCompare(b, "ru");
}

// ---------- подбор ячейки: копия server/coefficients.ts (roundToGridStep / findNearestIndex) ----------

function roundToGridStep(value: number, step = 0.1) {
  const scaled = value / step;
  const lower = Math.floor(scaled);
  const remainder = scaled - lower;
  if (remainder > 0.5) return Math.round((lower + 1) * step * 1000) / 1000;
  return Math.round(lower * step * 1000) / 1000;
}

function findNearestIndex(value: number, arr: number[]) {
  const step = arr.length > 1 ? Math.round((arr[1] - arr[0]) * 1000) / 1000 : 0.1;
  const rounded = roundToGridStep(value, step);
  for (let i = 0; i < arr.length; i++) if (Math.abs(arr[i] - rounded) < 0.0001) return i;
  if (rounded <= arr[0]) return 0;
  if (rounded >= arr[arr.length - 1]) return arr.length - 1;
  let nearest = 0;
  let minDiff = Math.abs(arr[0] - rounded);
  for (let i = 1; i < arr.length; i++) {
    const diff = Math.abs(arr[i] - rounded);
    if (diff < minDiff) {
      minDiff = diff;
      nearest = i;
    }
  }
  return nearest;
}

/** Какую ячейку возьмёт расчёт для размера в сантиметрах. */
export function lookupCell(grid: Pick<Grid, "widths" | "heights">, widthCm: number, heightCm: number) {
  const col = findNearestIndex(widthCm / 100, grid.widths);
  const row = findNearestIndex(heightCm / 100, grid.heights);
  const outside =
    widthCm / 100 > grid.widths[grid.widths.length - 1] + 0.05 ||
    heightCm / 100 > grid.heights[grid.heights.length - 1] + 0.05 ||
    widthCm / 100 < grid.widths[0] - 0.05 ||
    heightCm / 100 < grid.heights[0] - 0.05;
  return { row, col, outside };
}

export const cm = (m: number) => Math.round(m * 1000) / 10;

// ---------- Excel ----------

type Cell = number | string | null;

function cellValue(v: unknown): Cell {
  if (v == null) return null;
  if (typeof v === "number") return v;
  if (typeof v === "string") return v.trim() || null;
  if (v instanceof Date) return null;
  if (typeof v === "object") {
    const o = v as { result?: unknown; text?: unknown; richText?: { text: string }[] };
    if (o.result !== undefined) return cellValue(o.result);
    if (Array.isArray(o.richText)) return o.richText.map((t) => t.text).join("").trim() || null;
    if (typeof o.text === "string") return o.text.trim() || null;
  }
  return null;
}

function toNum(v: Cell): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string") {
    const s = v.replace(/\s/g, "").replace(",", ".");
    if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
    return Number(s);
  }
  return null;
}

export interface ExcelBlock {
  sheet: string;
  title: string;
  widths: number[];
  heights: number[];
  values: (number | null)[][];
  emptyCells: number;
  guessSystem: string | null;
  guessCategory: string | null;
}

/** Метры: если в шапке сантиметры (больше 10) — делим на 100. */
function toMeters(arr: number[]) {
  const max = Math.max(...arr);
  return max > 10 ? arr.map((v) => Math.round(v * 10) / 1000) : arr.map((v) => Math.round(v * 1000) / 1000);
}

export function guessSystem(text: string, known: string[]): string | null {
  const t = text.toLowerCase();
  const kind = /зебр|zebra/.test(t) ? "zebra" : /рул|roll/.test(t) ? "roll" : null;
  const line = /мини|mini/.test(t) ? "mini" : /уни\s*-?\s*1|uni\s*-?\s*1|уни|uni/.test(t) ? "uni1" : null;
  if (!kind || !line) return null;
  const key = `${line}_${kind}`;
  void known;
  return key;
}

export function guessCategory(text: string): string | null {
  const t = text.replace(/Е/g, "E").replace(/е(?=\s*категор)/gi, "E");
  const m = t.match(/(?:^|[\s«"(])([E]|\d{1,2})\s*-?\s*(?:я\s*)?категор/i) ?? t.match(/категори[яи]\s*№?\s*([E]|\d{1,2})(?![\d])/i);
  return m ? m[1].toUpperCase() : null;
}

/** Найти на листе блоки «шапка с ширинами + столбец высот». */
function blocksOnSheet(sheet: string, rows: Cell[][], known: string[]): ExcelBlock[] {
  const blocks: ExcelBlock[] = [];
  let r = 0;
  while (r < rows.length) {
    const row = rows[r] ?? [];
    let found: { c0: number; widths: number[] } | null = null;
    for (let c = 1; c < row.length && !found; c++) {
      const run: number[] = [];
      for (let k = c; k < row.length; k++) {
        const n = toNum(row[k]);
        if (n == null || n <= 0 || (run.length && n <= run[run.length - 1])) break;
        run.push(n);
      }
      if (run.length >= 3) {
        // Под шапкой должны идти высоты в столбце слева.
        const h1 = toNum(rows[r + 1]?.[c - 1] ?? null);
        const h2 = toNum(rows[r + 2]?.[c - 1] ?? null);
        if (h1 != null && h2 != null && h2 > h1 && h1 > 0) found = { c0: c, widths: run };
      }
    }
    if (!found) {
      r++;
      continue;
    }
    const { c0, widths } = found;
    const heights: number[] = [];
    const values: (number | null)[][] = [];
    let k = r + 1;
    for (; k < rows.length; k++) {
      const h = toNum(rows[k]?.[c0 - 1] ?? null);
      if (h == null || h <= 0 || (heights.length && h <= heights[heights.length - 1])) break;
      heights.push(h);
      values.push(widths.map((_, j) => toNum(rows[k]?.[c0 + j] ?? null)));
    }
    // Заголовок блока: текст в 1–3 строках выше или слева от шапки.
    const texts: string[] = [];
    for (let up = 0; up <= 3 && r - up >= 0; up++) {
      for (const v of (rows[r - up] ?? []).slice(0, up === 0 ? c0 : undefined)) {
        if (typeof v === "string" && toNum(v) == null) texts.push(v);
      }
      if (texts.some((t) => /категор/i.test(t))) break;
    }
    const title = texts.find((t) => /категор/i.test(t)) ?? texts[0] ?? "";
    const emptyCells = values.reduce((s, row) => s + row.filter((v) => v == null).length, 0);
    blocks.push({
      sheet,
      title,
      widths: toMeters(widths),
      heights: toMeters(heights),
      values,
      emptyCells,
      guessSystem: guessSystem(`${title} ${sheet}`, known) ?? guessSystem(sheet, known),
      guessCategory: guessCategory(title),
    });
    r = k;
  }
  return blocks;
}

export async function readCoefficientWorkbook(file: File, knownSystems: string[]): Promise<ExcelBlock[]> {
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const blocks: ExcelBlock[] = [];
  wb.eachSheet((ws) => {
    const rows: Cell[][] = [];
    ws.eachRow({ includeEmpty: true }, (row, rowNumber) => {
      const cells: Cell[] = [];
      row.eachCell({ includeEmpty: true }, (cell, col) => {
        cells[col - 1] = cellValue(cell.value);
      });
      rows[rowNumber - 1] = cells;
    });
    for (let i = 0; i < rows.length; i++) rows[i] ??= [];
    blocks.push(...blocksOnSheet(ws.name, rows, knownSystems));
  });
  return blocks;
}

/** Выгрузка: лист на систему, в нём блоки по категориям — тот же формат читается обратно. */
export async function downloadCoefficientWorkbook(grids: Grid[], fileName: string) {
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  const bySystem = new Map<string, Grid[]>();
  for (const g of grids) bySystem.set(g.systemKey, [...(bySystem.get(g.systemKey) ?? []), g]);
  for (const [systemKey, list] of Array.from(bySystem.entries())) {
    const ws = wb.addWorksheet(systemTitle(systemKey).slice(0, 31));
    ws.getColumn(1).width = 16;
    list.sort((a, b) => compareCategories(a.category, b.category));
    for (const g of list) {
      const titleRow = ws.addRow([`${g.category} категория ${systemTitle(systemKey)} (${systemKey})`]);
      titleRow.font = { bold: true };
      const head = ws.addRow(["Высота \\ Ширина, м", ...g.widths]);
      head.font = { bold: true };
      g.heights.forEach((h, i) => {
        const row = ws.addRow([h, ...g.values[i]]);
        row.getCell(1).font = { bold: true };
      });
      ws.addRow([]);
    }
  }
  const buffer = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
