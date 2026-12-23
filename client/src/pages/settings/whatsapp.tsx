// Настройки WhatsApp (Wappi) — как «Интеграция WhatsApp» в УЭС (dashboard/app/admin/WappiSettings.tsx):
// подключение по Profile ID и токену, выбор событий для уведомлений дилерам, тест и журнал отправки.

import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Loader2, MessageCircle, RefreshCw, Send } from "lucide-react";
import { Layout } from "@/components/layout";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { cn } from "@/lib/utils";

interface Settings {
  profileId: string;
  hasToken: boolean;
  enabled: boolean;
  events: Record<string, boolean>;
  eventLabels: Record<string, string>;
  signature: string;
  status: string | null;
  phone: string | null;
  lastError: string | null;
  checkedAt: string | null;
  dealersWithoutPhone: { id: string; name: string }[];
}

interface Message {
  id: string;
  createdAt: string;
  dealerName: string | null;
  phone: string;
  event: string;
  text: string;
  status: string;
  error: string | null;
}

const SETTINGS_KEY = "/api/whatsapp/settings";
const MESSAGES_KEY = "/api/whatsapp/messages";

const fmtDateTime = (v: string | null) =>
  v
    ? new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(v))
    : "—";

const fmtPhone = (p: string) => (/^7\d{10}$/.test(p) ? `+7 ${p.slice(1, 4)} ${p.slice(4, 7)}-${p.slice(7, 9)}-${p.slice(9)}` : p);

const MESSAGE_STATUS: Record<string, { label: string; cls: string }> = {
  sent: { label: "Отправлено", cls: "text-[var(--ues-success)]" },
  error: { label: "Ошибка", cls: "text-[var(--ues-danger)]" },
  skipped: { label: "Пропущено", cls: "text-[var(--ues-muted)]" },
};

function ConnectionStatus({ s }: { s: Settings }) {
  if (!s.profileId || !s.hasToken) return <span className="ues-status is-draft">Не подключено</span>;
  if (s.status === "online")
    return <span className="ues-status">Подключено{s.phone ? ` · ${fmtPhone(s.phone.replace(/\D/g, ""))}` : ""}</span>;
  if (s.status === "error") return <span className="ues-status is-deleted">Ошибка</span>;
  if (s.status) return <span className="ues-status is-deleted">Номер не авторизован ({s.status})</span>;
  return <span className="ues-status is-draft">Не проверено</span>;
}

export default function WhatsappSettingsPage() {
  const { toast } = useToast();
  const { data: s, isLoading } = useQuery<Settings>({ queryKey: [SETTINGS_KEY] });
  const { data: messages = [] } = useQuery<Message[]>({ queryKey: [MESSAGES_KEY] });

  const [profileId, setProfileId] = useState("");
  const [token, setToken] = useState("");
  const [signature, setSignature] = useState("");
  const [testPhone, setTestPhone] = useState("");

  useEffect(() => {
    if (!s) return;
    setProfileId(s.profileId);
    setSignature(s.signature);
  }, [s?.profileId, s?.signature]);

  const onError = (e: Error) => toast({ title: "Ошибка", description: e.message, variant: "destructive" });
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: [SETTINGS_KEY] });
    queryClient.invalidateQueries({ queryKey: [MESSAGES_KEY] });
  };

  const save = useMutation({
    mutationFn: async (body: Record<string, unknown>) => (await apiRequest("PUT", SETTINGS_KEY, body)).json(),
    onSuccess: refresh,
    onError,
  });

  const check = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/whatsapp/check")).json() as Promise<Settings>,
    onSuccess: (r) => {
      refresh();
      toast(
        r.status === "online"
          ? { title: "WhatsApp подключён" }
          : { title: "Нет подключения", description: r.lastError || "Номер в Wappi не авторизован", variant: "destructive" },
      );
    },
    onError,
  });

  const test = useMutation({
    mutationFn: () => apiRequest("POST", "/api/whatsapp/test", { phone: testPhone }),
    onSuccess: () => {
      refresh();
      toast({ title: "Тестовое сообщение отправлено" });
    },
    onError: (e: Error) => {
      refresh();
      onError(e);
    },
  });

  const saveConnection = () =>
    save.mutate(
      { profileId, ...(token.trim() ? { token } : {}) },
      {
        onSuccess: () => {
          setToken("");
          toast({ title: "Подключение сохранено" });
          check.mutate();
        },
      },
    );

  if (isLoading || !s) {
    return (
      <Layout title="WhatsApp" caption="Настройки системы">
        <div className="flex items-center gap-2 text-[13px] text-[var(--ues-muted)]">
          <Loader2 className="h-4 w-4 animate-spin" /> Загрузка…
        </div>
      </Layout>
    );
  }

  const connected = Boolean(s.profileId && s.hasToken);
  const connectionDirty = profileId.trim() !== s.profileId || token.trim() !== "";

  return (
    <Layout title="WhatsApp" caption="Настройки системы" actions={<ConnectionStatus s={s} />}>
      <div className="grid max-w-[1100px] gap-4 lg:grid-cols-2">
        <fieldset className="ues-fieldset">
          <legend>Подключение Wappi</legend>
          <div className="ues-doc-grid">
            <span className="ues-field-label">Profile ID</span>
            <input className="ues-input" value={profileId} onChange={(e) => setProfileId(e.target.value)} placeholder="например, a1b2c3d4-e5f6" />
            <span className="ues-field-label">Токен API</span>
            <input
              className="ues-input"
              type="password"
              autoComplete="new-password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder={s.hasToken ? "сохранён — введите новый, чтобы заменить" : "токен из кабинета wappi.pro"}
            />
          </div>
          <p className="mt-2 text-[12px] text-[var(--ues-muted)]">
            Profile ID и токен — в личном кабинете wappi.pro. Токен хранится зашифрованным и не показывается.
          </p>
          {s.lastError && <p className="mt-2 text-[12px] text-[var(--ues-danger)]">{s.lastError}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="ues-btn primary" disabled={!connectionDirty || !profileId.trim() || save.isPending} onClick={saveConnection}>
              Сохранить
            </button>
            <button type="button" className="ues-btn" disabled={!connected || check.isPending} onClick={() => check.mutate()}>
              {check.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              Проверить подключение
            </button>
          </div>
          {s.checkedAt && <p className="mt-2 text-[12px] text-[var(--ues-muted)]">Проверено: {fmtDateTime(s.checkedAt)}</p>}
        </fieldset>

        <fieldset className="ues-fieldset">
          <legend>Уведомления дилерам</legend>
          <label className="flex items-center gap-2 text-[14px] font-semibold">
            <input
              type="checkbox"
              className="h-4 w-4"
              checked={s.enabled}
              disabled={!connected || save.isPending}
              onChange={(e) => save.mutate({ enabled: e.target.checked })}
            />
            Отправлять уведомления в WhatsApp
          </label>
          {!connected && <p className="mt-1 text-[12px] text-[var(--ues-muted)]">Сначала подключите Wappi.</p>}
          <div className={cn("mt-3 grid gap-1.5", !s.enabled && "opacity-60")}>
            {/* «Сообщения и рассылки» слала страница приложения — её больше нет. */}
            {Object.entries(s.eventLabels).filter(([key]) => key !== "message").map(([key, label]) => (
              <label key={key} className="flex items-center gap-2 text-[13px]">
                <input
                  type="checkbox"
                  className="h-4 w-4"
                  checked={Boolean(s.events[key])}
                  disabled={save.isPending}
                  onChange={(e) => save.mutate({ events: { [key]: e.target.checked } })}
                />
                {label}
              </label>
            ))}
          </div>
          <div className="mt-3 ues-doc-grid">
            <span className="ues-field-label">Подпись</span>
            <div className="flex gap-2">
              <input
                className="ues-input flex-1"
                value={signature}
                onChange={(e) => setSignature(e.target.value)}
                placeholder="например, Форса Жалюзи, +7 928 000-00-00"
              />
              <button
                type="button"
                className="ues-btn"
                disabled={signature.trim() === s.signature || save.isPending}
                onClick={() => save.mutate({ signature }, { onSuccess: () => toast({ title: "Подпись сохранена" }) })}
              >
                Сохранить
              </button>
            </div>
          </div>
          <div className="mt-3 flex gap-2">
            <input
              className="ues-input w-[220px]"
              value={testPhone}
              onChange={(e) => setTestPhone(e.target.value)}
              placeholder="Номер для проверки"
              inputMode="tel"
            />
            <button type="button" className="ues-btn" disabled={!connected || !testPhone.trim() || test.isPending} onClick={() => test.mutate()}>
              {test.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Отправить тест
            </button>
          </div>
        </fieldset>

        {s.dealersWithoutPhone.length > 0 && (
          <div className="rounded-[11px] border border-[#f0d9a8] bg-[#fff8e8] px-4 py-3 text-[13px] text-[#7a5200] lg:col-span-2">
            <div className="font-semibold">Дилерам без телефона WhatsApp не придёт ({s.dealersWithoutPhone.length})</div>
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
              {s.dealersWithoutPhone.map((d) => (
                <Link key={d.id} href={`/lists/dealers/${d.id}`} className="underline underline-offset-2">
                  {d.name}
                </Link>
              ))}
            </div>
          </div>
        )}

        <div className="lg:col-span-2">
          <div className="ues-fieldset-title flex items-center gap-2">
            <MessageCircle className="h-4 w-4" /> Журнал сообщений
          </div>
          <div className="ues-table-wrap">
            <table className="ues-table">
              <thead>
                <tr>
                  <th className="w-[110px]">Время</th>
                  <th>Дилер</th>
                  <th className="w-[150px]">Телефон</th>
                  <th>Сообщение</th>
                  <th className="w-[130px]">Статус</th>
                </tr>
              </thead>
              <tbody>
                {messages.length === 0 && (
                  <tr>
                    <td colSpan={5} className="ues-muted py-6 text-center">
                      Сообщений пока нет
                    </td>
                  </tr>
                )}
                {messages.map((m) => {
                  const st = MESSAGE_STATUS[m.status] ?? { label: m.status, cls: "" };
                  return (
                    <tr key={m.id}>
                      <td>{fmtDateTime(m.createdAt)}</td>
                      <td>{m.dealerName ?? (m.event === "test" ? <span className="ues-muted">тест</span> : "—")}</td>
                      <td>{fmtPhone(m.phone)}</td>
                      <td className="max-w-[420px] truncate" title={m.text}>
                        {m.text.replace(/\*/g, "").replace(/\n+/g, " · ")}
                      </td>
                      <td className={st.cls} title={m.error ?? undefined}>
                        {st.label}
                        {m.error && <div className="truncate text-[11px] text-[var(--ues-muted)]">{m.error}</div>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </Layout>
  );
}
