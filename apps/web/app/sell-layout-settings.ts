export type SellLayoutSettings = { showCategoryIcons: boolean; categoryMode: "filter" | "sections" };
export const DEFAULT_SELL_LAYOUT: SellLayoutSettings = { showCategoryIcons: true, categoryMode: "filter" };
export function parseSellLayout(value: unknown): SellLayoutSettings {
  const v = value && typeof value === "object" ? value as Record<string, unknown> : {};
  return { showCategoryIcons: typeof v.showCategoryIcons === "boolean" ? v.showCategoryIcons : true,
    categoryMode: v.categoryMode === "sections" ? "sections" : "filter" };
}
