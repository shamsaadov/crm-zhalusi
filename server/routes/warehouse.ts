import { Router, Request, Response, NextFunction } from "express";
import { storage } from "../storage";
import { logAudit } from "../audit";
import { generalPriceItems, oldestFirstForPrice } from "../purchase-price";

interface AuthRequest extends Request {
  userId?: string;
}

type AuthMiddleware = (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => void;


// Поступление: только поля документа и строк. Владелец, id и итог задаёт сервер.
function receiptFields(body: any) {
  const out: Record<string, unknown> = {};
  for (const k of ["supplierId", "date", "comment"]) {
    if (body && k in body) out[k] = body[k] === "" ? null : body[k];
  }
  return out;
}

function receiptItemFields(item: any) {
  return {
    itemType: item?.itemType,
    fabricId: item?.itemType === "fabric" ? item?.fabricId ?? null : null,
    componentId: item?.itemType === "component" ? item?.componentId ?? null : null,
    quantity: item?.quantity,
    price: item?.price,
    total: item?.total,
    orderId: item?.orderId || null,
  };
}

/** Заказы из строк «Под заказ» должны быть нашими. Возвращает текст ошибки. */
async function checkItemOrders(userId: string, items: any): Promise<string | null> {
  if (!Array.isArray(items)) return null;
  for (const id of Array.from(new Set(items.map((i) => i?.orderId).filter(Boolean)))) {
    const order = await storage.getOrder(String(id));
    if (!order || order.userId !== userId) return "Заказ, под который куплен товар, не найден";
  }
  return null;
}

export function createWarehouseRouter(authMiddleware: AuthMiddleware): Router {
  const router = Router();

  // ===== WAREHOUSE =====
  router.get(
    "/warehouse",
    authMiddleware,
    async (req: AuthRequest, res: Response) => {
      try {
        const limit = parseInt(req.query.limit as string) || 20;
        const cursor = req.query.cursor as string | undefined;
        const paginated = req.query.paginated === "true";
        const supplierId =
          typeof req.query.supplierId === "string" &&
          req.query.supplierId !== "all"
            ? req.query.supplierId
            : undefined;
        const from =
          typeof req.query.from === "string" && req.query.from.length > 0
            ? req.query.from
            : undefined;
        const to =
          typeof req.query.to === "string" && req.query.to.length > 0
            ? req.query.to
            : undefined;
        const search =
          typeof req.query.search === "string" && req.query.search.length > 0
            ? req.query.search
            : undefined;

        // Помеченные на удаление: по умолчанию скрыты; ?deleted=include|only — показать.
        const deleted: "exclude" | "include" | "only" =
          req.query.deleted === "include" || req.query.deleted === "only"
            ? (req.query.deleted as "include" | "only")
            : "exclude";
        const supplierList = await storage.getSuppliers(req.userId!);

        const enrichReceipt = async (r: any) => {
          const items = await storage.getWarehouseReceiptItems(r.id);
          return {
            ...r,
            supplier: supplierList.find((s) => s.id === r.supplierId),
            supplierBalance: supplierList.find((s) => s.id === r.supplierId)
              ?.balance,
            itemsCount: items.length,
          };
        };

        if (paginated) {
          const result = await storage.getWarehouseReceiptsPaginated(
            req.userId!,
            { limit, cursor },
            { supplierId, from, to, search, deleted }
          );

          const enriched = await Promise.all(result.data.map(enrichReceipt));

          res.json({
            data: enriched,
            nextCursor: result.nextCursor,
            hasMore: result.hasMore,
          });
        } else {
          // Legacy non-paginated response for backward compatibility
          const receipts = await storage.getWarehouseReceipts(req.userId!, {
            supplierId,
            from,
            to,
            search,
            deleted,
          });
          const enriched = await Promise.all(receipts.map(enrichReceipt));
          res.json(enriched);
        }
      } catch (error) {
        console.error("Warehouse list error:", error);
        res.status(500).json({ message: "Ошибка сервера" });
      }
    }
  );

  router.get(
    "/warehouse/previous-price",
    authMiddleware,
    async (req: AuthRequest, res: Response) => {
      try {
        const { itemType, itemId } = req.query;
        if (!itemType || !itemId) {
          return res.json({ price: null });
        }
        const price = await storage.getPreviousPrice(
          itemType as string,
          itemId as string
        );
        res.json({ price });
      } catch (error) {
        console.error(`[${req.method} ${req.path}]`, error);
        res.status(500).json({ message: "Ошибка сервера" });
      }
    }
  );

  // Объявлен раньше /warehouse/:id — иначе «writeoffs» воспринимался как id поступления.
  router.get(
    "/warehouse/writeoffs",
    authMiddleware,
    async (req: AuthRequest, res: Response) => {
      try {
        const [writeoffs, orders, fabrics, components] = await Promise.all([
          storage.getWarehouseWriteoffs(req.userId!),
          storage.getOrders(req.userId!),
          storage.getFabrics(req.userId!),
          storage.getComponents(req.userId!),
        ]);

        const writeoffsWithRelations = writeoffs.map((wo) => ({
          ...wo,
          order: orders.find((o) => o.id === wo.orderId),
          fabric: fabrics.find((f) => f.id === wo.fabricId),
          component: components.find((c) => c.id === wo.componentId),
        }));

        // Sort by date descending
        writeoffsWithRelations.sort(
          (a, b) =>
            new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime()
        );

        res.json(writeoffsWithRelations);
      } catch (error) {
        console.error("Get writeoffs error:", error);
        res.status(500).json({ message: "Ошибка сервера" });
      }
    }
  );

  router.get(
    "/warehouse/:id",
    authMiddleware,
    async (req: AuthRequest, res: Response) => {
      try {
        const receipt = await storage.getWarehouseReceipt(req.params.id);
        if (!receipt || receipt.userId !== req.userId) {
          return res.status(404).json({ message: "Поступление не найдено" });
        }
        const items = await storage.getWarehouseReceiptItems(receipt.id);
        const supplierList = await storage.getSuppliers(req.userId!);
        const fabricList = await storage.getFabrics(req.userId!);
        const componentList = await storage.getComponents(req.userId!);

        const enrichedItems = items.map((item) => ({
          ...item,
          fabric: fabricList.find((f) => f.id === item.fabricId),
          component: componentList.find((c) => c.id === item.componentId),
        }));

        res.json({
          ...receipt,
          supplier: supplierList.find((s) => s.id === receipt.supplierId),
          items: enrichedItems,
        });
      } catch (error) {
        console.error(`[${req.method} ${req.path}]`, error);
        res.status(500).json({ message: "Ошибка сервера" });
      }
    }
  );

  router.post(
    "/warehouse",
    authMiddleware,
    async (req: AuthRequest, res: Response) => {
      try {
        const { items } = req.body;
        const orderError = await checkItemOrders(req.userId!, items);
        if (orderError) return res.status(400).json({ message: orderError });
        const receiptData = receiptFields(req.body);

        let total = 0;
        if (items && Array.isArray(items)) {
          total = items.reduce(
            (sum: number, item: any) => sum + parseFloat(item.total || "0"),
            0
          );
        }

        const receipt = await storage.createWarehouseReceipt({
          ...(receiptData as any),
          total: total.toString(),
          userId: req.userId!,
        });

        if (items && Array.isArray(items)) {
          for (const item of items) {
            await storage.createWarehouseReceiptItem({
              ...receiptItemFields(item),
              receiptId: receipt.id,
            } as any);
          }
        }

        logAudit({
          userId: req.userId!,
          action: "create",
          entityType: "warehouse_receipt",
          entityId: receipt.id,
          after: receipt,
        });

        res.json(receipt);
      } catch (error) {
        console.error("Create warehouse error:", error);
        res.status(500).json({ message: "Ошибка сервера" });
      }
    }
  );

  router.put(
    "/warehouse/:id",
    authMiddleware,
    async (req: AuthRequest, res: Response) => {
      try {
        const existing = await storage.getWarehouseReceipt(req.params.id);
        if (!existing || existing.userId !== req.userId) {
          return res.status(404).json({ message: "Поступление не найдено" });
        }
        const orderError = await checkItemOrders(req.userId!, req.body.items);
        if (orderError) return res.status(400).json({ message: orderError });
        let { items } = req.body;
        if (Array.isArray(items)) {
          // Прежняя форма склада не знает про «Под заказ» — привязку не теряем.
          const before = await storage.getWarehouseReceiptItems(req.params.id);
          items = items.map((item: any) => {
            if (!item || "orderId" in item) return item;
            const at = before.findIndex((b) =>
              item.itemType === "fabric" ? b.fabricId === item.fabricId : b.componentId === item.componentId
            );
            return at < 0 ? item : { ...item, orderId: before.splice(at, 1)[0].orderId };
          });
        }
        const receiptData = receiptFields(req.body);
        let total = 0;
        if (items && Array.isArray(items)) {
          total = items.reduce(
            (sum: number, item: any) => sum + parseFloat(item.total || "0"),
            0
          );
        }

        const receipt = await storage.updateWarehouseReceipt(req.params.id, {
          ...(receiptData as any),
          total: total.toString(),
        });

        if (!receipt) {
          return res.status(404).json({ message: "Поступление не найдено" });
        }

        // Delete old items and create new ones
        await storage.deleteWarehouseReceiptItemsByReceiptId(receipt.id);
        if (items && Array.isArray(items)) {
          for (const item of items) {
            await storage.createWarehouseReceiptItem({
              ...receiptItemFields(item),
              receiptId: receipt.id,
            } as any);
          }
        }
        logAudit({
          userId: req.userId!,
          action: "update",
          entityType: "warehouse_receipt",
          entityId: receipt.id,
          before: existing,
          after: receipt,
        });

        res.json(receipt);
      } catch (error) {
        console.error("Update warehouse error:", error);
        res.status(500).json({ message: "Ошибка сервера" });
      }
    }
  );

  router.delete(
    "/warehouse/:id",
    authMiddleware,
    async (req: AuthRequest, res: Response) => {
      try {
        const before = await storage.getWarehouseReceipt(req.params.id);
        if (!before || before.userId !== req.userId) {
          return res.status(404).json({ message: "Поступление не найдено" });
        }
        await storage.deleteWarehouseReceipt(req.params.id);

        if (before) {
          logAudit({
            userId: req.userId!,
            action: "delete",
            entityType: "warehouse_receipt",
            entityId: req.params.id,
            before,
          });
        }

        res.json({ success: true });
      } catch (error) {
        console.error(`[${req.method} ${req.path}]`, error);
        res.status(500).json({ message: "Ошибка сервера" });
      }
    }
  );

  /** Учётный остаток одной позиции: приходы минус списания (как в «Остатках»). */
  async function currentStock(userId: string, itemId: string): Promise<number> {
    const [receipts, writeoffs] = await Promise.all([
      storage.getWarehouseReceipts(userId),
      storage.getWarehouseWriteoffs(userId),
    ]);
    const items = (await Promise.all(receipts.map((r) => storage.getWarehouseReceiptItems(r.id)))).flat();
    const sum = (rows: { fabricId: string | null; componentId: string | null; quantity: string | null }[]) =>
      rows
        .filter((x) => (x.fabricId ?? x.componentId) === itemId)
        .reduce((total, x) => total + (parseFloat(x.quantity?.toString() || "0") || 0), 0);
    return sum(items) - sum(writeoffs);
  }

  // Stock levels endpoint
  router.get(
    "/stock",
    authMiddleware,
    async (req: AuthRequest, res: Response) => {
      try {
        const [receipts, fabrics, components, writeoffs] = await Promise.all([
          storage.getWarehouseReceipts(req.userId!),
          storage.getFabrics(req.userId!),
          storage.getComponents(req.userId!),
          storage.getWarehouseWriteoffs(req.userId!),
        ]);

        const receiptDate = new Map(receipts.map((r) => [r.id, r.date]));
        const bookValue = new Map<string, number>();
        const lastMovement = new Map<string, string>();
        const trackMovement = (id: string, date: string | null | undefined, delta: number) => {
          bookValue.set(id, (bookValue.get(id) ?? 0) + delta);
          if (date && (!lastMovement.has(id) || date > lastMovement.get(id)!)) lastMovement.set(id, date);
        };

        // Get all receipt items in parallel
        const itemsArrays = await Promise.all(
          oldestFirstForPrice(receipts).map((receipt) =>
            storage.getWarehouseReceiptItems(receipt.id)
          )
        );
        const allItems = itemsArrays.flat();

        // Средняя и последняя цена — без купленного под конкретные заказы.
        const general = new Map<string, { last: number; value: number; qty: number }>();
        for (const item of generalPriceItems(allItems)) {
          const id = item.fabricId ?? item.componentId;
          if (!id) continue;
          const g = general.get(id) ?? { last: 0, value: 0, qty: 0 };
          const qty = parseFloat(item.quantity?.toString() || "0");
          const price = parseFloat(item.price?.toString() || "0");
          g.last = price || g.last;
          g.value += qty * price;
          g.qty += qty;
          general.set(id, g);
        }

        // Calculate fabric stock (receipts)
        const fabricStock: Record<
          string,
          {
            quantity: number;
            totalReceived: number;
            lastPrice: number;
            avgPrice: number;
            totalValue: number;
          }
        > = {};
        for (const item of allItems.filter((i) => i.fabricId)) {
          const fabricId = item.fabricId!;
          if (!fabricStock[fabricId]) {
            fabricStock[fabricId] = {
              quantity: 0,
              totalReceived: 0,
              lastPrice: 0,
              avgPrice: 0,
              totalValue: 0,
            };
          }
          const qty = parseFloat(item.quantity?.toString() || "0");
          const price = parseFloat(item.price?.toString() || "0");
          fabricStock[fabricId].quantity += qty;
          fabricStock[fabricId].totalReceived += qty;
          fabricStock[fabricId].totalValue += qty * price;
          trackMovement(fabricId, receiptDate.get(item.receiptId), parseFloat(item.total?.toString() || "0"));
        }

        // Балансовая стоимость (приходы − списания по их суммам) и последнее движение —
        // так же считает строку «Запасы» отчёт «Баланс».
        for (const wo of writeoffs) {
          const id = wo.fabricId ?? wo.componentId;
          if (id) trackMovement(id, wo.date, -parseFloat(wo.total?.toString() || "0"));
        }

        // Subtract fabric writeoffs
        for (const wo of writeoffs.filter((w) => w.fabricId)) {
          // Списали то, чего ни разу не приходовали, — это минус, а не ноль.
          const s = (fabricStock[wo.fabricId!] ||= {
            quantity: 0, totalReceived: 0, lastPrice: 0, avgPrice: 0, totalValue: 0,
          });
          s.quantity -= parseFloat(wo.quantity?.toString() || "0");
        }

        // Calculate component stock (receipts)
        const componentStock: Record<
          string,
          {
            quantity: number;
            totalReceived: number;
            lastPrice: number;
            avgPrice: number;
            totalValue: number;
          }
        > = {};
        for (const item of allItems.filter((i) => i.componentId)) {
          const componentId = item.componentId!;
          if (!componentStock[componentId]) {
            componentStock[componentId] = {
              quantity: 0,
              totalReceived: 0,
              lastPrice: 0,
              avgPrice: 0,
              totalValue: 0,
            };
          }
          const qty = parseFloat(item.quantity?.toString() || "0");
          const price = parseFloat(item.price?.toString() || "0");
          componentStock[componentId].quantity += qty;
          componentStock[componentId].totalReceived += qty;
          componentStock[componentId].totalValue += qty * price;
          trackMovement(componentId, receiptDate.get(item.receiptId), parseFloat(item.total?.toString() || "0"));
        }

        // Subtract component writeoffs
        for (const wo of writeoffs.filter((w) => w.componentId)) {
          const s = (componentStock[wo.componentId!] ||= {
            quantity: 0, totalReceived: 0, lastPrice: 0, avgPrice: 0, totalValue: 0,
          });
          s.quantity -= parseFloat(wo.quantity?.toString() || "0");
        }

        for (const stock of [fabricStock, componentStock]) {
          for (const id of Object.keys(stock)) {
            const g = general.get(id);
            stock[id].lastPrice = g?.last ?? 0;
            stock[id].avgPrice = g && g.qty > 0 ? g.value / g.qty : 0;
          }
        }

        // Build response with fabric/component details
        const withBook = (id: string, stock: any) => ({
          ...(stock || { quantity: 0, lastPrice: 0, avgPrice: 0, totalValue: 0 }),
          bookValue: Math.round((bookValue.get(id) ?? 0) * 100) / 100,
          lastMovement: lastMovement.get(id) ?? null,
        });
        const fabricStockList = fabrics.map((f) => ({
          ...f,
          stock: withBook(f.id, fabricStock[f.id]),
        }));

        const componentStockList = components.map((c) => ({
          ...c,
          stock: withBook(c.id, componentStock[c.id]),
        }));

        res.json({
          fabrics: fabricStockList,
          components: componentStockList,
        });
      } catch (error) {
        console.error(`[${req.method} ${req.path}]`, error);
        res.status(500).json({ message: "Ошибка сервера" });
      }
    }
  );

  // Warehouse writeoffs endpoint
  // Get inventory adjustments history
  router.get(
    "/stock/adjustments",
    authMiddleware,
    async (req: AuthRequest, res: Response) => {
      try {
        const [writeoffs, receipts, allFabrics, allComponents] =
          await Promise.all([
            storage.getWarehouseWriteoffs(req.userId!),
            storage.getWarehouseReceipts(req.userId!),
            storage.getFabrics(req.userId!),
            storage.getComponents(req.userId!),
          ]);

        const adjustments: {
          id: string;
          type: "increase" | "decrease";
          itemType: string;
          itemName: string;
          quantity: string;
          date: string;
          comment: string | null;
        }[] = [];

        // Get writeoffs without orderId (inventory adjustments - decreases)
        for (const wo of writeoffs.filter((w) => !w.orderId)) {
          const itemName = wo.fabricId
            ? allFabrics.find((f) => f.id === wo.fabricId)?.name
            : allComponents.find((c) => c.id === wo.componentId)?.name;

          adjustments.push({
            id: wo.id,
            type: "decrease",
            itemType: wo.itemType,
            itemName: itemName || "Неизвестно",
            quantity: wo.quantity?.toString() || "0",
            date: wo.date || "",
            comment: (wo as any).comment || null,
          });
        }

        // Get receipts without supplierId (inventory adjustments - increases)
        for (const receipt of receipts.filter((r) => !r.supplierId)) {
          const items = await storage.getWarehouseReceiptItems(receipt.id);
          for (const item of items) {
            const itemName = item.fabricId
              ? allFabrics.find((f) => f.id === item.fabricId)?.name
              : allComponents.find((c) => c.id === item.componentId)?.name;

            adjustments.push({
              id: item.id,
              type: "increase",
              itemType: item.itemType || "unknown",
              itemName: itemName || "Неизвестно",
              quantity: item.quantity?.toString() || "0",
              date: receipt.date || "",
              comment: receipt.comment || null,
            });
          }
        }

        // Sort by date descending
        adjustments.sort(
          (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
        );

        res.json(adjustments);
      } catch (error) {
        console.error("Get adjustments error:", error);
        res.status(500).json({ message: "Ошибка сервера" });
      }
    }
  );

  // Stock adjustment (inventory) endpoint
  router.post(
    "/stock/adjustment",
    authMiddleware,
    async (req: AuthRequest, res: Response) => {
      try {
        const {
          itemType,
          itemId,
          newQuantity,
          currentQuantity,
          price,
          comment,
        } = req.body;

        const newQty = parseFloat(newQuantity);
        const itemPrice = parseFloat(price || "0") || 0;
        if (!itemId || (itemType !== "fabric" && itemType !== "component") || !Number.isFinite(newQty)) {
          return res.status(400).json({ message: "Укажите фактический остаток" });
        }

        // Разницу считаем от остатка в базе, а не от числа на экране: пока окно было
        // открыто, цех мог списать материал. Если остаток уже другой — просим проверить.
        const currentQty = await currentStock(req.userId!, itemId);
        const seenQty = parseFloat(currentQuantity?.toString() ?? "");
        if (Number.isFinite(seenQty) && Math.abs(seenQty - currentQty) > 0.0005) {
          const show = (n: number) => n.toLocaleString("ru-RU", { maximumFractionDigits: 3 });
          return res.status(409).json({
            message: `Остаток изменился, пока окно было открыто: был ${show(seenQty)}, стал ${show(currentQty)}. Проверьте фактическое количество и проведите ещё раз.`,
            stockChanged: true,
            currentQuantity: currentQty,
          });
        }
        const difference = newQty - currentQty;

        if (Math.abs(difference) < 0.00005) {
          return res.json({ success: true, message: "Без изменений" });
        }

        const today = new Date().toISOString().split("T")[0];
        const total = (Math.abs(difference) * itemPrice).toFixed(2);

        if (difference > 0) {
          // Need to add stock - create a receipt without supplier (adjustment)
          // First get a default supplier or create adjustment receipt
          const receipt = await storage.createWarehouseReceipt({
            date: today,
            supplierId: null,
            total: total,
            comment:
              comment ||
              `Инвентаризация: корректировка +${difference.toFixed(2)}`,
            userId: req.userId!,
          });

          await storage.createWarehouseReceiptItem({
            receiptId: receipt.id,
            itemType,
            fabricId: itemType === "fabric" ? itemId : null,
            componentId: itemType === "component" ? itemId : null,
            quantity: difference.toFixed(4),
            price: itemPrice.toFixed(2),
            total: total,
          });
        } else {
          // Need to reduce stock - create a writeoff
          await storage.createWarehouseWriteoff({
            orderId: null,
            itemType,
            fabricId: itemType === "fabric" ? itemId : null,
            componentId: itemType === "component" ? itemId : null,
            quantity: Math.abs(difference).toFixed(4),
            price: itemPrice.toFixed(2),
            total: total,
            date: today,
            userId: req.userId!,
            comment:
              comment ||
              `Инвентаризация: корректировка ${difference.toFixed(2)}`,
          });
        }

        res.json({ success: true });
      } catch (error) {
        console.error("Stock adjustment error:", error);
        res.status(500).json({ message: "Ошибка сервера" });
      }
    }
  );

  return router;
}
