// Уведомления дилерам в WhatsApp через Wappi (как в УЭС: employee-api/lib/wappi.ts).
// Подключение (profile_id + токен) хранится по владельцу CRM, токен — зашифрованным.
// Отправка всегда «по возможности»: ошибка WhatsApp не ломает действие в CRM,
// но попадает в журнал сообщений, чтобы её было видно в настройках.

import crypto from "crypto";
import { and, desc, eq } from "drizzle-orm";
import { db } from "./db";
import { dealers, whatsappMessages, whatsappSettings, type WhatsappSettings } from "@shared/schema";

const WAPPI_BASE_URL = process.env.WAPPI_BASE_URL || "https://wappi.pro";
const TIMEOUT_MS = 20_000;

export const WHATSAPP_EVENTS = {
  order_accepted: { label: "Заказ принят", default: true },
  status_production: { label: "Заказ передан в производство", default: false },
  status_ready: { label: "Заказ готов", default: true },
  status_shipped: { label: "Заказ отгружен", default: true },
  payment: { label: "Напоминания об оплате", default: false },
  message: { label: "Сообщения и рассылки из CRM", default: true },
} as const;
export type WhatsappEvent = keyof typeof WHATSAPP_EVENTS;

export function isWhatsappEvent(value: unknown): value is WhatsappEvent {
  return typeof value === "string" && value in WHATSAPP_EVENTS;
}

/** Событие WhatsApp для нового статуса заказа. */
export function statusEvent(status: string): WhatsappEvent | undefined {
  if (status === "В производстве") return "status_production";
  if (status === "Готов") return "status_ready";
  if (status === "Отгружен") return "status_shipped";
  return undefined;
}

// ---------- токен ----------

function cipherKey() {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("На сервере не задан SESSION_SECRET");
  return crypto.createHash("sha256").update(`whatsapp:${secret}`).digest();
}

function encrypt(value: string) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", cipherKey(), iv);
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString("base64")).join(".");
}

function decrypt(value: string | null) {
  if (!value) return null;
  try {
    const [iv, tag, data] = value.split(".").map((p) => Buffer.from(p, "base64"));
    const decipher = crypto.createDecipheriv("aes-256-gcm", cipherKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

// ---------- телефон ----------

/** 8 (928) 123-45-67 → 79281234567. null, если номер не похож на телефон. */
export function normalizePhone(raw: string | null | undefined): string | null {
  let digits = (raw || "").replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("8")) digits = `7${digits.slice(1)}`;
  if (digits.length === 10 && digits.startsWith("9")) digits = `7${digits}`;
  return digits.length >= 11 && digits.length <= 15 ? digits : null;
}

// ---------- настройки ----------

export async function getSettingsRow(userId: string): Promise<WhatsappSettings | null> {
  const [row] = await db.select().from(whatsappSettings).where(eq(whatsappSettings.userId, userId));
  return row ?? null;
}

export function eventsWithDefaults(events: Record<string, boolean> | null | undefined) {
  const result = {} as Record<WhatsappEvent, boolean>;
  for (const key of Object.keys(WHATSAPP_EVENTS) as WhatsappEvent[]) {
    result[key] = typeof events?.[key] === "boolean" ? events[key] : WHATSAPP_EVENTS[key].default;
  }
  return result;
}

export function publicSettings(row: WhatsappSettings | null) {
  return {
    profileId: row?.profileId ?? "",
    hasToken: Boolean(row?.token),
    enabled: row?.enabled ?? false,
    events: eventsWithDefaults(row?.events),
    signature: row?.signature ?? "",
    status: row?.status ?? null,
    phone: row?.phone ?? null,
    lastError: row?.lastError ?? null,
    checkedAt: row?.checkedAt ?? null,
  };
}

export async function saveSettings(
  userId: string,
  input: { profileId?: string; token?: string; enabled?: boolean; events?: Record<string, boolean>; signature?: string },
) {
  const current = await getSettingsRow(userId);
  const patch: Partial<typeof whatsappSettings.$inferInsert> = { updatedAt: new Date() };
  if (input.profileId !== undefined) patch.profileId = input.profileId.trim() || null;
  if (input.token !== undefined && input.token.trim()) patch.token = encrypt(input.token.trim());
  if (input.enabled !== undefined) patch.enabled = Boolean(input.enabled);
  if (input.signature !== undefined) patch.signature = input.signature.trim().slice(0, 200) || null;
  if (input.events) {
    const events = eventsWithDefaults(current?.events);
    for (const [key, value] of Object.entries(input.events)) if (isWhatsappEvent(key)) events[key] = Boolean(value);
    patch.events = events;
  }
  // Сменили подключение — прежний статус больше не верен.
  if (patch.profileId !== undefined || patch.token !== undefined) {
    patch.status = null;
    patch.phone = null;
    patch.lastError = null;
  }
  if (current) {
    await db.update(whatsappSettings).set(patch).where(eq(whatsappSettings.userId, userId));
  } else {
    await db.insert(whatsappSettings).values({ userId, ...patch });
  }
  return publicSettings(await getSettingsRow(userId));
}

// ---------- Wappi ----------

function providerMessage(result: unknown, fallback: string) {
  const r = (result && typeof result === "object" ? result : {}) as Record<string, unknown>;
  for (const v of [r.message, r.detail, r.error]) if (typeof v === "string" && v.trim()) return v.slice(0, 300);
  return fallback;
}

async function wappiRequest(row: WhatsappSettings, path: string, init: { method?: string; body?: unknown } = {}) {
  const token = decrypt(row.token);
  if (!row.profileId || !token) throw new Error("WhatsApp не подключён: укажите Profile ID и токен Wappi");
  const url = new URL(path, WAPPI_BASE_URL);
  url.searchParams.set("profile_id", row.profileId);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: init.method ?? "GET",
      signal: controller.signal,
      headers: {
        Authorization: token,
        ...(init.body ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(providerMessage(result, `Wappi вернул ошибку ${response.status}`));
    return result as Record<string, unknown>;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw new Error("Wappi не ответил вовремя");
    if (error instanceof TypeError) throw new Error("Нет связи с wappi.pro");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** Проверка подключения: Wappi отвечает и номер авторизован. */
export async function checkStatus(userId: string) {
  const row = await getSettingsRow(userId);
  if (!row) throw new Error("WhatsApp не подключён: укажите Profile ID и токен Wappi");
  try {
    const result = await wappiRequest(row, "/api/sync/get/status");
    const settings = (result.settings && typeof result.settings === "object" ? result.settings : {}) as Record<string, unknown>;
    const phone = [result.phone, result.number, settings.phone, settings.number].find((v) => typeof v === "string" && v) as string | undefined;
    const raw = String(result.authorization_status ?? result.auth_status ?? result.status ?? settings.status ?? "").toLowerCase();
    const online = ["done", "online", "authenticated", "authorized", "active"].some((v) => raw.includes(v));
    await db
      .update(whatsappSettings)
      .set({ status: online ? "online" : raw || "offline", phone: phone ?? null, lastError: null, checkedAt: new Date() })
      .where(eq(whatsappSettings.userId, userId));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Не удалось проверить Wappi";
    await db
      .update(whatsappSettings)
      .set({ status: "error", lastError: message, checkedAt: new Date() })
      .where(eq(whatsappSettings.userId, userId));
  }
  return publicSettings(await getSettingsRow(userId));
}

async function deliver(
  row: WhatsappSettings,
  params: { userId: string; dealerId: string | null; phone: string; event: string; text: string },
) {
  let status = "sent";
  let error: string | null = null;
  try {
    await wappiRequest(row, "/api/sync/message/send", {
      method: "POST",
      body: { recipient: params.phone, body: params.text },
    });
  } catch (e) {
    status = "error";
    error = e instanceof Error ? e.message : "Ошибка отправки";
  }
  await db.insert(whatsappMessages).values({
    userId: params.userId,
    dealerId: params.dealerId,
    phone: params.phone,
    event: params.event,
    text: params.text,
    status,
    error,
  });
  return { status, error };
}

function composeText(row: WhatsappSettings, title: string, message: string) {
  const signature = row.signature?.trim();
  return [`*${title}*`, message, signature ? `\n${signature}` : ""].filter(Boolean).join("\n");
}

/** Отправка уведомления дилеру, если WhatsApp включён и событие отмечено в настройках. */
export async function sendDealerWhatsapp(params: {
  userId: string;
  dealerId: string;
  event: WhatsappEvent;
  title: string;
  message: string;
}) {
  const row = await getSettingsRow(params.userId);
  if (!row?.enabled || !row.token || !row.profileId) return;
  if (!eventsWithDefaults(row.events)[params.event]) return;
  const [dealer] = await db
    .select({ phone: dealers.phone })
    .from(dealers)
    .where(and(eq(dealers.id, params.dealerId), eq(dealers.userId, params.userId)));
  const phone = normalizePhone(dealer?.phone);
  if (!phone) {
    await db.insert(whatsappMessages).values({
      userId: params.userId,
      dealerId: params.dealerId,
      phone: dealer?.phone || "—",
      event: params.event,
      text: composeText(row, params.title, params.message),
      status: "skipped",
      error: "У дилера не указан телефон",
    });
    return;
  }
  await deliver(row, {
    userId: params.userId,
    dealerId: params.dealerId,
    phone,
    event: params.event,
    text: composeText(row, params.title, params.message),
  });
}

/** Тестовое сообщение на любой номер — проверить подключение из настроек. */
export async function sendTest(userId: string, rawPhone: string) {
  const row = await getSettingsRow(userId);
  if (!row?.token || !row.profileId) throw new Error("Сначала сохраните Profile ID и токен Wappi");
  const phone = normalizePhone(rawPhone);
  if (!phone) throw new Error("Номер телефона указан неверно");
  const result = await deliver(row, {
    userId,
    dealerId: null,
    phone,
    event: "test",
    text: composeText(row, "Проверка связи", "Уведомления из CRM подключены."),
  });
  if (result.status !== "sent") throw new Error(result.error || "Не удалось отправить");
}

export async function recentMessages(userId: string, limit = 50) {
  return db
    .select({
      id: whatsappMessages.id,
      createdAt: whatsappMessages.createdAt,
      dealerName: dealers.fullName,
      phone: whatsappMessages.phone,
      event: whatsappMessages.event,
      text: whatsappMessages.text,
      status: whatsappMessages.status,
      error: whatsappMessages.error,
    })
    .from(whatsappMessages)
    .leftJoin(dealers, eq(dealers.id, whatsappMessages.dealerId))
    .where(eq(whatsappMessages.userId, userId))
    .orderBy(desc(whatsappMessages.createdAt))
    .limit(limit);
}

/** Активные дилеры без корректного телефона — им WhatsApp не уйдёт. */
export async function dealersWithoutPhone(userId: string) {
  const rows = await db
    .select({ id: dealers.id, name: dealers.fullName, phone: dealers.phone, isActive: dealers.isActive, deletedAt: dealers.deletedAt })
    .from(dealers)
    .where(eq(dealers.userId, userId));
  return rows
    .filter((d) => d.isActive !== false && !d.deletedAt && !normalizePhone(d.phone))
    .map((d) => ({ id: d.id, name: d.name }));
}
