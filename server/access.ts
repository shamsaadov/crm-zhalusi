// Права доступа как в УЭС (uesDocumentRights.js / uesScreenAccess.js), упрощённо:
// у должности по каждому разделу уровень «нет / смотрит / меняет» и отдельная галочка
// «видит себестоимость и прибыль». Владелец (users.owner_id IS NULL) может всё.
// Сотрудник работает с данными владельца: req.userId = владелец, req.actor = кто действует.
// Табло цеха входит по коду устройства и может только смотреть очередь и отмечать готовность.

import { AsyncLocalStorage } from "async_hooks";
import crypto from "crypto";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "./db";
import { positions, shopDevices, users } from "@shared/schema";

export const SECTIONS = [
  { key: "sales", label: "Продажи", hint: "Заказы покупателей, дилеры, замеры, рассрочки" },
  { key: "production", label: "Производство", hint: "Очередь цеха, передача в работу, «Готов»" },
  { key: "warehouse", label: "Склад", hint: "Остатки, поступления, списания, поставщики" },
  { key: "finance", label: "Касса", hint: "ПКО, РКО, перемещения, взаиморасчёты и долги" },
  { key: "reports", label: "Отчёты", hint: "Сводка, прибыль, ДДС, баланс" },
  { key: "directories", label: "Справочники", hint: "Ткани, системы, комплектующие, цвета, коэффициенты" },
  { key: "settings", label: "Настройки", hint: "История, помеченные на удаление, WhatsApp" },
] as const;
export type SectionKey = (typeof SECTIONS)[number]["key"];
export type Level = "none" | "view" | "edit";
export interface Rights {
  sections: Record<SectionKey, Level>;
  costs: boolean; // себестоимость и прибыль
}

const LEVELS: Level[] = ["none", "view", "edit"];
const rank = (l: Level) => LEVELS.indexOf(l);

export const FULL_RIGHTS: Rights = {
  sections: Object.fromEntries(SECTIONS.map((s) => [s.key, "edit"])) as Rights["sections"],
  costs: true,
};

/** Менеджер по умолчанию: заказы и касса, без отчётов и прибыли. */
export const MANAGER_RIGHTS: Rights = {
  sections: {
    sales: "edit",
    production: "edit",
    warehouse: "view",
    finance: "edit",
    reports: "none",
    directories: "view",
    settings: "none",
  },
  costs: false,
};

/** Табло цеха: только очередь производства и «Готов». */
export const SHOP_RIGHTS: Rights = {
  sections: {
    sales: "none",
    production: "edit",
    warehouse: "none",
    finance: "none",
    reports: "none",
    directories: "none",
    settings: "none",
  },
  costs: false,
};

export function normalizeRights(raw: unknown): Rights {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const sectionsIn = (r.sections && typeof r.sections === "object" ? r.sections : r) as Record<string, unknown>;
  const sections = {} as Rights["sections"];
  for (const s of SECTIONS) {
    const v = sectionsIn[s.key];
    sections[s.key] = LEVELS.includes(v as Level) ? (v as Level) : "none";
  }
  return { sections, costs: r.costs === true };
}

export function can(rights: Rights, section: SectionKey, level: Exclude<Level, "none"> = "view") {
  return rank(rights.sections[section]) >= rank(level);
}

// ---------- кто действует (для истории изменений) ----------

export interface Actor {
  kind: "owner" | "staff" | "device";
  id: string; // users.id или shop_devices.id
  name: string;
  ownerUserId: string;
  isOwner: boolean;
  positionName: string | null;
  rights: Rights;
}

const actorStore = new AsyncLocalStorage<Actor>();
export const currentActor = () => actorStore.getStore() ?? null;
export const runAsActor = <T>(actor: Actor, fn: () => T) => actorStore.run(actor, fn);

// ---------- загрузка с коротким кешем ----------

const TTL = 30_000;
const userCache = new Map<string, { at: number; actor: Actor | null }>();
const deviceCache = new Map<string, { at: number; actor: Actor | null }>();

export function forgetAccessCache() {
  userCache.clear();
  deviceCache.clear();
}

export async function actorForUser(userId: string): Promise<Actor | null> {
  const hit = userCache.get(userId);
  if (hit && Date.now() - hit.at < TTL) return hit.actor;
  const [u] = await db.select().from(users).where(eq(users.id, userId));
  let actor: Actor | null = null;
  if (u && u.isActive !== false) {
    if (!u.ownerId) {
      actor = { kind: "owner", id: u.id, name: u.name || u.email, ownerUserId: u.id, isOwner: true, positionName: "Собственник", rights: FULL_RIGHTS };
    } else {
      const [p] = u.positionId ? await db.select().from(positions).where(eq(positions.id, u.positionId)) : [];
      const [owner] = await db.select({ isActive: users.isActive }).from(users).where(eq(users.id, u.ownerId));
      if (owner && owner.isActive !== false) {
        actor = {
          kind: "staff",
          id: u.id,
          name: u.name || u.email,
          ownerUserId: u.ownerId,
          isOwner: false,
          positionName: p?.name ?? null,
          rights: p ? normalizeRights(p.rights) : normalizeRights({}),
        };
      }
    }
  }
  userCache.set(userId, { at: Date.now(), actor });
  return actor;
}

export const hashShopCode = (code: string) =>
  crypto.createHash("sha256").update(`shop:${code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "")}`).digest("hex");

/** Код табло: 12 символов без похожих букв, показывается группами по 4. */
export function generateShopCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(12);
  const raw = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8)}`;
}

export async function actorForShopCode(code: string): Promise<Actor | null> {
  const hash = hashShopCode(code);
  const hit = deviceCache.get(hash);
  if (hit && Date.now() - hit.at < TTL) return hit.actor;
  const [d] = await db
    .select()
    .from(shopDevices)
    .where(and(eq(shopDevices.codeHash, hash), isNull(shopDevices.revokedAt)));
  let actor: Actor | null = null;
  if (d) {
    const owner = await actorForUser(d.ownerUserId);
    if (owner?.isOwner) {
      actor = { kind: "device", id: d.id, name: d.name, ownerUserId: d.ownerUserId, isOwner: false, positionName: "Табло цеха", rights: SHOP_RIGHTS };
      // «Последний раз на связи» — не чаще раза в минуту.
      if (!d.lastSeenAt || Date.now() - d.lastSeenAt.getTime() > 60_000) {
        db.update(shopDevices).set({ lastSeenAt: new Date() }).where(eq(shopDevices.id, d.id)).catch(() => {});
      }
    }
  }
  deviceCache.set(hash, { at: Date.now(), actor });
  return actor;
}

// ---------- какой раздел нужен запросу ----------

type Rule = { section: SectionKey | "any" | "owner" | "operational"; edit?: SectionKey | "owner" };

const OPERATIONAL: SectionKey[] = ["sales", "production", "warehouse", "finance", "directories"];

/**
 * Раздел и уровень для запроса API (путь без /api). Первое совпадение.
 * GET/HEAD — «смотрит», остальное — «меняет».
 */
const RULES: [RegExp, Rule][] = [
  [/^\/(auth\/me|profile|notifications)(\/|$)/, { section: "any" }],
  [/^\/(staff|positions|shop-devices|mcp-tokens|cash-adjustments)(\/|$)/, { section: "owner" }],
  // Производство: передача, срочность, готовность.
  [/^\/orders\/[^/]+\/production\//, { section: "production" }],
  [/^\/production(\/|$)/, { section: "production" }],
  // Продажи.
  [/^\/(orders|installment-payments|app-measurements|dealer-notifications|search)(\/|$)/, { section: "sales" }],
  [/^\/dealers(\/|$)/, { section: "operational", edit: "sales" }],
  // Касса.
  [/^\/reports\/settlements(\/|$)/, { section: "finance" }],
  [/^\/(finance)(\/|$)/, { section: "finance" }],
  [/^\/(cashboxes|expense-types)(\/|$)/, { section: "operational", edit: "finance" }],
  // Склад.
  [/^\/(warehouse)(\/|$)/, { section: "warehouse" }],
  [/^\/(stock|suppliers)(\/|$)/, { section: "operational", edit: "warehouse" }],
  // Отчёты.
  [/^\/(reports|dashboard|chat)(\/|$)/, { section: "reports" }],
  // Справочники: читать нужно всем рабочим разделам (ткани и системы в заказе), менять — справочникам.
  [/^\/(fabrics|components|systems|colors|multipliers|coefficients|coefficient-grids)(\/|$)/, { section: "operational", edit: "directories" }],
  // Настройки.
  [/^\/(deletions|whatsapp|audit-logs)(\/|$)/, { section: "settings" }],
];

const SECTION_LABEL = Object.fromEntries(SECTIONS.map((s) => [s.key, s.label])) as Record<SectionKey, string>;

/** null — можно; иначе текст отказа. */
export function checkAccess(actor: Actor, method: string, apiPath: string): string | null {
  if (actor.isOwner) return null;
  const write = !["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase());
  const rule = RULES.find(([re]) => re.test(apiPath))?.[1];
  if (!rule) return "Действие доступно только собственнику";
  // Табло цеха — только производство (и «кто я»).
  if (actor.kind === "device") {
    const shopPath =
      /^\/auth\/me$/.test(apiPath) ||
      (!write && /^\/production$/.test(apiPath)) ||
      (write && /^\/(production\/sashes\/[^/]+\/(ready|undo)|orders\/[^/]+\/production\/ready)$/.test(apiPath));
    return shopPath ? null : "Табло цеха показывает только производство";
  }
  if (rule.section === "any") return null;
  if (rule.section === "owner") return "Доступно только собственнику";
  const need = write ? (rule.edit ?? rule.section) : rule.section;
  if (need === "owner") return "Доступно только собственнику";
  if (need === "operational") {
    if (write) return "Нет прав на изменение";
    return OPERATIONAL.some((s) => can(actor.rights, s, "view")) ? null : "Нет доступа";
  }
  // Взаиморасчёты нужны и продажам (долг дилера в заказе).
  if (!write && rule.section === "finance" && /^\/reports\/settlements/.test(apiPath) && can(actor.rights, "sales", "view")) return null;
  return can(actor.rights, need, write ? "edit" : "view")
    ? null
    : `Нет ${write ? "прав на изменение" : "доступа"}: раздел «${SECTION_LABEL[need]}»`;
}

/** Убрать себестоимость и прибыль из ответа, если должности их не видно. */
export function stripCosts<T>(actor: Actor | null, value: T): T {
  if (!actor || actor.rights.costs) return value;
  const COST_KEYS = new Set(["costPrice", "sashCost", "profit", "cost_price", "sash_cost"]);
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object" && !(v instanceof Date)) {
      const out: Record<string, unknown> = {};
      for (const [k, val] of Object.entries(v as Record<string, unknown>)) if (!COST_KEYS.has(k)) out[k] = walk(val);
      return out;
    }
    return v;
  };
  return walk(value) as T;
}

export function publicActor(actor: Actor) {
  return {
    kind: actor.kind,
    name: actor.name,
    isOwner: actor.isOwner,
    positionName: actor.positionName,
    rights: actor.rights,
  };
}
