// API справочника «Коэффициенты»:
//   GET    /api/coefficient-grids       — все версии таблиц (без ячеек)
//   GET    /api/coefficient-grids/:id   — одна таблица с ячейками
//   POST   /api/coefficient-grids       — новая таблица / версия / система / категория
//   PUT    /api/coefficient-grids/:id   — изменить ячейки, размеры или дату «действует с»
//   DELETE /api/coefficient-grids/:id   — удалить версию
// Изменения пишутся в историю (audit_logs) и сразу применяются к расчёту новых цен.

import { Router, Request, Response, NextFunction } from "express";
import { logAudit } from "../audit";
import { GridValidationError, createGrid, deleteGrid, getGrid, listGrids, updateGrid } from "../coefficient-grids";

interface AuthRequest extends Request {
  userId?: string;
}
type AuthMiddleware = (req: AuthRequest, res: Response, next: NextFunction) => void;

function fail(res: Response, error: unknown, fallback: string) {
  if (error instanceof GridValidationError) return res.status(400).json({ message: error.message });
  console.error(fallback, error);
  return res.status(500).json({ message: fallback });
}

const label = (g: { systemKey: string; category: string; validFrom: string }) =>
  `${g.systemKey}, кат. ${g.category}, с ${g.validFrom}`;

export function createCoefficientGridsRouter(authMiddleware: AuthMiddleware): Router {
  const router = Router();

  router.get("/coefficient-grids", authMiddleware, async (_req: AuthRequest, res: Response) => {
    try {
      res.json(await listGrids());
    } catch (error) {
      fail(res, error, "Не удалось загрузить таблицы коэффициентов");
    }
  });

  router.get("/coefficient-grids/:id", authMiddleware, async (req: AuthRequest, res: Response) => {
    try {
      const grid = await getGrid(req.params.id);
      if (!grid) return res.status(404).json({ message: "Таблица не найдена" });
      res.json(grid);
    } catch (error) {
      fail(res, error, "Не удалось загрузить таблицу");
    }
  });

  router.post("/coefficient-grids", authMiddleware, async (req: AuthRequest, res: Response) => {
    try {
      const grid = await createGrid(req.body ?? {});
      logAudit({
        userId: req.userId!,
        action: "create",
        entityType: "coefficient_grid",
        entityId: grid.id,
        after: { table: label(grid), widths: grid.widths.length, heights: grid.heights.length },
      });
      res.status(201).json(grid);
    } catch (error) {
      fail(res, error, "Не удалось создать таблицу");
    }
  });

  router.put("/coefficient-grids/:id", authMiddleware, async (req: AuthRequest, res: Response) => {
    try {
      const before = await getGrid(req.params.id);
      const grid = await updateGrid(req.params.id, req.body ?? {});
      if (!before || !grid) return res.status(404).json({ message: "Таблица не найдена" });
      let changedCells = 0;
      const sameShape =
        JSON.stringify(before.widths) === JSON.stringify(grid.widths) &&
        JSON.stringify(before.heights) === JSON.stringify(grid.heights);
      if (sameShape) {
        grid.values.forEach((row, i) => row.forEach((v, j) => (changedCells += before.values[i][j] === v ? 0 : 1)));
      }
      logAudit({
        userId: req.userId!,
        action: "update",
        entityType: "coefficient_grid",
        entityId: grid.id,
        before: { table: label(before) },
        after: { table: label(grid), ...(sameShape ? { changedCells } : { resized: true }) },
      });
      res.json(grid);
    } catch (error) {
      fail(res, error, "Не удалось сохранить таблицу");
    }
  });

  router.delete("/coefficient-grids/:id", authMiddleware, async (req: AuthRequest, res: Response) => {
    try {
      const grid = await deleteGrid(req.params.id);
      if (!grid) return res.status(404).json({ message: "Таблица не найдена" });
      logAudit({
        userId: req.userId!,
        action: "delete",
        entityType: "coefficient_grid",
        entityId: grid.id,
        before: { table: label(grid) },
      });
      res.json({ success: true });
    } catch (error) {
      fail(res, error, "Не удалось удалить таблицу");
    }
  });

  return router;
}
