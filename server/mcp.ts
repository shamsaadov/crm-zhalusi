// Коннектор для Claude (MCP по HTTP), как у УЭС: POST /api/mcp/<секретная ссылка>.
// Только чтение: инструменты выполняют лишь SELECT по данным собственника ссылки.
// Ссылки выдаёт и отключает собственник: «Настройки → Сотрудники и доступ → Claude».

import { createHash, randomBytes } from "crypto";
import type { Request, Response } from "express";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "./db";
import { mcpTokens } from "@shared/schema";
import { loadFinData } from "./reports/load";
import { calculateProfitAndLoss, dealerSettlements, partyStatement, rub, supplierSettlements } from "./reports/financial";

const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];

export const hashMcpToken = (token: string) => createHash("sha256").update(`mcp:${token}`).digest("hex");
export const generateMcpToken = () => randomBytes(24).toString("base64url");

const moscowToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Moscow" }).format(new Date());
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// ---------- кто подключился ----------

const tokenCache = new Map<string, { at: number; ownerUserId: string | null }>();

async function ownerForToken(token: string): Promise<string | null> {
  if (!token || token.length < 20 || token.length > 100) return null;
  const hash = hashMcpToken(token);
  const cached = tokenCache.get(hash);
  if (cached && Date.now() - cached.at < 30_000) return cached.ownerUserId;
  const [t] = await db
    .select({ id: mcpTokens.id, ownerUserId: mcpTokens.ownerUserId, lastUsedAt: mcpTokens.lastUsedAt })
    .from(mcpTokens)
    .where(and(eq(mcpTokens.tokenHash, hash), isNull(mcpTokens.revokedAt)));
  if (t && (!t.lastUsedAt || Date.now() - t.lastUsedAt.getTime() > 60_000)) {
    db.update(mcpTokens).set({ lastUsedAt: new Date() }).where(eq(mcpTokens.id, t.id)).catch(() => {});
  }
  tokenCache.set(hash, { at: Date.now(), ownerUserId: t?.ownerUserId ?? null });
  return t?.ownerUserId ?? null;
}

export function forgetMcpTokenCache() {
  tokenCache.clear();
}

// ---------- запросы ----------

type Row = Record<string, unknown>;
const rows = async (q: ReturnType<typeof sql>) => (await db.execute(q)).rows as Row[];
const num = (v: unknown) => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? "0"));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
};
const clampLimit = (v: unknown, def: number, max: number) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : def;
};
const dateArg = (v: unknown) => (typeof v === "string" && DATE_RE.test(v) ? v : null);

interface Tool {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  run: (ownerUserId: string, args: Record<string, unknown>) => Promise<unknown>;
}

const periodSchema = {
  from: { type: "string", description: "Начало периода, ГГГГ-ММ-ДД" },
  to: { type: "string", description: "Конец периода, ГГГГ-ММ-ДД" },
};

const TOOLS: Tool[] = [
  {
    name: "crm_overview",
    title: "Сводка бизнеса",
    description:
      "Общая картина CRM жалюзи: заказы по статусам, продажи, поступления на склад и списания, как заполнена себестоимость, долги дилеров. Начинать с него.",
    inputSchema: { type: "object", properties: {} },
    run: async (u) => {
      const [orders] = await rows(sql`
        select count(*)::int as total,
          count(*) filter (where o.date >= current_date - 30)::int as last30,
          count(*) filter (where o.date >= current_date - 365)::int as last365,
          min(o.date)::text as first_date, max(o.date)::text as last_date,
          count(*) filter (where o.cost_price > 0)::int as with_cost_price,
          coalesce(sum(o.sale_price) filter (where o.date >= date_trunc('month', current_date)), 0) as sales_this_month
        from orders o where o.user_id = ${u} and o.deleted_at is null`);
      const byStatus = await rows(sql`
        select coalesce(status, 'Новый') as status, count(*)::int as count, coalesce(sum(sale_price), 0) as sum
        from orders where user_id = ${u} and deleted_at is null group by 1 order by 2 desc`);
      const [receipts] = await rows(sql`
        select count(*)::int as total,
          count(*) filter (where r.date >= current_date - 365)::int as last365,
          max(r.date)::text as last_date,
          count(*) filter (where r.comment ~* '(заказ|№|зп)')::int as comment_mentions_order,
          (select count(*)::int from warehouse_receipt_items i join warehouse_receipts r2 on r2.id = i.receipt_id
            where r2.user_id = ${u} and r2.deleted_at is null and i.item_type = 'fabric') as fabric_lines
        from warehouse_receipts r where r.user_id = ${u} and r.deleted_at is null`);
      const [writeoffs] = await rows(sql`
        select count(*)::int as lines, count(distinct order_id)::int as orders, coalesce(sum(total), 0) as total,
          count(*) filter (where price = 0 or price is null)::int as zero_price_lines
        from warehouse_writeoffs where user_id = ${u}`);
      const [fabrics] = await rows(sql`
        select count(*)::int as total, count(*) filter (where price > 0)::int as with_manual_price
        from fabrics where user_id = ${u} and deleted_at is null`);
      const data = await loadFinData(u);
      const debts = dealerSettlements(data, moscowToday());
      const owed = debts.filter((d) => d.balance > 0);
      return {
        today: moscowToday(),
        orders: { ...orders, sales_this_month: num(orders.sales_this_month), byStatus: byStatus.map((s) => ({ ...s, sum: num(s.sum) })) },
        warehouseReceipts: receipts,
        writeoffs: { ...writeoffs, total: num(writeoffs.total) },
        fabrics,
        dealers: {
          owingCount: owed.length,
          owingTotal: rub(owed.reduce((s, d) => s + d.balance, 0)),
        },
      };
    },
  },
  {
    name: "crm_orders",
    title: "Заказы покупателей",
    description:
      "Список заказов покупателей за период: номер, дата, статус, дилер, сумма продажи, себестоимость в заказе и фактически списанные материалы (то, что попадает в ОПиУ).",
    inputSchema: {
      type: "object",
      properties: {
        ...periodSchema,
        status: { type: "string", description: "Новый, В производстве, Готов, Отгружен" },
        search: { type: "string", description: "Номер заказа или часть имени дилера" },
        limit: { type: "number", description: "Сколько строк, по умолчанию 50, максимум 300" },
      },
    },
    run: async (u, a) => {
      const from = dateArg(a.from);
      const to = dateArg(a.to);
      const status = typeof a.status === "string" && a.status ? a.status : null;
      const search = typeof a.search === "string" && a.search.trim() ? `%${a.search.trim().toLowerCase()}%` : null;
      const limit = clampLimit(a.limit, 50, 300);
      const list = await rows(sql`
        select o.order_number as number, o.date::text as date, coalesce(o.status, 'Новый') as status,
          o.shipped_at::text as shipped_at, coalesce(d.full_name, 'Розница') as dealer,
          o.sale_price, o.cost_price,
          (select coalesce(sum(w.total), 0) from warehouse_writeoffs w where w.order_id = o.id) as written_off,
          (select count(*)::int from order_sashes s where s.order_id = o.id) as lines,
          o.comment
        from orders o left join dealers d on d.id = o.dealer_id
        where o.user_id = ${u} and o.deleted_at is null
          and (${from}::date is null or o.date >= ${from}::date)
          and (${to}::date is null or o.date <= ${to}::date)
          and (${status}::text is null or coalesce(o.status, 'Новый') = ${status})
          and (${search}::text is null or o.order_number::text like ${search} or lower(coalesce(d.full_name, '')) like ${search})
        order by o.order_number desc limit ${limit}`);
      return list.map((r) => ({ ...r, sale_price: num(r.sale_price), cost_price: num(r.cost_price), written_off: num(r.written_off) }));
    },
  },
  {
    name: "crm_order",
    title: "Заказ целиком",
    description:
      "Один заказ полностью: строки (размеры, система, ткань, цена, себестоимость строки, статус в цехе, кто отметил готовность) и списания материалов с ценами.",
    inputSchema: {
      type: "object",
      properties: { number: { type: "number", description: "Номер заказа" } },
      required: ["number"],
    },
    run: async (u, a) => {
      const number = Math.floor(Number(a.number));
      if (!Number.isFinite(number)) throw new Error("Укажите номер заказа");
      const [o] = await rows(sql`
        select o.id, o.order_number as number, o.date::text as date, coalesce(o.status, 'Новый') as status,
          o.shipped_at::text as shipped_at, coalesce(d.full_name, 'Розница') as dealer, o.sale_price, o.cost_price,
          o.production_priority as priority, o.comment
        from orders o left join dealers d on d.id = o.dealer_id
        where o.user_id = ${u} and o.order_number = ${number} and o.deleted_at is null`);
      if (!o) throw new Error(`Заказ №${number} не найден`);
      const lines = await rows(sql`
        select s.room_name as room, s.width, s.height, coalesce(sy.name, s.system_name) as system,
          coalesce(f.name, s.fabric_name) as fabric, f.fabric_type, s.coefficient, s.sash_price, s.sash_cost,
          s.production_status, s.production_ready_by as ready_by, s.production_ready_at::text as ready_at
        from order_sashes s left join systems sy on sy.id = s.system_id left join fabrics f on f.id = s.fabric_id
        where s.order_id = ${o.id} order by s.room, s.id`);
      const writeoffs = await rows(sql`
        select w.date::text as date, w.item_type, coalesce(f.name, c.name) as item, c.unit,
          w.quantity, w.price, w.total, w.comment
        from warehouse_writeoffs w left join fabrics f on f.id = w.fabric_id left join components c on c.id = w.component_id
        where w.order_id = ${o.id} order by w.item_type, item`);
      const { id: _id, ...order } = o;
      return {
        ...order,
        sale_price: num(o.sale_price),
        cost_price: num(o.cost_price),
        lines: lines.map((l) => ({ ...l, width: num(l.width), height: num(l.height), sash_price: num(l.sash_price), sash_cost: num(l.sash_cost) })),
        writeoffs: writeoffs.map((w) => ({ ...w, quantity: num(w.quantity), price: num(w.price), total: num(w.total) })),
        writtenOffTotal: num(writeoffs.reduce((s, w) => s + num(w.total), 0)),
      };
    },
  },
  {
    name: "crm_receipts",
    title: "Поступления на склад",
    description:
      "Поступления на склад (закупки тканей и комплектующих) за период: поставщик, комментарий, строки с количеством и ценой. Помогает понять, покупается ли ткань под конкретный заказ.",
    inputSchema: {
      type: "object",
      properties: {
        ...periodSchema,
        search: { type: "string", description: "Часть названия ткани/комплектующей, поставщика или комментария" },
        limit: { type: "number", description: "Сколько поступлений, по умолчанию 30, максимум 200" },
      },
    },
    run: async (u, a) => {
      const from = dateArg(a.from);
      const to = dateArg(a.to);
      const search = typeof a.search === "string" && a.search.trim() ? `%${a.search.trim().toLowerCase()}%` : null;
      const limit = clampLimit(a.limit, 30, 200);
      const list = await rows(sql`
        select r.id, r.date::text as date, sp.name as supplier, r.total, r.comment
        from warehouse_receipts r left join suppliers sp on sp.id = r.supplier_id
        where r.user_id = ${u} and r.deleted_at is null
          and (${from}::date is null or r.date >= ${from}::date)
          and (${to}::date is null or r.date <= ${to}::date)
          and (${search}::text is null or lower(coalesce(r.comment, '') || ' ' || coalesce(sp.name, '')) like ${search}
            or exists (select 1 from warehouse_receipt_items i left join fabrics f on f.id = i.fabric_id
              left join components c on c.id = i.component_id
              where i.receipt_id = r.id and lower(coalesce(f.name, c.name, '')) like ${search}))
        order by r.date desc, r.created_at desc limit ${limit}`);
      if (!list.length) return [];
      const ids = list.map((r) => String(r.id));
      const items = await rows(sql`
        select i.receipt_id, i.item_type, coalesce(f.name, c.name) as item, c.unit, i.quantity, i.price, i.total, o.order_number as for_order
        from warehouse_receipt_items i left join orders o on o.id = i.order_id left join fabrics f on f.id = i.fabric_id left join components c on c.id = i.component_id
        where i.receipt_id in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})`);
      return list.map(({ id, ...r }) => ({
        ...r,
        total: num(r.total),
        items: items
          .filter((i) => i.receipt_id === id)
          .map(({ receipt_id: _r, ...i }) => ({ ...i, quantity: num(i.quantity), price: num(i.price), total: num(i.total) })),
      }));
    },
  },
  {
    name: "crm_stock",
    title: "Остатки и цены материалов",
    description:
      "Остатки тканей и комплектующих: поступило, списано, остаток, средняя и последняя цена закупки, ручная цена ткани из справочника.",
    inputSchema: { type: "object", properties: { search: { type: "string", description: "Часть названия" } } },
    run: async (u, a) => {
      const search = typeof a.search === "string" && a.search.trim() ? `%${a.search.trim().toLowerCase()}%` : null;
      const list = await rows(sql`
        with items as (
          select 'fabric' as kind, f.id, f.name, 'м²' as unit, f.price as manual_price, f.fabric_type
          from fabrics f where f.user_id = ${u} and f.deleted_at is null
          union all
          select 'component', c.id, c.name, coalesce(c.unit, 'шт'), null, null
          from components c where c.user_id = ${u} and c.deleted_at is null
        ),
        rec as (
          select coalesce(i.fabric_id, i.component_id) as id, sum(i.quantity) as qty, sum(i.total) as value,
            (array_agg(i.price order by (i.price > 0) desc, (i.order_id is null) desc, (r.supplier_id is not null) desc, r.date desc, r.created_at desc))[1] as last_price, max(r.date)::text as last_date
          from warehouse_receipt_items i join warehouse_receipts r on r.id = i.receipt_id
          where r.user_id = ${u} and r.deleted_at is null group by 1
        ),
        wo as (
          select coalesce(fabric_id, component_id) as id, sum(quantity) as qty
          from warehouse_writeoffs where user_id = ${u} group by 1
        )
        select it.kind, it.name, it.unit, it.fabric_type, coalesce(rec.qty, 0) as received, coalesce(wo.qty, 0) as written_off,
          coalesce(rec.qty, 0) - coalesce(wo.qty, 0) as balance,
          case when rec.qty > 0 then rec.value / rec.qty end as avg_price, rec.last_price, rec.last_date, it.manual_price
        from items it left join rec on rec.id = it.id left join wo on wo.id = it.id
        where (${search}::text is null or lower(it.name) like ${search})
        order by it.kind, it.name`);
      return list.map((r) => ({
        ...r,
        received: num(r.received),
        written_off: num(r.written_off),
        balance: num(r.balance),
        avg_price: r.avg_price == null ? null : num(r.avg_price),
        last_price: r.last_price == null ? null : num(r.last_price),
        manual_price: r.manual_price == null ? null : num(r.manual_price),
      }));
    },
  },
  {
    name: "crm_profit_loss",
    title: "Доходы и расходы (ОПиУ)",
    description:
      "ОПиУ (отчёт о прибылях и убытках) за период: выручка, себестоимость продаж (по списаниям материалов), расходы по статьям, прибыль. Предупреждает, если у отгрузок нет списаний.",
    inputSchema: { type: "object", properties: periodSchema, required: ["from", "to"] },
    run: async (u, a) => {
      const from = dateArg(a.from);
      const to = dateArg(a.to);
      if (!from || !to || from > to) throw new Error("Укажите период from/to в формате ГГГГ-ММ-ДД");
      const data = await loadFinData(u);
      const { _core, sections, ...report } = calculateProfitAndLoss(data, from, to);
      return {
        ...report,
        sections: sections.map((s) => ({
          title: s.title,
          total: s.total,
          groups: s.groups.map((g) => ({ title: g.title, amount: g.amount, children: g.children?.map((c) => ({ title: c.title, amount: c.amount })) })),
        })),
      };
    },
  },
  {
    name: "crm_dealer_debts",
    title: "Долги дилеров",
    description: "Долги дилеров на сегодня: сколько начислено, оплачено и остаток (больше нуля — дилер должен).",
    inputSchema: { type: "object", properties: {} },
    run: async (u) => {
      const data = await loadFinData(u);
      return dealerSettlements(data, moscowToday())
        .filter((d) => d.balance !== 0)
        .sort((a, b) => b.balance - a.balance)
        .map((d) => ({ dealer: d.name, charged: rub(d.charged), paid: rub(d.paid), debt: rub(d.balance) }));
    },
  },
  {
    name: "crm_supplier_debts",
    title: "Долги поставщикам",
    description:
      "Сколько мы должны поставщикам на сегодня — те же цифры, что в «Финансы → Взаиморасчёты»: начальный долг, поступления, оплаты и остаток (больше нуля — должны мы, меньше нуля — заплатили вперёд). С параметром supplier — ещё и все поступления и оплаты по датам, для сверки.",
    inputSchema: {
      type: "object",
      properties: { supplier: { type: "string", description: "Часть названия поставщика — показать движения по датам" } },
    },
    run: async (u, a) => {
      const today = moscowToday();
      const data = await loadFinData(u, { settlementsOnly: true });
      const search = typeof a.supplier === "string" ? a.supplier.trim().toLowerCase() : "";
      const list = supplierSettlements(data, today)
        .filter((s) => (search ? s.name.toLowerCase().includes(search) : s.balance !== 0))
        .sort((x, y) => y.balance - x.balance);
      return {
        asOf: today,
        weOweTotal: rub(list.reduce((sum, s) => sum + Math.max(s.balance, 0), 0)),
        suppliers: list.map((s) => {
          const st = partyStatement(data, "supplier", s.id, {}, today);
          return {
            supplier: s.name,
            openingDebt: st?.totals.opening ?? 0,
            charged: rub(s.charged),
            paid: rub(s.paid),
            debt: rub(s.balance),
            ...(search
              ? {
                  moves: st?.rows.map((m) => ({
                    date: m.date,
                    what: m.type === "receipt" ? "Поступление" : m.type === "payment" ? "Оплата поставщику" : "Возврат от поставщика",
                    note: m.note,
                    change: rub(Math.round((m.increase - m.decrease) * 100)),
                    debtAfter: m.closing,
                  })),
                }
              : {}),
          };
        }),
      };
    },
  },
];

const INSTRUCTIONS =
  "Данные CRM производства жалюзи (заказы дилеров, цех, склад тканей и комплектующих, касса). Только чтение. " +
  "Суммы — в рублях, даты — ГГГГ-ММ-ДД, время Москвы. Начинай с crm_overview. " +
  "Себестоимость в ОПиУ = списанные материалы по заказу (crm_order → writeoffs), а не поле cost_price в заказе. " +
  "Отвечай владельцу коротко и простыми словами.";

// ---------- протокол ----------

interface RpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

const rpcError = (id: RpcRequest["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

async function handleRpc(ownerUserId: string, msg: RpcRequest) {
  const id = msg.id;
  switch (msg.method) {
    case "initialize": {
      const asked = String(msg.params?.protocolVersion ?? "");
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "crm-zhaluzi", title: "CRM Жалюзи", version: "1.0.0" },
          instructions: INSTRUCTIONS,
        },
      };
    }
    case "ping":
      return { jsonrpc: "2.0", id, result: {} };
    case "tools/list":
      return {
        jsonrpc: "2.0",
        id,
        result: {
          tools: TOOLS.map((t) => ({
            name: t.name,
            title: t.title,
            description: t.description,
            inputSchema: t.inputSchema,
            annotations: { title: t.title, readOnlyHint: true },
          })),
        },
      };
    case "tools/call": {
      const name = String(msg.params?.name ?? "");
      const tool = TOOLS.find((t) => t.name === name);
      if (!tool) return rpcError(id, -32602, `Нет инструмента ${name}`);
      const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
      try {
        const result = await tool.run(ownerUserId, args);
        return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(result) }] } };
      } catch (e) {
        const message = e instanceof Error && !/sql|relation|column|syntax/i.test(e.message) ? e.message : "Ошибка запроса";
        if (!(e instanceof Error) || message === "Ошибка запроса") console.error(`[mcp ${name}]`, e);
        return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: message }], isError: true } };
      }
    }
    default:
      return rpcError(id, -32601, `Метод не поддерживается: ${msg.method}`);
  }
}

/** Ограничение частоты: 120 запросов в минуту на ссылку. */
const hits = new Map<string, { at: number; n: number }>();

export async function mcpHandler(req: Request, res: Response) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "GET") return res.status(405).set("Allow", "POST").end();
  if (req.method === "DELETE") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).set("Allow", "POST").end();

  const token = String(req.params.token ?? "");
  const ownerUserId = await ownerForToken(token).catch(() => null);
  if (!ownerUserId) return res.status(404).json({ message: "Ссылка не найдена или отключена" });

  const key = hashMcpToken(token);
  const h = hits.get(key);
  const now = Date.now();
  if (!h || now - h.at > 60_000) hits.set(key, { at: now, n: 1 });
  else if (++h.n > 120) return res.status(429).json({ message: "Слишком много запросов" });

  const body = req.body as RpcRequest | RpcRequest[];
  const batch = Array.isArray(body) ? body : [body];
  if (!batch.length || batch.some((m) => !m || typeof m !== "object")) {
    return res.status(400).json(rpcError(null, -32700, "Неверный запрос"));
  }
  const responses = [];
  for (const m of batch) {
    if (m.id === undefined || m.id === null) continue; // уведомления — без ответа
    responses.push(await handleRpc(ownerUserId, m));
  }
  if (!responses.length) return res.status(202).end();
  res.json(Array.isArray(body) ? responses : responses[0]);
}
