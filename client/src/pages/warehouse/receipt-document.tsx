// Документ «Поступление товаров» (ПТ) в стиле УЭС: шапка + таблица строк.
// Ткань вводится в погонных метрах и цене за п.м.; на склад идёт в м² по ширине рулона
// (та же логика, что в прежней форме склада).

import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation, useParams, useSearch } from "wouter";
import { Check, CheckCheck, ChevronDown, Copy, ExternalLink, Loader2, MoreHorizontal, Plus, Printer, RotateCcw, Trash2 } from "lucide-react";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/lib/auth";
import { rublesInWords } from "@/lib/money-words";
import { useReport } from "@/lib/report-query";
import { Layout } from "@/components/layout";
import { fmtDate, fmtMoney, todayKey } from "@/components/ues/report-kit";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { currentFullPath, useWorkspaceTabs } from "@/lib/workspace-tabs";
import { useUnsavedGuard } from "@/lib/unsaved-guard";
import { cn } from "@/lib/utils";
import type { Component, Fabric, Supplier, WarehouseReceipt } from "@shared/schema";
import { fabricQtyM2 } from "@shared/materials";
import type { OrderWithRelations, SystemWithComponents } from "@/pages/orders/types";
import { fabricWidthMeters, fmtQty } from "./common";

interface ReceiptItem {
  itemType: "fabric" | "component";
  fabricId: string | null;
  componentId: string | null;
  quantity: string | null;
  price: string | null;
  total: string | null;
  orderId?: string | null;
}

interface ReceiptWithItems extends WarehouseReceipt {
  items: ReceiptItem[];
}

interface Line {
  key: string;
  itemType: "fabric" | "component";
  itemId: string;
  /** Ткань: погонные метры; комплектующее: количество. */
  qtyInput: string;
  /** Ткань: цена за п.м.; комплектующее: цена за единицу. */
  priceInput: string;
  /** Куплено под этот заказ: он спишет товар по этой цене. Пусто — просто на склад. */
  orderId: string;
  /** Подсказка: сколько п.м. (шт) нужно заказу по расчёту. */
  need?: number;
  /** Исходные значения строки — отправляются без пересчёта, если строку не трогали. */
  original?: { quantity: string; price: string; total: string };
}

const NO_FABRICS: Fabric[] = [];
const NO_SUPPLIERS: Supplier[] = [];
const NO_COMPONENTS: Component[] = [];
const NO_ORDERS: OrderWithRelations[] = [];

let lineSeq = 0;
const newLine = (itemType: Line["itemType"] = "fabric"): Line => ({
  key: `l${++lineSeq}`,
  itemType,
  itemId: "",
  qtyInput: "",
  priceInput: "",
  orderId: "",
});

const num = (v: string) => {
  const n = parseFloat(v.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;

const escapeHtml = (v: string) =>
  v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Каждому поступлению — своя форма: новое всегда открывается пустым. */
export default function ReceiptDocumentPage() {
  const { id } = useParams<{ id?: string }>();
  const search = useSearch();
  return <ReceiptDocument key={!id || id === "new" ? `new?${search}` : id} />;
}

function ReceiptDocument() {
  const { id } = useParams<{ id?: string }>();
  const isNew = !id || id === "new";
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const { close } = useWorkspaceTabs();

  const { data: receipt, isLoading, error } = useQuery<ReceiptWithItems>({
    queryKey: ["/api/warehouse", id],
    enabled: !isNew,
  });
  const { data: suppliers = NO_SUPPLIERS } = useQuery<Supplier[]>({ queryKey: ["/api/suppliers"] });
  const { data: fabrics = NO_FABRICS, isFetched: fabricsFetched } = useQuery<Fabric[]>({ queryKey: ["/api/fabrics"] });
  const { data: components = NO_COMPONENTS } = useQuery<Component[]>({ queryKey: ["/api/components"] });

  const [date, setDate] = useState(todayKey());
  const [supplierId, setSupplierId] = useState("");
  const [comment, setComment] = useState("");
  const [lines, setLines] = useState<Line[]>([newLine()]);
  const [dirty, setDirty] = useState(false);
  const releaseGuard = useUnsavedGuard(dirty);
  const [here] = useState(currentFullPath);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [active, setActive] = useState<string | null>(null);
  const [printOpen, setPrintOpen] = useState(false);
  const [printWithPrices, setPrintWithPrices] = useState(false);
  const printRef = useRef<HTMLIFrameElement>(null);
  const { user } = useAuth();
  // Наш долг поставщику — из «Взаиморасчётов».
  const { data: settlements } = useReport<{ parties: { id: string; kind: string; net: number }[] }>("/api/reports/settlements", {});

  const fabricById = useMemo(() => new Map(fabrics.map((f) => [f.id, f])), [fabrics]);
  const componentById = useMemo(() => new Map(components.map((c) => [c.id, c])), [components]);

  // Загрузка документа в форму: м² → п.м. по ширине рулона.
  const loadedFor = useRef<string | null>(null);
  useEffect(() => {
    // Ждём справочник тканей (нужна ширина рулона), но и пустой справочник — тоже ответ.
    if (!receipt || !fabricsFetched || loadedFor.current === receipt.id) return;
    loadedFor.current = receipt.id;
    setDate(receipt.date);
    setSupplierId(receipt.supplierId ?? "");
    setComment(receipt.comment ?? "");
    setLines(
      receipt.items.map((it) => {
        const qty = parseFloat(it.quantity ?? "0");
        const price = parseFloat(it.price ?? "0");
        const original = { quantity: it.quantity ?? "0", price: it.price ?? "0", total: it.total ?? "0" };
        if (it.itemType === "fabric") {
          const w = fabricWidthMeters(fabricById.get(it.fabricId ?? ""));
          return {
            key: `l${++lineSeq}`,
            itemType: "fabric",
            itemId: it.fabricId ?? "",
            qtyInput: w > 0 ? String(round(qty / w, 2)) : String(qty),
            priceInput: w > 0 ? String(round(price * w, 2)) : String(price),
            orderId: it.orderId ?? "",
            original,
          };
        }
        return {
          key: `l${++lineSeq}`,
          itemType: "component",
          itemId: it.componentId ?? "",
          qtyInput: String(qty),
          priceInput: String(price),
          orderId: it.orderId ?? "",
          original,
        };
      })
    );
    setDirty(false);
  }, [receipt, fabricsFetched, fabricById]);

  // «Поступление под заказ» из заказа: ткани заказа уже в строках, остаётся метраж и цена.
  const search = useSearch();
  const forOrderId = isNew ? new URLSearchParams(search).get("order") : null;
  const { data: orders = NO_ORDERS } = useQuery<OrderWithRelations[]>({ queryKey: ["/api/orders"] });
  const { data: forOrder } = useQuery<OrderWithRelations>({
    queryKey: ["/api/orders", forOrderId, "doc"],
    queryFn: async () => (await apiRequest("GET", `/api/orders/${forOrderId}`)).json(),
    enabled: !!forOrderId,
  });
  const { data: systems } = useQuery<SystemWithComponents[]>({ queryKey: ["/api/systems"], enabled: !!forOrderId });
  const prefilled = useRef(false);
  useEffect(() => {
    if (!forOrder || !systems || !fabricsFetched || prefilled.current) return;
    prefilled.current = true;
    const m2 = new Map<string, number>();
    const goods = new Map<string, number>();
    for (const s of forOrder.sashes ?? []) {
      if (s.fabricId) {
        const qty = fabricQtyM2(num(String(s.width ?? "")), num(String(s.height ?? "")), fabricById.get(s.fabricId)?.fabricType, systems.find((x) => x.id === s.systemId));
        m2.set(s.fabricId, (m2.get(s.fabricId) ?? 0) + qty);
      } else if (s.componentId && !s.systemId) {
        goods.set(s.componentId, (goods.get(s.componentId) ?? 0) + (num(String(s.quantity ?? "")) || 1));
      }
    }
    const next: Line[] = [];
    m2.forEach((qty, itemId) => {
      const w = fabricWidthMeters(fabricById.get(itemId));
      next.push({ ...newLine("fabric"), itemId, orderId: forOrder.id, need: w > 0 ? Math.ceil((qty / w) * 10) / 10 : undefined });
    });
    goods.forEach((qty, itemId) => next.push({ ...newLine("component"), itemId, orderId: forOrder.id, need: qty }));
    setLines(next.length ? next : [{ ...newLine(), orderId: forOrder.id }]);
  }, [forOrder, systems, fabricsFetched, fabricById]);

  // Предлагаем заказы, материалы которых ещё не списаны; уже выбранный показываем всегда.
  const orderOptions = (current: string) => [
    { value: "", label: "На склад" },
    ...orders
      .filter((o) => o.id === current || (!o.deletedAt && !["Готов", "Отгружен"].includes(o.status || "Новый")))
      .sort((a, b) => (b.orderNumber ?? 0) - (a.orderNumber ?? 0))
      .map((o) => ({ value: o.id, label: `№${o.orderNumber}${o.dealer?.fullName ? ` · ${o.dealer.fullName}` : ""}` })),
  ];

  /** Значения строки для склада: количество, цена за единицу хранения, сумма. */
  const computeLine = (l: Line) => {
    if (l.original) return { quantity: l.original.quantity, price: l.original.price, total: l.original.total, ok: true };
    const q = num(l.qtyInput);
    const p = num(l.priceInput);
    if (l.itemType === "fabric") {
      const w = fabricWidthMeters(fabricById.get(l.itemId));
      if (w <= 0) return { quantity: "0", price: "0", total: (q * p).toFixed(2), ok: false };
      return {
        quantity: (q * w).toFixed(2),
        price: (p / w).toFixed(2),
        total: (q * p).toFixed(2),
        ok: true,
      };
    }
    return { quantity: String(q), price: p.toFixed(2), total: (q * p).toFixed(2), ok: true };
  };

  const docTotal = lines.reduce((s, l) => s + parseFloat(computeLine(l).total), 0);

  /** Привязка к заказу количество и цену не меняет — строка уходит без пересчёта. */
  const setLineOrder = (key: string, orderId: string) => {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, orderId } : l)));
    setDirty(true);
  };

  const update = (key: string, patch: Partial<Line>) => {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch, original: undefined } : l)));
    setDirty(true);
    setErrors({});
  };

  const validate = () => {
    const e: Record<string, string> = {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) e.date = "Укажите дату";
    if (!supplierId) e.supplierId = "Выберите поставщика";
    if (lines.length === 0) e.lines = "Добавьте хотя бы одну позицию";
    lines.forEach((l, i) => {
      if (!l.itemId && !l.original) e[`${l.key}:item`] = "Выберите номенклатуру";
      if (num(l.qtyInput) <= 0) e[`${l.key}:qty`] = "Количество больше нуля";
      if (num(l.priceInput) < 0) e[`${l.key}:price`] = "Цена не может быть отрицательной";
      if (l.itemType === "fabric" && l.itemId && fabricWidthMeters(fabricById.get(l.itemId)) <= 0) {
        e[`${l.key}:item`] = "У ткани не указана ширина рулона";
      }
      void i;
    });
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const invalidate = () => {
    for (const k of ["/api/warehouse", "/api/orders", "/api/stock", "/api/suppliers", "/api/reports/balance", "/api/reports/settlements", "/api/dashboard"]) {
      queryClient.invalidateQueries({ queryKey: [k] });
    }
  };

  const save = useMutation({
    mutationFn: async (andClose: boolean) => {
      const body = {
        date,
        supplierId,
        comment: comment || null,
        items: lines.map((l) => {
          const c = computeLine(l);
          return {
            itemType: l.itemType,
            fabricId: l.itemType === "fabric" ? l.itemId || null : null,
            componentId: l.itemType === "component" ? l.itemId || null : null,
            quantity: c.quantity,
            price: c.price,
            total: c.total,
            orderId: l.orderId || null,
          };
        }),
      };
      const res = isNew
        ? await apiRequest("POST", "/api/warehouse", body)
        : await apiRequest("PUT", `/api/warehouse/${id}`, body);
      return { saved: (await res.json()) as WarehouseReceipt, andClose };
    },
    onSuccess: ({ saved, andClose }) => {
      invalidate();
      setDirty(false);
      releaseGuard();
      toast({ title: "Поступление проведено" });
      const onScreen = currentFullPath() === here; // пока сохраняли, могли уйти на другую вкладку
      if (andClose) {
        close(here, { silent: true });
        if (onScreen) navigate("/warehouse");
      } else if (isNew) {
        close(here, { silent: true });
        if (onScreen) navigate(`/warehouse/receipt/${saved.id}`);
      }
    },
    onError: (e: Error) => toast({ title: "Не удалось провести", description: e.message, variant: "destructive" }),
  });

  const marked = !!receipt?.deletedAt;
  // Как в УЭС: поступление только помечается; окончательно — в настройках.
  const remove = useMutation({
    mutationFn: () => apiRequest("POST", `/api/deletions/warehouse-receipts/${id}/${marked ? "restore" : "mark"}`),
    onSuccess: () => {
      invalidate();
      queryClient.invalidateQueries({ queryKey: ["/api/warehouse", id] });
      queryClient.invalidateQueries({ queryKey: ["/api/deletions"] });
      toast({ title: marked ? "Пометка снята" : "Поступление помечено на удаление" });
    },
    onError: (e: Error) => toast({ title: "Ошибка", description: e.message, variant: "destructive" }),
  });

  const submit = (andClose: boolean) => {
    if (save.isPending) return;
    if (validate()) save.mutate(andClose);
  };

  // Кнопки задают вид строки; F12 — ещё одна того же вида, что и текущая.
  const addLine = (itemType?: Line["itemType"]) => {
    const kind = itemType ?? lines.find((l) => l.key === active)?.itemType ?? lines.at(-1)?.itemType ?? "fabric";
    // Приход под заказ: и следующая строка — под него же.
    const line = { ...newLine(kind), orderId: forOrderId ?? "" };
    // В новом документе одна пустая строка уже стоит: другой вид её заменяет, а не добавляется ниже.
    setLines((ls) => {
      const [only] = ls;
      const blank = ls.length === 1 && only.itemType !== kind && !only.itemId && !only.qtyInput && !only.priceInput;
      return blank ? [line] : [...ls, line];
    });
    setActive(line.key);
    setDirty(true);
  };
  const copyLine = (l: Line) => {
    const copy = { ...l, key: `l${++lineSeq}`, original: undefined };
    setLines((ls) => ls.flatMap((x) => (x.key === l.key ? [x, copy] : [x])));
    setDirty(true);
  };
  const removeLine = (key: string) => {
    setLines((ls) => ls.filter((x) => x.key !== key));
    setDirty(true);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (!marked) submit(false);
      } else if (e.key === "F12" && !marked) {
        e.preventDefault();
        addLine();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!isNew && error) {
    return (
      <Layout title="Документ не найден" caption="Склад · Поступление товаров">
        <p className="text-[13px] text-[var(--ues-muted)]">Поступление удалено или принадлежит другому пользователю.</p>
      </Layout>
    );
  }

  const title = isNew ? (forOrder ? `Поступление под заказ №${forOrder.orderNumber}` : "Поступление товаров (новое)") : receipt ? `Поступление товаров от ${fmtDate(receipt.date)}` : "Поступление товаров";
  const busy = save.isPending || remove.isPending;
  const supplier = suppliers.find((x) => x.id === supplierId);
  const party = settlements?.parties.find((p) => p.kind === "supplier" && p.id === supplierId);
  const ourDebt = party ? -party.net : null; // net < 0 — мы должны поставщику
  const needPosted = isNew ? "Сначала проведите поступление" : dirty ? "Сначала проведите изменения" : marked ? "Поступление помечено на удаление" : null;
  const unitOf = (l: Line) => (l.itemType === "fabric" ? "п.м." : componentById.get(l.itemId)?.unit || "шт");
  const nameOf = (l: Line) => (l.itemType === "fabric" ? fabricById.get(l.itemId)?.name : componentById.get(l.itemId)?.name) ?? "—";

  const toPayment = () => {
    const q = new URLSearchParams({
      operationType: "Оплата поставщику",
      amount: docTotal.toFixed(2),
      comment: `Оплата поступления от ${fmtDate(date)}`,
    });
    if (supplierId) q.set("supplierId", supplierId);
    navigate(`/finance/new/expense?${q}`);
  };

  const printHtml = () => {
    const rows = lines
      .map((l, i) => {
        const c = computeLine(l);
        const cells = [String(i + 1), nameOf(l), fmtQty(l.qtyInput.replace(",", ".")), unitOf(l)];
        if (printWithPrices) cells.push(fmtMoney(num(l.priceInput)), fmtMoney(parseFloat(c.total)));
        return `<tr>${cells.map((v, j) => `<td${j === 0 || j >= 2 ? ' class="n"' : ""}>${escapeHtml(v)}</td>`).join("")}</tr>`;
      })
      .join("");
    const head = ["№", "Наименование", "Кол-во", "Ед.", ...(printWithPrices ? ["Цена", "Сумма"] : [])];
    return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>body{font:13px/1.45 system-ui,sans-serif;margin:24px;color:#111}h1{font-size:18px;margin:0 0 10px}
.meta div{margin:2px 0}.meta span{color:#555;display:inline-block;width:110px}
table{width:100%;border-collapse:collapse;margin-top:14px}th,td{border:1px solid #bbb;padding:5px 7px;text-align:left}
th{background:#f3f4f6}.n{text-align:right;white-space:nowrap}.tot{margin-top:10px;text-align:right;font-weight:700}
.w{margin-top:4px;text-align:right;color:#333}.sig{display:flex;gap:40px;margin-top:34px}.sig div{flex:1;border-top:1px solid #999;padding-top:4px;color:#555;font-size:12px}</style>
</head><body><h1>${escapeHtml(title)}</h1>
<div class="meta"><div><span>Поставщик</span>${escapeHtml(supplier?.name ?? "—")}</div><div><span>Склад</span>Основной склад</div>
${comment ? `<div><span>Комментарий</span>${escapeHtml(comment)}</div>` : ""}</div>
<table><thead><tr>${head.map((h, j) => `<th${j === 0 || j >= 2 ? ' class="n"' : ""}>${h}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table>
${printWithPrices ? `<div class="tot">Итого: ${escapeHtml(fmtMoney(docTotal))} ₽</div><div class="w">${escapeHtml(rublesInWords(docTotal))}</div>` : `<div class="tot">Всего наименований: ${lines.length}</div>`}
<div class="sig"><div>Сдал (поставщик)</div><div>Принял (склад)</div></div></body></html>`;
  };

  return (
    <Layout
      title={title}
      caption="Склад · Поступление товаров"
      wide
      actions={
        (isNew || receipt) && (
          <span className={cn("ues-status", isNew && "is-draft", marked && "is-deleted")}>
            {isNew ? "Новый" : marked ? "Помечен на удаление" : "Проведен"}
          </span>
        )
      }
    >
      {!isNew && isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-[var(--ues-muted)]" />
        </div>
      ) : (
        <div className="ues-doc-page space-y-3">
          {/* Панель действий (ErpDocumentCard в УЭС) */}
          <div className="ues-toolbar ues-doc-actions">
            <button type="button" className="ues-btn success" onClick={() => submit(true)} disabled={busy || marked} data-testid="button-post-close">
              {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCheck className="h-4 w-4" />}
              Провести и закрыть
            </button>
            <button type="button" className="ues-btn soft-success" onClick={() => submit(false)} disabled={busy || marked} data-testid="button-post">
              <Check className="h-4 w-4" />
              Провести
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" className="ues-btn" disabled={!!needPosted} title={needPosted ?? "Печатные формы"}>
                  <Printer className="h-4 w-4" />
                  Печать
                  <ChevronDown className="h-3.5 w-3.5 opacity-70" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuItem onClick={() => { setPrintWithPrices(false); setPrintOpen(true); }}>Для склада (без цен)</DropdownMenuItem>
                <DropdownMenuItem onClick={() => { setPrintWithPrices(true); setPrintOpen(true); }}>С ценами</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <span className="ues-toolbar-sep" />
            <button
              type="button"
              className="ues-btn soft-success"
              disabled={!!needPosted}
              title={needPosted ?? "Расходный кассовый ордер: оплата поставщику"}
              onClick={toPayment}
            >
              <span className="ues-action-icon" aria-hidden="true">Р</span>
              К РКО
            </button>
            {!isNew && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" className="ues-btn">
                    Ещё
                    <ChevronDown className="h-3.5 w-3.5 opacity-70" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuItem className={marked ? "" : "text-[var(--ues-danger)]"} disabled={busy || dirty} onClick={() => remove.mutate()}>
                    {marked ? <RotateCcw className="mr-2 h-4 w-4" /> : <Trash2 className="mr-2 h-4 w-4" />}
                    {marked ? "Снять пометку удаления" : "Пометить на удаление"}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <span className="ml-auto text-[12px] text-[var(--ues-muted)]">
              {dirty ? "Есть непроведённые изменения · " : ""}Ctrl+S — провести
            </span>
          </div>

          {marked && (
            <div className="ues-doc-banner">
              Поступление помечено на удаление: оно не участвует в остатках и расчётах. Снимите пометку в «Ещё», чтобы изменить.
            </div>
          )}

          <div className="grid gap-3 lg:grid-cols-2">
            <section className="ues-fieldset">
              <div className="ues-fieldset-title">Основное</div>
              <div className="ues-doc-grid">
                <span className="ues-doc-label">
                  Дата<span className="req"> *</span>
                </span>
                <div>
                  <input
                    type="date"
                    className={cn("ues-input h-8 w-full", errors.date && "is-invalid")}
                    value={date}
                    disabled={marked}
                    onChange={(e) => {
                      setDate(e.target.value);
                      setDirty(true);
                    }}
                  />
                  {errors.date && <small className="text-[12px] text-[var(--ues-danger)]">{errors.date}</small>}
                </div>

                <span className="ues-doc-label">
                  Поставщик<span className="req"> *</span>
                </span>
                <div>
                  <div className="flex gap-1">
                    <div className={cn("min-w-0 flex-1", errors.supplierId && "ues-picker-invalid")} data-testid="select-supplier">
                      <SearchableSelect
                        options={suppliers.filter((x) => !x.deletedAt || x.id === supplierId).map((x) => ({ value: x.id, label: x.name }))}
                        value={supplierId}
                        onValueChange={(v) => {
                          setSupplierId(v);
                          setDirty(true);
                          setErrors({});
                        }}
                        placeholder="Выберите поставщика"
                        searchPlaceholder="Поиск поставщика..."
                        emptyText="Поставщик не найден"
                        disabled={marked}
                        className="h-8"
                      />
                    </div>
                    {supplierId && (
                      <button type="button" className="ues-btn h-8 w-8 !px-0" title="Открыть карточку поставщика" onClick={() => navigate(`/lists/suppliers/${supplierId}`)}>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  {errors.supplierId && <small className="text-[12px] text-[var(--ues-danger)]">{errors.supplierId}</small>}
                </div>
              </div>
            </section>

            <section className="ues-fieldset">
              <div className="ues-fieldset-title">Исполнение</div>
              <div className="ues-doc-grid">
                <span className="ues-doc-label">Склад</span>
                <div className="ues-input ues-readonly h-8">Основной склад</div>

                <span className="ues-doc-label">Статус</span>
                <div className="ues-input ues-readonly h-8 font-semibold">{isNew ? "Новый" : marked ? "Помечен на удаление" : "Проведен"}</div>
              </div>
            </section>
          </div>

          {/* Итоги (как ues-customer-order-summary) */}
          <div className="ues-doc-summary">
            <div>
              <span>Сумма документа</span>
              <strong className="tabular-nums">{fmtMoney(docTotal)}</strong>
            </div>
            <div>
              <span>Позиций</span>
              <b className="tabular-nums">{lines.length}</b>
            </div>
            <div>
              <span>Наш долг поставщику</span>
              <b className={cn("tabular-nums", ourDebt != null && ourDebt > 0 && "text-[var(--ues-danger)]")}>
                {ourDebt == null ? "—" : ourDebt < 0 ? `аванс ${fmtMoney(-ourDebt)}` : fmtMoney(ourDebt)}
              </b>
            </div>
            {errors.lines && <span className="font-semibold !text-[var(--ues-danger)]">{errors.lines}</span>}
          </div>

          {/* Табличная часть (ues-erp-lines) */}
          <section className="ues-erp-lines">
            <div className="ues-erp-lines-toolbar">
              <button type="button" className="ues-btn h-8" disabled={marked} onClick={() => addLine("fabric")} data-testid="button-add-fabric">
                <Plus className="h-4 w-4" />
                Добавить ткань
              </button>
              <button type="button" className="ues-btn h-8" disabled={marked} onClick={() => addLine("component")} data-testid="button-add-component">
                <Plus className="h-4 w-4" />
                Добавить комплектующее
              </button>
              <span className="text-[12px] text-[var(--ues-muted)]">Ткань — в погонных метрах и цене за п.м., на склад поступает в м² по ширине рулона. F12 — ещё одна строка того же вида.</span>
            </div>
            <div className="ues-table-wrap">
              <table className="ues-table ues-lines-table ues-receipt-lines">
                <colgroup>
                  <col style={{ width: 36 }} />
                  <col />
                  <col style={{ width: 140 }} />
                  <col style={{ width: 110 }} />
                  <col style={{ width: 48 }} />
                  <col style={{ width: 96 }} />
                  <col style={{ width: 104 }} />
                  <col style={{ width: 90 }} />
                  <col style={{ width: 36 }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>№</th>
                    <th>Номенклатура</th>
                    <th title="Заказ спишет этот товар по его цене, без усреднения">Под заказ</th>
                    <th className="text-right">Количество</th>
                    <th>Ед.</th>
                    <th className="text-right">Цена</th>
                    <th className="text-right">Сумма</th>
                    <th className="text-right">На склад</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, i) => {
                    const c = computeLine(l);
                    const fabric = l.itemType === "fabric" ? fabricById.get(l.itemId) : undefined;
                    const w = fabricWidthMeters(fabric);
                    const itemErr = errors[`${l.key}:item`];
                    return (
                      <tr
                        key={l.key}
                        className={cn("ues-line", active === l.key && "is-active-line")}
                        onFocusCapture={() => setActive(l.key)}
                        onClick={() => setActive(l.key)}
                      >
                        <td className="ues-muted tabular-nums">{i + 1}</td>
                        <td>
                          <div className="flex items-center gap-2">
                            <span className={cn("ues-kind-tag", l.itemType === "fabric" ? "is-fabric" : "is-component")}>
                              {l.itemType === "fabric" ? "ткань" : "компл."}
                            </span>
                            <div className={cn("min-w-0 flex-1", itemErr && "ues-picker-invalid")} title={itemErr} data-testid={`select-line-item-${i}`}>
                              <SearchableSelect
                                options={((l.itemType === "fabric" ? fabrics : components) as (Fabric | Component)[])
                                  .filter((it) => !it.deletedAt || it.id === l.itemId)
                                  .map((it) => ({ value: it.id, label: it.name }))}
                                value={l.itemId}
                                onValueChange={(v) => update(l.key, { itemId: v })}
                                placeholder="Выберите"
                                searchPlaceholder="Поиск..."
                                emptyText="Не найдено"
                                disabled={marked}
                                className="ues-cell-select"
                              />
                            </div>
                          </div>
                        </td>
                        <td data-testid={`select-line-order-${i}`}>
                          <SearchableSelect
                            options={orderOptions(l.orderId)}
                            value={l.orderId}
                            onValueChange={(v) => setLineOrder(l.key, v)}
                            placeholder="На склад"
                            searchPlaceholder="Номер или дилер"
                            emptyText="Не найдено"
                            disabled={marked}
                            className="ues-cell-select"
                          />
                        </td>
                        <td>
                          <input
                            inputMode="decimal"
                            className={cn("ues-cell-input text-right font-semibold", errors[`${l.key}:qty`] && "is-invalid")}
                            title={errors[`${l.key}:qty`]}
                            value={l.qtyInput}
                            placeholder={l.need ? `нужно ≈ ${fmtQty(l.need)}` : "0"}
                            disabled={marked}
                            onChange={(e) => update(l.key, { qtyInput: e.target.value.replace(/[^\d,.]/g, "") })}
                            data-testid={`input-line-qty-${i}`}
                          />
                        </td>
                        <td className="ues-muted">{unitOf(l)}</td>
                        <td>
                          <input
                            inputMode="decimal"
                            className={cn("ues-cell-input text-right", errors[`${l.key}:price`] && "is-invalid")}
                            title={errors[`${l.key}:price`]}
                            value={l.priceInput}
                            placeholder="0,00"
                            disabled={marked}
                            onChange={(e) => update(l.key, { priceInput: e.target.value.replace(/[^\d,.]/g, "") })}
                            data-testid={`input-line-price-${i}`}
                          />
                        </td>
                        <td className="text-right font-semibold tabular-nums">{fmtMoney(parseFloat(c.total))}</td>
                        <td className="text-right tabular-nums ues-muted" title={fabric && w > 0 ? `Ширина рулона ${fmtQty(w)} м` : undefined}>
                          {l.itemType === "fabric"
                            ? c.ok && l.itemId
                              ? `${fmtQty(c.quantity)} м²`
                              : "—"
                            : `${fmtQty(c.quantity)} ${unitOf(l)}`}
                        </td>
                        <td>
                          {!marked && (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <button type="button" className="ues-cell-icon" aria-label="Действия со строкой">
                                  <MoreHorizontal className="h-4 w-4" />
                                </button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem onClick={() => copyLine(l)}>
                                  <Copy className="mr-2 h-4 w-4" />
                                  Скопировать строку
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem className="text-[var(--ues-danger)]" onClick={() => removeLine(l.key)}>
                                  <Trash2 className="mr-2 h-4 w-4" />
                                  Удалить строку
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {lines.length === 0 && (
                    <tr>
                      <td colSpan={9} className="ues-muted py-4 text-center">
                        Добавьте ткань или комплектующее кнопками выше
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="ues-erp-total">
              Итого: <b>{fmtMoney(docTotal)}</b>
            </div>
          </section>

          <div className="ues-doc-footer">
            <label>
              <span className="ues-doc-label">Комментарий</span>
              <textarea
                className="ues-input min-h-[34px] py-1.5"
                rows={2}
                value={comment}
                disabled={marked}
                onChange={(e) => {
                  setComment(e.target.value);
                  setDirty(true);
                }}
                placeholder="Например: счёт №123 от поставщика"
              />
            </label>
            <label>
              <span className="ues-doc-label">Автор</span>
              <div className="ues-input ues-readonly h-8">{user?.name || user?.email || "—"}</div>
            </label>
          </div>
        </div>
      )}

      <Dialog open={printOpen} onOpenChange={setPrintOpen}>
        <DialogContent className="max-w-[860px] p-0">
          <DialogHeader className="px-5 pt-5">
            <DialogTitle>Печать: {printWithPrices ? "с ценами" : "для склада"}</DialogTitle>
          </DialogHeader>
          <div className="flex gap-1.5 px-5">
            <button type="button" className={cn("ues-btn h-8", !printWithPrices && "is-active")} onClick={() => setPrintWithPrices(false)}>
              Для склада
            </button>
            <button type="button" className={cn("ues-btn h-8", printWithPrices && "is-active")} onClick={() => setPrintWithPrices(true)}>
              С ценами
            </button>
          </div>
          {printOpen && (
            <iframe
              ref={printRef}
              title="Печатная форма"
              className="mx-5 h-[480px] w-[calc(100%-40px)] rounded-[10px] border border-[var(--ues-border)] bg-white"
              srcDoc={printHtml()}
            />
          )}
          <DialogFooter className="px-5 pb-5">
            <button type="button" className="ues-btn" onClick={() => setPrintOpen(false)}>
              Закрыть
            </button>
            <button type="button" className="ues-btn primary" onClick={() => printRef.current?.contentWindow?.print()}>
              <Printer className="h-4 w-4" />
              Печатать
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Layout>
  );
}
