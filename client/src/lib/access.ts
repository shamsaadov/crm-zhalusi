// Права сотрудника в интерфейсе. Сервер проверяет то же самое сам — здесь только
// чтобы не показывать разделы и кнопки, которые всё равно ответят «Нет доступа».

import { useAuth } from "@/lib/auth";

export type SectionKey = "sales" | "production" | "warehouse" | "finance" | "reports" | "directories" | "settings";
export type Level = "none" | "view" | "edit";

export interface Rights {
  sections: Record<SectionKey, Level>;
  costs: boolean;
}

export interface AccessInfo {
  kind: "owner" | "staff" | "device";
  name: string;
  isOwner: boolean;
  positionName: string | null;
  rights: Rights;
}

const RANK: Record<Level, number> = { none: 0, view: 1, edit: 2 };

/** Нужный раздел для страницы: "any" — всем, "owner" — только собственнику. */
type Need = SectionKey | "any" | "owner";

const PATH_RULES: [RegExp, Need][] = [
  [/^\/(profile|notifications)(\/|$)/, "any"],
  [/^\/settings\/staff(\/|$)/, "owner"],
  [/^\/(orders|kanban)(\/|$)/, "sales"],
  [/^\/production(\/|$)/, "production"],
  [/^\/warehouse(\/|$)/, "warehouse"],
  [/^\/finance(\/|$)/, "finance"],
  [/^\/(dashboard|reports)(\/|$)/, "reports"],
  [/^\/lists(\/|$)/, "directories"],
  [/^\/(settings|audit-log|app-notifications)(\/|$)/, "settings"],
];

/** Раздел меню (ключ из navigation.ts) → раздел прав. */
const NAV_SECTION_NEED: Record<string, Need> = {
  main: "reports",
  sales: "sales",
  production: "production",
  warehouse: "warehouse",
  finance: "finance",
  reports: "reports",
  lists: "directories",
  history: "settings",
  settings: "any",
};

export function canRights(access: AccessInfo | undefined, need: Need, level: Exclude<Level, "none"> = "view") {
  if (!access || access.isOwner) return true;
  if (need === "any") return true;
  if (need === "owner") return false;
  return RANK[access.rights.sections[need] ?? "none"] >= RANK[level];
}

export function needForPath(path: string): Need {
  const p = path.split("?")[0];
  const m = /^\/section\/([^/]+)/.exec(p);
  if (m) return NAV_SECTION_NEED[m[1]] ?? "owner";
  return PATH_RULES.find(([re]) => re.test(p))?.[1] ?? "any";
}

export function needForNavSection(key: string): Need {
  return NAV_SECTION_NEED[key] ?? "owner";
}

export function useAccess() {
  const { user } = useAuth();
  const access = (user as { access?: AccessInfo } | null)?.access;
  const isOwner = !access || access.isOwner;
  return {
    access,
    isOwner,
    showCosts: isOwner || !!access?.rights.costs,
    can: (section: SectionKey, level: Exclude<Level, "none"> = "view") => canRights(access, section, level),
    canPath: (path: string) => canRights(access, needForPath(path)),
    canNavSection: (key: string) => canRights(access, needForNavSection(key)),
    /** Первая страница, куда сотруднику можно. */
    homePath: () => {
      if (canRights(access, "reports")) return "/dashboard";
      if (canRights(access, "sales")) return "/orders";
      if (canRights(access, "production")) return "/production";
      if (canRights(access, "finance")) return "/finance";
      if (canRights(access, "warehouse")) return "/warehouse";
      return "/profile";
    },
  };
}
