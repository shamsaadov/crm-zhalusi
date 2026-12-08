import { createContext, useContext, type ReactNode } from "react";

// Отдельного пароля на отчёты больше нет: кто вошёл и имеет право на раздел — тот и видит.
// Контекст оставлен, чтобы старые места вызова работали без изменений.
interface ReportAccessContextType {
  isUnlocked: boolean;
  hasReportPassword: boolean;
  isLoading: boolean;
  requestAccess: (onSuccess?: () => void, onCancel?: () => void) => void;
  lock: () => void;
}

const value: ReportAccessContextType = {
  isUnlocked: true,
  hasReportPassword: false,
  isLoading: false,
  requestAccess: (onSuccess) => onSuccess?.(),
  lock: () => {},
};

const ReportAccessContext = createContext<ReportAccessContextType>(value);

export function ReportAccessProvider({ children }: { children: ReactNode }) {
  return <ReportAccessContext.Provider value={value}>{children}</ReportAccessContext.Provider>;
}

export function useReportAccess() {
  return useContext(ReportAccessContext);
}
