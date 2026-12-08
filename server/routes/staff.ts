// Администрирование (только собственник; проверка — в authMiddleware, раздел «owner»):
//   GET/POST/PATCH  /api/staff[/:id]          — сотрудники: имя, логин, пароль, должность, включён
//   GET/POST/PATCH/DELETE /api/positions[/:id] — должности и права по разделам
//   GET/POST/DELETE /api/shop-devices[/:id], POST /api/shop-devices/:id/code — табло цеха
// Публично: POST /api/shop/connect — планшет проверяет код подключения.

import { Router, Request, Response, NextFunction } from "express";
import bcrypt from "bcrypt";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { db } from "../db";
import { mcpTokens, positions, shopDevices, users } from "@shared/schema";
import { forgetMcpTokenCache, generateMcpToken, hashMcpToken } from "../mcp";
import {
  MANAGER_RIGHTS,
  SECTIONS,
  actorForShopCode,
  forgetAccessCache,
  generateShopCode,
  hashShopCode,
  normalizeRights,
} from "../access";
import { logAudit } from "../audit";

interface AuthRequest extends Request {
  userId?: string;
}
type AuthMiddleware = (req: AuthRequest, res: Response, next: NextFunction) => void;

const SALT_ROUNDS = 10;
const LOGIN_RE = /^[a-z0-9._@-]{3,60}$/;

class BadRequest extends Error {}

function fail(res: Response, error: unknown, fallback: string) {
  if (error instanceof BadRequest) return res.status(400).json({ message: error.message });
  console.error(fallback, error);
  return res.status(500).json({ message: fallback });
}

const cleanName = (v: unknown, what: string) => {
  const s = String(v ?? "").trim();
  if (!s) throw new BadRequest(`Укажите ${what}`);
  return s.slice(0, 120);
};

async function ensureDefaultPositions(ownerUserId: string) {
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(positions)
    .where(eq(positions.ownerUserId, ownerUserId));
  if (Number(count) === 0) {
    await db.insert(positions).values({ ownerUserId, name: "Менеджер", rights: MANAGER_RIGHTS as unknown as Record<string, string | boolean> });
  }
}

async function ownPosition(ownerUserId: string, id: unknown) {
  if (id == null || id === "") return null;
  const [p] = await db
    .select()
    .from(positions)
    .where(and(eq(positions.id, String(id)), eq(positions.ownerUserId, ownerUserId)));
  if (!p) throw new BadRequest("Должность не найдена");
  return p;
}

async function ownStaff(ownerUserId: string, id: string) {
  const [u] = await db.select().from(users).where(and(eq(users.id, id), eq(users.ownerId, ownerUserId)));
  return u ?? null;
}

async function checkLogin(login: string, exceptId?: string) {
  if (!LOGIN_RE.test(login)) throw new BadRequest("Логин: от 3 символов, латиница, цифры, точка, дефис");
  const [u] = await db.select({ id: users.id }).from(users).where(eq(sql`lower(${users.email})`, login));
  if (u && u.id !== exceptId) throw new BadRequest("Такой логин уже занят");
}

function checkPassword(pw: unknown) {
  const s = String(pw ?? "");
  if (s.length < 6) throw new BadRequest("Пароль — не меньше 6 символов");
  return s;
}

// Публичный вход табло: не больше 10 попыток в минуту с одного адреса.
const attempts = new Map<string, { at: number; n: number }>();
function tooManyAttempts(ip: string) {
  const now = Date.now();
  const a = attempts.get(ip);
  if (!a || now - a.at > 60_000) {
    attempts.set(ip, { at: now, n: 1 });
    return false;
  }
  a.n += 1;
  return a.n > 10;
}

export function createStaffRouter(authMiddleware: AuthMiddleware): Router {
  const router = Router();

  // ---------- сотрудники ----------

  router.get("/staff", authMiddleware, async (req: AuthRequest, res: Response) => {
    try {
      const ownerUserId = req.userId!;
      await ensureDefaultPositions(ownerUserId);
      const staff = await db
        .select({
          id: users.id,
          name: users.name,
          login: users.email,
          positionId: users.positionId,
          isActive: users.isActive,
          lastLoginAt: users.lastLoginAt,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(eq(users.ownerId, ownerUserId))
        .orderBy(asc(users.createdAt));
      const [owner] = await db
        .select({ id: users.id, name: users.name, login: users.email, lastLoginAt: users.lastLoginAt })
        .from(users)
        .where(eq(users.id, ownerUserId));
      res.json({ owner, staff });
    } catch (error) {
      fail(res, error, "Не удалось загрузить сотрудников");
    }
  });

  router.post("/staff", authMiddleware, async (req: AuthRequest, res: Response) => {
    try {
      const ownerUserId = req.userId!;
      const name = cleanName(req.body?.name, "имя сотрудника");
      const login = String(req.body?.login ?? "").trim().toLowerCase();
      await checkLogin(login);
      const password = checkPassword(req.body?.password);
      const position = await ownPosition(ownerUserId, req.body?.positionId);
      if (!position) throw new BadRequest("Выберите должность");
      const [u] = await db
        .insert(users)
        .values({
          email: login,
          name,
          password: await bcrypt.hash(password, SALT_ROUNDS),
          ownerId: ownerUserId,
          positionId: position.id,
          isActive: true,
        })
        .returning({ id: users.id });
      logAudit({ userId: ownerUserId, action: "create", entityType: "staff", entityId: u.id, after: { name, login, position: position.name } });
      res.status(201).json({ id: u.id });
    } catch (error) {
      fail(res, error, "Не удалось добавить сотрудника");
    }
  });

  router.patch("/staff/:id", authMiddleware, async (req: AuthRequest, res: Response) => {
    try {
      const ownerUserId = req.userId!;
      const current = await ownStaff(ownerUserId, req.params.id);
      if (!current) return res.status(404).json({ message: "Сотрудник не найден" });
      const patch: Partial<typeof users.$inferInsert> = {};
      const changes: Record<string, unknown> = {};
      if (req.body?.name !== undefined) patch.name = changes.name = cleanName(req.body.name, "имя сотрудника");
      if (req.body?.login !== undefined) {
        const login = String(req.body.login).trim().toLowerCase();
        if (login !== current.email) {
          await checkLogin(login, current.id);
          patch.email = changes.login = login;
        }
      }
      if (req.body?.password) {
        patch.password = await bcrypt.hash(checkPassword(req.body.password), SALT_ROUNDS);
        changes.password = "изменён";
      }
      if (req.body?.positionId !== undefined) {
        const p = await ownPosition(ownerUserId, req.body.positionId);
        if (!p) throw new BadRequest("Выберите должность");
        patch.positionId = p.id;
        changes.position = p.name;
      }
      if (typeof req.body?.isActive === "boolean") patch.isActive = changes.isActive = req.body.isActive;
      if (Object.keys(patch).length) {
        await db.update(users).set(patch).where(eq(users.id, current.id));
        forgetAccessCache();
        logAudit({ userId: ownerUserId, action: "update", entityType: "staff", entityId: current.id, after: changes });
      }
      res.json({ ok: true });
    } catch (error) {
      fail(res, error, "Не удалось изменить сотрудника");
    }
  });

  // ---------- должности ----------

  router.get("/positions", authMiddleware, async (req: AuthRequest, res: Response) => {
    try {
      await ensureDefaultPositions(req.userId!);
      const rows = await db.select().from(positions).where(eq(positions.ownerUserId, req.userId!)).orderBy(asc(positions.createdAt));
      const counts = await db
        .select({ positionId: users.positionId, count: sql<number>`count(*)::int` })
        .from(users)
        .where(eq(users.ownerId, req.userId!))
        .groupBy(users.positionId);
      const byId = new Map(counts.map((c) => [c.positionId, Number(c.count)]));
      res.json({
        sections: SECTIONS,
        positions: rows.map((p) => ({ id: p.id, name: p.name, rights: normalizeRights(p.rights), staffCount: byId.get(p.id) ?? 0 })),
      });
    } catch (error) {
      fail(res, error, "Не удалось загрузить должности");
    }
  });

  router.post("/positions", authMiddleware, async (req: AuthRequest, res: Response) => {
    try {
      const name = cleanName(req.body?.name, "название должности");
      const rights = normalizeRights(req.body?.rights);
      const [p] = await db
        .insert(positions)
        .values({ ownerUserId: req.userId!, name, rights: rights as unknown as Record<string, string | boolean> })
        .returning({ id: positions.id });
      logAudit({ userId: req.userId!, action: "create", entityType: "position", entityId: p.id, after: { name, rights } });
      res.status(201).json({ id: p.id });
    } catch (error) {
      fail(res, error, "Не удалось создать должность");
    }
  });

  router.patch("/positions/:id", authMiddleware, async (req: AuthRequest, res: Response) => {
    try {
      const p = await ownPosition(req.userId!, req.params.id);
      if (!p) return res.status(404).json({ message: "Должность не найдена" });
      const patch: Partial<typeof positions.$inferInsert> = { updatedAt: new Date() };
      if (req.body?.name !== undefined) patch.name = cleanName(req.body.name, "название должности");
      if (req.body?.rights !== undefined) patch.rights = normalizeRights(req.body.rights) as unknown as Record<string, string | boolean>;
      await db.update(positions).set(patch).where(eq(positions.id, p.id));
      forgetAccessCache();
      logAudit({
        userId: req.userId!,
        action: "update",
        entityType: "position",
        entityId: p.id,
        before: { name: p.name, rights: normalizeRights(p.rights) },
        after: { name: patch.name ?? p.name, rights: patch.rights ?? normalizeRights(p.rights) },
      });
      res.json({ ok: true });
    } catch (error) {
      fail(res, error, "Не удалось изменить должность");
    }
  });

  router.delete("/positions/:id", authMiddleware, async (req: AuthRequest, res: Response) => {
    try {
      const p = await ownPosition(req.userId!, req.params.id);
      if (!p) return res.status(404).json({ message: "Должность не найдена" });
      const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(users).where(eq(users.positionId, p.id));
      if (Number(count) > 0) throw new BadRequest("На этой должности есть сотрудники — сначала переведите их");
      await db.delete(positions).where(eq(positions.id, p.id));
      logAudit({ userId: req.userId!, action: "delete", entityType: "position", entityId: p.id, before: { name: p.name } });
      res.json({ ok: true });
    } catch (error) {
      fail(res, error, "Не удалось удалить должность");
    }
  });

  // ---------- табло цеха ----------

  router.get("/shop-devices", authMiddleware, async (req: AuthRequest, res: Response) => {
    try {
      const rows = await db
        .select({
          id: shopDevices.id,
          name: shopDevices.name,
          codeHint: shopDevices.codeHint,
          createdAt: shopDevices.createdAt,
          lastSeenAt: shopDevices.lastSeenAt,
        })
        .from(shopDevices)
        .where(and(eq(shopDevices.ownerUserId, req.userId!), isNull(shopDevices.revokedAt)))
        .orderBy(asc(shopDevices.createdAt));
      res.json(rows);
    } catch (error) {
      fail(res, error, "Не удалось загрузить табло");
    }
  });

  router.post("/shop-devices", authMiddleware, async (req: AuthRequest, res: Response) => {
    try {
      const name = cleanName(req.body?.name || "Планшет в цеху", "название табло");
      const code = generateShopCode();
      const [d] = await db
        .insert(shopDevices)
        .values({ ownerUserId: req.userId!, name, codeHash: hashShopCode(code), codeHint: code.slice(-4) })
        .returning({ id: shopDevices.id });
      logAudit({ userId: req.userId!, action: "create", entityType: "shop_device", entityId: d.id, after: { name } });
      res.status(201).json({ id: d.id, name, code });
    } catch (error) {
      fail(res, error, "Не удалось подключить табло");
    }
  });

  /** Новый код: старый сразу перестаёт работать (как в УЭС). */
  router.post("/shop-devices/:id/code", authMiddleware, async (req: AuthRequest, res: Response) => {
    try {
      const [d] = await db
        .select()
        .from(shopDevices)
        .where(and(eq(shopDevices.id, req.params.id), eq(shopDevices.ownerUserId, req.userId!), isNull(shopDevices.revokedAt)));
      if (!d) return res.status(404).json({ message: "Табло не найдено" });
      const code = generateShopCode();
      await db.update(shopDevices).set({ codeHash: hashShopCode(code), codeHint: code.slice(-4), lastSeenAt: null }).where(eq(shopDevices.id, d.id));
      forgetAccessCache();
      logAudit({ userId: req.userId!, action: "update", entityType: "shop_device", entityId: d.id, after: { code: "новый" } });
      res.json({ id: d.id, name: d.name, code });
    } catch (error) {
      fail(res, error, "Не удалось выдать новый код");
    }
  });

  router.delete("/shop-devices/:id", authMiddleware, async (req: AuthRequest, res: Response) => {
    try {
      const result = await db
        .update(shopDevices)
        .set({ revokedAt: new Date() })
        .where(and(eq(shopDevices.id, req.params.id), eq(shopDevices.ownerUserId, req.userId!), isNull(shopDevices.revokedAt)))
        .returning({ id: shopDevices.id, name: shopDevices.name });
      if (!result.length) return res.status(404).json({ message: "Табло не найдено" });
      forgetAccessCache();
      logAudit({ userId: req.userId!, action: "delete", entityType: "shop_device", entityId: result[0].id, before: { name: result[0].name } });
      res.json({ ok: true });
    } catch (error) {
      fail(res, error, "Не удалось отключить табло");
    }
  });

  // ---------- подключение Claude (только чтение) ----------

  router.get("/mcp-tokens", authMiddleware, async (req: AuthRequest, res: Response) => {
    try {
      const list = await db
        .select({
          id: mcpTokens.id,
          name: mcpTokens.name,
          tokenHint: mcpTokens.tokenHint,
          createdAt: mcpTokens.createdAt,
          lastUsedAt: mcpTokens.lastUsedAt,
        })
        .from(mcpTokens)
        .where(and(eq(mcpTokens.ownerUserId, req.userId!), isNull(mcpTokens.revokedAt)))
        .orderBy(asc(mcpTokens.createdAt));
      res.json(list);
    } catch (error) {
      fail(res, error, "Не удалось загрузить подключения");
    }
  });

  router.post("/mcp-tokens", authMiddleware, async (req: AuthRequest, res: Response) => {
    try {
      const name = cleanName(req.body?.name || "Claude", "название подключения");
      const token = generateMcpToken();
      const [t] = await db
        .insert(mcpTokens)
        .values({ ownerUserId: req.userId!, name, tokenHash: hashMcpToken(token), tokenHint: token.slice(-4) })
        .returning({ id: mcpTokens.id });
      logAudit({ userId: req.userId!, action: "create", entityType: "mcp_token", entityId: t.id, after: { name } });
      res.status(201).json({ id: t.id, name, token });
    } catch (error) {
      fail(res, error, "Не удалось создать подключение");
    }
  });

  router.delete("/mcp-tokens/:id", authMiddleware, async (req: AuthRequest, res: Response) => {
    try {
      const result = await db
        .update(mcpTokens)
        .set({ revokedAt: new Date() })
        .where(and(eq(mcpTokens.id, req.params.id), eq(mcpTokens.ownerUserId, req.userId!), isNull(mcpTokens.revokedAt)))
        .returning({ id: mcpTokens.id, name: mcpTokens.name });
      if (!result.length) return res.status(404).json({ message: "Подключение не найдено" });
      forgetMcpTokenCache();
      logAudit({ userId: req.userId!, action: "delete", entityType: "mcp_token", entityId: result[0].id, before: { name: result[0].name } });
      res.json({ ok: true });
    } catch (error) {
      fail(res, error, "Не удалось отключить");
    }
  });

  router.post("/shop/connect", async (req: Request, res: Response) => {
    try {
      if (tooManyAttempts(req.ip || "unknown")) {
        return res.status(429).json({ message: "Слишком много попыток. Подождите минуту." });
      }
      const code = String(req.body?.code ?? "");
      const actor = code.replace(/[^A-Za-z0-9]/g, "").length === 12 ? await actorForShopCode(code) : null;
      if (!actor) return res.status(401).json({ message: "Код не подходит. Проверьте его в «Настройки → Сотрудники и доступ»." });
      res.json({ name: actor.name });
    } catch (error) {
      fail(res, error, "Не удалось подключить табло");
    }
  });

  return router;
}
