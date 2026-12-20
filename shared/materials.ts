// Расход материалов на одно изделие — единые правила для себестоимости,
// проверки остатков и списания со склада (сервер и клиент считают одинаково).
//
// Ткань: (ширина + припуск) × (высота × слои + припуск). У зебры два слоя.
// Припуски и «работа цеха» задаются в справочнике систем; если не заданы —
// берутся значения по умолчанию ниже (как в окне «Раскрой»: 3 см с каждого бока
// и 20 см по высоте).

export const DEFAULT_FABRIC_WIDTH_ALLOWANCE_CM = 6;
export const DEFAULT_FABRIC_HEIGHT_ALLOWANCE_CM = 20;
export const DEFAULT_WORKSHOP_COST = 150;

export const METRIC_UNITS = ["м", "пм", "п.м.", "м.п."];

type Num = string | number | null | undefined;

export interface SystemMaterialRules {
  fabricWidthAllowanceCm?: Num;
  fabricHeightAllowanceCm?: Num;
  workshopCost?: Num;
}

function num(v: Num, fallback: number): number {
  if (v === null || v === undefined || v === "") return fallback;
  const n = typeof v === "number" ? v : parseFloat(v);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export function fabricLayers(fabricType: string | null | undefined): number {
  return fabricType === "zebra" ? 2 : 1;
}

export function fabricAllowances(system?: SystemMaterialRules | null) {
  return {
    widthCm: num(system?.fabricWidthAllowanceCm, DEFAULT_FABRIC_WIDTH_ALLOWANCE_CM),
    heightCm: num(system?.fabricHeightAllowanceCm, DEFAULT_FABRIC_HEIGHT_ALLOWANCE_CM),
  };
}

/** Чистая площадь изделия по размерам, м² (без слоёв и припусков). */
export function netAreaM2(widthCm: number, heightCm: number): number {
  if (!(widthCm > 0) || !(heightCm > 0)) return 0;
  return (widthCm * heightCm) / 10000;
}

/** Расход ткани на одно изделие с учётом слоёв и припусков на раскрой, м². */
export function fabricQtyM2(
  widthCm: number,
  heightCm: number,
  fabricType: string | null | undefined,
  system?: SystemMaterialRules | null
): number {
  if (!(widthCm > 0) || !(heightCm > 0)) return 0;
  const a = fabricAllowances(system);
  return ((widthCm + a.widthCm) * (heightCm * fabricLayers(fabricType) + a.heightCm)) / 10000;
}

/** Работа цеха (оплата сборщику) за одно изделие, ₽. */
export function workshopCost(system?: SystemMaterialRules | null): number {
  return num(system?.workshopCost, DEFAULT_WORKSHOP_COST);
}

export function isMetricUnit(unit: string | null | undefined): boolean {
  return METRIC_UNITS.includes((unit || "шт").toLowerCase());
}

/** Расход комплектующей системы на одно изделие (м — по ширине/высоте, шт — как есть). */
export function componentQty(
  widthCm: number,
  heightCm: number,
  unit: string | null | undefined,
  rule: { quantity?: Num; sizeSource?: string | null; sizeMultiplier?: Num }
): number {
  const qty = num(rule.quantity, 1);
  if (!isMetricUnit(unit)) return qty;
  const size = rule.sizeSource === "height" ? heightCm / 100 : widthCm / 100;
  return size * num(rule.sizeMultiplier, 1) * qty;
}
