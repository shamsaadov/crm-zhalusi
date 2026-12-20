// Подтверждение «провести при нехватке материалов»: склад уходит в минус,
// потом выравнивается инвентаризацией. Сервер разрешает это собственнику и тем,
// кто меняет склад (ответ с canOverride: true); остальные видят обычную ошибку.

import { useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ApiError } from "@/lib/queryClient";

export function isOverridableShortage(e: unknown): e is ApiError {
  return e instanceof ApiError && !!e.stockError && e.data?.canOverride === true;
}

export function useShortageConfirm() {
  const [errors, setErrors] = useState<string[] | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const finish = (ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setErrors(null);
  };

  const ask = (e: ApiError) =>
    new Promise<boolean>((resolve) => {
      resolver.current = resolve;
      setErrors(e.errors?.length ? e.errors : [e.message]);
    });

  /** Выполнить запрос; при нехватке спросить и повторить с разрешением уйти в минус. */
  const run = async (request: (allowShortage: boolean) => Promise<Response>) => {
    try {
      return await request(false);
    } catch (e) {
      if (isOverridableShortage(e) && (await ask(e))) return request(true);
      throw e;
    }
  };

  const dialog = (
    <AlertDialog open={errors !== null} onOpenChange={(open) => !open && finish(false)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Не хватает материалов на складе</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2 text-sm">
              <ul className="list-disc space-y-0.5 pl-5">
                {errors?.map((m) => <li key={m}>{m}</li>)}
              </ul>
              <p>
                Можно провести всё равно: материалы спишутся, остаток на складе уйдёт в минус.
                Потом выровняйте склад инвентаризацией.
              </p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => finish(false)}>Отмена</AlertDialogCancel>
          <AlertDialogAction onClick={() => finish(true)}>Провести в минус</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return { run, dialog };
}
