import type { Currency, Locale, UserRole } from "../../shared/src/index.ts";

// ---------------------------------------------------------------------------
// Core Multi-Tenant Entities (Supabase PostgreSQL target in Phase 2+)
// ---------------------------------------------------------------------------

export type SubscriptionPlan = "free" | "starter" | "growth" | "enterprise";
export type SubscriptionStatus = "trialing" | "active" | "past_due" | "canceled";

export interface Timestamps {
  createdAt: string;
  updatedAt: string;
}

export interface BusinessRecord extends Timestamps {
  id: string;
  ownerUserId: string;
  name: string;
  slug: string;
  defaultCurrency: Currency;
  defaultLocale: Locale;
  exchangeRateKhrPerUsd: number;
  khrRoundingStep: number;
  taxRateBps: number;
  taxLabel: string | null;
  logoUrl: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  plan: SubscriptionPlan;
  subscriptionStatus: SubscriptionStatus;
  isActive: boolean;
}

export interface BranchRecord extends Timestamps {
  id: string;
  businessId: string;
  code: string;
  name: string;
  address: string | null;
  phone: string | null;
  timezone: string;
  receiptFooterEn: string | null;
  receiptFooterKm: string | null;
  isActive: boolean;
}

export interface MembershipRecord extends Timestamps {
  id: string;
  businessId: string;
  userId: string;
  role: UserRole;
  /** Empty means access to all branches within the business. */
  branchIds: readonly string[];
  displayName: string;
  email: string;
  isActive: boolean;
}

// ---------------------------------------------------------------------------
// Catalog & Inventory Entities
// ---------------------------------------------------------------------------

export interface CategoryRecord extends Timestamps {
  id: string;
  businessId: string;
  name: string;
  nameKm: string | null;
  description: string | null;
  imageUrl: string | null;
  sortOrder: number;
  isActive: boolean;
}

export interface ProductRecord extends Timestamps {
  id: string;
  businessId: string;
  categoryId: string | null;
  name: string;
  nameKm: string | null;
  sku: string | null;
  barcode: string | null;
  description: string | null;
  imageUrl: string | null;
  currency: Currency;
  /** Integer minor unit: USD cents or whole KHR riel. */
  unitAmount: number;
  costAmount: number | null;
  trackInventory: boolean;
  isAvailable: boolean;
  version: number;
}

export interface ProductVariantRecord extends Timestamps {
  id: string;
  businessId: string;
  productId: string;
  name: string;
  nameKm: string | null;
  sku: string | null;
  barcode: string | null;
  unitAmount: number;
  costAmount: number | null;
  sortOrder: number;
  isAvailable: boolean;
  version: number;
}

export type ModifierSelectionType = "single" | "multiple";

export interface ModifierGroupRecord extends Timestamps {
  id: string;
  businessId: string;
  name: string;
  nameKm: string | null;
  selectionType: ModifierSelectionType;
  isRequired: boolean;
  minSelect: number;
  maxSelect: number;
  isActive: boolean;
}

export interface ModifierOptionRecord extends Timestamps {
  id: string;
  businessId: string;
  groupId: string;
  name: string;
  nameKm: string | null;
  additionalAmount: number;
  sortOrder: number;
  isAvailable: boolean;
}

export interface InventoryLevelRecord {
  id: string;
  businessId: string;
  branchId: string;
  productId: string;
  variantId: string | null;
  quantityOnHand: number;
  lowStockThreshold: number | null;
  updatedAt: string;
}

export type InventoryMovementType =
  | "sale"
  | "refund"
  | "restock"
  | "adjustment"
  | "transfer_in"
  | "transfer_out"
  | "waste";

export interface InventoryMovementRecord {
  id: string;
  businessId: string;
  branchId: string;
  productId: string;
  variantId: string | null;
  movementType: InventoryMovementType;
  /** Positive adds stock; negative deducts stock. */
  quantityDelta: number;
  referenceType: "sale" | "manual" | "transfer" | "po";
  referenceId: string | null;
  idempotencyKey: string;
  note: string | null;
  createdByUserId: string;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Customers & Sales Entities (Offline-First Safe)
// ---------------------------------------------------------------------------

export interface CustomerRecord extends Timestamps {
  id: string;
  businessId: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  loyaltyPoints: number;
  isActive: boolean;
  version: number;
}

export type SaleStatus = "completed" | "voided" | "refunded";
export type PaymentMethod = "cash" | "khqr" | "card" | "bank_transfer" | "store_credit";

export interface SaleItemModifierSnapshot {
  optionId: string;
  groupName: string;
  optionName: string;
  additionalAmount: number;
}

export interface SaleItemRecord {
  id: string;
  saleId: string;
  businessId: string;
  productId: string;
  variantId: string | null;
  productName: string;
  variantName: string | null;
  sku: string | null;
  quantity: number;
  unitAmount: number;
  modifierTotalAmount: number;
  discountAmount: number;
  lineTotalAmount: number;
  modifiers: readonly SaleItemModifierSnapshot[];
}

export interface SalePaymentRecord {
  id: string;
  saleId: string;
  businessId: string;
  method: PaymentMethod;
  currency: Currency;
  amount: number;
  exchangeRateKhrPerUsd: number;
  reference: string | null;
  createdAt: string;
}

export interface SaleRecord {
  id: string;
  /** Client-generated UUID guaranteed unique across offline devices. */
  clientTxId: string;
  idempotencyKey: string;
  businessId: string;
  branchId: string;
  deviceId: string;
  cashierUserId: string;
  customerId: string | null;
  receiptNumber: string;
  status: SaleStatus;
  currency: Currency;
  exchangeRateKhrPerUsd: number;
  subtotalAmount: number;
  discountAmount: number;
  taxRateBps: number;
  taxAmount: number;
  totalAmount: number;
  paidAmount: number;
  changeAmount: number;
  notes: string | null;
  soldAt: string;
  syncedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CompleteSaleBundle {
  sale: SaleRecord;
  items: readonly SaleItemRecord[];
  payments: readonly SalePaymentRecord[];
}

// ---------------------------------------------------------------------------
// Synchronization & Storage Adapter Contracts
// (Implemented by Dexie.js on Web and SQLite on Mobile in Phase 6)
// ---------------------------------------------------------------------------

export type SyncEntityType =
  | "category"
  | "product"
  | "product_variant"
  | "customer"
  | "inventory_movement"
  | "sale";

export type SyncOperationAction = "create" | "update" | "delete" | "void";

export type SyncCursorState = {
  entityType: SyncEntityType;
  branchId: string | null;
  lastServerUpdatedAt: string | null;
  lastSyncedId: string | null;
};

export interface LocalCatalogQuery {
  businessId: string;
  branchId?: string;
  categoryId?: string;
  search?: string;
  barcode?: string;
  onlyAvailable?: boolean;
}

/**
 * Platform-neutral local persistence boundary.
 * Web implements with IndexedDB + Dexie.js; Mobile implements with expo-sqlite.
 * No in-memory fake adapter is provided so callers never mistake mock data for storage.
 */
export interface PosLocalDatabase {
  readonly driver: "dexie" | "sqlite";
  open(): Promise<void>;
  close(): Promise<void>;
  listCategories(businessId: string): Promise<CategoryRecord[]>;
  listProducts(query: LocalCatalogQuery): Promise<ProductRecord[]>;
  findProductByBarcode(businessId: string, barcode: string): Promise<ProductRecord | null>;
  upsertCatalogSnapshot(input: {
    categories: readonly CategoryRecord[];
    products: readonly ProductRecord[];
    variants: readonly ProductVariantRecord[];
    inventoryLevels?: readonly InventoryLevelRecord[];
  }): Promise<void>;
  saveOfflineSale(bundle: CompleteSaleBundle): Promise<void>;
  listLocalSales(businessId: string, branchId: string, limit?: number): Promise<CompleteSaleBundle[]>;
  getCursor(entityType: SyncEntityType, branchId: string | null): Promise<SyncCursorState | null>;
  setCursor(cursor: SyncCursorState): Promise<void>;
}
