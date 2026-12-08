// Справочник «Коэффициенты»: таблица, по которой считается цена створки (коэффициент × ставка).
// Раньше была зашита в код, теперь — в базе: просмотр, правка ячеек, версии по дате, загрузка и выгрузка Excel.
// Изменения действуют на новые расчёты; уже сохранённые заказы не пересчитываются.

import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ChevronDown, Download, Loader2, Upload } from "lucide-react";
import { Layout } from "@/components/layout";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ConfirmDialog } from "@/pages/directories/confirm";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import {
  INITIAL_VALID_FROM,
  SYSTEM_TITLES,
  cm,
  compareCategories,
  downloadCoefficientWorkbook,
  lookupCell,
  readCoefficientWorkbook,
  systemTitle,
  type ExcelBlock,
  type Grid,
  type GridMeta,
} from "./coefficients-lib";

const LIST_KEY = "/api/coefficient-grids";

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Moscow" }).format(new Date());
const fmtDate = (d: string) => (d === INITIAL_VALID_FROM ? "с начала" : `с ${d.split("-").reverse().join(".")}`);
const fmtNum = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",");
const parseCell = (s: string) => {
  const t = s.replace(/\s/g, "").replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
};

async function fetchGrid(id: string): Promise<Grid> {
  const res = await apiRequest("GET", `${LIST_KEY}/${id}`);
  return res.json();
}

function invalidate() {
  queryClient.invalidateQueries({ queryKey: [LIST_KEY] });
}

const STATE_LABEL: Record<GridMeta["state"], string> = { active: "действует", planned: "запланирована", old: "архив" };

export default function CoefficientsPage() {
  const { toast } = useToast();
  const { data: list, isLoading } = useQuery<{ today: string; grids: GridMeta[] }>({ queryKey: [LIST_KEY] });
  const grids = list?.grids ?? [];

  const systems = useMemo(() => {
    const order = Object.keys(SYSTEM_TITLES);
    const rank = (k: string) => (order.includes(k) ? order.indexOf(k) : order.length);
    return Array.from(new Set(grids.map((g) => g.systemKey))).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  }, [grids]);
  const [systemKey, setSystemKey] = useState<string>("");
  const [category, setCategory] = useState<string>("");
  const [versionId, setVersionId] = useState<string>("");

  const categories = useMemo(
    () => Array.from(new Set(grids.filter((g) => g.systemKey === systemKey).map((g) => g.category))).sort(compareCategories),
    [grids, systemKey],
  );
  const versions = useMemo(
    () => grids.filter((g) => g.systemKey === systemKey && g.category === category).sort((a, b) => b.validFrom.localeCompare(a.validFrom)),
    [grids, systemKey, category],
  );

  // Выбор по умолчанию: первая система, первая категория, действующая версия.
  useEffect(() => {
    if (!systems.length) return;
    if (!systems.includes(systemKey)) setSystemKey(systems[0]);
  }, [systems, systemKey]);
  useEffect(() => {
    if (categories.length && !categories.includes(category)) setCategory(categories[0]);
  }, [categories, category]);
  useEffect(() => {
    if (!versions.length) return;
    if (!versions.some((v) => v.id === versionId)) setVersionId((versions.find((v) => v.state === "active") ?? versions[0]).id);
  }, [versions, versionId]);

  const meta = versions.find((v) => v.id === versionId) ?? null;
  const { data: grid, isFetching: gridLoading } = useQuery<Grid>({
    queryKey: [LIST_KEY, versionId],
    queryFn: () => fetchGrid(versionId),
    enabled: Boolean(versionId),
  });

  // Правка ячеек: «строка:столбец» → введённый текст.
  const [edits, setEdits] = useState<Record<string, string>>({});
  useEffect(() => setEdits({}), [versionId]);
  const dirty = Object.keys(edits).length > 0;
  const invalidCells = Object.values(edits).filter((v) => parseCell(v) == null).length;

  const [checkW, setCheckW] = useState("40");
  const [checkH, setCheckH] = useState("120");
  const check = useMemo(() => {
    const w = Number(checkW.replace(",", "."));
    const h = Number(checkH.replace(",", "."));
    if (!grid || !(w > 0) || !(h > 0)) return null;
    return lookupCell(grid, w, h);
  }, [grid, checkW, checkH]);

  const [dialog, setDialog] = useState<null | "version" | "category" | "system" | "import" | "delete">(null);

  const save = useMutation({
    mutationFn: async () => {
      if (!grid) return;
      const values = grid.values.map((row, i) => row.map((v, j) => (edits[`${i}:${j}`] != null ? parseCell(edits[`${i}:${j}`]) : v)));
      await apiRequest("PUT", `${LIST_KEY}/${grid.id}`, { values });
    },
    onSuccess: () => {
      const n = Object.keys(edits).length;
      setEdits({});
      invalidate();
      toast({ title: "Таблица сохранена", description: `Изменено ячеек: ${n}. Новые цены считаются уже по ней.` });
    },
    onError: (e: Error) => toast({ title: "Не сохранено", description: e.message, variant: "destructive" }),
  });

  const remove = useMutation({
    mutationFn: () => apiRequest("DELETE", `${LIST_KEY}/${versionId}`),
    onSuccess: () => {
      setDialog(null);
      setVersionId("");
      invalidate();
      toast({ title: "Версия удалена" });
    },
    onError: (e: Error) => toast({ title: "Не удалено", description: e.message, variant: "destructive" }),
  });

  const exportAll = async () => {
    try {
      const active = grids.filter((g) => g.state === "active");
      const full = await Promise.all(active.map((g) => fetchGrid(g.id)));
      await downloadCoefficientWorkbook(full, `Коэффициенты ${today()}.xlsx`);
    } catch (e) {
      toast({ title: "Не удалось выгрузить", description: (e as Error).message, variant: "destructive" });
    }
  };

  const selectVersion = (id: string) => {
    if (dirty && !window.confirm("Есть несохранённые изменения. Отменить их?")) return;
    setVersionId(id);
  };
  const selectCategory = (c: string) => {
    if (c === category) return;
    if (dirty && !window.confirm("Есть несохранённые изменения. Отменить их?")) return;
    setCategory(c);
    setVersionId("");
  };
  const selectSystem = (s: string) => {
    if (dirty && !window.confirm("Есть несохранённые изменения. Отменить их?")) return;
    setSystemKey(s);
    setCategory("");
    setVersionId("");
  };

  return (
    <Layout
      wide
      title="Коэффициенты"
      caption="Справочник"
      actions={<span className="text-[13px] text-[var(--ues-muted)]">Цена створки = коэффициент × ставка</span>}
    >
      <div className="space-y-3">
        <div className="ues-toolbar flex-wrap">
          <select className="ues-input w-[220px]" value={systemKey} onChange={(e) => selectSystem(e.target.value)}>
            {systems.map((s) => (
              <option key={s} value={s}>
                {systemTitle(s)} ({s})
              </option>
            ))}
          </select>
          <div className="flex flex-wrap gap-1">
            {categories.map((c) => (
              <button key={c} type="button" className={cn("ues-btn h-9 min-w-[40px]", c === category && "is-active")} onClick={() => selectCategory(c)}>
                {c}
              </button>
            ))}
          </div>
          <select className="ues-input w-[230px]" value={versionId} onChange={(e) => selectVersion(e.target.value)}>
            {versions.map((v) => (
              <option key={v.id} value={v.id}>
                {fmtDate(v.validFrom)} — {STATE_LABEL[v.state]}
              </option>
            ))}
          </select>
          <span className="ues-toolbar-sep" />
          <button type="button" className="ues-btn primary" disabled={!dirty || invalidCells > 0 || save.isPending} onClick={() => save.mutate()}>
            {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Сохранить
          </button>
          <button type="button" className="ues-btn" disabled={!dirty} onClick={() => setEdits({})}>
            Отменить
          </button>
          <span className="ues-toolbar-sep" />
          <button type="button" className="ues-btn" onClick={() => setDialog("import")}>
            <Upload className="h-4 w-4" /> Загрузить из Excel
          </button>
          <button type="button" className="ues-btn" disabled={!grids.length} onClick={exportAll}>
            <Download className="h-4 w-4" /> Скачать Excel
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className="ues-btn">
                Ещё <ChevronDown className="h-4 w-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={!grid} onSelect={() => setDialog("version")}>
                Новая версия с даты…
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!grid} onSelect={() => setDialog("category")}>
                Добавить категорию…
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!grid} onSelect={() => setDialog("system")}>
                Добавить систему…
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-[var(--ues-danger)]" disabled={!meta} onSelect={() => setDialog("delete")}>
                Удалить эту версию
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {meta && grid && (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px]">
            <span className={cn("ues-status", meta.state !== "active" && "is-draft")}>
              {STATE_LABEL[meta.state]} {fmtDate(meta.validFrom)}
            </span>
            <span className="text-[var(--ues-muted)]">
              Ширина {cm(grid.widths[0])}–{cm(grid.widths[grid.widths.length - 1])} см · высота {cm(grid.heights[0])}–
              {cm(grid.heights[grid.heights.length - 1])} см
            </span>
            <span className="flex items-center gap-1.5">
              Проверить размер:
              <input className="ues-input h-8 w-[64px] text-right" value={checkW} onChange={(e) => setCheckW(e.target.value)} inputMode="decimal" />×
              <input className="ues-input h-8 w-[64px] text-right" value={checkH} onChange={(e) => setCheckH(e.target.value)} inputMode="decimal" /> см →
              {check ? (
                <b>
                  {fmtNum(grid.values[check.row][check.col])}
                  <span className="ml-1 font-normal text-[var(--ues-muted)]">
                    (ячейка {cm(grid.widths[check.col])} × {cm(grid.heights[check.row])} см)
                  </span>
                  {check.outside && <span className="ml-1 font-normal text-[var(--ues-danger)]">размер вне таблицы — взят край</span>}
                </b>
              ) : (
                <span className="text-[var(--ues-muted)]">—</span>
              )}
            </span>
            {dirty && (
              <span className={invalidCells ? "text-[var(--ues-danger)]" : "text-[var(--ues-muted)]"}>
                Изменено ячеек: {Object.keys(edits).length}
                {invalidCells ? ` · с ошибкой: ${invalidCells}` : ""}
              </span>
            )}
          </div>
        )}

        {isLoading || (gridLoading && !grid) ? (
          <div className="flex items-center gap-2 text-[13px] text-[var(--ues-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" /> Загрузка…
          </div>
        ) : !grids.length ? (
          <div className="ues-muted py-6 text-center text-[13px]">Таблиц пока нет — загрузите Excel.</div>
        ) : grid ? (
          <div className="ues-coef-wrap">
            <table className="ues-coef-table">
              <thead>
                <tr>
                  <th className="ues-coef-corner">В \ Ш, см</th>
                  {grid.widths.map((w, j) => (
                    <th key={j} className={cn(check && check.col === j && "is-hit")}>
                      {cm(w)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {grid.heights.map((h, i) => (
                  <tr key={i}>
                    <th className={cn(check && check.row === i && "is-hit")}>{cm(h)}</th>
                    {grid.widths.map((_, j) => {
                      const key = `${i}:${j}`;
                      const edited = edits[key];
                      const bad = edited != null && parseCell(edited) == null;
                      const hit = check && check.row === i && check.col === j;
                      return (
                        <td key={j} className={cn(edited != null && "is-edited", bad && "is-bad", hit && "is-hit")}>
                          <input
                            value={edited ?? fmtNum(grid.values[i][j])}
                            title={`Ширина ${cm(grid.widths[j])} см × высота ${cm(h)} см. Было: ${grid.values[i][j]}`}
                            onChange={(e) => {
                              const v = e.target.value;
                              setEdits((prev) => {
                                const next = { ...prev };
                                if (parseCell(v) === grid.values[i][j] || v === fmtNum(grid.values[i][j])) delete next[key];
                                else next[key] = v;
                                return next;
                              });
                            }}
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>

      {grid && (
        <NewGridDialog
          mode={dialog === "version" || dialog === "category" || dialog === "system" ? dialog : null}
          source={grid}
          existingSystems={systems}
          existingCategories={categories}
          onClose={() => setDialog(null)}
          onCreated={(g) => {
            setDialog(null);
            invalidate();
            setSystemKey(g.systemKey);
            setCategory(g.category);
            setVersionId(g.id);
          }}
        />
      )}

      <ImportDialog open={dialog === "import"} grids={grids} onClose={() => setDialog(null)} />

      <ConfirmDialog
        open={dialog === "delete"}
        title="Удалить версию таблицы?"
        text={
          meta
            ? `${systemTitle(meta.systemKey)}, категория ${meta.category}, ${fmtDate(meta.validFrom)}. ` +
              (meta.state === "active"
                ? versions.length > 1
                  ? "Это действующая версия — расчёт перейдёт на предыдущую."
                  : "Это единственная версия этой категории — ткани этой категории перестанут считаться."
                : "Действующая таблица не изменится.") +
              " Сохранённые заказы не изменятся."
            : ""
        }
        confirmLabel="Удалить"
        onConfirm={() => remove.mutate()}
        onCancel={() => setDialog(null)}
      />
    </Layout>
  );
}

// ---------- новая версия / категория / система ----------

function NewGridDialog({
  mode,
  source,
  existingSystems,
  existingCategories,
  onClose,
  onCreated,
}: {
  mode: "version" | "category" | "system" | null;
  source: Grid;
  existingSystems: string[];
  existingCategories: string[];
  onClose: () => void;
  onCreated: (g: Grid) => void;
}) {
  const { toast } = useToast();
  const [validFrom, setValidFrom] = useState(today());
  const [category, setCategory] = useState("");
  const [systemKey, setSystemKey] = useState("");
  useEffect(() => {
    if (!mode) return;
    setValidFrom(mode === "version" ? today() : INITIAL_VALID_FROM);
    setCategory(mode === "system" ? source.category : "");
    setSystemKey("");
  }, [mode, source.category]);

  const create = useMutation({
    mutationFn: async () => {
      const body = {
        systemKey: mode === "system" ? systemKey.trim() : source.systemKey,
        category: mode === "version" ? source.category : category.trim().toUpperCase(),
        validFrom,
        widths: source.widths,
        heights: source.heights,
        values: source.values,
      };
      return (await apiRequest("POST", LIST_KEY, body)).json() as Promise<Grid>;
    },
    onSuccess: (g) => {
      toast({ title: "Создано", description: "Таблица скопирована с текущей — исправьте ячейки или загрузите Excel." });
      onCreated(g);
    },
    onError: (e: Error) => toast({ title: "Не создано", description: e.message, variant: "destructive" }),
  });

  const title = mode === "version" ? "Новая версия таблицы" : mode === "category" ? "Новая категория ткани" : "Новая система";
  const invalid =
    (mode === "category" && (!category.trim() || existingCategories.includes(category.trim().toUpperCase()))) ||
    (mode === "system" && (!/^[a-z0-9_]{2,40}$/.test(systemKey.trim()) || existingSystems.includes(systemKey.trim())));

  return (
    <Dialog open={mode != null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[460px]">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 text-[13px]">
          <p className="text-[var(--ues-muted)]">
            Ячейки скопируются с открытой таблицы ({systemTitle(source.systemKey)}, кат. {source.category}). Потом их можно исправить
            или загрузить из Excel.
          </p>
          <div className="ues-doc-grid">
            {mode === "system" && (
              <>
                <span className="ues-field-label">Ключ системы</span>
                <input className="ues-input" value={systemKey} onChange={(e) => setSystemKey(e.target.value.toLowerCase())} placeholder="например, uni2_zebra" />
              </>
            )}
            {mode !== "version" && (
              <>
                <span className="ues-field-label">Категория</span>
                <input className="ues-input" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="например, 5" />
              </>
            )}
            <span className="ues-field-label">Действует с</span>
            <input className="ues-input" type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} />
          </div>
          {mode === "version" && (
            <p className="text-[var(--ues-muted)]">До этой даты цены считаются по прежней версии, с этой даты — по новой.</p>
          )}
          {mode === "system" && (
            <p className="text-[var(--ues-muted)]">
              Чтобы система считалась в заказах, укажите этот ключ в карточке системы (Справочники → Системы).
            </p>
          )}
        </div>
        <DialogFooter>
          <button type="button" className="ues-btn" onClick={onClose}>
            Отмена
          </button>
          <button type="button" className="ues-btn primary" disabled={invalid || !validFrom || create.isPending} onClick={() => create.mutate()}>
            Создать
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------- загрузка из Excel ----------

interface Mapping {
  include: boolean;
  systemKey: string;
  category: string;
  transpose: boolean;
}

function orient(block: ExcelBlock, transpose: boolean) {
  if (!transpose) return { widths: block.widths, heights: block.heights, values: block.values };
  return {
    widths: block.heights,
    heights: block.widths,
    values: block.widths.map((_, j) => block.heights.map((__, i) => block.values[i][j])),
  };
}

function ImportDialog({ open, grids, onClose }: { open: boolean; grids: GridMeta[]; onClose: () => void }) {
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [blocks, setBlocks] = useState<ExcelBlock[]>([]);
  const [maps, setMaps] = useState<Mapping[]>([]);
  const [mode, setMode] = useState<"version" | "replace">("version");
  const [validFrom, setValidFrom] = useState(today());
  const [reading, setReading] = useState(false);
  const [active, setActive] = useState<Record<string, Grid>>({});

  const systems = useMemo(() => Array.from(new Set(grids.map((g) => g.systemKey))), [grids]);

  useEffect(() => {
    if (!open) return;
    setBlocks([]);
    setMaps([]);
    setFileName("");
    setMode("version");
    setValidFrom(today());
    // Действующие таблицы — чтобы показать, сколько ячеек изменится.
    Promise.all(grids.filter((g) => g.state === "active").map((g) => fetchGrid(g.id)))
      .then((full) => setActive(Object.fromEntries(full.map((g) => [`${g.systemKey}|${g.category}`, g]))))
      .catch(() => setActive({}));
  }, [open, grids]);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setReading(true);
    setFileName(file.name);
    try {
      const found = await readCoefficientWorkbook(file, systems);
      setBlocks(found);
      setMaps(
        found.map((b) => ({
          include: Boolean(b.guessSystem && b.guessCategory) && b.emptyCells === 0,
          systemKey: b.guessSystem ?? "",
          category: b.guessCategory ?? "",
          transpose: false,
        })),
      );
      if (!found.length) toast({ title: "Таблицы не найдены", description: "Нужна шапка с ширинами и столбец высот слева.", variant: "destructive" });
    } catch (e) {
      toast({ title: "Не удалось прочитать файл", description: (e as Error).message, variant: "destructive" });
    } finally {
      setReading(false);
    }
  };

  const rows = blocks.map((b, i) => {
    const m = maps[i];
    const g = orient(b, m?.transpose ?? false);
    const target = m ? active[`${m.systemKey}|${m.category.toUpperCase()}`] : undefined;
    let changed: number | null = null;
    let shape = "";
    if (target) {
      const same = JSON.stringify(target.widths) === JSON.stringify(g.widths) && JSON.stringify(target.heights) === JSON.stringify(g.heights);
      if (same) {
        changed = 0;
        g.values.forEach((row, r) => row.forEach((v, c) => (changed! += v === target.values[r][c] ? 0 : 1)));
      } else shape = "другие размеры";
    }
    const duplicate = maps.some((o, j) => j !== i && o.include && m?.include && o.systemKey === m.systemKey && o.category.toUpperCase() === m.category.toUpperCase());
    const problem = !m?.systemKey
      ? "укажите систему"
      : !/^[a-z0-9_]{2,40}$/.test(m.systemKey)
        ? "неверный ключ системы"
        : !m.category.trim()
          ? "укажите категорию"
          : b.emptyCells
            ? `пустых ячеек: ${b.emptyCells}`
            : duplicate
              ? "повтор системы и категории"
              : null;
    return { b, m, g, target, changed, shape, problem };
  });
  const selected = rows.filter((r) => r.m?.include);
  const canImport = selected.length > 0 && selected.every((r) => !r.problem) && (mode === "replace" || Boolean(validFrom));

  const run = useMutation({
    mutationFn: async () => {
      for (const r of selected) {
        const body = { widths: r.g.widths, heights: r.g.heights, values: r.g.values };
        const systemKey = r.m.systemKey;
        const category = r.m.category.trim().toUpperCase();
        if (mode === "replace" && r.target) {
          await apiRequest("PUT", `${LIST_KEY}/${r.target.id}`, body);
          continue;
        }
        const from = mode === "replace" ? INITIAL_VALID_FROM : validFrom;
        const same = grids.find((g) => g.systemKey === systemKey && g.category === category && g.validFrom === from);
        if (same) await apiRequest("PUT", `${LIST_KEY}/${same.id}`, body);
        else await apiRequest("POST", LIST_KEY, { systemKey, category, validFrom: from, ...body });
      }
      return selected.length;
    },
    onSuccess: (n) => {
      invalidate();
      queryClient.invalidateQueries({ queryKey: [LIST_KEY] });
      toast({ title: "Загружено", description: `Таблиц: ${n}` });
      onClose();
    },
    onError: (e: Error) => {
      invalidate();
      toast({ title: "Загрузка остановлена", description: e.message, variant: "destructive" });
    },
  });

  const setMap = (i: number, patch: Partial<Mapping>) => setMaps((prev) => prev.map((m, j) => (j === i ? { ...m, ...patch } : m)));

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !run.isPending && onClose()}>
      <DialogContent className="max-w-[980px]">
        <DialogHeader>
          <DialogTitle>Загрузка коэффициентов из Excel</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 text-[13px]">
          <p className="text-[var(--ues-muted)]">
            В файле ищутся таблицы: сверху строка ширин, слева столбец высот (в метрах или сантиметрах). Систему и категорию программа
            пробует узнать по названию листа и заголовку над таблицей — проверьте их перед загрузкой.
          </p>
          <div className="flex items-center gap-2">
            <input ref={fileRef} type="file" accept=".xlsx" className="hidden" onChange={(e) => onFile(e.target.files?.[0] ?? undefined)} />
            <button type="button" className="ues-btn" onClick={() => fileRef.current?.click()} disabled={reading}>
              {reading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              Выбрать файл .xlsx
            </button>
            {fileName && <span className="text-[var(--ues-muted)]">{fileName}</span>}
          </div>

          {blocks.length > 0 && (
            <>
              <div className="max-h-[360px] overflow-auto rounded-[10px] border border-[var(--ues-border)]">
                <table className="ues-table">
                  <thead>
                    <tr>
                      <th className="w-[34px]" />
                      <th>Лист / заголовок</th>
                      <th className="w-[150px]">Размеры, см</th>
                      <th className="w-[170px]">Система</th>
                      <th className="w-[90px]">Категория</th>
                      <th className="w-[80px]" title="Если ширина и высота в файле перепутаны">Повернуть</th>
                      <th className="w-[170px]">Изменится</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(({ b, m, g, target, changed, shape, problem }, i) => (
                      <tr key={i}>
                        <td>
                          <input type="checkbox" className="h-4 w-4" checked={m.include} onChange={(e) => setMap(i, { include: e.target.checked })} />
                        </td>
                        <td>
                          <div className="font-semibold">{b.sheet}</div>
                          <div className="text-[12px] text-[var(--ues-muted)]">{b.title || "без заголовка"}</div>
                        </td>
                        <td className="text-[12px]">
                          ш {cm(g.widths[0])}–{cm(g.widths[g.widths.length - 1])}
                          <br />в {cm(g.heights[0])}–{cm(g.heights[g.heights.length - 1])}
                        </td>
                        <td>
                          <input
                            className="ues-input h-8 w-full"
                            list="coef-systems"
                            value={m.systemKey}
                            onChange={(e) => setMap(i, { systemKey: e.target.value.trim().toLowerCase() })}
                          />
                        </td>
                        <td>
                          <input className="ues-input h-8 w-full" value={m.category} onChange={(e) => setMap(i, { category: e.target.value })} />
                        </td>
                        <td className="text-center">
                          <input type="checkbox" className="h-4 w-4" checked={m.transpose} onChange={(e) => setMap(i, { transpose: e.target.checked })} />
                        </td>
                        <td className="text-[12px]">
                          {m.include && problem ? (
                            <span className="text-[var(--ues-danger)]">{problem}</span>
                          ) : !target ? (
                            <span>новая таблица</span>
                          ) : shape ? (
                            <span>{shape}</span>
                          ) : changed === 0 ? (
                            <span className="text-[var(--ues-muted)]">без изменений</span>
                          ) : (
                            <span>ячеек: {changed}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <datalist id="coef-systems">
                  {systems.map((s) => (
                    <option key={s} value={s}>
                      {systemTitle(s)}
                    </option>
                  ))}
                </datalist>
              </div>

              <div className="space-y-1.5">
                <label className="flex items-center gap-2">
                  <input type="radio" checked={mode === "version"} onChange={() => setMode("version")} />
                  Новая версия, действует с
                  <input className="ues-input h-8 w-[160px]" type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} disabled={mode !== "version"} />
                  <span className="text-[var(--ues-muted)]">— прежняя таблица сохранится в архиве</span>
                </label>
                <label className="flex items-center gap-2">
                  <input type="radio" checked={mode === "replace"} onChange={() => setMode("replace")} />
                  Исправить действующие таблицы (без новой версии)
                </label>
              </div>
            </>
          )}
        </div>
        <DialogFooter>
          <button type="button" className="ues-btn" onClick={onClose} disabled={run.isPending}>
            Отмена
          </button>
          <button type="button" className="ues-btn primary" disabled={!canImport || run.isPending} onClick={() => run.mutate()}>
            {run.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Загрузить {selected.length ? `(${selected.length})` : ""}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
