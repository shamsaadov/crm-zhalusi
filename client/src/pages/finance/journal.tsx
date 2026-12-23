// Журналы денежных документов в стиле УЭС (ErpDocumentJournal):
// ПКО — поступления, РКО — выплаты и оплаты поставщикам, ПД — перемещения, плюс общий журнал.

import { useMemo, useRef, useState } from "react";
import { useJournalBottomScroll } from "@/lib/journal-scroll";
import { DayRow, groupByDay } from "@/components/ues/day-rows";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { ChevronDown, Plus, Printer, X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useAuth } from "@/lib/auth";
import { rublesInWords } from "@/lib/money-words";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Layout } from "@/components/layout";
import { fmtDate, fmtMoney, periodPreset } from "@/components/ues/report-kit";
import { useStoredState } from "@/lib/report-query";
import { cn } from "@/lib/utils";
import { resolveOperationType } from "@shared/finance";
import { CASH_ADJUSTMENT_TYPE, EXPENSE_OPERATION_TYPES, INCOME_OPERATION_TYPES, type Cashbox, type FinanceOperation } from "@shared/schema";

export type CashDocKind = "income" | "expense" | "transfer" | "all";

interface EnrichedOperation extends FinanceOperation {
  dealer?: { fullName: string } | null;
  supplier?: { name: string } | null;
  cashbox?: { name: string } | null;
  fromCashbox?: { name: string } | null;
  toCashbox?: { name: string } | null;
  expenseType?: { name: string; operationType: string | null } | null;
}

const KIND_CONFIG: Record<
  CashDocKind,
  { title: string; caption: string; types: string; createLabel?: string; storage: string }
> = {
  income: {
    title: "Приходный кассовый ордер",
    caption: "Журнал документов · ПКО",
    types: "income",
    createLabel: "Создать ПКО",
    storage: "income",
  },
  expense: {
    title: "Расходный кассовый ордер",
    caption: "Журнал документов · РКО",
    types: "expense,supplier_payment",
    createLabel: "Создать РКО",
    storage: "expense",
  },
  transfer: {
    title: "Перемещение денег",
    caption: "Журнал документов · ПД",
    types: "transfer",
    createLabel: "Создать перемещение",
    storage: "transfer",
  },
  all: {
    title: "Все денежные операции",
    caption: "Журнал документов",
    types: "",
    storage: "all",
  },
};

export function docCode(op: Pick<FinanceOperation, "type" | "operationType">) {
  if (op.operationType === CASH_ADJUSTMENT_TYPE) return "КОД";
  return op.type === "income" ? "ПКО" : op.type === "transfer" ? "ПД" : "РКО";
}

function counterparty(op: EnrichedOperation) {
  return op.dealer?.fullName ?? op.supplier?.name ?? null;
}

interface JournalFilters {
  from: string;
  to: string;
  cashboxId: string;
  operationType: string;
}

const NO_FILTERS: JournalFilters = { from: "", to: "", cashboxId: "all", operationType: "all" };

const PERIOD_PRESETS = [
  { key: "month", label: "Этот месяц" },
  { key: "prevMonth", label: "Прошлый месяц" },
  { key: "quarter", label: "Квартал" },
  { key: "year", label: "Год" },
] as const;

const timeFmt = new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit" });
const localKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** «30.11.2026, 16:51» — время показываем, только если документ создан в тот же день, что и датирован. */
function dateTime(op: EnrichedOperation) {
  const created = op.createdAt ? new Date(op.createdAt) : null;
  if (!created || Number.isNaN(created.getTime()) || localKey(created) !== op.date) return fmtDate(op.date);
  return `${fmtDate(op.date)}, ${timeFmt.format(created)}`;
}

const escapeHtml = (v: string) =>
  v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const RECEIPT_TITLE: Record<string, string> = {
  income: "Приходный кассовый ордер",
  transfer: "Перемещение денег",
};

/** Чек денежного документа (печатная форма в духе кассового чека, ширина 80 мм). */
function receiptHtml(op: EnrichedOperation, operationType: string, author: string) {
  const amount = parseFloat(op.amount);
  const title = RECEIPT_TITLE[op.type] ?? "Расходный кассовый ордер";
  const party = counterparty(op);
  const lines: [string, string][] = [["Дата", dateTime(op)]];
  if (op.type === "transfer") {
    lines.push(["Из кассы", op.fromCashbox?.name ?? "—"], ["В кассу", op.toCashbox?.name ?? "—"]);
  } else {
    lines.push(["Касса", op.cashbox?.name ?? "—"]);
    if (party) lines.push([op.type === "income" ? "Принято от" : "Выдано", party]);
    lines.push(["Вид операции", operationType]);
    if (op.expenseType?.name && op.expenseType.name !== operationType) lines.push(["Статья", op.expenseType.name]);
  }
  if (op.comment) lines.push(["Основание", op.comment]);
  const row = ([k, v]: [string, string]) => `<div class="r"><span>${escapeHtml(k)}</span><b>${escapeHtml(v)}</b></div>`;
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
@page{size:80mm auto;margin:4mm}
*{box-sizing:border-box}body{margin:0;padding:14px 16px;font:13px/1.4 ui-monospace,Menlo,Consolas,monospace;color:#111;background:#fff}
.c{text-align:center}.t{font-weight:700;font-size:14px;text-transform:uppercase;letter-spacing:.02em}
.m{color:#555;font-size:12px}.hr{border-top:1px dashed #999;margin:10px 0}
.r{display:flex;justify-content:space-between;gap:12px;margin:3px 0}.r span{color:#555;white-space:nowrap}.r b{font-weight:600;text-align:right;word-break:break-word}
.sum{display:flex;justify-content:space-between;align-items:baseline;font-size:18px;font-weight:800;margin:4px 0}
.w{font-size:12px;color:#333}.s{margin-top:22px;display:flex;justify-content:space-between;gap:12px;font-size:12px;color:#555}
.s i{flex:1;border-bottom:1px solid #999;margin-left:8px}
${op.isDraft ? ".x{color:#b42318;font-weight:700;text-align:center;margin-bottom:6px}" : ""}
</style></head><body>
${op.isDraft ? '<div class="x">ПОМЕЧЕН НА УДАЛЕНИЕ</div>' : ""}
<div class="c t">${escapeHtml(title)}</div>
<div class="c m">${escapeHtml(author)}</div>
<div class="hr"></div>
${lines.map(row).join("")}
<div class="hr"></div>
<div class="sum"><span>ИТОГО</span><span>${escapeHtml(fmtMoney(amount))} ₽</span></div>
<div class="w">${escapeHtml(rublesInWords(amount))}</div>
<div class="hr"></div>
<div class="s"><span>Кассир</span><i></i></div>
<div class="s"><span>${op.type === "income" ? "Сдал" : op.type === "transfer" ? "Принял" : "Получил"}</span><i></i></div>
</body></html>`;
}

export function FinanceJournal({ kind }: { kind: CashDocKind }) {
  const cfg = KIND_CONFIG[kind];
  const [, navigate] = useLocation();
  const { user } = useAuth();
  const [filters, setFilters] = useStoredState<JournalFilters>(`journal:finance:${cfg.storage}:filters`, () => NO_FILTERS);
  const [search, setSearch] = useState("");
  const [showDeleted, setShowDeleted] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const author = user?.name || user?.email || "—";

  const { data: cashboxes = [] } = useQuery<Cashbox[]>({ queryKey: ["/api/cashboxes"] });

  // Как в УЭС: весь журнал без периода; период и касса — в «Фильтре».
  const params = new URLSearchParams();
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (cfg.types) params.set("type", cfg.types);
  if (filters.cashboxId !== "all") params.set("cashboxId", filters.cashboxId);
  if (showDeleted) params.set("includeDrafts", "true");
  const qs = params.toString();

  const { data: ops = [], isLoading } = useQuery<EnrichedOperation[]>({
    queryKey: ["/api/finance", qs],
    queryFn: async () => {
      const res = await fetch(`/api/finance?${qs}`, { credentials: "include" });
      if (!res.ok) throw new Error("Не удалось загрузить журнал");
      return res.json();
    },
  });

  const operationTypes = kind === "income" ? INCOME_OPERATION_TYPES : kind === "expense" ? EXPENSE_OPERATION_TYPES : [];

  // Старые документы сверху, новые снизу; в пределах дня — по времени создания.
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ops
      .map((op) => ({ op, operationType: resolveOperationType(op, op.expenseType) }))
      .filter(({ operationType }) => filters.operationType === "all" || operationType === filters.operationType)
      .filter(({ op, operationType }) => {
        if (!q) return true;
        const hay = [
          op.comment,
          counterparty(op),
          op.cashbox?.name,
          op.fromCashbox?.name,
          op.toCashbox?.name,
          op.expenseType?.name,
          operationType,
          String(op.amount),
          fmtMoney(parseFloat(op.amount)),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return hay.includes(q);
      })
      .sort(
        (a, b) =>
          a.op.date.localeCompare(b.op.date) ||
          String(a.op.createdAt ?? "").localeCompare(String(b.op.createdAt ?? "")) ||
          a.op.id.localeCompare(b.op.id)
      );
  }, [ops, search, filters.operationType]);

  const open = (id: string) => {
    // Корректировка остатка кассы открывается в своём разделе настроек.
    const adjustment = ops.find((o) => o.id === id)?.operationType === CASH_ADJUSTMENT_TYPE;
    navigate(adjustment ? "/settings/cash" : `/finance/doc/${id}`);
  };
  const tableRef = useRef<HTMLDivElement>(null);
  useJournalBottomScroll(tableRef, rows.map(({ op }) => op.id));

  // Плашки активных фильтров (как в журнале ЗП).
  const chips: { key: string; label: string; clear: () => void }[] = [];
  if (filters.from || filters.to) {
    chips.push({
      key: "period",
      label: `Период: ${filters.from ? fmtDate(filters.from) : "…"} — ${filters.to ? fmtDate(filters.to) : "…"}`,
      clear: () => setFilters((f) => ({ ...f, from: "", to: "" })),
    });
  }
  if (filters.cashboxId !== "all") {
    const c = cashboxes.find((x) => x.id === filters.cashboxId);
    chips.push({ key: "cashbox", label: `Касса: ${c?.name ?? "—"}`, clear: () => setFilters((f) => ({ ...f, cashboxId: "all" })) });
  }
  if (filters.operationType !== "all") {
    chips.push({
      key: "type",
      label: `Вид операции: ${filters.operationType}`,
      clear: () => setFilters((f) => ({ ...f, operationType: "all" })),
    });
  }
  if (showDeleted) chips.push({ key: "deleted", label: "С помеченными на удаление", clear: () => setShowDeleted(false) });

  const cashboxCell = (op: EnrichedOperation) =>
    op.type === "transfer" ? (
      <span>
        {op.fromCashbox?.name ?? "—"} <span className="ues-muted">→</span> {op.toCashbox?.name ?? "—"}
      </span>
    ) : (
      op.cashbox?.name ?? "—"
    );

  // Без контрагента (аренда, зарплата…) показываем вид операции или статью серым.
  const partyCell = (op: EnrichedOperation, operationType: string) =>
    counterparty(op) ?? <span className="ues-muted">{op.expenseType?.name || operationType || "—"}</span>;

  const amountCell = (op: EnrichedOperation) => {
    const a = fmtMoney(parseFloat(op.amount));
    if (kind !== "all") return a;
    if (op.type === "income") return <span className="ues-pos">+{a}</span>;
    if (op.type === "transfer") return <span className="ues-muted">{a}</span>;
    return <span>−{a}</span>;
  };

  const colCount = kind === "all" ? 7 : kind === "transfer" ? 5 : 6;

  const selectedRow = rows.find((r) => r.op.id === selected) ?? null;
  const [receiptOpen, setReceiptOpen] = useState(false);
  const receiptRef = useRef<HTMLIFrameElement>(null);

  return (
    <Layout
      title={cfg.title}
      caption="Журнал документов"
      wide
      actions={<span className="text-[13px] text-[var(--ues-muted)]">Найдено: {rows.length}</span>}
    >
      <div className="space-y-3">
        <div className="ues-toolbar">
          {kind !== "all" ? (
            <Link href={`/finance/new/${kind}`} className="ues-btn primary" data-testid="button-create-document">
              Создать
            </Link>
          ) : (
            <>
              <Link href="/finance/new/income" className="ues-btn primary">
                <Plus className="h-4 w-4" />
                ПКО
              </Link>
              <Link href="/finance/new/expense" className="ues-btn">
                <Plus className="h-4 w-4" />
                РКО
              </Link>
              <Link href="/finance/new/transfer" className="ues-btn">
                <Plus className="h-4 w-4" />
                Перемещение
              </Link>
            </>
          )}
          <button
            type="button"
            className="ues-btn"
            onClick={() => setReceiptOpen(true)}
            disabled={!selectedRow || selectedRow.operationType === CASH_ADJUSTMENT_TYPE}
            title={selectedRow ? "Чек выбранного документа" : "Выделите документ в списке"}
            data-testid="button-print-receipt"
          >
            <Printer className="h-4 w-4" />
            Печать
          </button>
          {kind === "all" && (
            <Link href="/finance/classic" className="ues-btn">
              Прежний журнал
            </Link>
          )}
          <span className="ues-toolbar-sep" />
          <label className="ues-journal-search ml-auto">
            <span>Поиск</span>
            <input
              placeholder={
                kind === "expense"
                  ? "Кому, вид операции, касса, сумма"
                  : kind === "transfer"
                    ? "Касса, сумма, комментарий"
                    : "От кого, вид операции, касса, сумма"
              }
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              data-testid="input-journal-search"
            />
          </label>
          <Popover>
            <PopoverTrigger asChild>
              <button type="button" className={cn("ues-btn", chips.length > 0 && "is-active")} data-testid="button-journal-filter">
                Фильтр
                {chips.length > 0 ? <span className="ues-count-badge">{chips.length}</span> : <ChevronDown className="h-3.5 w-3.5 opacity-70" />}
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-[340px] space-y-4 p-4">
              <div>
                <div className="ues-group-title mb-2">Период</div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    className={cn("ues-btn h-7 px-2.5 text-[12px]", !filters.from && !filters.to && "is-active")}
                    onClick={() => setFilters((f) => ({ ...f, from: "", to: "" }))}
                  >
                    Всё время
                  </button>
                  {PERIOD_PRESETS.map((x) => {
                    const r = periodPreset(x.key);
                    return (
                      <button
                        key={x.key}
                        type="button"
                        className={cn("ues-btn h-7 px-2.5 text-[12px]", filters.from === r.from && filters.to === r.to && "is-active")}
                        onClick={() => setFilters((f) => ({ ...f, ...r }))}
                      >
                        {x.label}
                      </button>
                    );
                  })}
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <input
                    type="date"
                    className="ues-input h-8 flex-1"
                    value={filters.from}
                    max={filters.to || undefined}
                    onChange={(e) => setFilters((f) => ({ ...f, from: e.target.value }))}
                    aria-label="С даты"
                  />
                  <span className="text-[var(--ues-muted)]">—</span>
                  <input
                    type="date"
                    className="ues-input h-8 flex-1"
                    value={filters.to}
                    min={filters.from || undefined}
                    onChange={(e) => setFilters((f) => ({ ...f, to: e.target.value }))}
                    aria-label="По дату"
                  />
                </div>
              </div>
              <div>
                <div className="ues-group-title mb-2">Касса</div>
                <select
                  className="ues-input h-8 w-full"
                  value={filters.cashboxId}
                  onChange={(e) => setFilters((f) => ({ ...f, cashboxId: e.target.value }))}
                  aria-label="Касса"
                  data-testid="select-journal-cashbox"
                >
                  <option value="all">Все кассы</option>
                  {cashboxes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              {operationTypes.length > 0 && (
                <div>
                  <div className="ues-group-title mb-2">Вид операции</div>
                  <select
                    className="ues-input h-8 w-full"
                    value={filters.operationType}
                    onChange={(e) => setFilters((f) => ({ ...f, operationType: e.target.value }))}
                    aria-label="Вид операции"
                  >
                    <option value="all">Все виды</option>
                    {operationTypes.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <label className="flex items-center gap-2 text-[13px]">
                <input type="checkbox" checked={showDeleted} onChange={(e) => setShowDeleted(e.target.checked)} data-testid="button-toggle-deleted" />
                Показывать помеченные на удаление
              </label>
            </PopoverContent>
          </Popover>
        </div>

        {chips.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {chips.map((c) => (
              <span key={c.key} className="ues-chip">
                {c.label}
                <button type="button" onClick={c.clear} aria-label={`Убрать фильтр «${c.label}»`}>
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
            <button
              type="button"
              className="text-[12.5px] font-semibold text-[var(--ues-primary-text)] hover:underline"
              onClick={() => {
                setFilters(NO_FILTERS);
                setShowDeleted(false);
              }}
            >
              Сбросить всё
            </button>
          </div>
        )}

        <div ref={tableRef} className="ues-table-wrap max-h-[calc(100vh-230px)]">
          <table className="ues-table ues-cash-journal">
            <thead>
              <tr>
                <th className="w-[150px]">Дата</th>
                {kind === "all" && <th className="w-[60px]">Док.</th>}
                <th>{kind === "transfer" ? "Откуда → куда" : "Касса"}</th>
                <th className="w-[140px]">Сумма</th>
                {kind !== "transfer" && <th>{kind === "expense" ? "Кому" : "Контрагент"}</th>}
                <th>Комментарий</th>
                <th className="w-[180px]">Автор</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr>
                  <td colSpan={colCount} className="ues-muted py-6 text-center">
                    Загрузка…
                  </td>
                </tr>
              )}
              {!isLoading && rows.length === 0 && (
                <tr>
                  <td colSpan={colCount} className="ues-muted py-6 text-center">
                    {chips.length || search.trim() ? "Ничего не найдено. Измените поиск или фильтр." : "Документов пока нет"}
                  </td>
                </tr>
              )}
              {groupByDay(rows, (r) => r.op.date, (r) => (r.op.isDraft ? 0 : parseFloat(r.op.amount))).map((g) => {
                if (g.kind === "day") {
                  return (
                    <DayRow
                      key={`day-${g.date}`}
                      date={g.date}
                      count={g.count}
                      sum={g.sum}
                      colSpan={colCount}
                      showSum={kind !== "all"}
                    />
                  );
                }
                const { op, operationType } = g.item;
                return (
                  <tr
                    key={op.id}
                    className={cn("is-clickable", selected === op.id && "is-selected", op.isDraft && "is-marked-row")}
                    onClick={() => setSelected(op.id)}
                    onDoubleClick={() => open(op.id)}
                    onKeyDown={(e) => e.key === "Enter" && open(op.id)}
                    tabIndex={0}
                    title={op.isDraft ? "Помечен на удаление" : "Двойной щелчок или Enter — открыть"}
                    data-testid={`journal-row-${op.id}`}
                  >
                    <td className="whitespace-nowrap tabular-nums">
                      {op.isDraft && <span className="ues-mark-x mr-1">×</span>}
                      {dateTime(op)}
                    </td>
                    {kind === "all" && (
                      <td>
                        <span className="ues-link-code">{docCode(op)}</span>
                      </td>
                    )}
                    <td className="font-semibold">{cashboxCell(op)}</td>
                    <td className="font-semibold tabular-nums">{amountCell(op)}</td>
                    {kind !== "transfer" && <td>{partyCell(op, operationType)}</td>}
                    <td className="max-w-[360px] truncate" title={op.comment ?? ""}>
                      {op.comment}
                    </td>
                    <td className="truncate">{author}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <Dialog open={receiptOpen && !!selectedRow} onOpenChange={setReceiptOpen}>
        <DialogContent className="max-w-[420px] p-0">
          <DialogHeader className="px-5 pt-5">
            <DialogTitle>Чек</DialogTitle>
          </DialogHeader>
          {selectedRow && (
            <iframe
              ref={receiptRef}
              title="Чек"
              className="mx-5 h-[460px] w-[calc(100%-40px)] rounded-[10px] border border-[var(--ues-border)] bg-white"
              srcDoc={receiptHtml(selectedRow.op, selectedRow.operationType, author)}
            />
          )}
          <DialogFooter className="px-5 pb-5">
            <button type="button" className="ues-btn" onClick={() => setReceiptOpen(false)}>
              Закрыть
            </button>
            <button type="button" className="ues-btn primary" onClick={() => receiptRef.current?.contentWindow?.print()} data-testid="button-receipt-print">
              <Printer className="h-4 w-4" />
              Печатать
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Layout>
  );
}

export function IncomeJournalPage() {
  return <FinanceJournal kind="income" />;
}
export function ExpenseJournalPage() {
  return <FinanceJournal kind="expense" />;
}
export function TransferJournalPage() {
  return <FinanceJournal kind="transfer" />;
}
export function AllOperationsJournalPage() {
  return <FinanceJournal kind="all" />;
}
