// «Корректировка касс» — как «Корректировка остатка денег» в УЭС: собственник вводит,
// сколько денег в кассе на самом деле, программа проводит документ на разницу.

import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Layout } from "@/components/layout";
import { fmtMoney } from "@/components/ues/report-kit";
import { ConfirmDialog } from "@/pages/directories/confirm";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { cn } from "@/lib/utils";

interface CashData {
  cashboxes: { id: string; name: string; balance: number }[];
  adjustments: {
    id: string;
    date: string;
    createdAt: string | null;
    cashbox: string;
    amount: number;
    comment: string | null;
    cancelled: boolean;
  }[];
}

const KEY = "/api/cash-adjustments";

/** «12 500,50» → 12500.5; пусто → null; не число → NaN. */
function parseMoney(v: string): number | null {
  const s = v.replace(/\s/g, "").replace(",", ".");
  if (!s) return null;
  return /^-?\d+(\.\d{1,2})?$/.test(s) ? Number(s) : NaN;
}

const signed = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${fmtMoney(Math.abs(v))}`;

const fmtDate = (d: string) => d.split("-").reverse().join(".");

function refreshMoney() {
  for (const k of [
    KEY,
    "/api/cashboxes",
    "/api/finance",
    "/api/dashboard",
    "/api/reports/cash-total",
    "/api/reports/cash-flow",
    "/api/reports/balance",
    "/api/deletions",
  ]) {
    queryClient.invalidateQueries({ queryKey: [k] });
  }
}

export default function CashAdjustmentsPage() {
  const { toast } = useToast();
  const { data, isLoading, error } = useQuery<CashData>({ queryKey: [KEY], refetchOnMount: "always" });
  const [actual, setActual] = useState<Record<string, string>>({});
  const [comment, setComment] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [toCancel, setToCancel] = useState<CashData["adjustments"][number] | null>(null);

  const boxes = data?.cashboxes ?? [];
  const lines = boxes.map((b) => {
    const value = parseMoney(actual[b.id] ?? "");
    const diff = value === null || Number.isNaN(value) ? null : Math.round((value - b.balance) * 100) / 100;
    return { ...b, value, diff, invalid: Number.isNaN(value) };
  });
  const changed = lines.filter((l) => l.diff);

  const save = useMutation({
    mutationFn: () =>
      apiRequest("POST", KEY, {
        comment: comment.trim(),
        items: changed.map((l) => ({ cashboxId: l.id, actual: l.value, expected: l.balance })),
      }),
    onSuccess: () => {
      refreshMoney();
      setActual({});
      setComment("");
      setFormError(null);
      toast({ title: "Остаток исправлен" });
    },
    onError: (e: Error) => {
      queryClient.invalidateQueries({ queryKey: [KEY] });
      setFormError(e.message);
    },
  });

  const cancel = useMutation({
    mutationFn: (id: string) => apiRequest("POST", `/api/deletions/finance/${id}/mark`),
    onSuccess: () => {
      refreshMoney();
      toast({ title: "Корректировка отменена" });
    },
    onError: (e: Error) => toast({ title: "Не получилось", description: e.message, variant: "destructive" }),
    onSettled: () => setToCancel(null),
  });

  const submit = () => {
    const bad = lines.find((l) => l.invalid);
    if (bad) return setFormError(`Проверьте сумму в кассе «${bad.name}»`);
    if (!changed.length) return setFormError("Впишите фактический остаток, который отличается от программы");
    if (!comment.trim()) return setFormError("Укажите причину");
    setFormError(null);
    save.mutate();
  };

  return (
    <Layout title="Корректировка касс" caption="Настройки системы">
      <div className="max-w-[1000px] space-y-5">
        <p className="text-[13px] text-[var(--ues-muted)]">
          Впишите, сколько денег в кассе на самом деле. Программа исправит остаток на разницу. На прибыль это не влияет.
        </p>
        {error && <div className="text-[13px] text-[var(--ues-danger)]">{(error as Error).message}</div>}

        <div className="ues-table-wrap">
          <table className="ues-table !min-w-0 max-sm:[&_td]:!px-1.5 max-sm:[&_th]:!px-1.5 max-sm:[&_th]:whitespace-normal">
            <thead>
              <tr>
                <th>Касса</th>
                <th className="num sm:w-[190px]">В программе</th>
                <th className="num sm:w-[210px]">На самом деле</th>
                <th className="num sm:w-[170px]">Разница</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr>
                  <td colSpan={4} className="ues-muted py-6 text-center">Загрузка…</td>
                </tr>
              )}
              {data && !boxes.length && (
                <tr>
                  <td colSpan={4} className="ues-muted py-6 text-center">Касс пока нет. Добавьте их в справочнике «Кассы».</td>
                </tr>
              )}
              {lines.map((l) => (
                <tr key={l.id}>
                  <td className="font-semibold">{l.name}</td>
                  <td className={cn("num", l.balance < 0 && "ues-neg")} data-testid={`cash-balance-${l.id}`}>{fmtMoney(l.balance)}</td>
                  <td className="num">
                    <input
                      className="ues-input h-9 w-full min-w-[84px] !px-2 text-right font-semibold"
                      inputMode="decimal"
                      aria-label={`Сколько на самом деле: ${l.name}`}
                      value={actual[l.id] ?? ""}
                      onChange={(e) => {
                        const v = e.target.value;
                        setActual((s) => ({ ...s, [l.id]: v }));
                        setFormError(null);
                      }}
                      data-testid={`input-cash-actual-${l.id}`}
                    />
                  </td>
                  <td className={cn("num font-semibold", l.diff && (l.diff > 0 ? "ues-pos" : "ues-neg"))}>
                    {l.invalid ? "Проверьте сумму" : l.diff === null ? "—" : l.diff === 0 ? "Сходится" : signed(l.diff)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <label className="flex min-w-[260px] flex-1 flex-col gap-1">
            <span className="ues-field-label">Причина</span>
            <input
              className="ues-input h-9"
              value={comment}
              onChange={(e) => {
                setComment(e.target.value);
                setFormError(null);
              }}
              placeholder="Например: пересчитали наличные"
              data-testid="input-cash-comment"
            />
          </label>
          <button
            type="button"
            className="ues-btn success h-9"
            onClick={submit}
            disabled={save.isPending || !data}
            data-testid="button-cash-submit"
          >
            {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Исправить остаток
          </button>
        </div>
        {formError && <div className="text-[13px] text-[var(--ues-danger)]" role="alert">{formError}</div>}

        <div>
          <h2 className="ues-group-title mb-2">Прошлые корректировки</h2>
          <div className="ues-table-wrap">
            <table className="ues-table">
              <thead>
                <tr>
                  <th className="w-[110px]">Дата</th>
                  <th>Касса</th>
                  <th className="num w-[150px]">Изменение</th>
                  <th>Причина</th>
                  <th className="w-[120px]" />
                </tr>
              </thead>
              <tbody>
                {data && !data.adjustments.length && (
                  <tr>
                    <td colSpan={5} className="ues-muted py-6 text-center">Корректировок пока не было</td>
                  </tr>
                )}
                {data?.adjustments.map((a) => (
                  <tr key={a.id} className={cn(a.cancelled && "ues-muted")} data-testid={`cash-adjustment-${a.id}`}>
                    <td className="tabular-nums">{fmtDate(a.date)}</td>
                    <td>{a.cashbox}</td>
                    <td className={cn("num font-semibold", a.cancelled ? "line-through" : a.amount > 0 ? "ues-pos" : "ues-neg")}>
                      {signed(a.amount)}
                    </td>
                    <td>{a.comment}</td>
                    <td className="text-right">
                      {a.cancelled ? (
                        "Отменена"
                      ) : (
                        <button type="button" className="ues-btn" onClick={() => setToCancel(a)}>
                          Отменить
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      <ConfirmDialog
        open={!!toCancel}
        title="Отменить корректировку?"
        text={
          toCancel
            ? `Остаток кассы «${toCancel.cashbox}» изменится на ${signed(-toCancel.amount)}.`
            : ""
        }
        confirmLabel="Отменить корректировку"
        onConfirm={() => toCancel && !cancel.isPending && cancel.mutate(toCancel.id)}
        onCancel={() => setToCancel(null)}
      />
    </Layout>
  );
}
