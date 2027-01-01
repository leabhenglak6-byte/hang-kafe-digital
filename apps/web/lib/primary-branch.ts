// Keep the existing branch records while consistently using the main location.
export function primaryBranchFirst<T extends { code: string; is_active?: boolean }>(branches: T[]): T[] {
  const rank = (b: T) => (b.is_active === false ? 2 : 0) + (b.code.toUpperCase() === "MAIN" ? 0 : 1);
  return [...branches].sort((a, b) => rank(a) - rank(b));
}
