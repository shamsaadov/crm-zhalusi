// Табло цеха — планшет в цеху, как табло производства в УЭС.
// Вход по коду подключения (выдаёт собственник в «Настройки → Сотрудники и доступ»),
// код хранится на планшете. Видно только изделия в работе и кнопки «Готов».

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, CheckCheck, Loader2, RefreshCw, RotateCcw, WifiOff } from "lucide-react";
import { cn } from "@/lib/utils";

const CODE_KEY = "crm-shop-code";
const NAME_KEY = "crm-shop-name";
const REFRESH_MS = 10_000;

interface Row {
  id: string;
  orderId: string;
  width: string;
  height: string;
  controlSide: string | null;
  roomName: string | null;
  productionStatus: "in_work" | "ready";
  sentAt: string | null;
  readyAt: string | null;
  readyBy: string | null;
  systemName: string | null;
  fabricName: string | null;
  fabricType: string | null;
  fabricColor: string;
  systemColor: string;
  orderNumber: number;
  priority: string;
  comment: string | null;
  dealerName: string | null;
}

interface OrderCard {
  orderId: string;
  orderNumber: number;
  priority: string;
  dealerName: string | null;
  comment: string | null;
  sentAt: string | null;
  work: Row[];
  ready: Row[];
}

const PRIORITY_RANK: Record<string, number> = { Срочно: 0, "К утру": 1, Обычно: 2 };

const cm = (v: string) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? String(Math.round(n * 100) / 100).replace(".", ",") : v;
};
const time = (v: string | null) =>
  v ? new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(v)) : "";

class ShopError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

async function shopFetch<T>(code: string, url: string, method = "GET"): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { method, headers: { "X-Shop-Code": code }, credentials: "omit" });
  } catch {
    throw new ShopError("Нет связи с сервером", 0);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ShopError(body?.errors?.join("\n") || body?.message || "Ошибка", res.status);
  return body as T;
}

export default function ShopBoardPage() {
  const [code, setCode] = useState(() => localStorage.getItem(CODE_KEY) || "");
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) || "");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    document.title = "Табло цеха";
  }, []);

  const disconnect = (message: string) => {
    localStorage.removeItem(CODE_KEY);
    localStorage.removeItem(NAME_KEY);
    setCode("");
    setNotice(message);
  };

  if (!code) {
    return (
      <ConnectScreen
        notice={notice}
        onConnected={(c, n) => {
          localStorage.setItem(CODE_KEY, c);
          localStorage.setItem(NAME_KEY, n);
          setName(n);
          setNotice("");
          setCode(c);
        }}
      />
    );
  }
  return <Board code={code} name={name} onRevoked={() => disconnect("Табло отключено или код заменён. Введите новый код.")} />;
}

// ---------- Ввод кода ----------

function ConnectScreen({ notice, onConnected }: { notice: string; onConnected: (code: string, name: string) => void }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/shop/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: value }),
        credentials: "omit",
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.message || "Код не подходит");
      onConnected(value.trim().toUpperCase(), body.name || "Табло цеха");
    } catch (err) {
      setError(err instanceof TypeError ? "Нет связи с сервером" : (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#eef2f7] p-6">
      <form onSubmit={submit} className="w-full max-w-md rounded-2xl bg-white p-8 shadow-lg">
        <div className="mb-1 text-[26px] font-bold text-[#1d2939]">Табло цеха</div>
        <p className="mb-6 text-[15px] text-[#667085]">Введите код подключения. Его выдаёт собственник в «Настройки → Сотрудники и доступ».</p>
        {notice && <div className="mb-4 rounded-lg bg-[#fff4e5] px-4 py-3 text-[15px] text-[#8a4b00]">{notice}</div>}
        <input
          value={value}
          onChange={(e) => setValue(e.target.value.toUpperCase())}
          placeholder="XXXX-XXXX-XXXX"
          autoFocus
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          className="mb-3 h-16 w-full rounded-xl border-2 border-[#d0d5dd] text-center font-mono text-[26px] font-bold tracking-[0.12em] outline-none focus:border-[#2f6fde]"
        />
        {error && <div className="mb-3 text-[15px] text-[#d92d20]">{error}</div>}
        <button
          type="submit"
          disabled={busy || value.replace(/[^A-Z0-9]/gi, "").length < 8}
          className="flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-[#2f6fde] text-[18px] font-semibold text-white disabled:opacity-50"
        >
          {busy && <Loader2 className="h-5 w-5 animate-spin" />}
          Подключить
        </button>
      </form>
    </div>
  );
}

// ---------- Табло ----------

function Board({ code, name, onRevoked }: { code: string; name: string; onRevoked: () => void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [offline, setOffline] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<{ text: string; bad?: boolean } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>();
  const revokedRef = useRef(onRevoked);
  revokedRef.current = onRevoked;

  const show = (text: string, bad = false) => {
    setToast({ text, bad });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), bad ? 8000 : 3000);
  };

  const load = useCallback(async () => {
    try {
      const data = await shopFetch<Row[]>(code, "/api/production");
      setRows(data);
      setOffline(false);
      setUpdatedAt(new Date());
    } catch (e) {
      if (e instanceof ShopError && e.status === 401) return revokedRef.current();
      setOffline(true);
    }
  }, [code]);

  useEffect(() => {
    load();
    const t = setInterval(load, REFRESH_MS);
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  const act = async (key: string, url: string, done: string) => {
    if (busy.has(key)) return;
    setBusy((b) => new Set(b).add(key));
    try {
      const r = await shopFetch<{ orderReady?: boolean }>(code, url, "POST");
      show(r?.orderReady ? "Заказ готов полностью" : done);
      await load();
    } catch (e) {
      if (e instanceof ShopError && e.status === 401) return revokedRef.current();
      show((e as Error).message, true);
    } finally {
      setBusy((b) => {
        const n = new Set(b);
        n.delete(key);
        return n;
      });
    }
  };

  const cards = useMemo(() => {
    const map = new Map<string, OrderCard>();
    for (const r of rows ?? []) {
      let c = map.get(r.orderId);
      if (!c) {
        c = { orderId: r.orderId, orderNumber: r.orderNumber, priority: r.priority, dealerName: r.dealerName, comment: r.comment, sentAt: r.sentAt, work: [], ready: [] };
        map.set(r.orderId, c);
      }
      if (r.productionStatus === "in_work") c.work.push(r);
      else c.ready.push(r);
      if (r.sentAt && (!c.sentAt || r.sentAt < c.sentAt)) c.sentAt = r.sentAt;
    }
    return Array.from(map.values())
      .filter((c) => c.work.length > 0)
      .sort(
        (a, b) =>
          (PRIORITY_RANK[a.priority] ?? 3) - (PRIORITY_RANK[b.priority] ?? 3) ||
          (a.sentAt ?? "").localeCompare(b.sentAt ?? "") ||
          a.orderNumber - b.orderNumber,
      );
  }, [rows]);

  const inWork = cards.reduce((s, c) => s + c.work.length, 0);
  const urgent = cards.filter((c) => c.priority === "Срочно").length;

  return (
    <div className="min-h-screen bg-[#eef2f7] text-[#1d2939]">
      <header className="sticky top-0 z-10 flex flex-wrap items-center gap-x-6 gap-y-2 bg-[#1f3a5f] px-5 py-3 text-white shadow">
        <div className="text-[22px] font-bold">{name || "Табло цеха"}</div>
        <div className="text-[17px]">
          В работе: <b>{inWork}</b> изд. · заказов <b>{cards.length}</b>
          {urgent > 0 && (
            <span className="ml-3 rounded-md bg-[#d92d20] px-2 py-0.5 font-semibold">Срочных: {urgent}</span>
          )}
        </div>
        <div className="ml-auto flex items-center gap-3 text-[14px] text-white/80">
          {updatedAt && <span>обновлено {updatedAt.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}</span>}
          <button type="button" onClick={load} className="flex h-11 items-center gap-2 rounded-lg bg-white/15 px-4 text-[16px] font-semibold text-white active:bg-white/25">
            <RefreshCw className="h-5 w-5" /> Обновить
          </button>
        </div>
      </header>

      {offline && (
        <div className="flex items-center gap-2 bg-[#fff4e5] px-5 py-3 text-[16px] font-semibold text-[#8a4b00]">
          <WifiOff className="h-5 w-5" /> Нет связи с сервером. Показаны последние данные, табло пробует снова.
        </div>
      )}

      <main className="p-4">
        {rows === null ? (
          <div className="flex items-center gap-3 p-10 text-[18px] text-[#667085]">
            <Loader2 className="h-6 w-6 animate-spin" /> Загрузка…
          </div>
        ) : cards.length === 0 ? (
          <div className="p-16 text-center text-[22px] text-[#667085]">Всё сделано — изделий в работе нет</div>
        ) : (
          <div className="grid gap-4 xl:grid-cols-2">
            {cards.map((c) => (
              <OrderCardView key={c.orderId} card={c} busy={busy} act={act} />
            ))}
          </div>
        )}
      </main>

      {toast && (
        <div
          className={cn(
            "fixed bottom-6 left-1/2 z-20 max-w-[90vw] -translate-x-1/2 whitespace-pre-line rounded-xl px-6 py-4 text-[18px] font-semibold text-white shadow-xl",
            toast.bad ? "bg-[#d92d20]" : "bg-[#079455]",
          )}
          onClick={() => setToast(null)}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}

function OrderCardView({
  card: c,
  busy,
  act,
}: {
  card: OrderCard;
  busy: Set<string>;
  act: (key: string, url: string, done: string) => void;
}) {
  const total = c.work.length + c.ready.length;
  const urgent = c.priority === "Срочно";
  const morning = c.priority === "К утру";
  return (
    <section className={cn("overflow-hidden rounded-2xl border-2 bg-white shadow-sm", urgent ? "border-[#d92d20]" : morning ? "border-[#f79009]" : "border-transparent")}>
      <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3", urgent ? "bg-[#fef3f2]" : morning ? "bg-[#fffaeb]" : "bg-[#f8fafc]")}>
        <div className="text-[26px] font-bold">№ {c.orderNumber}</div>
        {c.priority !== "Обычно" && (
          <span className={cn("rounded-md px-2.5 py-1 text-[15px] font-bold text-white", urgent ? "bg-[#d92d20]" : "bg-[#f79009]")}>{c.priority}</span>
        )}
        <div className="min-w-0 flex-1 truncate text-[17px] text-[#475467]">{c.dealerName || "Розница"}</div>
        <div className="text-[16px] font-semibold text-[#475467]">
          готово {c.ready.length} из {total}
        </div>
      </div>
      {c.comment && <div className="border-t border-[#eaecf0] bg-[#fffbea] px-5 py-2 text-[16px]">💬 {c.comment}</div>}
      <ul className="divide-y divide-[#eaecf0]">
        {c.work.map((r) => (
          <li key={r.id} className="flex items-center gap-4 px-5 py-3">
            <div className="min-w-0 flex-1">
              <div className="text-[22px] font-bold tabular-nums">
                {cm(r.width)} × {cm(r.height)}
                {r.controlSide && <span className="ml-3 text-[17px] font-semibold text-[#475467]">упр. {r.controlSide}</span>}
              </div>
              <div className="text-[16px] text-[#475467]">
                {[r.roomName, r.systemName && `${r.systemName}${r.systemColor ? ` · ${r.systemColor}` : ""}`, r.fabricName && `${r.fabricName}${r.fabricColor ? ` · ${r.fabricColor}` : ""}${r.fabricType === "zebra" ? " · зебра" : ""}`]
                  .filter(Boolean)
                  .join(" — ")}
              </div>
            </div>
            <button
              type="button"
              disabled={busy.has(r.id)}
              onClick={() => act(r.id, `/api/production/sashes/${r.id}/ready`, `№ ${c.orderNumber}: изделие готово`)}
              className="flex h-16 min-w-[150px] items-center justify-center gap-2 rounded-xl bg-[#079455] px-5 text-[20px] font-bold text-white active:bg-[#067647] disabled:opacity-50"
            >
              {busy.has(r.id) ? <Loader2 className="h-6 w-6 animate-spin" /> : <Check className="h-6 w-6" />}
              Готов
            </button>
          </li>
        ))}
        {c.ready.map((r) => (
          <li key={r.id} className="flex items-center gap-4 bg-[#f6fef9] px-5 py-2.5 text-[#475467]">
            <Check className="h-5 w-5 shrink-0 text-[#079455]" />
            <div className="min-w-0 flex-1 text-[17px]">
              <span className="font-semibold tabular-nums">
                {cm(r.width)} × {cm(r.height)}
              </span>
              {r.roomName && <span> — {r.roomName}</span>}
              <span className="ml-2 text-[14px]">
                готово {time(r.readyAt)}
                {r.readyBy && ` · ${r.readyBy}`}
              </span>
            </div>
            <button
              type="button"
              disabled={busy.has(r.id)}
              onClick={() => window.confirm("Вернуть изделие в работу?") && act(r.id, `/api/production/sashes/${r.id}/undo`, "Возвращено в работу")}
              className="flex h-11 items-center gap-1.5 rounded-lg border border-[#d0d5dd] bg-white px-3 text-[15px] font-semibold active:bg-[#f2f4f7] disabled:opacity-50"
            >
              <RotateCcw className="h-4 w-4" /> Отменить
            </button>
          </li>
        ))}
      </ul>
      {c.work.length > 1 && (
        <div className="border-t border-[#eaecf0] p-3">
          <button
            type="button"
            disabled={busy.has(c.orderId)}
            onClick={() =>
              window.confirm(`Отметить готовым весь заказ № ${c.orderNumber} (${c.work.length} изд.)?`) &&
              act(c.orderId, `/api/orders/${c.orderId}/production/ready`, `№ ${c.orderNumber}: всё готово`)
            }
            className="flex h-14 w-full items-center justify-center gap-2 rounded-xl border-2 border-[#079455] text-[18px] font-bold text-[#079455] active:bg-[#ecfdf3] disabled:opacity-50"
          >
            {busy.has(c.orderId) ? <Loader2 className="h-5 w-5 animate-spin" /> : <CheckCheck className="h-5 w-5" />}
            Готов весь заказ
          </button>
        </div>
      )}
    </section>
  );
}
