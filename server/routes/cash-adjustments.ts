// Корректировка остатков касс — как «Ввод/корректировка остатка денег» в УЭС:
// собственник вводит, сколько денег фактически, программа создаёт документ на разницу.
// Прибыль не меняется: в ДДС это отдельная строка, в балансе — капитал.
// Доступ только собственнику (правило в server/access.ts).

import { Router, Request, Response, NextFunction } from "express";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { cashboxes, financeOperations, CASH_ADJUSTMENT_TYPE } from "@shared/schema";
import { db } from "../db";
import { logAudit } from "../audit";

interface AuthRequest extends Request {
  userId?: string;
}
type AuthMiddleware = (req: AuthRequest, res: Response, next: NextFunction) => void;
type Executor = Pick<typeof db, "execute">;

class AdjustmentError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

const MAX_KOP = 999_999_999_999; // numeric(12,2)
const toKop = (v: unknown) => Math.round(Number(v) * 100);
const rub = (kop: number) => (kop / 100).toFixed(2);

function today() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Moscow", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

/** Остаток касс по программе в копейках — та же формула, что storage.getCashboxes. */
async function balances(exec: Executor, userId: string): Promise<Map<string, number>> {
  const r = await exec.execute(sql`
    select c.id, (coalesce(c.opening_balance, 0) + coalesce((
      select sum(
        case when o.cashbox_id = c.id and o.type = 'income' then o.amount
             when o.cashbox_id = c.id and o.type in ('expense', 'supplier_payment') then -o.amount else 0 end
        + case when o.to_cashbox_id = c.id then o.amount else 0 end
        - case when o.from_cashbox_id = c.id then o.amount else 0 end)
      from finance_operations o
      where o.is_draft = false and c.id in (o.cashbox_id, o.from_cashbox_id, o.to_cashbox_id)
    ), 0))::text as balance
    from cashboxes c where c.user_id = ${userId}`);
  return new Map((r.rows as { id: string; balance: string }[]).map((x) => [x.id, toKop(x.balance)]));
}

export function createCashAdjustmentsRouter(authMiddleware: AuthMiddleware): Router {
  const router = Router();

  router.get("/cash-adjustments", authMiddleware, async (req: AuthRequest, res: Response) => {
    try {
      const userId = req.userId!;
      const [boxes, bal, docs] = await Promise.all([
        db.select().from(cashboxes).where(eq(cashboxes.userId, userId)).orderBy(asc(cashboxes.name)),
        balances(db, userId),
        db
          .select()
          .from(financeOperations)
          .where(and(eq(financeOperations.userId, userId), eq(financeOperations.operationType, CASH_ADJUSTMENT_TYPE)))
          .orderBy(desc(financeOperations.date), desc(financeOperations.createdAt))
          .limit(300),
      ]);
      const names = new Map(boxes.map((b) => [b.id, b.name]));
      res.json({
        cashboxes: boxes.filter((b) => !b.deletedAt).map((b) => ({ id: b.id, name: b.name, balance: (bal.get(b.id) ?? 0) / 100 })),
        adjustments: docs.map((d) => ({
          id: d.id,
          date: d.date,
          createdAt: d.createdAt,
          cashbox: names.get(d.cashboxId ?? "") ?? "—",
          amount: (d.type === "income" ? 1 : -1) * Number(d.amount),
          comment: d.comment,
          cancelled: !!d.isDraft,
        })),
      });
    } catch (error) {
      console.error("Cash adjustments list error:", error);
      res.status(500).json({ message: "Ошибка сервера" });
    }
  });

  // items: { cashboxId, actual — сколько денег на самом деле, expected — остаток, который видел собственник }
  router.post("/cash-adjustments", authMiddleware, async (req: AuthRequest, res: Response) => {
    try {
      const userId = req.userId!;
      const comment = typeof req.body?.comment === "string" ? req.body.comment.trim() : "";
      if (!comment) throw new AdjustmentError("Укажите причину корректировки");
      const raw: unknown[] = Array.isArray(req.body?.items) ? req.body.items : [];
      const items = raw.map((x) => {
        const i = (x ?? {}) as Record<string, unknown>;
        const valid = (v: unknown) => (typeof v === "number" || (typeof v === "string" && v.trim() !== "")) && Number.isFinite(Number(v));
        if (typeof i.cashboxId !== "string" || !valid(i.actual) || !valid(i.expected)) throw new AdjustmentError("Укажите фактический остаток");
        if (Math.abs(toKop(i.actual)) > MAX_KOP) throw new AdjustmentError("Слишком большая сумма");
        return { cashboxId: i.cashboxId, actual: toKop(i.actual), expected: toKop(i.expected) };
      });
      const ids = items.map((i) => i.cashboxId);
      if (!ids.length) throw new AdjustmentError("Укажите фактический остаток хотя бы одной кассы");
      if (new Set(ids).size !== ids.length) throw new AdjustmentError("Касса указана дважды");

      const created = await db.transaction(async (tx) => {
        // Блокировка касс: двойное нажатие не создаст два документа.
        const locked = await tx
          .select({ id: cashboxes.id, name: cashboxes.name })
          .from(cashboxes)
          .where(and(eq(cashboxes.userId, userId), isNull(cashboxes.deletedAt), inArray(cashboxes.id, ids)))
          .orderBy(asc(cashboxes.id))
          .for("update");
        if (locked.length !== ids.length) throw new AdjustmentError("Касса не найдена", 404);
        const names = new Map(locked.map((b) => [b.id, b.name]));
        const bal = await balances(tx, userId);
        const out = [];
        for (const i of items) {
          const before = bal.get(i.cashboxId) ?? 0;
          if (before !== i.expected) {
            throw new AdjustmentError(`Остаток кассы «${names.get(i.cashboxId)}» изменился, пока страница была открыта. Проверьте цифры и повторите.`, 409);
          }
          const diff = i.actual - before;
          if (diff === 0) continue;
          const [doc] = await tx
            .insert(financeOperations)
            .values({
              type: diff > 0 ? "income" : "expense",
              operationType: CASH_ADJUSTMENT_TYPE,
              amount: rub(Math.abs(diff)),
              date: today(),
              cashboxId: i.cashboxId,
              comment,
              isDraft: false,
              userId,
            })
            .returning();
          out.push({ doc, before, after: i.actual, cashbox: names.get(i.cashboxId) });
        }
        if (!out.length) throw new AdjustmentError("Остатки совпадают — корректировать нечего");
        return out;
      });

      for (const c of created) {
        logAudit({
          userId,
          action: "create",
          entityType: "finance",
          entityId: c.doc.id,
          after: c.doc,
          metadata: { source: "cash_adjustment", cashbox: c.cashbox, balanceBefore: rub(c.before), balanceAfter: rub(c.after) },
        });
      }
      res.json({ count: created.length });
    } catch (error) {
      if (error instanceof AdjustmentError) return res.status(error.status).json({ message: error.message });
      console.error("Cash adjustment error:", error);
      res.status(500).json({ message: "Ошибка сервера" });
    }
  });

  return router;
}
