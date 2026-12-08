// API настроек WhatsApp (Wappi):
//   GET  /api/whatsapp/settings  — подключение, события, дилеры без телефона
//   PUT  /api/whatsapp/settings  — сохранить (токен пишется, но никогда не возвращается)
//   POST /api/whatsapp/check     — проверить подключение в Wappi
//   POST /api/whatsapp/test      — тестовое сообщение на номер
//   GET  /api/whatsapp/messages  — журнал отправленных сообщений

import { Router, Request, Response, NextFunction } from "express";
import {
  WHATSAPP_EVENTS,
  checkStatus,
  dealersWithoutPhone,
  getSettingsRow,
  publicSettings,
  recentMessages,
  saveSettings,
  sendTest,
} from "../whatsapp";

interface AuthRequest extends Request {
  userId?: string;
}
type AuthMiddleware = (req: AuthRequest, res: Response, next: NextFunction) => void;

const errorText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

export function createWhatsappRouter(authMiddleware: AuthMiddleware): Router {
  const router = Router();

  router.get("/whatsapp/settings", authMiddleware, async (req: AuthRequest, res: Response) => {
    try {
      const userId = req.userId!;
      res.json({
        ...publicSettings(await getSettingsRow(userId)),
        eventLabels: Object.fromEntries(Object.entries(WHATSAPP_EVENTS).map(([k, v]) => [k, v.label])),
        dealersWithoutPhone: await dealersWithoutPhone(userId),
      });
    } catch (error) {
      console.error("WhatsApp settings error:", error);
      res.status(500).json({ message: "Не удалось загрузить настройки WhatsApp" });
    }
  });

  router.put("/whatsapp/settings", authMiddleware, async (req: AuthRequest, res: Response) => {
    try {
      const { profileId, token, enabled, events, signature } = req.body ?? {};
      res.json(
        await saveSettings(req.userId!, {
          profileId: typeof profileId === "string" ? profileId : undefined,
          token: typeof token === "string" ? token : undefined,
          enabled: typeof enabled === "boolean" ? enabled : undefined,
          events: events && typeof events === "object" ? events : undefined,
          signature: typeof signature === "string" ? signature : undefined,
        }),
      );
    } catch (error) {
      console.error("WhatsApp save error:", error);
      res.status(500).json({ message: errorText(error, "Не удалось сохранить настройки") });
    }
  });

  router.post("/whatsapp/check", authMiddleware, async (req: AuthRequest, res: Response) => {
    try {
      res.json(await checkStatus(req.userId!));
    } catch (error) {
      res.status(400).json({ message: errorText(error, "Не удалось проверить подключение") });
    }
  });

  router.post("/whatsapp/test", authMiddleware, async (req: AuthRequest, res: Response) => {
    try {
      await sendTest(req.userId!, String(req.body?.phone ?? ""));
      res.json({ ok: true });
    } catch (error) {
      res.status(400).json({ message: errorText(error, "Не удалось отправить") });
    }
  });

  router.get("/whatsapp/messages", authMiddleware, async (req: AuthRequest, res: Response) => {
    try {
      res.json(await recentMessages(req.userId!, 100));
    } catch (error) {
      console.error("WhatsApp messages error:", error);
      res.status(500).json({ message: "Не удалось загрузить журнал" });
    }
  });

  return router;
}
