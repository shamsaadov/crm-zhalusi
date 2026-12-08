import type { ReactNode } from "react";

// Раньше отчёты закрывались отдельным паролем. Теперь доступ решают права должности
// (вход в аккаунт + раздел «Отчёты»), второй пароль не нужен.
export function ProtectedReport({ children }: { children: ReactNode; title?: string; fallbackUrl?: string }) {
  return <>{children}</>;
}
