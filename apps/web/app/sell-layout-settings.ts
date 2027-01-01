export type SellLayoutSettings = { showCategoryIcons: boolean; categoryMode: "filter" | "sections"; enableDiscounts: boolean };
export const DEFAULT_SELL_LAYOUT: SellLayoutSettings = { showCategoryIcons: true, categoryMode: "filter", enableDiscounts: true };
export function parseSellLayout(value: unknown): SellLayoutSettings {
  const v = value && typeof value === "object" ? value as Record<string, unknown> : {};
  return { showCategoryIcons: typeof v.showCategoryIcons === "boolean" ? v.showCategoryIcons : true,
    categoryMode: v.categoryMode === "sections" ? "sections" : "filter",
    enableDiscounts: typeof v.enableDiscounts === "boolean" ? v.enableDiscounts : true };
}
