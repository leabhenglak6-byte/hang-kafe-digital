import { isCurrency, isLocale, isUserRole, type Currency, type Locale, type UserRole } from "../../shared/src/index.ts";

export interface ValidationResult<T> {
  ok: true;
  data: T;
}

export interface ValidationFailure {
  ok: false;
  errors: Readonly<Record<string, string>>;
}

export type ValidationOutcome<T> = ValidationResult<T> | ValidationFailure;

export function requiredText(value: unknown, maxLength: number): string {
  if (typeof value !== "string") throw new TypeError("Expected text");
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength) throw new RangeError("Invalid text length");
  return trimmed;
}

export function optionalText(value: unknown, maxLength: number): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") throw new TypeError("Expected text");
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > maxLength) throw new RangeError("Invalid text length");
  return trimmed;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const BRANCH_CODE_REGEX = /^[A-Z0-9]{2,6}$/;
const BARCODE_REGEX = /^[A-Za-z0-9\-_]{3,64}$/;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_REGEX.test(value.trim());
}

export function validateUuid(value: unknown, field = "id"): string {
  if (!isUuid(value)) throw new RangeError(`${field} must be a valid UUID`);
  return value.trim().toLowerCase();
}

export function validateEmail(value: unknown): string {
  const text = requiredText(value, 254).toLowerCase();
  if (!EMAIL_REGEX.test(text)) throw new RangeError("Invalid email address");
  return text;
}

export function validatePassword(value: unknown, minLength = 10): string {
  if (typeof value !== "string") throw new TypeError("Expected password text");
  if (value.length < minLength || value.length > 128) {
    throw new RangeError(`Password must be ${minLength}-128 characters`);
  }
  return value;
}

export function validateSafeInt(
  value: unknown,
  options: { min?: number; max?: number; field?: string } = {},
): number {
  const field = options.field ?? "value";
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new RangeError(`${field} must be a safe integer`);
  }
  if (options.min !== undefined && value < options.min) {
    throw new RangeError(`${field} must be >= ${options.min}`);
  }
  if (options.max !== undefined && value > options.max) {
    throw new RangeError(`${field} must be <= ${options.max}`);
  }
  return value;
}

export function validateExchangeRate(value: unknown): number {
  return validateSafeInt(value, { min: 100, max: 1_000_000, field: "exchangeRateKhrPerUsd" });
}

export function validateSlug(value: unknown): string {
  const slug = requiredText(value, 64).toLowerCase();
  if (!SLUG_REGEX.test(slug)) {
    throw new RangeError("Slug must contain lowercase letters, numbers, and single hyphens");
  }
  return slug;
}

export function validateBranchCode(value: unknown): string {
  const code = requiredText(value, 6).toUpperCase();
  if (!BRANCH_CODE_REGEX.test(code)) {
    throw new RangeError("Branch code must be 2-6 uppercase letters or digits");
  }
  return code;
}

function runChecks(
  fn: (record: Record<string, unknown>, addError: (key: string, message: string) => void) => void,
  input: unknown,
): { errors: Record<string, string>; record: Record<string, unknown> } {
  const errors: Record<string, string> = {};
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { errors: { _root: "Expected an object" }, record: {} };
  }
  const record = input as Record<string, unknown>;
  fn(record, (key, message) => {
    if (!errors[key]) errors[key] = message;
  });
  return { errors, record };
}

function capture<T>(
  errors: Record<string, string>,
  key: string,
  fn: () => T,
  fallback: T,
): T {
  try {
    return fn();
  } catch (error) {
    if (!errors[key]) {
      errors[key] = error instanceof Error ? error.message : "Invalid value";
    }
    return fallback;
  }
}

export interface CreateBusinessInput {
  name: string;
  slug: string;
  defaultCurrency: Currency;
  defaultLocale: Locale;
  exchangeRateKhrPerUsd: number;
  taxRateBps: number;
  phone: string | null;
  email: string | null;
  address: string | null;
}

export function validateCreateBusiness(input: unknown): ValidationOutcome<CreateBusinessInput> {
  const { errors, record } = runChecks(() => {}, input);
  if (errors._root) return { ok: false, errors };

  const name = capture(errors, "name", () => requiredText(record.name, 120), "");
  const slug = capture(errors, "slug", () => validateSlug(record.slug), "");
  const defaultCurrency = isCurrency(record.defaultCurrency) ? record.defaultCurrency : "USD";
  if (!isCurrency(record.defaultCurrency)) errors.defaultCurrency = "Currency must be USD or KHR";
  const defaultLocale = isLocale(record.defaultLocale) ? record.defaultLocale : "en";
  if (!isLocale(record.defaultLocale)) errors.defaultLocale = "Locale must be en or km";
  const exchangeRateKhrPerUsd = capture(
    errors,
    "exchangeRateKhrPerUsd",
    () => validateExchangeRate(record.exchangeRateKhrPerUsd),
    4100,
  );
  const taxRateBps = capture(
    errors,
    "taxRateBps",
    () => validateSafeInt(record.taxRateBps ?? 0, { min: 0, max: 10_000, field: "taxRateBps" }),
    0,
  );
  const phone = capture(errors, "phone", () => optionalText(record.phone, 40), null);
  const email = capture(
    errors,
    "email",
    () => (record.email ? validateEmail(record.email) : null),
    null,
  );
  const address = capture(errors, "address", () => optionalText(record.address, 300), null);

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    data: {
      name,
      slug,
      defaultCurrency,
      defaultLocale,
      exchangeRateKhrPerUsd,
      taxRateBps,
      phone,
      email,
      address,
    },
  };
}

export interface CreateBranchInput {
  businessId: string;
  code: string;
  name: string;
  address: string | null;
  phone: string | null;
  timezone: string;
}

export function validateCreateBranch(input: unknown): ValidationOutcome<CreateBranchInput> {
  const { errors, record } = runChecks(() => {}, input);
  if (errors._root) return { ok: false, errors };

  const businessId = capture(errors, "businessId", () => validateUuid(record.businessId, "businessId"), "");
  const code = capture(errors, "code", () => validateBranchCode(record.code), "");
  const name = capture(errors, "name", () => requiredText(record.name, 120), "");
  const address = capture(errors, "address", () => optionalText(record.address, 300), null);
  const phone = capture(errors, "phone", () => optionalText(record.phone, 40), null);
  const timezone = capture(
    errors,
    "timezone",
    () => requiredText(record.timezone ?? "Asia/Phnom_Penh", 64),
    "Asia/Phnom_Penh",
  );

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, data: { businessId, code, name, address, phone, timezone } };
}

export interface CreateProductInput {
  businessId: string;
  categoryId: string | null;
  name: string;
  nameKm: string | null;
  sku: string | null;
  barcode: string | null;
  currency: Currency;
  unitAmount: number;
  costAmount: number | null;
  trackInventory: boolean;
}

export function validateCreateProduct(input: unknown): ValidationOutcome<CreateProductInput> {
  const { errors, record } = runChecks(() => {}, input);
  if (errors._root) return { ok: false, errors };

  const businessId = capture(errors, "businessId", () => validateUuid(record.businessId, "businessId"), "");
  const categoryId = capture(
    errors,
    "categoryId",
    () => (record.categoryId ? validateUuid(record.categoryId, "categoryId") : null),
    null,
  );
  const name = capture(errors, "name", () => requiredText(record.name, 160), "");
  const nameKm = capture(errors, "nameKm", () => optionalText(record.nameKm, 160), null);
  const sku = capture(errors, "sku", () => optionalText(record.sku, 64), null);
  const barcode = capture(
    errors,
    "barcode",
    () => {
      const value = optionalText(record.barcode, 64);
      if (value && !BARCODE_REGEX.test(value)) {
        throw new RangeError("Barcode must be 3-64 alphanumeric, dash, or underscore characters");
      }
      return value;
    },
    null,
  );
  const currency = isCurrency(record.currency) ? record.currency : "USD";
  if (!isCurrency(record.currency)) errors.currency = "Currency must be USD or KHR";
  const unitAmount = capture(
    errors,
    "unitAmount",
    () => validateSafeInt(record.unitAmount, { min: 0, field: "unitAmount" }),
    0,
  );
  const costAmount = capture(
    errors,
    "costAmount",
    () =>
      record.costAmount === undefined || record.costAmount === null
        ? null
        : validateSafeInt(record.costAmount, { min: 0, field: "costAmount" }),
    null,
  );
  const trackInventory = Boolean(record.trackInventory ?? false);

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    data: {
      businessId,
      categoryId,
      name,
      nameKm,
      sku,
      barcode,
      currency,
      unitAmount,
      costAmount,
      trackInventory,
    },
  };
}

export interface StaffInviteInput {
  businessId: string;
  email: string;
  displayName: string;
  role: UserRole;
  branchIds: string[];
}

export function validateStaffInvite(input: unknown): ValidationOutcome<StaffInviteInput> {
  const { errors, record } = runChecks(() => {}, input);
  if (errors._root) return { ok: false, errors };

  const businessId = capture(errors, "businessId", () => validateUuid(record.businessId, "businessId"), "");
  const email = capture(errors, "email", () => validateEmail(record.email), "");
  const displayName = capture(errors, "displayName", () => requiredText(record.displayName, 120), "");
  const role: UserRole = isUserRole(record.role) ? record.role : "staff";
  if (!isUserRole(record.role)) errors.role = "Invalid staff role";
  const branchIds = capture(
    errors,
    "branchIds",
    () => {
      if (record.branchIds === undefined) return [];
      if (!Array.isArray(record.branchIds)) throw new TypeError("branchIds must be an array");
      return record.branchIds.map((item) => validateUuid(item, "branchId"));
    },
    [] as string[],
  );

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, data: { businessId, email, displayName, role, branchIds } };
}

export interface SyncEnvelopeInput {
  id: string;
  idempotencyKey: string;
  businessId: string;
  branchId: string;
  deviceId: string;
  entityType: string;
  entityId: string;
  action: string;
  clientUpdatedAt: string;
}

const VALID_ENTITY_TYPES = new Set([
  "category",
  "product",
  "product_variant",
  "customer",
  "inventory_movement",
  "sale",
]);

const VALID_SYNC_ACTIONS = new Set(["create", "update", "delete", "void"]);

export function validateSyncEnvelope(input: unknown): ValidationOutcome<SyncEnvelopeInput> {
  const { errors, record } = runChecks(() => {}, input);
  if (errors._root) return { ok: false, errors };

  const id = capture(errors, "id", () => validateUuid(record.id, "id"), "");
  const idempotencyKey = capture(errors, "idempotencyKey", () => requiredText(record.idempotencyKey, 160), "");
  const businessId = capture(errors, "businessId", () => validateUuid(record.businessId, "businessId"), "");
  const branchId = capture(errors, "branchId", () => validateUuid(record.branchId, "branchId"), "");
  const deviceId = capture(errors, "deviceId", () => requiredText(record.deviceId, 80), "");
  const entityType = capture(
    errors,
    "entityType",
    () => {
      const value = requiredText(record.entityType, 40);
      if (!VALID_ENTITY_TYPES.has(value)) throw new RangeError("Unsupported entityType");
      return value;
    },
    "",
  );
  const entityId = capture(errors, "entityId", () => validateUuid(record.entityId, "entityId"), "");
  const action = capture(
    errors,
    "action",
    () => {
      const value = requiredText(record.action, 20);
      if (!VALID_SYNC_ACTIONS.has(value)) throw new RangeError("Unsupported sync action");
      return value;
    },
    "",
  );
  const clientUpdatedAt = capture(
    errors,
    "clientUpdatedAt",
    () => {
      const raw = requiredText(record.clientUpdatedAt, 40);
      if (Number.isNaN(Date.parse(raw))) throw new RangeError("clientUpdatedAt must be ISO-8601");
      return raw;
    },
    "",
  );

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    data: {
      id,
      idempotencyKey,
      businessId,
      branchId,
      deviceId,
      entityType,
      entityId,
      action,
      clientUpdatedAt,
    },
  };
}
