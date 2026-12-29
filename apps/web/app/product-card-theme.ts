export const PRODUCT_CARD_THEMES = ["pastel", "classic", "compact"] as const;
export type ProductCardTheme = (typeof PRODUCT_CARD_THEMES)[number];

export function isProductCardTheme(value: unknown): value is ProductCardTheme {
  return PRODUCT_CARD_THEMES.some(theme => theme === value);
}
