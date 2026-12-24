// Печать денежных документов. Оплата от дилера — квитанция как в УЭС (CashReceiptPrint.jsx):
// внизу в красной рамке остаток долга с ожидаемыми отгрузками. Остальные документы — чек 80 мм.

import { useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Printer } from "lucide-react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fmtDate, fmtMoney, todayKey } from "@/components/ues/report-kit";
import { useAuth } from "@/lib/auth";
import { rublesInWords } from "@/lib/money-words";
import type { FinanceOperation } from "@shared/schema";

export interface EnrichedOperation extends FinanceOperation {
  dealer?: { fullName: string } | null;
  supplier?: { name: string } | null;
  cashbox?: { name: string } | null;
  fromCashbox?: { name: string } | null;
  toCashbox?: { name: string } | null;
  expenseType?: { name: string; operationType: string | null } | null;
}

export function counterparty(op: EnrichedOperation) {
  return op.dealer?.fullName ?? op.supplier?.name ?? null;
}

const timeFmt = new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit" });
const localKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** «30.11.2026, 16:51» — время показываем, только если документ создан в тот же день, что и датирован. */
export function dateTime(op: EnrichedOperation) {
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

/** Чек остальных денежных документов (печатная форма в духе кассового чека, ширина 80 мм). */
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

const money2 = (v: number) =>
  v.toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Квитанция дилеру. debt — его долг сейчас, эта оплата в нём уже учтена; минус — заплатил вперёд. */
function dealerReceiptHtml(op: EnrichedOperation, organization: string, debt: number) {
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Квитанция</title>
<style>
@page{margin:8mm}
*{box-sizing:border-box}body{margin:0;color:#111;background:#fff;font:10pt/1.2 Arial,sans-serif}
article{width:94mm;max-width:100%;margin:0 auto;padding:3mm;border:.25mm solid #aeb4bc}
header{text-align:center}header strong{display:block;padding-bottom:1mm;border-bottom:.25mm solid #111;font-size:11pt}
header small{display:block;margin-top:.5mm;font-size:7.5pt}h1{margin:.5mm 0 4mm;font-size:13pt;line-height:1}
p{margin:0}.n{text-align:center;margin-bottom:2mm}
.d{width:58%;margin:0 0 5mm auto;padding-bottom:1mm;border-bottom:.25mm solid #111;text-align:center}
.f{margin:0 1mm 4mm}.f b{display:block;margin-top:1mm;word-break:break-word}
.r{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:end;gap:4mm;padding:1mm;border-bottom:.25mm solid #111}
.r strong{white-space:nowrap;font-size:11pt}
.debt{margin-top:1.5mm;border:.5mm solid #d93434;-webkit-print-color-adjust:exact;print-color-adjust:exact}.debt .r{border-bottom:0}
.a{width:56%;margin:3mm 0 4mm auto;padding-bottom:1mm;border-bottom:.25mm solid #111;text-align:center}
.x{color:#b42318;font-weight:700;text-align:center;margin-bottom:2mm}
</style></head><body><article>
${op.isDraft ? '<div class="x">ПОМЕЧЕН НА УДАЛЕНИЕ</div>' : ""}
<header><strong>${escapeHtml(organization)}</strong><small>организация</small><h1>КВИТАНЦИЯ</h1></header>
<p class="n">к приходному кассовому ордеру</p>
<p class="d">от <b>${escapeHtml(fmtDate(op.date))}</b></p>
<div class="f">Принято от<b>${escapeHtml(counterparty(op) ?? "—")}</b></div>
<div class="r"><span>Оплаченная сумма:</span><strong>${money2(parseFloat(op.amount))}</strong></div>
<div class="debt"><div class="r"><span>Общий долг клиента с ожидаемыми отгрузками:</span><strong>${money2(debt)}</strong></div></div>
<p class="a">на дату: <b>${escapeHtml(fmtDate(todayKey()))}</b></p>
<p><b>М.П. (штампа)</b></p>
</article></body></html>`;
}

export function ReceiptDialog({
  op,
  operationType,
  open,
  onOpenChange,
}: {
  op: EnrichedOperation;
  operationType: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { user } = useAuth();
  const frame = useRef<HTMLIFrameElement>(null);
  const author = user?.name || user?.email || "—";
  const forDealer = op.type === "income" && !!op.dealerId && operationType === "Оплата от покупателя";

  // Долг каждый раз берём свежий: сохранённый в браузере мог устареть, а бумага уходит клиенту.
  const { data: balance, isFetching, isError } = useQuery<number>({
    queryKey: ["/api/dealers", "receipt-balance", op.dealerId],
    queryFn: async () => {
      const res = await fetch("/api/dealers", { credentials: "include" });
      if (!res.ok) throw new Error();
      const dealer = ((await res.json()) as { id: string; balance: number }[]).find((d) => d.id === op.dealerId);
      if (!dealer) throw new Error();
      return dealer.balance;
    },
    enabled: open && forDealer,
    staleTime: 0,
    gcTime: 0,
  });

  const title = forDealer ? "Квитанция" : "Чек";
  const html = !forDealer
    ? receiptHtml(op, operationType, author)
    : isFetching || isError || balance === undefined
      ? null
      : dealerReceiptHtml(op, author, 0 - balance); // в справочнике минус — дилер должен нам

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[440px] p-0">
        <DialogHeader className="px-5 pt-5">
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {html ? (
          <iframe
            ref={frame}
            title={title}
            className={`mx-5 w-[calc(100%-40px)] rounded-[10px] border border-[var(--ues-border)] bg-white ${forDealer ? "h-[min(400px,68vh)]" : "h-[460px]"}`}
            srcDoc={html}
          />
        ) : (
          <div className="flex h-[200px] items-center justify-center px-5 text-center text-[13px] text-[var(--ues-muted)]">
            {isError && !isFetching ? (
              "Не удалось узнать долг дилера. Закройте окно и попробуйте ещё раз."
            ) : (
              <Loader2 className="h-6 w-6 animate-spin" />
            )}
          </div>
        )}
        <DialogFooter className="px-5 pb-5">
          <button type="button" className="ues-btn" onClick={() => onOpenChange(false)}>
            Закрыть
          </button>
          <button
            type="button"
            className="ues-btn primary"
            disabled={!html}
            onClick={() => frame.current?.contentWindow?.print()}
            data-testid="button-receipt-print"
          >
            <Printer className="h-4 w-4" />
            Печатать
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
