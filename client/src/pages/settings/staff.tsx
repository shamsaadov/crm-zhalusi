// «Сотрудники и доступ» — как администрирование в УЭС: сотрудники с должностями,
// права должностей по разделам и подключение табло цеха по коду.
// Доступно только собственнику.

import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Bot, Copy, KeyRound, Loader2, MonitorSmartphone, Plus, ShieldCheck, UserPlus } from "lucide-react";
import { Layout } from "@/components/layout";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import type { Level, Rights, SectionKey } from "@/lib/access";

interface StaffRow {
  id: string;
  name: string | null;
  login: string;
  positionId: string | null;
  isActive: boolean;
  lastLoginAt: string | null;
}
interface StaffData {
  owner: { id: string; name: string | null; login: string; lastLoginAt: string | null };
  staff: StaffRow[];
}
interface Position {
  id: string;
  name: string;
  rights: Rights;
  staffCount: number;
}
interface PositionsData {
  sections: { key: SectionKey; label: string; hint: string }[];
  positions: Position[];
}
interface Device {
  id: string;
  name: string;
  codeHint: string | null;
  createdAt: string;
  lastSeenAt: string | null;
}

const STAFF_KEY = "/api/staff";
const POSITIONS_KEY = "/api/positions";
const DEVICES_KEY = "/api/shop-devices";

const LEVELS: { value: Level; label: string }[] = [
  { value: "none", label: "Нет" },
  { value: "view", label: "Смотреть" },
  { value: "edit", label: "Работать" },
];

const fmtDateTime = (v: string | null) =>
  v
    ? new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(v))
    : "—";

function useErrorToast() {
  const { toast } = useToast();
  return (e: unknown) => toast({ title: "Не получилось", description: (e as Error).message, variant: "destructive" });
}

type Tab = "staff" | "positions" | "shop" | "claude";

export default function StaffSettingsPage() {
  const [tab, setTab] = useState<Tab>("staff");
  return (
    <Layout title="Сотрудники и доступ" caption="Настройки системы">
      <div className="max-w-[1100px] space-y-4">
        <div className="ues-doc-tabs" role="tablist">
          <button type="button" role="tab" className={cn(tab === "staff" && "is-active")} onClick={() => setTab("staff")}>
            Сотрудники
          </button>
          <button type="button" role="tab" className={cn(tab === "positions" && "is-active")} onClick={() => setTab("positions")}>
            Должности и права
          </button>
          <button type="button" role="tab" className={cn(tab === "shop" && "is-active")} onClick={() => setTab("shop")}>
            Табло цеха
          </button>
          <button type="button" role="tab" className={cn(tab === "claude" && "is-active")} onClick={() => setTab("claude")}>
            Подключение Claude
          </button>
        </div>
        {tab === "staff" && <StaffTab />}
        {tab === "positions" && <PositionsTab />}
        {tab === "shop" && <ShopTab />}
        {tab === "claude" && <ClaudeTab />}
      </div>
    </Layout>
  );
}

// ---------- Сотрудники ----------

function StaffTab() {
  const { data, isLoading } = useQuery<StaffData>({ queryKey: [STAFF_KEY] });
  const { data: pos } = useQuery<PositionsData>({ queryKey: [POSITIONS_KEY] });
  const [edit, setEdit] = useState<StaffRow | "new" | null>(null);
  const onError = useErrorToast();

  const toggle = useMutation({
    mutationFn: (s: StaffRow) => apiRequest("PATCH", `/api/staff/${s.id}`, { isActive: !s.isActive }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [STAFF_KEY] }),
    onError,
  });

  if (isLoading || !data) return <Loading />;
  const positionName = (id: string | null) => pos?.positions.find((p) => p.id === id)?.name ?? "—";

  return (
    <>
      <div className="flex items-center gap-2">
        <button type="button" className="ues-btn primary" onClick={() => setEdit("new")}>
          <UserPlus className="h-4 w-4" /> Добавить сотрудника
        </button>
        <span className="text-[12px] text-[var(--ues-muted)]">Сотрудник входит на сайт под своим логином и паролем.</span>
      </div>
      <div className="ues-table-wrap">
        <table className="ues-table">
          <thead>
            <tr>
              <th>Сотрудник</th>
              <th className="w-[180px]">Логин</th>
              <th className="w-[170px]">Должность</th>
              <th className="w-[130px]">Последний вход</th>
              <th className="w-[120px]">Состояние</th>
              <th className="w-[210px]" />
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="font-semibold">{data.owner.name || "Собственник"}</td>
              <td>{data.owner.login}</td>
              <td>Собственник</td>
              <td>{fmtDateTime(data.owner.lastLoginAt)}</td>
              <td>
                <span className="ues-status">Полный доступ</span>
              </td>
              <td />
            </tr>
            {data.staff.map((s) => (
              <tr key={s.id} className={cn(!s.isActive && "opacity-60")}>
                <td className="font-semibold">{s.name || "—"}</td>
                <td>{s.login}</td>
                <td>{positionName(s.positionId)}</td>
                <td>{fmtDateTime(s.lastLoginAt)}</td>
                <td>{s.isActive ? <span className="ues-status">Работает</span> : <span className="ues-status is-deleted">Отключён</span>}</td>
                <td className="text-right">
                  <div className="flex justify-end gap-1.5">
                    <button type="button" className="ues-btn" onClick={() => setEdit(s)}>
                      Изменить
                    </button>
                    <button type="button" className="ues-btn" disabled={toggle.isPending} onClick={() => toggle.mutate(s)}>
                      {s.isActive ? "Отключить" : "Включить"}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {data.staff.length === 0 && (
              <tr>
                <td colSpan={6} className="py-6 text-center text-[var(--ues-muted)]">
                  Сотрудников пока нет
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {edit && <StaffDialog staff={edit === "new" ? null : edit} positions={pos?.positions ?? []} onClose={() => setEdit(null)} />}
    </>
  );
}

function StaffDialog({ staff, positions, onClose }: { staff: StaffRow | null; positions: Position[]; onClose: () => void }) {
  const { toast } = useToast();
  const onError = useErrorToast();
  const [name, setName] = useState(staff?.name ?? "");
  const [login, setLogin] = useState(staff?.login ?? "");
  const [password, setPassword] = useState("");
  const [positionId, setPositionId] = useState(staff?.positionId ?? positions[0]?.id ?? "");

  useEffect(() => {
    if (!positionId && positions[0]) setPositionId(positions[0].id);
  }, [positions, positionId]);

  const save = useMutation({
    mutationFn: () =>
      staff
        ? apiRequest("PATCH", `/api/staff/${staff.id}`, { name, login, positionId, ...(password ? { password } : {}) })
        : apiRequest("POST", "/api/staff", { name, login, password, positionId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [STAFF_KEY] });
      queryClient.invalidateQueries({ queryKey: [POSITIONS_KEY] });
      toast({ title: staff ? "Сохранено" : "Сотрудник добавлен", description: password ? "Передайте сотруднику логин и пароль." : undefined });
      onClose();
    },
    onError,
  });

  const valid = name.trim() && login.trim().length >= 3 && positionId && (staff ? !password || password.length >= 6 : password.length >= 6);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{staff ? "Сотрудник" : "Новый сотрудник"}</DialogTitle>
        </DialogHeader>
        <div className="ues-doc-grid">
          <span className="ues-field-label">Имя</span>
          <input className="ues-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="например, Магомед" autoFocus />
          <span className="ues-field-label">Логин</span>
          <input
            className="ues-input"
            value={login}
            onChange={(e) => setLogin(e.target.value.toLowerCase().replace(/\s/g, ""))}
            placeholder="латиницей, например magomed"
            autoCapitalize="none"
          />
          <span className="ues-field-label">{staff ? "Новый пароль" : "Пароль"}</span>
          <input
            className="ues-input"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={staff ? "пусто — оставить прежний" : "не короче 6 символов"}
            autoComplete="new-password"
          />
          <span className="ues-field-label">Должность</span>
          <select className="ues-input" value={positionId} onChange={(e) => setPositionId(e.target.value)}>
            {positions.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <p className="text-[12px] text-[var(--ues-muted)]">Что видит должность — во вкладке «Должности и права».</p>
        <DialogFooter>
          <button type="button" className="ues-btn" onClick={onClose}>
            Отмена
          </button>
          <button type="button" className="ues-btn primary" disabled={!valid || save.isPending} onClick={() => save.mutate()}>
            {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            {staff ? "Сохранить" : "Добавить"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------- Должности ----------

function PositionsTab() {
  const { data, isLoading } = useQuery<PositionsData>({ queryKey: [POSITIONS_KEY] });
  const { toast } = useToast();
  const onError = useErrorToast();
  const [drafts, setDrafts] = useState<Record<string, Position>>({});

  const save = useMutation({
    mutationFn: (p: Position) => apiRequest("PATCH", `/api/positions/${p.id}`, { name: p.name, rights: p.rights }),
    onSuccess: (_r, p) => {
      setDrafts((d) => {
        const { [p.id]: _, ...rest } = d;
        return rest;
      });
      queryClient.invalidateQueries({ queryKey: [POSITIONS_KEY] });
      toast({ title: `Права «${p.name}» сохранены`, description: "Сотрудники увидят изменения в течение минуты." });
    },
    onError,
  });
  const create = useMutation({
    mutationFn: (name: string) =>
      apiRequest("POST", "/api/positions", {
        name,
        rights: { sections: {}, costs: false },
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [POSITIONS_KEY] }),
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => apiRequest("DELETE", `/api/positions/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [POSITIONS_KEY] }),
    onError,
  });

  if (isLoading || !data) return <Loading />;

  const current = (p: Position) => drafts[p.id] ?? p;
  const change = (p: Position, fn: (r: Rights) => Rights, name?: string) =>
    setDrafts((d) => {
      const base = d[p.id] ?? p;
      return { ...d, [p.id]: { ...base, name: name ?? base.name, rights: fn(base.rights) } };
    });

  return (
    <>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="ues-btn"
          disabled={create.isPending}
          onClick={() => {
            const name = window.prompt("Название должности", "Новая должность");
            if (name?.trim()) create.mutate(name.trim());
          }}
        >
          <Plus className="h-4 w-4" /> Новая должность
        </button>
        <span className="text-[12px] text-[var(--ues-muted)]">
          «Смотреть» — только просмотр, «Работать» — создавать и менять документы. Собственнику доступно всё.
        </span>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {data.positions.map((orig) => {
          const p = current(orig);
          const dirty = !!drafts[orig.id];
          return (
            <fieldset key={p.id} className="ues-fieldset">
              <legend className="flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4" />
                {orig.name}
                <span className="font-normal text-[var(--ues-muted)]">· сотрудников: {orig.staffCount}</span>
              </legend>
              <div className="ues-doc-grid mb-2">
                <span className="ues-field-label">Название</span>
                <input className="ues-input" value={p.name} onChange={(e) => change(orig, (r) => r, e.target.value)} />
              </div>
              <table className="w-full text-[13px]">
                <tbody>
                  {data.sections.map((s) => (
                    <tr key={s.key} className="border-t border-[var(--ues-border)]">
                      <td className="py-1.5 pr-2">
                        <div className="font-semibold">{s.label}</div>
                        <div className="text-[11.5px] text-[var(--ues-muted)]">{s.hint}</div>
                      </td>
                      <td className="py-1.5">
                        <div className="flex justify-end gap-1">
                          {LEVELS.map((l) => (
                            <button
                              key={l.value}
                              type="button"
                              className={cn("ues-btn !h-7 !px-2 text-[12px]", p.rights.sections[s.key] === l.value && "primary")}
                              onClick={() => change(orig, (r) => ({ ...r, sections: { ...r.sections, [s.key]: l.value } }))}
                            >
                              {l.label}
                            </button>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                  <tr className="border-t border-[var(--ues-border)]">
                    <td colSpan={2} className="py-2">
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          className="h-4 w-4"
                          checked={p.rights.costs}
                          onChange={(e) => change(orig, (r) => ({ ...r, costs: e.target.checked }))}
                        />
                        Видит себестоимость и прибыль
                      </label>
                    </td>
                  </tr>
                </tbody>
              </table>
              <div className="mt-3 flex gap-2">
                <button type="button" className="ues-btn primary" disabled={!dirty || save.isPending} onClick={() => save.mutate(p)}>
                  Сохранить
                </button>
                {dirty && (
                  <button
                    type="button"
                    className="ues-btn"
                    onClick={() =>
                      setDrafts((d) => {
                        const { [orig.id]: _, ...rest } = d;
                        return rest;
                      })
                    }
                  >
                    Отменить
                  </button>
                )}
                <button
                  type="button"
                  className="ues-btn ml-auto"
                  disabled={orig.staffCount > 0 || remove.isPending}
                  title={orig.staffCount > 0 ? "Сначала переведите сотрудников на другую должность" : undefined}
                  onClick={() => window.confirm(`Удалить должность «${orig.name}»?`) && remove.mutate(orig.id)}
                >
                  Удалить
                </button>
              </div>
            </fieldset>
          );
        })}
      </div>
    </>
  );
}

// ---------- Табло цеха ----------

function ShopTab() {
  const { data, isLoading } = useQuery<Device[]>({ queryKey: [DEVICES_KEY] });
  const onError = useErrorToast();
  const [shown, setShown] = useState<{ name: string; code: string } | null>(null);

  const create = useMutation({
    mutationFn: async (name: string) => (await apiRequest("POST", "/api/shop-devices", { name })).json(),
    onSuccess: (d: { name: string; code: string }) => {
      queryClient.invalidateQueries({ queryKey: [DEVICES_KEY] });
      setShown({ name: d.name, code: d.code });
    },
    onError,
  });
  const newCode = useMutation({
    mutationFn: async (id: string) => (await apiRequest("POST", `/api/shop-devices/${id}/code`)).json(),
    onSuccess: (d: { name: string; code: string }) => {
      queryClient.invalidateQueries({ queryKey: [DEVICES_KEY] });
      setShown({ name: d.name, code: d.code });
    },
    onError,
  });
  const revoke = useMutation({
    mutationFn: (id: string) => apiRequest("DELETE", `/api/shop-devices/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [DEVICES_KEY] }),
    onError,
  });

  if (isLoading || !data) return <Loading />;
  const shopUrl = `${window.location.origin}/shop`;

  return (
    <>
      <div className="rounded-[11px] border border-[var(--ues-border)] bg-[var(--ues-surface-soft)] px-4 py-3 text-[13px]">
        <div className="mb-1 font-semibold">Как подключить планшет в цеху</div>
        <ol className="list-decimal space-y-0.5 pl-5 text-[var(--ues-muted)]">
          <li>Нажмите «Подключить табло» — появится код.</li>
          <li>
            На планшете откройте <b className="text-[var(--ues-text)]">{shopUrl}</b> и введите код один раз.
          </li>
          <li>Табло показывает только изделия в работе и кнопку «Готов». Цен, долгов и отчётов там нет.</li>
        </ol>
      </div>
      <div>
        <button
          type="button"
          className="ues-btn primary"
          disabled={create.isPending}
          onClick={() => {
            const name = window.prompt("Название табло", "Планшет в цеху");
            if (name?.trim()) create.mutate(name.trim());
          }}
        >
          <MonitorSmartphone className="h-4 w-4" /> Подключить табло
        </button>
      </div>
      <div className="ues-table-wrap">
        <table className="ues-table">
          <thead>
            <tr>
              <th>Табло</th>
              <th className="w-[140px]">Код</th>
              <th className="w-[150px]">Подключено</th>
              <th className="w-[150px]">Последний раз в сети</th>
              <th className="w-[230px]" />
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.id}>
                <td className="font-semibold">{d.name}</td>
                <td className="tabular-nums">…{d.codeHint}</td>
                <td>{fmtDateTime(d.createdAt)}</td>
                <td>{fmtDateTime(d.lastSeenAt)}</td>
                <td>
                  <div className="flex justify-end gap-1.5">
                    <button
                      type="button"
                      className="ues-btn"
                      disabled={newCode.isPending}
                      onClick={() => window.confirm("Выдать новый код? Старый сразу перестанет работать.") && newCode.mutate(d.id)}
                    >
                      <KeyRound className="h-4 w-4" /> Новый код
                    </button>
                    <button
                      type="button"
                      className="ues-btn"
                      disabled={revoke.isPending}
                      onClick={() => window.confirm(`Отключить «${d.name}»? Табло сразу перестанет работать.`) && revoke.mutate(d.id)}
                    >
                      Отключить
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {data.length === 0 && (
              <tr>
                <td colSpan={5} className="py-6 text-center text-[var(--ues-muted)]">
                  Табло пока не подключено
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {shown && <CodeDialog {...shown} url={shopUrl} onClose={() => setShown(null)} />}
    </>
  );
}

function CodeDialog({ name, code, url, onClose }: { name: string; code: string; url: string; onClose: () => void }) {
  const { toast } = useToast();
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Код для «{name}»</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 text-[13px]">
          <div className="rounded-[11px] border border-[var(--ues-border)] bg-[var(--ues-surface-soft)] py-4 text-center font-mono text-[28px] font-bold tracking-[0.12em]">
            {code}
          </div>
          <p>
            На планшете откройте <b>{url}</b> и введите этот код.
          </p>
          <p className="text-[var(--ues-muted)]">Код показывается один раз. Если потеряете — нажмите «Новый код».</p>
        </div>
        <DialogFooter>
          <button
            type="button"
            className="ues-btn"
            onClick={() => {
              navigator.clipboard?.writeText(code).then(() => toast({ title: "Код скопирован" }));
            }}
          >
            <Copy className="h-4 w-4" /> Скопировать
          </button>
          <button type="button" className="ues-btn primary" onClick={onClose}>
            Готово
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------- Подключение Claude ----------

interface McpToken {
  id: string;
  name: string;
  tokenHint: string | null;
  createdAt: string;
  lastUsedAt: string | null;
}
const MCP_KEY = "/api/mcp-tokens";

function ClaudeTab() {
  const { data, isLoading } = useQuery<McpToken[]>({ queryKey: [MCP_KEY] });
  const onError = useErrorToast();
  const { toast } = useToast();
  const [shownUrl, setShownUrl] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: async () => (await apiRequest("POST", MCP_KEY, { name: "Claude" })).json(),
    onSuccess: (d: { token: string }) => {
      queryClient.invalidateQueries({ queryKey: [MCP_KEY] });
      setShownUrl(`${window.location.origin}/api/mcp/${d.token}`);
    },
    onError,
  });
  const revoke = useMutation({
    mutationFn: (id: string) => apiRequest("DELETE", `${MCP_KEY}/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [MCP_KEY] }),
    onError,
  });

  if (isLoading || !data) return <Loading />;

  return (
    <>
      <div className="rounded-[11px] border border-[var(--ues-border)] bg-[var(--ues-surface-soft)] px-4 py-3 text-[13px]">
        <div className="mb-1 font-semibold">Claude видит данные CRM — только чтение, как коннектор УЭС</div>
        <ol className="list-decimal space-y-0.5 pl-5 text-[var(--ues-muted)]">
          <li>Нажмите «Создать ссылку» и скопируйте её.</li>
          <li>В Claude: Настройки → Коннекторы → Добавить свой коннектор, вставьте ссылку.</li>
          <li>Claude сможет смотреть заказы, склад, себестоимость и ОПиУ. Изменить он ничего не может.</li>
        </ol>
        <div className="mt-1 text-[var(--ues-muted)]">Ссылка — как ключ: не пересылайте её. Если она попала не туда — нажмите «Отключить».</div>
      </div>
      <div>
        <button type="button" className="ues-btn primary" disabled={create.isPending} onClick={() => create.mutate()}>
          <Bot className="h-4 w-4" /> Создать ссылку
        </button>
      </div>
      <div className="ues-table-wrap">
        <table className="ues-table">
          <thead>
            <tr>
              <th>Подключение</th>
              <th className="w-[140px]">Ссылка</th>
              <th className="w-[150px]">Создано</th>
              <th className="w-[170px]">Последнее обращение</th>
              <th className="w-[130px]" />
            </tr>
          </thead>
          <tbody>
            {data.map((t) => (
              <tr key={t.id}>
                <td className="font-semibold">{t.name}</td>
                <td className="tabular-nums">…{t.tokenHint}</td>
                <td>{fmtDateTime(t.createdAt)}</td>
                <td>{fmtDateTime(t.lastUsedAt)}</td>
                <td className="text-right">
                  <button
                    type="button"
                    className="ues-btn"
                    disabled={revoke.isPending}
                    onClick={() => window.confirm("Отключить ссылку? Claude сразу потеряет доступ.") && revoke.mutate(t.id)}
                  >
                    Отключить
                  </button>
                </td>
              </tr>
            ))}
            {data.length === 0 && (
              <tr>
                <td colSpan={5} className="py-6 text-center text-[var(--ues-muted)]">
                  Подключений нет
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {shownUrl && (
        <Dialog open onOpenChange={(o) => !o && setShownUrl(null)}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>Ссылка для Claude</DialogTitle>
            </DialogHeader>
            <div className="space-y-3 text-[13px]">
              <div className="break-all rounded-[11px] border border-[var(--ues-border)] bg-[var(--ues-surface-soft)] p-3 font-mono text-[12.5px]">
                {shownUrl}
              </div>
              <p className="text-[var(--ues-muted)]">Ссылка показывается один раз. Потеряете — создайте новую, а старую отключите.</p>
            </div>
            <DialogFooter>
              <button
                type="button"
                className="ues-btn"
                onClick={() => navigator.clipboard?.writeText(shownUrl).then(() => toast({ title: "Ссылка скопирована" }))}
              >
                <Copy className="h-4 w-4" /> Скопировать
              </button>
              <button type="button" className="ues-btn primary" onClick={() => setShownUrl(null)}>
                Готово
              </button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

function Loading() {
  return (
    <div className="flex items-center gap-2 text-[13px] text-[var(--ues-muted)]">
      <Loader2 className="h-4 w-4 animate-spin" /> Загрузка…
    </div>
  );
}
