export type Currency = "USD" | "KHR";
export type Locale = "en" | "km";

export const SUPPORTED_CURRENCIES: readonly Currency[] = ["USD", "KHR"];
export const SUPPORTED_LOCALES: readonly Locale[] = ["en", "km"];

// Default Cambodian retail reference rate (whole KHR per 1 USD).
// Tenants override this per business/branch in Phase 2+.
export const DEFAULT_KHR_PER_USD = 4100;
export const DEFAULT_KHR_ROUNDING_STEP = 100;

export function isCurrency(value: unknown): value is Currency {
  return value === "USD" || value === "KHR";
}

export function isLocale(value: unknown): value is Locale {
  return value === "en" || value === "km";
}

// ---------------------------------------------------------------------------
// Roles & Permissions (Multi-tenant SaaS RBAC)
// ---------------------------------------------------------------------------

export type UserRole = "owner" | "manager" | "cashier" | "staff" | "viewer";

export const USER_ROLES: readonly UserRole[] = [
  "owner",
  "manager",
  "cashier",
  "staff",
  "viewer",
];

export type Permission =
  | "business:manage"
  | "business:billing"
  | "branch:manage"
  | "staff:manage"
  | "catalog:read"
  | "catalog:write"
  | "inventory:read"
  | "inventory:adjust"
  | "customer:read"
  | "customer:write"
  | "pos:sell"
  | "pos:discount"
  | "pos:void"
  | "pos:refund"
  | "report:read"
  | "sync:run";

export const ROLE_PERMISSIONS: Readonly<Record<UserRole, readonly Permission[]>> = {
  owner: [
    "business:manage",
    "business:billing",
    "branch:manage",
    "staff:manage",
    "catalog:read",
    "catalog:write",
    "inventory:read",
    "inventory:adjust",
    "customer:read",
    "customer:write",
    "pos:sell",
    "pos:discount",
    "pos:void",
    "pos:refund",
    "report:read",
    "sync:run",
  ],
  manager: [
    "branch:manage",
    "staff:manage",
    "catalog:read",
    "catalog:write",
    "inventory:read",
    "inventory:adjust",
    "customer:read",
    "customer:write",
    "pos:sell",
    "pos:discount",
    "pos:void",
    "pos:refund",
    "report:read",
    "sync:run",
  ],
  cashier: [
    "catalog:read",
    "inventory:read",
    "customer:read",
    "customer:write",
    "pos:sell",
    "sync:run",
  ],
  staff: [
    "catalog:read",
    "inventory:read",
    "inventory:adjust",
    "customer:read",
    "sync:run",
  ],
  viewer: [
    "catalog:read",
    "inventory:read",
    "customer:read",
    "report:read",
  ],
};

export function isUserRole(value: unknown): value is UserRole {
  return typeof value === "string" && (USER_ROLES as readonly string[]).includes(value);
}

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

// ---------------------------------------------------------------------------
// Integer Money Arithmetic (USD in cents, KHR in whole riel)
// ---------------------------------------------------------------------------

function assertSafeInt(value: number, label: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${label} must be a safe integer`);
  }
}

export function formatMoney(amount: number, currency: Currency, locale: Locale = "en"): string {
  assertSafeInt(amount, "Amount");
  const value = currency === "USD" ? amount / 100 : amount;
  return new Intl.NumberFormat(locale === "km" ? "km-KH" : "en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: currency === "USD" ? 2 : 0,
    maximumFractionDigits: currency === "USD" ? 2 : 0,
  }).format(value);
}

export function lineTotal(unitAmount: number, quantity: number): number {
  assertSafeInt(unitAmount, "Unit amount");
  assertSafeInt(quantity, "Quantity");
  if (unitAmount < 0 || quantity < 1) throw new RangeError("Invalid line");
  const total = unitAmount * quantity;
  assertSafeInt(total, "Total");
  return total;
}

export function addMoney(a: number, b: number): number {
  assertSafeInt(a, "Left operand");
  assertSafeInt(b, "Right operand");
  const sum = a + b;
  assertSafeInt(sum, "Sum");
  return sum;
}

export function subtractMoney(a: number, b: number): number {
  assertSafeInt(a, "Left operand");
  assertSafeInt(b, "Right operand");
  const diff = a - b;
  assertSafeInt(diff, "Difference");
  return diff;
}

export function sumMoney(amounts: readonly number[]): number {
  return amounts.reduce((total, amount) => addMoney(total, amount), 0);
}

export function roundToStep(amount: number, step: number): number {
  assertSafeInt(amount, "Amount");
  assertSafeInt(step, "Step");
  if (step < 1) throw new RangeError("Rounding step must be positive");
  const half = step / 2;
  const sign = amount < 0 ? -1 : 1;
  const rounded = sign * Math.floor((Math.abs(amount) + half) / step) * step;
  assertSafeInt(rounded, "Rounded amount");
  return rounded;
}

/**
 * Convert between integer USD cents and whole KHR riel.
 * `exchangeRate` is whole KHR per 1 USD (e.g. 4100).
 */
export function convertMoney(
  amount: number,
  from: Currency,
  to: Currency,
  exchangeRate: number,
  khrRoundingStep: number = DEFAULT_KHR_ROUNDING_STEP,
): number {
  assertSafeInt(amount, "Amount");
  assertSafeInt(exchangeRate, "Exchange rate");
  if (exchangeRate < 1) throw new RangeError("Exchange rate must be positive");
  if (from === to) return amount;

  if (from === "USD" && to === "KHR") {
    // amount is cents; (cents * rate) / 100 gives whole riel
    const product = amount * exchangeRate;
    assertSafeInt(product, "Converted amount");
    const rawRiel = Math.round(product / 100);
    return khrRoundingStep > 1 ? roundToStep(rawRiel, khrRoundingStep) : rawRiel;
  }

  // from === "KHR" && to === "USD": (riel * 100) / rate gives cents
  const scaled = amount * 100;
  assertSafeInt(scaled, "Converted amount");
  return Math.round(scaled / exchangeRate);
}

/**
 * Compute basis-point calculation using integer math (100 bps = 1%, 10000 bps = 100%).
 */
export function applyBasisPoints(amount: number, basisPoints: number): number {
  assertSafeInt(amount, "Amount");
  assertSafeInt(basisPoints, "Basis points");
  if (amount < 0 || basisPoints < 0) throw new RangeError("Values must be non-negative");
  const scaled = amount * basisPoints;
  assertSafeInt(scaled, "Scaled basis points");
  return Math.round(scaled / 10_000);
}

export interface CartLineInput {
  unitAmount: number;
  quantity: number;
  modifierTotal?: number;
  discountAmount?: number;
}

export interface OrderTotalsInput {
  lines: readonly CartLineInput[];
  orderDiscountAmount?: number;
  taxRateBps?: number;
  currency: Currency;
  exchangeRate?: number;
  khrRoundingStep?: number;
}

export interface OrderTotals {
  currency: Currency;
  subtotalAmount: number;
  lineDiscountAmount: number;
  orderDiscountAmount: number;
  discountTotalAmount: number;
  taxableAmount: number;
  taxAmount: number;
  totalAmount: number;
  convertedCurrency: Currency;
  convertedTotalAmount: number;
}

export function calculateOrderTotals(input: OrderTotalsInput): OrderTotals {
  const exchangeRate = input.exchangeRate ?? DEFAULT_KHR_PER_USD;
  const khrRoundingStep = input.khrRoundingStep ?? DEFAULT_KHR_ROUNDING_STEP;
  const taxRateBps = input.taxRateBps ?? 0;
  const orderDiscountAmount = input.orderDiscountAmount ?? 0;

  assertSafeInt(orderDiscountAmount, "Order discount");
  assertSafeInt(taxRateBps, "Tax rate");
  if (orderDiscountAmount < 0) throw new RangeError("Order discount must be non-negative");
  if (taxRateBps < 0 || taxRateBps > 10_000) throw new RangeError("Tax rate bps out of range");

  let subtotalAmount = 0;
  let lineDiscountAmount = 0;

  for (const line of input.lines) {
    const modifierTotal = line.modifierTotal ?? 0;
    const discountAmount = line.discountAmount ?? 0;
    assertSafeInt(modifierTotal, "Modifier total");
    assertSafeInt(discountAmount, "Line discount");
    if (modifierTotal < 0 || discountAmount < 0) {
      throw new RangeError("Line modifier and discount must be non-negative");
    }
    const effectiveUnit = addMoney(line.unitAmount, modifierTotal);
    const grossLine = lineTotal(effectiveUnit, line.quantity);
    if (discountAmount > grossLine) {
      throw new RangeError("Line discount cannot exceed line total");
    }
    subtotalAmount = addMoney(subtotalAmount, grossLine);
    lineDiscountAmount = addMoney(lineDiscountAmount, discountAmount);
  }

  const afterLineDiscounts = subtractMoney(subtotalAmount, lineDiscountAmount);
  if (orderDiscountAmount > afterLineDiscounts) {
    throw new RangeError("Order discount cannot exceed discounted subtotal");
  }

  const taxableAmount = subtractMoney(afterLineDiscounts, orderDiscountAmount);
  const taxAmount = applyBasisPoints(taxableAmount, taxRateBps);
  const totalAmount = addMoney(taxableAmount, taxAmount);
  const convertedCurrency: Currency = input.currency === "USD" ? "KHR" : "USD";
  const convertedTotalAmount = convertMoney(
    totalAmount,
    input.currency,
    convertedCurrency,
    exchangeRate,
    khrRoundingStep,
  );

  return {
    currency: input.currency,
    subtotalAmount,
    lineDiscountAmount,
    orderDiscountAmount,
    discountTotalAmount: addMoney(lineDiscountAmount, orderDiscountAmount),
    taxableAmount,
    taxAmount,
    totalAmount,
    convertedCurrency,
    convertedTotalAmount,
  };
}

export interface TenderEntry {
  currency: Currency;
  amount: number;
}

export interface TenderSettlement {
  dueAmount: number;
  paidAmountInDueCurrency: number;
  remainingAmount: number;
  changeAmount: number;
  isSettled: boolean;
}

/**
 * Supports single-currency and split USD + KHR cash tenders.
 */
export function calculateTenderSettlement(
  dueAmount: number,
  dueCurrency: Currency,
  tenders: readonly TenderEntry[],
  exchangeRate: number = DEFAULT_KHR_PER_USD,
): TenderSettlement {
  assertSafeInt(dueAmount, "Due amount");
  if (dueAmount < 0) throw new RangeError("Due amount must be non-negative");

  let paidAmountInDueCurrency = 0;
  for (const tender of tenders) {
    assertSafeInt(tender.amount, "Tender amount");
    if (tender.amount < 0) throw new RangeError("Tender amount must be non-negative");
    const converted = convertMoney(
      tender.amount,
      tender.currency,
      dueCurrency,
      exchangeRate,
      1, // exact riel while summing tendered cash
    );
    paidAmountInDueCurrency = addMoney(paidAmountInDueCurrency, converted);
  }

  const delta = subtractMoney(paidAmountInDueCurrency, dueAmount);
  return {
    dueAmount,
    paidAmountInDueCurrency,
    remainingAmount: delta < 0 ? Math.abs(delta) : 0,
    changeAmount: delta > 0 ? delta : 0,
    isSettled: delta >= 0,
  };
}

// ---------------------------------------------------------------------------
// Deterministic IDs & Receipt Numbers
// ---------------------------------------------------------------------------

export function generateId(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === "function") {
    return cryptoObj.randomUUID();
  }
  // Fallback RFC 4122 v4 generator using getRandomValues when available.
  const bytes = new Uint8Array(16);
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    cryptoObj.getRandomValues(bytes);
  } else {
    throw new Error("Secure random generator is unavailable in this runtime");
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function formatReceiptNumber(
  branchCode: string,
  sequence: number,
  date: Date = new Date(),
): string {
  const cleanCode = branchCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
  if (!cleanCode) throw new RangeError("Branch code is required");
  assertSafeInt(sequence, "Receipt sequence");
  if (sequence < 1) throw new RangeError("Receipt sequence must be positive");
  const yy = String(date.getUTCFullYear()).slice(-2);
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  const seq = String(sequence).padStart(5, "0");
  return `${cleanCode}-${yy}${mm}${dd}-${seq}`;
}

export function createIdempotencyKey(deviceId: string, clientTxId: string): string {
  const device = deviceId.trim();
  const tx = clientTxId.trim();
  if (!device || !tx) throw new RangeError("deviceId and clientTxId are required");
  return `${device}:${tx}`;
}

// ---------------------------------------------------------------------------
// Shared English / Khmer UI Dictionary (Phase 1 Core Keys)
// ---------------------------------------------------------------------------

export const SHARED_MESSAGES = {
  "app.name": { en: "Hang Kafe POS", km: "ហាងកាហ្វេ POS" },
  "app.tagline": {
    en: "Cross-platform multi-tenant point of sale",
    km: "ប្រព័ន្ធលក់ពហុសាខាឆ្លងវេទិកា",
  },
  "common.language": { en: "Language", km: "ភាសា" },
  "common.currency": { en: "Currency", km: "រូបិយប័ណ្ណ" },
  "common.english": { en: "English", km: "អង់គ្លេស" },
  "common.khmer": { en: "Khmer", km: "ខ្មែរ" },
  "common.online": { en: "Online", km: "អនឡាញ" },
  "common.offline": { en: "Offline", km: "គ្មានអ៊ីនធឺណិត" },
  "common.syncing": { en: "Syncing", km: "កំពុងធ្វើសមកាលកម្ម" },
  "common.synced": { en: "Synced", km: "បានធ្វើសមកាលកម្ម" },
  "common.pending": { en: "Pending", km: "កំពុងរង់ចាំ" },
  "common.failed": { en: "Failed", km: "បរាជ័យ" },
  "common.conflict": { en: "Conflict", km: "មានជម្លោះទិន្នន័យ" },
  "pos.subtotal": { en: "Subtotal", km: "សរុបរង" },
  "pos.discount": { en: "Discount", km: "បញ្ចុះតម្លៃ" },
  "pos.tax": { en: "Tax", km: "ពន្ធ" },
  "pos.total": { en: "Total", km: "សរុប" },
  "pos.paid": { en: "Paid", km: "បានបង់" },
  "pos.change": { en: "Change", km: "ប្រាក់អាប់" },
  "pos.remaining": { en: "Remaining", km: "នៅខ្វះ" },
} as const;

export type SharedMessageKey = keyof typeof SHARED_MESSAGES;

export function tShared(key: SharedMessageKey, locale: Locale = "en"): string {
  return SHARED_MESSAGES[key][locale];
}
