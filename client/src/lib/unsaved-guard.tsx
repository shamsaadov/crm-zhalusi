// Непроведённые изменения в открытом документе: прежде чем уйти на другую вкладку,
// в журнал или закрыть вкладку, спрашиваем. Без этого правки пропадали бы молча.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useBrowserLocation } from "wouter/use-browser-location";
import { ConfirmDialog } from "@/pages/directories/confirm";
import { currentFullPath } from "@/lib/workspace-tabs";

type Action = () => void;

/** Есть ли непроведённые изменения в документе на экране (null — документа нет). */
let hasUnsaved: (() => boolean) | null = null;
let ask: ((leave: Action) => void) | null = null;

/** Выполнить действие, которое уводит с документа; при непроведённых правках — после вопроса. */
export function leaveDocument(action: Action) {
  if (!hasUnsaved?.() || !ask) return action();
  ask(() => {
    hasUnsaved = null;
    action();
  });
}

/** Переходы внутри программы (меню, вкладки, ссылки) — для <Router hook>. */
export const useGuardedLocation: typeof useBrowserLocation = (options) => {
  const [path, navigate] = useBrowserLocation(options);
  const guarded = useCallback<typeof navigate>(
    (to, opts) => {
      if (to.toString() === currentFullPath()) return navigate(to, opts);
      leaveDocument(() => navigate(to, opts));
    },
    [navigate]
  );
  return [path, guarded];
};

/**
 * Подключить документ. Возвращает release(): вызвать после успешной записи,
 * перед переходом, чтобы не спрашивать о только что проведённом.
 */
export function useUnsavedGuard(dirty: boolean) {
  const current = useRef(dirty);
  current.current = dirty;

  // Layout-эффект: при уходе с экрана снимается раньше, чем сработает новый экран.
  useLayoutEffect(() => {
    const check = () => current.current;
    hasUnsaved = check;
    return () => {
      if (hasUnsaved === check) hasUnsaved = null;
    };
  }, []);

  // Закрытие или обновление страницы браузера.
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  return useCallback(() => {
    current.current = false;
  }, []);
}

/** Окно с вопросом — одно на всю программу (App). */
export function UnsavedGuardDialog() {
  const [leave, setLeave] = useState<Action | null>(null);
  useEffect(() => {
    ask = (action) => setLeave(() => action);
    return () => {
      ask = null;
    };
  }, []);
  return (
    <ConfirmDialog
      open={!!leave}
      title="Изменения не проведены"
      text="Если уйти сейчас, они пропадут. Чтобы сохранить, нажмите «Отмена» и проведите документ."
      confirmLabel="Уйти без сохранения"
      onCancel={() => setLeave(null)}
      onConfirm={() => {
        const action = leave;
        setLeave(null);
        action?.();
      }}
    />
  );
}
