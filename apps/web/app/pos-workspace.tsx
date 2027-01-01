"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import type { Session } from "@supabase/supabase-js";
import {
  calculateOrderTotals,
  calculateTenderSettlement,
  createIdempotencyKey,
  formatMoney,
  formatReceiptNumber,
  generateId,
  tShared,
  type Currency,
  type Locale,
  type UserRole,
} from "@pos/shared";
import { validateBranchCode } from "@pos/validation";
import { getSupabaseBrowserClient } from "../lib/supabase";
import { usePosRealtime } from "../lib/use-pos-realtime";
import { InventoryDashboard } from "./inventory-dashboard";
import { PurchaseOrdersPage } from "./purchase-orders-page";
import { SettingsHub } from "./settings-hub";
import { OrderFlowSettingsCard } from "./order-flow-settings-card";
import { AddProductScreen } from "./add-product-screen";
import { CatalogBrowser } from "./catalog-browser";
import {
  TableManagement,
  type DiningTableRow,
  type TableShape,
  type TableStatus,
} from "./table-management";
import { AdminOrders } from "./admin-orders";
import { isProductCardTheme, PRODUCT_CARD_THEMES, type ProductCardTheme } from "./product-card-theme";
import { useProductCardTheme } from "./use-product-card-theme";
import { SellLayoutSettingsCard } from "./sell-layout-settings-card";
import { PaymentTypesSettingsCard } from "./payment-types-settings-card";
import { PrinterRoutingSettingsCard } from "./printer-routing-settings-card";
import { CashierThemeSettingsCard } from "./cashier-theme-settings-card";
import { ReceiptPrintSettingsCard } from "./receipt-print-settings-card";
import { TelegramAlertSettingsCard } from "./telegram-alert-settings-card";
import { PublicMenuSettingsCard } from "./public-menu-settings-card";
import { OverviewDashboard } from "./overview-dashboard";
import { WorkspaceIcon } from "./workspace-icon";
import {
  SIZE_CODES,
  SizeRecipeEditor,
  createEmptyDraftSizes,
  type AddonGroupType,
  type AddonRow,
  type DraftSizesMap,
  type SizeCode,
} from "./product-editor";
import { AddonManagerCard } from "./addon-manager-card";

interface ProductSizeRow {
  id: string;
  product_id: string;
  size_code: SizeCode;
  unit_amount: number;
  is_active: boolean;
}

interface ProductSizeRecipeRow {
  id: string;
  product_size_id: string;
  ingredient_id: string;
  quantity_required: number;
}

export interface BusinessRow {
  id: string;
  name: string;
  slug: string;
  default_currency: Currency;
  default_locale: Locale;
  exchange_rate_khr_per_usd: number;
  tax_rate_bps: number;
  plan: string;
  subscription_status: string;
}

export interface BranchRow {
  id: string;
  business_id: string;
  code: string;
  name: string;
  timezone: string;
  is_active: boolean;
}

export interface MembershipRow {
  id: string;
  business_id: string;
  role: UserRole;
  display_name: string;
  email: string;
  businesses: BusinessRow | null;
}

interface CategoryRow {
  id: string;
  name: string;
  name_km: string | null;
  is_active: boolean;
}

interface ProductRow {
  id: string;
  category_id: string | null;
  name: string;
  name_km: string | null;
  sku: string | null;
  barcode: string | null;
  image_url?: string | null;
  currency: Currency;
  unit_amount: number;
  cost_amount: number | null;
  track_inventory: boolean;
  is_available: boolean;
  printer_id?: string | null;
}

interface InventoryRow {
  id: string;
  branch_id: string;
  product_id: string;
  quantity_on_hand: number;
  low_stock_threshold: number | null;
}

interface CustomerRow {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  loyalty_points: number;
}

type IngredientUnit = "g" | "kg" | "ml" | "l" | "pcs" | "shot";

interface IngredientRow {
  id: string;
  name: string;
  name_km: string | null;
  unit: IngredientUnit;
  cost_per_unit_amount?: number | null;
  is_active: boolean;
}

interface IngredientStockRow {
  id: string;
  branch_id: string;
  ingredient_id: string;
  quantity_on_hand: number;
  low_stock_threshold: number;
}

interface ProductRecipeRow {
  id: string;
  product_id: string;
  ingredient_id: string;
  quantity_required: number;
}

interface IngredientMovementRow {
  id: string;
  branch_id: string;
  ingredient_id: string;
  movement_type: string;
  quantity_delta: number;
  note: string | null;
  created_at: string;
}

interface SaleRow {
  id: string;
  branch_id: string;
  receipt_number: string;
  status: string;
  currency: Currency;
  subtotal_amount: number;
  discount_amount: number;
  tax_amount: number;
  total_amount: number;
  paid_amount: number;
  change_amount: number;
  sold_at: string;
  sale_payments?: Array<{ method: string }> | null;
}

function reportDateKey(value: string | Date, timezone: string): string {
  const date = value instanceof Date ? value : new Date(value);
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const part = (type: string) => parts.find(p => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function shiftReportDate(date: string, days: number): string {
  const value = new Date(date + "T12:00:00Z");
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

interface CartItem {
  product: ProductRow;
  quantity: number;
}

type TabKey = "overview" | "orders" | "tables" | "catalog" | "inventory" | "purchases" | "customers" | "sales" | "settings";

function formatError(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === "object") {
    const rec = err as { message?: unknown; code?: unknown; hint?: unknown };
    const parts = [
      typeof rec.message === "string" ? rec.message : "",
      typeof rec.code === "string" ? `(${rec.code})` : "",
      typeof rec.hint === "string" ? `Hint: ${rec.hint}` : "",
    ].filter(Boolean);
    if (parts.length > 0) return parts.join(" ");
  }
  return fallback;
}

function getOrCreateDeviceId(): string {
  if (typeof window === "undefined") return "web-ssr";
  const key = "hang-kafe-pos-device-id";
  const existing = window.localStorage.getItem(key);
  if (existing) return existing;
  const created = `web-${generateId().slice(0, 8)}`;
  window.localStorage.setItem(key, created);
  return created;
}

function parsePriceToMinor(raw: string, currency: Currency): number {
  const cleaned = raw.trim();
  if (!cleaned) return 0;
  const parsed = Number.parseFloat(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return currency === "USD" ? Math.round(parsed * 100) : Math.round(parsed);
}

const NAV_ITEMS: ReadonlyArray<{ key: TabKey; en: string; km: string }> = [
  { key: "overview", en: "Overview", km: "ទិដ្ឋភាពទូទៅ" },
  { key: "orders", en: "Orders", km: "ការបញ្ជាទិញ" },
  { key: "tables", en: "Tables", km: "គ្រប់គ្រងតុ" },
  { key: "catalog", en: "Products", km: "ផលិតផល" },
  { key: "inventory", en: "Inventory", km: "ស្តុកទំនិញ" },
  { key: "purchases", en: "Purchase orders", km: "ការបញ្ជាទិញចូល" },
  { key: "customers", en: "Customers", km: "អតិថិជន" },
  { key: "sales", en: "Sales & Reports", km: "របាយការណ៍លក់" },
  { key: "settings", en: "Settings", km: "ការកំណត់" },
];

export function PosWorkspace({
  session,
  membership,
  branches,
  locale,
  setLocale,
  onBranchAdded,
  onSignOut,
  onBusinessUpdated,
}: {
  session: Session;
  membership: MembershipRow;
  branches: BranchRow[];
  locale: Locale;
  setLocale: (locale: Locale) => void;
  onBranchAdded: (branch: BranchRow) => void;
  onSignOut: () => void;
  onBusinessUpdated: () => Promise<void>;
}) {
  const business = membership.businesses;
  const businessId = membership.business_id;
  const canManageCatalog = membership.role === "owner" || membership.role === "manager";
  const canSell =
    membership.role === "owner" ||
    membership.role === "manager" ||
    membership.role === "cashier";
  const canAdjustInventory =
    membership.role === "owner" ||
    membership.role === "manager" ||
    membership.role === "staff";

  const [tab, setTab] = useState<TabKey>("overview");
  const [moreOpen, setMoreOpen] = useState(false);
  const [activeBranchId, setActiveBranchId] = useState<string>(branches[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Live Supabase data
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [inventory, setInventory] = useState<InventoryRow[]>([]);
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [sales, setSales] = useState<SaleRow[]>([]);
  const [reportSales, setReportSales] = useState<SaleRow[]>([]);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState("");
  const [reportPeriod, setReportPeriod] = useState("all");
  const [reportFrom, setReportFrom] = useState("");
  const [reportTo, setReportTo] = useState("");
  const [reportMethod, setReportMethod] = useState("all");
  const [reportSearch, setReportSearch] = useState("");
  const [editingSale, setEditingSale] = useState<SaleRow | null>(null);
  const [saleMethod, setSaleMethod] = useState("cash");
  const [saleReason, setSaleReason] = useState("");
  const [ingredients, setIngredients] = useState<IngredientRow[]>([]);
  const [ingredientStock, setIngredientStock] = useState<IngredientStockRow[]>([]);
  const [recipes, setRecipes] = useState<ProductRecipeRow[]>([]);
  const [movements, setMovements] = useState<IngredientMovementRow[]>([]);
  const [ingredientSchemaReady, setIngredientSchemaReady] = useState(true);
  const [loadingData, setLoadingData] = useState(true);

  // Ingredient & recipe form state
  const [ingName, setIngName] = useState("");
  const [ingNameKm, setIngNameKm] = useState("");
  const [ingUnit, setIngUnit] = useState<IngredientUnit>("g");
  const [ingInitialQty, setIngInitialQty] = useState("1000");
  const [ingLowThreshold, setIngLowThreshold] = useState("100");
  const [recipeProductId, setRecipeProductId] = useState("");
  const [recipeIngredientId, setRecipeIngredientId] = useState("");
  const [recipeQty, setRecipeQty] = useState("18");

  // POS cart state
  const [posSearch, setPosSearch] = useState("");
  const [posCategoryId, setPosCategoryId] = useState<string>("all");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>("");
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "khqr" | "card">("cash");
  const [discountRaw, setDiscountRaw] = useState("0");
  const [tenderUsdRaw, setTenderUsdRaw] = useState("0");
  const [tenderKhrRaw, setTenderKhrRaw] = useState("0");
  const [lastReceipt, setLastReceipt] = useState<{
    receiptNumber: string;
    total: number;
    paid: number;
    change: number;
    currency: Currency;
    method: string;
    soldAt: string;
    items: CartItem[];
  } | null>(null);

  // Catalog form state
  const [catName, setCatName] = useState("");
  const [catNameKm, setCatNameKm] = useState("");
  const [prodName, setProdName] = useState("");
  const [prodNameKm, setProdNameKm] = useState("");
  const [prodCategoryId, setProdCategoryId] = useState("");
  const [prodSku, setProdSku] = useState("");
  const [prodBarcode, setProdBarcode] = useState("");
  const [prodPhotoUrl, setProdPhotoUrl] = useState("");
  const [prodPrice, setProdPrice] = useState("");
  const [prodCost, setProdCost] = useState("");
  const [prodTrackInv, setProdTrackInv] = useState(true);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [productFormOpen, setProductFormOpen] = useState(false);
  const [draftRecipeRows, setDraftRecipeRows] = useState<
    Array<{ ingredientId: string; quantity: string }>
  >([]);
  const [sizesSchemaReady, setSizesSchemaReady] = useState(true);
  const [productSizes, setProductSizes] = useState<ProductSizeRow[]>([]);
  const [productSizeRecipes, setProductSizeRecipes] = useState<ProductSizeRecipeRow[]>([]);
  const [draftSizes, setDraftSizes] = useState<DraftSizesMap>(() => createEmptyDraftSizes());
  const [addonsSchemaReady, setAddonsSchemaReady] = useState(true);
  const [addonRows, setAddonRows] = useState<AddonRow[]>([]);
  const [tablesSchemaReady, setTablesSchemaReady] = useState(true);
  const [diningTables, setDiningTables] = useState<DiningTableRow[]>([]);

  // Customer form state
  const [customerFormOpen, setCustomerFormOpen] = useState(false);
  const [customerSearch, setCustomerSearch] = useState("");
  const [custName, setCustName] = useState("");
  const [custPhone, setCustPhone] = useState("");
  const [custEmail, setCustEmail] = useState("");

  // Branch & business settings state
  const [newBranchName, setNewBranchName] = useState("");
  const [newBranchCode, setNewBranchCode] = useState("");
  const [settingsRate, setSettingsRate] = useState(
    String(business?.exchange_rate_khr_per_usd ?? 4100),
  );
  const [settingsTaxBps, setSettingsTaxBps] = useState(String(business?.tax_rate_bps ?? 0));
  const [productCardTheme, setProductCardTheme] = useProductCardTheme(businessId);
  const [productThemeDraft, setProductThemeDraft] = useState<ProductCardTheme>("pastel");

  useEffect(() => {
    setProductThemeDraft(productCardTheme);
  }, [productCardTheme]);

  const saveProductCardTheme = async () => {
    const client = getSupabaseBrowserClient();
    if (!client) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const { data, error } = await client.from("businesses").update({ product_card_theme: productThemeDraft })
        .eq("id", businessId).select("product_card_theme").single();
      if (error) throw error;
      if (!isProductCardTheme(data?.product_card_theme) || data.product_card_theme !== productThemeDraft) {
        throw new Error("The saved theme could not be verified.");
      }
      setProductCardTheme(data.product_card_theme);
      setNotice("Product card theme saved.");
    } catch (error) {
      setError(formatError(error, "Could not save product card theme. Run migration 0009 first."));
    } finally { setBusy(false); }
  };

  const currency: Currency = business?.default_currency ?? "USD";
  const exchangeRate = business?.exchange_rate_khr_per_usd ?? 4100;
  const taxRateBps = business?.tax_rate_bps ?? 0;

  useEffect(() => {
    if (!activeBranchId && branches[0]?.id) {
      setActiveBranchId(branches[0].id);
    }
  }, [activeBranchId, branches]);

  const activeBranch = branches.find((b) => b.id === activeBranchId) ?? branches[0] ?? null;
  const reportTimezone = activeBranch?.timezone || "Asia/Phnom_Penh";
  useEffect(() => {
    if (tab !== "sales" || !activeBranch?.id) return;
    let active = true;
    const fetchReport = async () => {
      const client = getSupabaseBrowserClient();
      if (!client) return;
      setReportLoading(true); setReportError(""); setReportSales([]);
      try {
        const result: SaleRow[] = [];
        const size = 500;
        for (let offset = 0; ; offset += size) {
          const { data, error } = await client.from("sales")
            .select("id,branch_id,receipt_number,status,currency,subtotal_amount,discount_amount,tax_amount,total_amount,paid_amount,change_amount,sold_at,sale_payments(method)")
            .eq("business_id", businessId).eq("branch_id", activeBranch.id).eq("status", "completed")
            .order("sold_at", { ascending: false }).order("id", { ascending: false }).range(offset, offset + size - 1);
          if (error) throw error;
          const page = (data ?? []) as SaleRow[];
          result.push(...page);
          if (!active) return;
          if (page.length < size) break;
        }
        if (active) setReportSales(result);
      } catch (e) { if (active) setReportError(formatError(e, "Could not load sales report.")); }
      finally { if (active) setReportLoading(false); }
    };
    void fetchReport();
    return () => { active = false; };
  }, [tab, businessId, activeBranch?.id, sales]);

  const loadAll = useCallback(async (silent = false) => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    if (!silent) setLoadingData(true);
    try {
      const [catRes, initialProdRes, invRes, custRes, saleRes] = await Promise.all([
        supabase
          .from("categories")
          .select("id, name, name_km, is_active")
          .eq("business_id", businessId)
          .order("name"),
        supabase
          .from("products")
          .select(
            "id, category_id, name, name_km, sku, barcode, image_url, currency, unit_amount, cost_amount, track_inventory, is_available, printer_id",
          )
          .eq("business_id", businessId)
          .order("name"),
        supabase
          .from("inventory_levels")
          .select("id, branch_id, product_id, quantity_on_hand, low_stock_threshold")
          .eq("business_id", businessId),
        supabase
          .from("customers")
          .select("id, name, phone, email, loyalty_points")
          .eq("business_id", businessId)
          .order("name"),
        activeBranch ? supabase
          .from("sales")
          .select(
            "id, branch_id, receipt_number, status, currency, subtotal_amount, discount_amount, tax_amount, total_amount, paid_amount, change_amount, sold_at, sale_payments(method)",
          )
          .eq("business_id", businessId)
          .eq("branch_id", activeBranch.id)
          .eq("status", "completed")
          .order("sold_at", { ascending: false })
          .limit(50) : Promise.resolve({ data: [], error: null }),
      ]);

      const prodRes = initialProdRes.error
        ? await supabase.from("products")
          .select("id, category_id, name, name_km, sku, barcode, image_url, currency, unit_amount, cost_amount, track_inventory, is_available")
          .eq("business_id", businessId).order("name")
        : initialProdRes;

      if (catRes.error) throw catRes.error;
      if (prodRes.error) throw prodRes.error;
      if (invRes.error) throw invRes.error;
      if (custRes.error) throw custRes.error;
      if (saleRes.error) throw saleRes.error;

      setCategories((catRes.data ?? []) as CategoryRow[]);
      setProducts((prodRes.data ?? []) as ProductRow[]);
      setInventory((invRes.data ?? []) as InventoryRow[]);
      setCustomers((custRes.data ?? []) as CustomerRow[]);
      setSales((saleRes.data ?? []) as SaleRow[]);

      // Load ingredient deduction tables (optional until 0002_ingredient_deduction.sql is applied)
      const [ingRes, ingStockRes, recipeRes, movRes] = await Promise.all([
        supabase
          .from("ingredients")
          .select("id, name, name_km, unit, cost_per_unit_amount, is_active")
          .eq("business_id", businessId)
          .order("name"),
        supabase
          .from("ingredient_stock")
          .select("id, branch_id, ingredient_id, quantity_on_hand, low_stock_threshold")
          .eq("business_id", businessId),
        supabase
          .from("product_recipes")
          .select("id, product_id, ingredient_id, quantity_required")
          .eq("business_id", businessId),
        supabase
          .from("ingredient_movements")
          .select("id, branch_id, ingredient_id, movement_type, quantity_delta, note, created_at")
          .eq("business_id", businessId)
          .order("created_at", { ascending: false })
          .limit(30),
      ]);

      if (ingRes.error || ingStockRes.error || recipeRes.error || movRes.error) {
        setIngredientSchemaReady(false);
      } else {
        setIngredientSchemaReady(true);
        setIngredients((ingRes.data ?? []) as IngredientRow[]);
        setIngredientStock((ingStockRes.data ?? []) as IngredientStockRow[]);
        setRecipes((recipeRes.data ?? []) as ProductRecipeRow[]);
        setMovements((movRes.data ?? []) as IngredientMovementRow[]);
      }

      // Load optional S/M/L sizes & size recipes (0003_sizes_and_options.sql)
      const [sizesRes, sizeRecRes] = await Promise.all([
        supabase
          .from("product_sizes")
          .select("id, product_id, size_code, unit_amount, is_active")
          .eq("business_id", businessId),
        supabase
          .from("product_size_recipes")
          .select("id, product_size_id, ingredient_id, quantity_required")
          .eq("business_id", businessId),
      ]);
      if (sizesRes.error || sizeRecRes.error) {
        setSizesSchemaReady(false);
      } else {
        setSizesSchemaReady(true);
        setProductSizes((sizesRes.data ?? []) as ProductSizeRow[]);
        setProductSizeRecipes((sizeRecRes.data ?? []) as ProductSizeRecipeRow[]);
      }

      // Load optional add_ons table (0004_add_ons.sql)
      const addonsRes = await supabase
        .from("add_ons")
        .select("id, business_id, name, group_type, extra_amount, is_enabled")
        .eq("business_id", businessId)
        .order("sort_order")
        .order("created_at");
      if (addonsRes.error) {
        setAddonsSchemaReady(false);
      } else {
        setAddonsSchemaReady(true);
        setAddonRows((addonsRes.data ?? []) as AddonRow[]);
      }

      // Load optional dining_tables (0005_tables.sql)
      const tablesRes = await supabase
        .from("dining_tables")
        .select("id, business_id, branch_id, group_name, name, shape, seats, status, pos_x, pos_y, is_active")
        .eq("business_id", businessId)
        .order("group_name")
        .order("name");
      if (tablesRes.error) {
        setTablesSchemaReady(false);
      } else {
        setTablesSchemaReady(true);
        setDiningTables((tablesRes.data ?? []) as DiningTableRow[]);
      }
    } catch (err) {
      setError(formatError(err, "Failed to load workspace data."));
    } finally {
      if (!silent) setLoadingData(false);
    }
  }, [businessId, activeBranch]);

  const [liveRevision, setLiveRevision] = useState(0);
  usePosRealtime(businessId, () => {
    setLiveRevision(n => n + 1);
    void loadAll(true);
  });

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const invByProduct = useMemo(() => {
    const map = new Map<string, InventoryRow>();
    for (const row of inventory) {
      if (row.branch_id === activeBranch?.id) map.set(row.product_id, row);
    }
    return map;
  }, [inventory, activeBranch?.id]);

  const ingStockById = useMemo(() => {
    const map = new Map<string, IngredientStockRow>();
    for (const row of ingredientStock) {
      if (row.branch_id === activeBranch?.id) map.set(row.ingredient_id, row);
    }
    return map;
  }, [ingredientStock, activeBranch?.id]);

  const productById = useMemo(() => {
    const map = new Map<string, ProductRow>();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  const ingredientById = useMemo(() => {
    const map = new Map<string, IngredientRow>();
    for (const ing of ingredients) map.set(ing.id, ing);
    return map;
  }, [ingredients]);

  const filteredProducts = useMemo(() => {
    const q = posSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (!p.is_available) return false;
      if (posCategoryId !== "all" && p.category_id !== posCategoryId) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.name_km ?? "").toLowerCase().includes(q) ||
        (p.sku ?? "").toLowerCase().includes(q) ||
        (p.barcode ?? "").toLowerCase().includes(q)
      );
    });
  }, [products, posCategoryId, posSearch]);

  const discountMinor = parsePriceToMinor(discountRaw, currency);
  const cartTotals = useMemo(() => {
    if (cart.length === 0) return null;
    try {
      return calculateOrderTotals({
        lines: cart.map((item) => ({
          unitAmount: item.product.unit_amount,
          quantity: item.quantity,
        })),
        orderDiscountAmount: Math.min(
          discountMinor,
          cart.reduce((sum, item) => sum + item.product.unit_amount * item.quantity, 0),
        ),
        taxRateBps,
        currency,
        exchangeRate,
      });
    } catch {
      return null;
    }
  }, [cart, discountMinor, taxRateBps, currency, exchangeRate]);

  const settlement = useMemo(() => {
    if (!cartTotals) return null;
    if (paymentMethod !== "cash") {
      return calculateTenderSettlement(
        cartTotals.totalAmount,
        currency,
        [{ currency, amount: cartTotals.totalAmount }],
        exchangeRate,
      );
    }
    const paidUsdCents = parsePriceToMinor(tenderUsdRaw, "USD");
    const paidKhrRiel = parsePriceToMinor(tenderKhrRaw, "KHR");
    return calculateTenderSettlement(
      cartTotals.totalAmount,
      currency,
      [
        { currency: "USD", amount: paidUsdCents },
        { currency: "KHR", amount: paidKhrRiel },
      ],
      exchangeRate,
    );
  }, [cartTotals, paymentMethod, tenderUsdRaw, tenderKhrRaw, currency, exchangeRate]);

  const lowStockCount = products.filter((p) => {
    if (!p.track_inventory) return false;
    const level = invByProduct.get(p.id);
    if (!level) return true;
    return level.quantity_on_hand <= (level.low_stock_threshold ?? 5);
  }).length + ingredients.filter((ingredient) => {
    const stock = ingStockById.get(ingredient.id);
    return ingredient.is_active && stock && Number(stock.quantity_on_hand) <= Number(stock.low_stock_threshold);
  }).length;

  const addToCart = (product: ProductRow) => {
    setError("");
    setNotice("");
    setCart((prev) => {
      const idx = prev.findIndex((item) => item.product.id === product.id);
      if (idx === -1) return [...prev, { product, quantity: 1 }];
      const next = [...prev];
      next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
      return next;
    });
  };

  const updateCartQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) =>
          item.product.id === productId ? { ...item, quantity: item.quantity + delta } : item,
        )
        .filter((item) => item.quantity > 0),
    );
  };

  const handleCheckout = async () => {
    setError("");
    setNotice("");
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !activeBranch || !cartTotals || !settlement) return;
    if (!settlement.isSettled) {
      setError("Amount paid is less than total due.");
      return;
    }

    setBusy(true);
    try {
      const deviceId = getOrCreateDeviceId();
      const clientTxId = generateId();
      const idempotencyKey = createIdempotencyKey(deviceId, clientTxId);
      const receiptNumber = formatReceiptNumber(activeBranch.code, sales.length + 1);

      const { data: sale, error: saleErr } = await supabase
        .from("sales")
        .insert({
          client_tx_id: clientTxId,
          idempotency_key: idempotencyKey,
          business_id: businessId,
          branch_id: activeBranch.id,
          device_id: deviceId,
          cashier_user_id: session.user.id,
          customer_id: selectedCustomerId || null,
          receipt_number: receiptNumber,
          status: "completed",
          currency,
          exchange_rate_khr_per_usd: exchangeRate,
          subtotal_amount: cartTotals.subtotalAmount,
          discount_amount: cartTotals.discountTotalAmount,
          tax_rate_bps: taxRateBps,
          tax_amount: cartTotals.taxAmount,
          total_amount: cartTotals.totalAmount,
          paid_amount: settlement.paidAmountInDueCurrency,
          change_amount: settlement.changeAmount,
        })
        .select(
          "id, branch_id, receipt_number, status, currency, subtotal_amount, discount_amount, tax_amount, total_amount, paid_amount, change_amount, sold_at",
        )
        .single();
      if (saleErr) throw saleErr;

      const itemsPayload = cart.map((item) => ({
        sale_id: sale.id,
        business_id: businessId,
        product_id: item.product.id,
        product_name: item.product.name,
        sku: item.product.sku,
        quantity: item.quantity,
        unit_amount: item.product.unit_amount,
        discount_amount: 0,
        line_total_amount: item.product.unit_amount * item.quantity,
      }));
      const { error: itemsErr } = await supabase.from("sale_items").insert(itemsPayload);
      if (itemsErr) throw itemsErr;

      const paymentsPayload =
        paymentMethod === "cash"
          ? [
              ...(parsePriceToMinor(tenderUsdRaw, "USD") > 0
                ? [
                    {
                      sale_id: sale.id,
                      business_id: businessId,
                      method: "cash",
                      currency: "USD",
                      amount: parsePriceToMinor(tenderUsdRaw, "USD"),
                      exchange_rate_khr_per_usd: exchangeRate,
                    },
                  ]
                : []),
              ...(parsePriceToMinor(tenderKhrRaw, "KHR") > 0
                ? [
                    {
                      sale_id: sale.id,
                      business_id: businessId,
                      method: "cash",
                      currency: "KHR",
                      amount: parsePriceToMinor(tenderKhrRaw, "KHR"),
                      exchange_rate_khr_per_usd: exchangeRate,
                    },
                  ]
                : []),
            ]
          : [
              {
                sale_id: sale.id,
                business_id: businessId,
                method: paymentMethod,
                currency,
                amount: cartTotals.totalAmount,
                exchange_rate_khr_per_usd: exchangeRate,
              },
            ];

      if (paymentsPayload.length > 0) {
        const { error: payErr } = await supabase.from("sale_payments").insert(paymentsPayload);
        if (payErr) throw payErr;
      }

      // Deduct stock for tracked products at this branch
      for (const item of cart) {
        if (!item.product.track_inventory) continue;
        const current = invByProduct.get(item.product.id);
        const nextQty = (current?.quantity_on_hand ?? 0) - item.quantity;
        await supabase.from("inventory_levels").upsert(
          {
            business_id: businessId,
            branch_id: activeBranch.id,
            product_id: item.product.id,
            quantity_on_hand: nextQty,
          },
          { onConflict: "branch_id,product_id" },
        );
      }

      // Automatically deduct raw recipe ingredients atomically (idempotent per sale)
      let deductionNote = "";
      if (ingredientSchemaReady) {
        const { data: deductedCount, error: deductErr } = await supabase.rpc(
          "deduct_ingredients_for_sale",
          { p_sale_id: sale.id },
        );
        if (deductErr) {
          deductionNote = ` (ingredient deduction warning: ${deductErr.message})`;
        } else if (typeof deductedCount === "number" && deductedCount > 0) {
          deductionNote = ` · ${deductedCount} ingredient(s) auto-deducted`;
        }
      }

      setLastReceipt({
        receiptNumber,
        total: cartTotals.totalAmount,
        paid: settlement.paidAmountInDueCurrency,
        change: settlement.changeAmount,
        currency,
        method: paymentMethod,
        soldAt: sale.sold_at,
        items: cart,
      });
      setCart([]);
      setDiscountRaw("0");
      setTenderUsdRaw("0");
      setTenderKhrRaw("0");
      setNotice(`Sale completed: ${receiptNumber}${deductionNote}`);
      await loadAll();
    } catch (err) {
      setError(formatError(err, "Checkout failed."));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCategory = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setNotice("");
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !catName.trim()) return;
    setBusy(true);
    try {
      const { error: err } = await supabase.from("categories").insert({
        business_id: businessId,
        name: catName.trim(),
        name_km: catNameKm.trim() || null,
      });
      if (err) throw err;
      setCatName("");
      setCatNameKm("");
      setNotice("Category created.");
      await loadAll();
    } catch (err) {
      setError(formatError(err, "Could not create category."));
    } finally {
      setBusy(false);
    }
  };

  const createCategoryInline = async (name: string): Promise<string | null> => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !name.trim()) return null;
    setBusy(true);
    setError("");
    try {
      const { data: created, error: err } = await supabase
        .from("categories")
        .insert({ business_id: businessId, name: name.trim() })
        .select("id")
        .single();
      if (err) throw err;
      await loadAll();
      return created.id;
    } catch (err) {
      setError(formatError(err, "Could not create category."));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const handleCreateProduct = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setNotice("");
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !prodName.trim()) return;
    setBusy(true);
    try {
      const enabledSizeCodes = SIZE_CODES.filter((c) => draftSizes[c].enabled);
      const firstEnabled = enabledSizeCodes[0];
      const primaryRielPrice = firstEnabled
        ? Math.round(Number.parseFloat(draftSizes[firstEnabled].price) || 0)
        : Math.round(Number.parseFloat(prodPrice) || 0);
      const hasAnyRecipe =
        SIZE_CODES.some((c) => draftSizes[c].enabled && draftSizes[c].recipe.length > 0) ||
        draftRecipeRows.length > 0;
      const computedCost = (() => {
        if (!firstEnabled) return null;
        let sum = 0;
        for (const r of draftSizes[firstEnabled].recipe) {
          const ing = ingredientById.get(r.ingredientId);
          sum += (Number.parseFloat(r.quantity) || 0) * Number(ing?.cost_per_unit_amount ?? 0);
        }
        return sum > 0 ? Math.round(sum) : null;
      })();

      let targetProductId = editingProductId;
      if (editingProductId) {
        const { error: updErr } = await supabase
          .from("products")
          .update({
            category_id: prodCategoryId || null,
            name: prodName.trim(),
            name_km: prodNameKm.trim() || null,
            sku: prodSku.trim() || null,
            barcode: prodBarcode.trim() || null,
            image_url: prodPhotoUrl.trim() || null,
            currency: "KHR",
            unit_amount: primaryRielPrice,
            cost_amount: computedCost,
            track_inventory: hasAnyRecipe,
          })
          .eq("id", editingProductId);
        if (updErr) throw updErr;
        if (ingredientSchemaReady) {
          await supabase.from("product_recipes").delete().eq("product_id", editingProductId);
        }
      } else {
        const { data: createdProduct, error: err } = await supabase
          .from("products")
          .insert({
            business_id: businessId,
            category_id: prodCategoryId || null,
            name: prodName.trim(),
            name_km: prodNameKm.trim() || null,
            sku: prodSku.trim() || null,
            barcode: prodBarcode.trim() || null,
            image_url: prodPhotoUrl.trim() || null,
            currency: "KHR",
            unit_amount: primaryRielPrice,
            cost_amount: computedCost,
            track_inventory: hasAnyRecipe,
          })
          .select("id")
          .single();
        if (err) throw err;
        targetProductId = createdProduct.id;
      }

      // Link any selected recipe ingredients right away
      let linkedCount = 0;
      if (ingredientSchemaReady && targetProductId && draftRecipeRows.length > 0) {
        const validRows = draftRecipeRows
          .map((row) => ({
            ingredientId: row.ingredientId,
            qty: Number.parseFloat(row.quantity),
          }))
          .filter((row) => row.ingredientId && Number.isFinite(row.qty) && row.qty > 0);

        if (validRows.length > 0) {
          const uniqueMap = new Map<string, number>();
          for (const r of validRows) uniqueMap.set(r.ingredientId, r.qty);
          const payload = Array.from(uniqueMap.entries()).map(([ingredient_id, quantity_required]) => ({
            business_id: businessId,
            product_id: targetProductId,
            ingredient_id,
            quantity_required,
          }));
          const { error: recipeErr } = await supabase
            .from("product_recipes")
            .upsert(payload, { onConflict: "product_id,ingredient_id" });
          if (recipeErr) throw recipeErr;
          linkedCount = payload.length;
        }
      }

      const wasEdit = Boolean(editingProductId);

      // Save S / M / L sizes and per-size recipes if schema is ready
      if (sizesSchemaReady && targetProductId) {
        for (const code of SIZE_CODES) {
          const cfg = draftSizes[code];
          if (!cfg.enabled) {
            await supabase
              .from("product_sizes")
              .delete()
              .eq("product_id", targetProductId)
              .eq("size_code", code);
            continue;
          }
          const amount = cfg.price.trim()
            ? Math.round(Number.parseFloat(cfg.price) || 0)
            : primaryRielPrice;
          const { data: savedSize, error: sizeErr } = await supabase
            .from("product_sizes")
            .upsert(
              {
                business_id: businessId,
                product_id: targetProductId,
                size_code: code,
                unit_amount: amount,
                is_active: true,
              },
              { onConflict: "product_id,size_code" },
            )
            .select("id")
            .single();
          if (sizeErr) throw sizeErr;

          await supabase
            .from("product_size_recipes")
            .delete()
            .eq("product_size_id", savedSize.id);

          const validSizeRows = cfg.recipe
            .map((r) => ({ ingredientId: r.ingredientId, qty: Number.parseFloat(r.quantity) }))
            .filter((r) => r.ingredientId && Number.isFinite(r.qty) && r.qty > 0);
          if (validSizeRows.length > 0) {
            const unique = new Map<string, number>();
            for (const r of validSizeRows) unique.set(r.ingredientId, r.qty);
            await supabase.from("product_size_recipes").upsert(
              Array.from(unique.entries()).map(([ingredient_id, quantity_required]) => ({
                business_id: businessId,
                product_size_id: savedSize.id,
                ingredient_id,
                quantity_required,
              })),
              { onConflict: "product_size_id,ingredient_id" },
            );
          }
        }
      }

      setEditingProductId(null);
      setProductFormOpen(false);
      setProdName("");
      setProdNameKm("");
      setProdSku("");
      setProdBarcode("");
      setProdPhotoUrl("");
      setProdPrice("");
      setProdCost("");
      setDraftRecipeRows([]);
      setDraftSizes(createEmptyDraftSizes());
      setNotice(
        wasEdit
          ? `Product updated (${linkedCount} recipe ingredient(s)).`
          : linkedCount > 0
            ? `Product created with ${linkedCount} recipe ingredient(s).`
            : "Product created.",
      );
      await loadAll();
    } catch (err) {
      setError(formatError(err, "Could not save product."));
    } finally {
      setBusy(false);
    }
  };

  const handleStartEditProduct = (product: ProductRow) => {
    setProductFormOpen(true);
    setEditingProductId(product.id);
    setProdName(product.name);
    setProdNameKm(product.name_km ?? "");
    setProdCategoryId(product.category_id ?? "");
    setProdSku(product.sku ?? "");
    setProdBarcode(product.barcode ?? "");
    setProdPhotoUrl(product.image_url ?? "");
    setProdPrice(
      product.currency === "USD"
        ? (product.unit_amount / 100).toFixed(2)
        : String(product.unit_amount),
    );
    setProdCost(
      product.cost_amount === null
        ? ""
        : product.currency === "USD"
          ? (product.cost_amount / 100).toFixed(2)
          : String(product.cost_amount),
    );
    setProdTrackInv(product.track_inventory);
    setDraftRecipeRows(
      recipes
        .filter((r) => r.product_id === product.id)
        .map((r) => ({ ingredientId: r.ingredient_id, quantity: String(r.quantity_required) })),
    );
    const nextSizes = createEmptyDraftSizes();
    for (const code of SIZE_CODES) {
      const existingSize = productSizes.find(
        (ps) => ps.product_id === product.id && ps.size_code === code,
      );
      if (existingSize) {
        nextSizes[code] = {
          enabled: existingSize.is_active,
          price:
            product.currency === "USD"
              ? (existingSize.unit_amount / 100).toFixed(2)
              : String(existingSize.unit_amount),
          recipe: productSizeRecipes
            .filter((sr) => sr.product_size_id === existingSize.id)
            .map((sr) => ({
              ingredientId: sr.ingredient_id,
              quantity: String(sr.quantity_required),
            })),
        };
      } else {
        nextSizes[code] = { enabled: false, price: "", recipe: [] };
      }
    }
    setDraftSizes(nextSizes);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const closeProductForm = () => {
    setProductFormOpen(false); setEditingProductId(null);
    setProdName(""); setProdNameKm(""); setProdSku(""); setProdBarcode(""); setProdPhotoUrl("");
    setProdPrice(""); setProdCost(""); setProdCategoryId(""); setDraftRecipeRows([]);
    setDraftSizes(createEmptyDraftSizes());
  };

  const handleDeleteProduct = async (product: ProductRow) => {
    if (!window.confirm(`Delete product "${product.name}"?`)) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { error: err } = await supabase.from("products").delete().eq("id", product.id);
      if (err) throw err;
      if (editingProductId === product.id) setProductFormOpen(false);
      setNotice(`Deleted ${product.name}.`);
      await loadAll();
    } catch (err) {
      setError(formatError(err, "Could not delete product."));
    } finally {
      setBusy(false);
    }
  };

  const quickCreateIngredientInline = async (input: {
    name: string;
    unit: IngredientUnit;
    initialQty: number;
    threshold: number;
    costPerUnitAmount?: number | null;
  }): Promise<string | null> => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !activeBranch) return null;
    setBusy(true);
    setError("");
    try {
      const { data: created, error: ingErr } = await supabase
        .from("ingredients")
        .insert({
          business_id: businessId,
          name: input.name,
          unit: input.unit,
          cost_per_unit_amount: input.costPerUnitAmount ?? null,
        })
        .select("id")
        .single();
      if (ingErr) throw ingErr;

      await supabase.from("ingredient_stock").upsert(
        {
          business_id: businessId,
          branch_id: activeBranch.id,
          ingredient_id: created.id,
          quantity_on_hand: input.initialQty,
          low_stock_threshold: input.threshold,
        },
        { onConflict: "branch_id,ingredient_id" },
      );

      if (input.initialQty > 0) {
        await supabase.from("ingredient_movements").insert({
          business_id: businessId,
          branch_id: activeBranch.id,
          ingredient_id: created.id,
          movement_type: "restock",
          quantity_delta: input.initialQty,
          note: "Created inline from Products",
          created_by_user_id: session.user.id,
        });
      }
      await loadAll();
      return created.id;
    } catch (err) {
      setError(formatError(err, "Could not create ingredient."));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const handleToggleProduct = async (product: ProductRow) => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setBusy(true);
    try {
      const { error: err } = await supabase
        .from("products")
        .update({ is_available: !product.is_available })
        .eq("id", product.id);
      if (err) throw err;
      await loadAll();
    } catch (err) {
      setError(formatError(err, "Could not update product."));
    } finally {
      setBusy(false);
    }
  };

  const handleAdjustStock = async (productId: string, delta: number) => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !activeBranch) return;
    const current = invByProduct.get(productId);
    const nextQty = (current?.quantity_on_hand ?? 0) + delta;
    setBusy(true);
    try {
      const { error: err } = await supabase.from("inventory_levels").upsert(
        {
          business_id: businessId,
          branch_id: activeBranch.id,
          product_id: productId,
          quantity_on_hand: nextQty,
        },
        { onConflict: "branch_id,product_id" },
      );
      if (err) throw err;
      await loadAll();
    } catch (err) {
      setError(formatError(err, "Could not update stock."));
    } finally {
      setBusy(false);
    }
  };

  const createIngredientDirect = async (input: {
    name: string;
    nameKm: string;
    unit: IngredientUnit;
    initialQty: number;
    threshold: number;
  }) => {
    setError("");
    setNotice("");
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !activeBranch) return;
    setBusy(true);
    try {
      const { data: created, error: ingErr } = await supabase
        .from("ingredients")
        .insert({
          business_id: businessId,
          name: input.name,
          name_km: input.nameKm || null,
          unit: input.unit,
        })
        .select("id")
        .single();
      if (ingErr) throw ingErr;

      await supabase.from("ingredient_stock").upsert(
        {
          business_id: businessId,
          branch_id: activeBranch.id,
          ingredient_id: created.id,
          quantity_on_hand: input.initialQty,
          low_stock_threshold: input.threshold,
        },
        { onConflict: "branch_id,ingredient_id" },
      );

      if (input.initialQty !== 0) {
        await supabase.from("ingredient_movements").insert({
          business_id: businessId,
          branch_id: activeBranch.id,
          ingredient_id: created.id,
          movement_type: "restock",
          quantity_delta: input.initialQty,
          note: "Opening stock",
          created_by_user_id: session.user.id,
        });
      }

      setNotice(`Added ${input.name} to storage room.`);
      await loadAll();
    } catch (err) {
      setError(formatError(err, "Could not create ingredient."));
    } finally {
      setBusy(false);
    }
  };

  const saveRecipeLineDirect = async (
    productId: string,
    ingredientId: string,
    qty: number,
  ) => {
    setError("");
    setNotice("");
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setBusy(true);
    try {
      const { error: err } = await supabase.from("product_recipes").upsert(
        {
          business_id: businessId,
          product_id: productId,
          ingredient_id: ingredientId,
          quantity_required: qty,
        },
        { onConflict: "product_id,ingredient_id" },
      );
      if (err) throw err;
      setNotice("Recipe ingredient saved. It will auto-deduct on every POS sale.");
      await loadAll();
    } catch (err) {
      setError(formatError(err, "Could not save recipe line."));
    } finally {
      setBusy(false);
    }
  };

  const stockInDirect = async (input: {
    ingredientId: string;
    baseQuantity: number;
    costText: string;
    expiryDate: string;
    note: string;
  }) => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !activeBranch) return;
    const current = ingStockById.get(input.ingredientId);
    const nextQty = Number((Number(current?.quantity_on_hand ?? 0) + input.baseQuantity).toFixed(3));
    const noteParts = [
      input.note,
      input.costText ? `Cost: ${input.costText}` : "",
      input.expiryDate ? `Exp: ${input.expiryDate}` : "",
    ].filter(Boolean);
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { error: stockErr } = await supabase.from("ingredient_stock").upsert(
        {
          business_id: businessId,
          branch_id: activeBranch.id,
          ingredient_id: input.ingredientId,
          quantity_on_hand: nextQty,
          low_stock_threshold: current?.low_stock_threshold ?? 10,
        },
        { onConflict: "branch_id,ingredient_id" },
      );
      if (stockErr) throw stockErr;

      await supabase.from("ingredient_movements").insert({
        business_id: businessId,
        branch_id: activeBranch.id,
        ingredient_id: input.ingredientId,
        movement_type: "restock",
        quantity_delta: input.baseQuantity,
        note: noteParts.join(" · "),
        created_by_user_id: session.user.id,
      });
      setNotice("Stock In saved.");
      await loadAll();
    } catch (err) {
      setError(formatError(err, "Could not save Stock In."));
    } finally {
      setBusy(false);
    }
  };

  const countCorrectionDirect = async (input: {
    ingredientId: string;
    countedQty: number;
    note: string;
  }) => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !activeBranch) return false;
    const current = ingStockById.get(input.ingredientId);
    const prevQty = Number(current?.quantity_on_hand ?? 0);
    const delta = Number((input.countedQty - prevQty).toFixed(3));
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { error: stockError } = await supabase.from("ingredient_stock").upsert(
        {
          business_id: businessId,
          branch_id: activeBranch.id,
          ingredient_id: input.ingredientId,
          quantity_on_hand: input.countedQty,
          low_stock_threshold: current?.low_stock_threshold ?? 10,
        },
        { onConflict: "branch_id,ingredient_id" },
      );
      if (stockError) throw stockError;
      const { error: movementError } = await supabase.from("ingredient_movements").insert({
        business_id: businessId,
        branch_id: activeBranch.id,
        ingredient_id: input.ingredientId,
        movement_type: "adjustment",
        quantity_delta: delta,
        note: `${input.note} (was ${prevQty}, counted ${input.countedQty})`,
        created_by_user_id: session.user.id,
      });
      if (movementError) throw movementError;
      setNotice("Count correction saved.");
      await loadAll();
      return true;
    } catch (err) {
      setError(formatError(err, "Could not save count."));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const wasteDirect = async (input: {
    ingredientId: string;
    quantity: number;
    reason: string;
  }) => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !activeBranch) return;
    const current = ingStockById.get(input.ingredientId);
    const nextQty = Number((Number(current?.quantity_on_hand ?? 0) - input.quantity).toFixed(3));
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await supabase.from("ingredient_stock").upsert(
        {
          business_id: businessId,
          branch_id: activeBranch.id,
          ingredient_id: input.ingredientId,
          quantity_on_hand: nextQty,
          low_stock_threshold: current?.low_stock_threshold ?? 10,
        },
        { onConflict: "branch_id,ingredient_id" },
      );
      await supabase.from("ingredient_movements").insert({
        business_id: businessId,
        branch_id: activeBranch.id,
        ingredient_id: input.ingredientId,
        movement_type: "waste",
        quantity_delta: -input.quantity,
        note: input.reason,
        created_by_user_id: session.user.id,
      });
      setNotice(`Waste recorded (${input.reason}).`);
      await loadAll();
    } catch (err) {
      setError(formatError(err, "Could not record waste."));
    } finally {
      setBusy(false);
    }
  };

  const seedSampleCoffeeShop = async () => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !activeBranch) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const sampleIngs: Array<{ name: string; unit: IngredientUnit; qty: number; alert: number }> = [
        { name: "Coffee Beans", unit: "g", qty: 1000, alert: 200 },
        { name: "Fresh Milk", unit: "ml", qty: 400, alert: 500 },
        { name: "Caramel Syrup", unit: "ml", qty: 0, alert: 150 },
        { name: "Iced Cups 16oz", unit: "pcs", qty: 120, alert: 30 },
        { name: "Dome Lids", unit: "pcs", qty: 25, alert: 40 },
      ];
      const ingIds = new Map<string, string>();
      for (const item of sampleIngs) {
        const { data: created, error: ingErr } = await supabase
          .from("ingredients")
          .insert({ business_id: businessId, name: item.name, unit: item.unit })
          .select("id")
          .single();
        if (ingErr) throw ingErr;
        ingIds.set(item.name, created.id);
        await supabase.from("ingredient_stock").upsert(
          {
            business_id: businessId,
            branch_id: activeBranch.id,
            ingredient_id: created.id,
            quantity_on_hand: item.qty,
            low_stock_threshold: item.alert,
          },
          { onConflict: "branch_id,ingredient_id" },
        );
        if (item.qty > 0) {
          await supabase.from("ingredient_movements").insert({
            business_id: businessId,
            branch_id: activeBranch.id,
            ingredient_id: created.id,
            movement_type: "restock",
            quantity_delta: item.qty,
            note: "Sample opening stock",
            created_by_user_id: session.user.id,
          });
        }
      }

      const { data: coffeeCat } = await supabase
        .from("categories")
        .insert({ business_id: businessId, name: "Coffee", name_km: "កាហ្វេ" })
        .select("id")
        .single();

      const sampleProducts = [
        {
          name: "Iced Latte",
          price: currency === "USD" ? 250 : 10000,
          recipe: [
            { ing: "Coffee Beans", qty: 18 },
            { ing: "Fresh Milk", qty: 150 },
            { ing: "Iced Cups 16oz", qty: 1 },
          ],
        },
        {
          name: "Iced Americano",
          price: currency === "USD" ? 200 : 8000,
          recipe: [
            { ing: "Coffee Beans", qty: 18 },
            { ing: "Iced Cups 16oz", qty: 1 },
          ],
        },
        {
          name: "Caramel Macchiato",
          price: currency === "USD" ? 300 : 12000,
          recipe: [
            { ing: "Coffee Beans", qty: 18 },
            { ing: "Fresh Milk", qty: 150 },
            { ing: "Caramel Syrup", qty: 20 },
            { ing: "Iced Cups 16oz", qty: 1 },
          ],
        },
      ];

      for (const p of sampleProducts) {
        const { data: createdProd } = await supabase
          .from("products")
          .insert({
            business_id: businessId,
            category_id: coffeeCat?.id ?? null,
            name: p.name,
            currency,
            unit_amount: p.price,
            track_inventory: false,
          })
          .select("id")
          .single();
        if (createdProd?.id) {
          for (const r of p.recipe) {
            const ingId = ingIds.get(r.ing);
            if (!ingId) continue;
            await supabase.from("product_recipes").upsert(
              {
                business_id: businessId,
                product_id: createdProd.id,
                ingredient_id: ingId,
                quantity_required: r.qty,
              },
              { onConflict: "product_id,ingredient_id" },
            );
          }
        }
      }

      setNotice("Sample coffee shop ingredients and products added!");
      await loadAll();
    } catch (err) {
      setError(formatError(err, "Could not load sample data."));
    } finally {
      setBusy(false);
    }
  };

  const createAddonDirect = async (input: {
    name: string;
    groupType: AddonGroupType;
    extraAmount: number;
    isEnabled: boolean;
  }) => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setBusy(true);
    setError("");
    try {
      const { error: err } = await supabase.from("add_ons").insert({
        business_id: businessId,
        name: input.name,
        group_type: input.groupType,
        extra_amount: input.extraAmount,
        is_enabled: input.isEnabled,
        sort_order: addonRows.length,
      });
      if (err) throw err;
      setNotice(`Added "${input.name}" to add_ons.`);
      await loadAll();
    } catch (err) {
      setError(formatError(err, "Could not add add-on."));
    } finally {
      setBusy(false);
    }
  };

  const updateAddonDirect = async (
    id: string,
    patch: Partial<{
      name: string;
      group_type: AddonGroupType;
      extra_amount: number;
      is_enabled: boolean;
    }>,
  ) => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setBusy(true);
    setError("");
    try {
      const { error: err } = await supabase.from("add_ons").update(patch).eq("id", id);
      if (err) throw err;
      await loadAll();
    } catch (err) {
      setError(formatError(err, "Could not update add-on."));
    } finally {
      setBusy(false);
    }
  };

  const deleteAddonDirect = async (id: string) => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setBusy(true);
    setError("");
    try {
      const { error: err } = await supabase.from("add_ons").delete().eq("id", id);
      if (err) throw err;
      await loadAll();
    } catch (err) {
      setError(formatError(err, "Could not delete add-on."));
    } finally {
      setBusy(false);
    }
  };

  const seedDefaultAddons = async () => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    const fee = currency === "USD" ? 50 : 2000;
    const defaults: Array<{ name: string; group_type: AddonGroupType; extra_amount: number }> = [
      { name: "Extra Shot", group_type: "extra_shot", extra_amount: fee },
      { name: "Regular", group_type: "milk", extra_amount: 0 },
      { name: "Fresh Milk", group_type: "milk", extra_amount: 0 },
      { name: "Oat Milk", group_type: "milk", extra_amount: fee },
      { name: "Soy Milk", group_type: "milk", extra_amount: fee },
      { name: "Almond Milk", group_type: "milk", extra_amount: fee },
      { name: "No Milk", group_type: "milk", extra_amount: 0 },
      { name: "Boba", group_type: "topping", extra_amount: fee },
      { name: "Grass Jelly", group_type: "topping", extra_amount: fee },
      { name: "Whipped Cream", group_type: "topping", extra_amount: fee },
      { name: "Caramel Drizzle", group_type: "topping", extra_amount: fee },
      { name: "Cold Foam", group_type: "topping", extra_amount: fee },
    ];
    setBusy(true);
    setError("");
    try {
      const { error: err } = await supabase.from("add_ons").insert(
        defaults.map((d, i) => ({
          business_id: businessId,
          ...d,
          is_enabled: true,
          sort_order: i,
        })),
      );
      if (err) throw err;
      setNotice("Default add-ons loaded into add_ons table.");
      await loadAll();
    } catch (err) {
      setError(formatError(err, "Could not load default add-ons."));
    } finally {
      setBusy(false);
    }
  };

  const createTableDirect = async (input: {
    name: string;
    groupName: string;
    shape: TableShape;
    seats: number;
    posX: number;
    posY: number;
  }) => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !activeBranch) return;
    setBusy(true);
    setError("");
    try {
      const { error: err } = await supabase.from("dining_tables").insert({
        business_id: businessId,
        branch_id: activeBranch.id,
        name: input.name,
        group_name: input.groupName,
        shape: input.shape,
        seats: input.seats,
        status: "free",
        pos_x: input.posX,
        pos_y: input.posY,
      });
      if (err) throw err;
      setNotice(`Added table ${input.name}.`);
      await loadAll();
    } catch (err) {
      setError(formatError(err, "Could not add table."));
    } finally {
      setBusy(false);
    }
  };

  const updateTableDirect = async (
    id: string,
    patch: Partial<{
      name: string;
      group_name: string;
      shape: TableShape;
      seats: number;
      status: TableStatus;
      pos_x: number;
      pos_y: number;
    }>,
  ) => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setDiningTables((prev) =>
      prev.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    );
    const { error: err } = await supabase.from("dining_tables").update(patch).eq("id", id);
    if (err) {
      setError(formatError(err, "Could not update table."));
      await loadAll();
    }
  };

  const deleteTableDirect = async (id: string) => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setBusy(true);
    setError("");
    try {
      const { error: err } = await supabase.from("dining_tables").delete().eq("id", id);
      if (err) throw err;
      setNotice("Table deleted.");
      await loadAll();
    } catch (err) {
      setError(formatError(err, "Could not delete table."));
    } finally {
      setBusy(false);
    }
  };

  const seedSampleTables = async () => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !activeBranch) return;
    const samples: Array<{
      name: string;
      group_name: string;
      shape: TableShape;
      seats: number;
      status: TableStatus;
      pos_x: number;
      pos_y: number;
    }> = [
      { name: "T1", group_name: "Indoor", shape: "round", seats: 2, status: "free", pos_x: 8, pos_y: 12 },
      { name: "T2", group_name: "Indoor", shape: "square", seats: 4, status: "occupied", pos_x: 30, pos_y: 12 },
      { name: "T3", group_name: "Indoor", shape: "square", seats: 4, status: "free", pos_x: 54, pos_y: 12 },
      { name: "T4", group_name: "Indoor", shape: "rect", seats: 6, status: "reserved", pos_x: 14, pos_y: 44 },
      { name: "O1", group_name: "Outdoor", shape: "round", seats: 2, status: "free", pos_x: 48, pos_y: 46 },
      { name: "O2", group_name: "Outdoor", shape: "round", seats: 4, status: "cleaning", pos_x: 72, pos_y: 46 },
      { name: "VIP1", group_name: "VIP", shape: "rect", seats: 8, status: "free", pos_x: 32, pos_y: 72 },
    ];
    setBusy(true);
    setError("");
    try {
      const { error: err } = await supabase.from("dining_tables").insert(
        samples.map((s) => ({
          business_id: businessId,
          branch_id: activeBranch.id,
          ...s,
        })),
      );
      if (err) throw err;
      setNotice("Sample Indoor, Outdoor, and VIP tables added!");
      await loadAll();
    } catch (err) {
      setError(formatError(err, "Could not load sample tables."));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateIngredient = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setNotice("");
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !activeBranch || !ingName.trim()) return;
    const initQty = Number.parseFloat(ingInitialQty) || 0;
    const threshold = Math.max(0, Number.parseFloat(ingLowThreshold) || 0);
    setBusy(true);
    try {
      const { data: created, error: ingErr } = await supabase
        .from("ingredients")
        .insert({
          business_id: businessId,
          name: ingName.trim(),
          name_km: ingNameKm.trim() || null,
          unit: ingUnit,
        })
        .select("id")
        .single();
      if (ingErr) throw ingErr;

      await supabase.from("ingredient_stock").upsert(
        {
          business_id: businessId,
          branch_id: activeBranch.id,
          ingredient_id: created.id,
          quantity_on_hand: initQty,
          low_stock_threshold: threshold,
        },
        { onConflict: "branch_id,ingredient_id" },
      );

      if (initQty !== 0) {
        await supabase.from("ingredient_movements").insert({
          business_id: businessId,
          branch_id: activeBranch.id,
          ingredient_id: created.id,
          movement_type: "restock",
          quantity_delta: initQty,
          note: "Opening stock",
          created_by_user_id: session.user.id,
        });
      }

      setIngName("");
      setIngNameKm("");
      setIngInitialQty("1000");
      setNotice("Ingredient created with opening stock.");
      await loadAll();
    } catch (err) {
      setError(formatError(err, "Could not create ingredient."));
    } finally {
      setBusy(false);
    }
  };

  const handleAdjustIngredientStock = async (
    ingredientId: string,
    delta: number,
    movementType: "restock" | "adjustment" | "waste",
  ) => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !activeBranch) return;
    const current = ingStockById.get(ingredientId);
    const nextQty = Number((Number(current?.quantity_on_hand ?? 0) + delta).toFixed(3));
    setBusy(true);
    try {
      const { error: stockErr } = await supabase.from("ingredient_stock").upsert(
        {
          business_id: businessId,
          branch_id: activeBranch.id,
          ingredient_id: ingredientId,
          quantity_on_hand: nextQty,
          low_stock_threshold: current?.low_stock_threshold ?? 10,
        },
        { onConflict: "branch_id,ingredient_id" },
      );
      if (stockErr) throw stockErr;

      const { error: movErr } = await supabase.from("ingredient_movements").insert({
        business_id: businessId,
        branch_id: activeBranch.id,
        ingredient_id: ingredientId,
        movement_type: movementType,
        quantity_delta: delta,
        note: `Manual ${movementType}`,
        created_by_user_id: session.user.id,
      });
      if (movErr) throw movErr;
      await loadAll();
    } catch (err) {
      setError(formatError(err, "Could not adjust ingredient stock."));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRecipeLine = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setNotice("");
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !recipeProductId || !recipeIngredientId) return;
    const qty = Number.parseFloat(recipeQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      setError("Quantity required must be greater than 0.");
      return;
    }
    setBusy(true);
    try {
      const { error: err } = await supabase.from("product_recipes").upsert(
        {
          business_id: businessId,
          product_id: recipeProductId,
          ingredient_id: recipeIngredientId,
          quantity_required: qty,
        },
        { onConflict: "product_id,ingredient_id" },
      );
      if (err) throw err;
      setNotice("Recipe ingredient saved. It will auto-deduct on every POS sale.");
      await loadAll();
    } catch (err) {
      setError(formatError(err, "Could not save recipe line."));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteRecipeLine = async (recipeId: string) => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setBusy(true);
    try {
      const { error: err } = await supabase.from("product_recipes").delete().eq("id", recipeId);
      if (err) throw err;
      await loadAll();
    } catch (err) {
      setError(formatError(err, "Could not remove recipe line."));
    } finally {
      setBusy(false);
    }
  };

  const todayReport = reportDateKey(new Date(), reportTimezone);
  const reportStart = reportPeriod === "today" ? todayReport : reportPeriod === "7days" ? shiftReportDate(todayReport, -6)
    : reportPeriod === "30days" ? shiftReportDate(todayReport, -29) : reportPeriod === "custom" ? reportFrom : "";
  const reportEnd = reportPeriod === "custom" ? reportTo : reportPeriod === "all" ? "" : todayReport;
  const filteredReport = reportSales.filter(sale => {
    const day = reportDateKey(sale.sold_at, reportTimezone);
    return (!reportStart || day >= reportStart) && (!reportEnd || day <= reportEnd)
      && (reportMethod === "all" || sale.sale_payments?.some(p => p.method === reportMethod))
      && sale.receipt_number.toLowerCase().includes(reportSearch.trim().toLowerCase());
  });
  const exportPaidSales = () => {
    if (reportLoading || reportError || !filteredReport.length) return;
    const escapeCell = (value: string | number) => {
      let text = String(value);
      if (typeof value === "string" && (["=", "+", "-", "@", "\t", "\r"].includes(text.charAt(0)))) text = "'" + text;
      return '"' + text.replace(/"/g, '""') + '"';
    };
    const csv = [
      ["Receipt", "Date", "Time", "Status", "Payment method", "Currency", "Total", "Paid", "Change"],
      ...filteredReport.map(row => {
        const date = new Date(row.sold_at);
        return [row.receipt_number, reportDateKey(date, reportTimezone),
          date.toLocaleTimeString("en-GB", { timeZone: reportTimezone }), "Paid",
          row.sale_payments?.map(p => p.method).join(" / ") ?? "", row.currency,
          Number(row.total_amount), Number(row.paid_amount), Number(row.change_amount)];
      }),
    ].map(row => row.map(escapeCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([String.fromCharCode(0xfeff), csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url; link.download = `paid-sales-${todayReport}.csv`;
    document.body.appendChild(link); link.click(); link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice("Sales report downloaded.");
  };

  const handleEditSale = async (event: FormEvent) => {
    event.preventDefault();
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !editingSale || !saleReason.trim() || busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const { data, error } = await supabase.rpc("change_sale_payment_method", {
        p_sale_id: editingSale.id, p_new_method: saleMethod, p_reason: saleReason.trim(),
        p_owner_pin: "", p_staff_id: null,
      });
      if (error) {
        if (error.code === "PGRST202") throw new Error("Bill editing needs the database function. Run migration 0017_restore_bill_edit.sql in Supabase SQL Editor.");
        throw error;
      }
      const result = data as { ok?: boolean; error?: string };
      if (!result?.ok) throw new Error(result?.error ?? "Could not update bill.");
      setEditingSale(null); setSaleReason(""); setNotice("Bill payment updated.");
      await loadAll(true);
    } catch (err) { setError(formatError(err, "Could not update bill.")); }
    finally { setBusy(false); }
  };

  const handleCreateCustomer = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setNotice("");
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !custName.trim()) return;
    setBusy(true);
    try {
      const { error: err } = await supabase.from("customers").insert({
        business_id: businessId,
        name: custName.trim(),
        phone: custPhone.trim() || null,
        email: custEmail.trim() || null,
      });
      if (err) throw err;
      setCustName("");
      setCustPhone("");
      setCustEmail("");
      setCustomerFormOpen(false);
      await loadAll();
    } catch (err) {
      setError(formatError(err, "Could not add customer."));
    } finally {
      setBusy(false);
    }
  };

  const handleAddBranch = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setNotice("");
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    let validCode: string;
    try {
      validCode = validateBranchCode(newBranchCode);
    } catch (err) {
      setError(formatError(err, "Invalid branch code."));
      return;
    }
    if (newBranchName.trim().length < 2) {
      setError("Enter a branch name.");
      return;
    }
    setBusy(true);
    try {
      const { data, error: err } = await supabase
        .from("branches")
        .insert({
          business_id: businessId,
          name: newBranchName.trim(),
          code: validCode,
        })
        .select("id, business_id, code, name, timezone, is_active")
        .single();
      if (err) throw err;
      onBranchAdded(data as BranchRow);
      setNewBranchName("");
      setNewBranchCode("");
      setNotice("Branch added.");
    } catch (err) {
      setError(formatError(err, "Could not add branch."));
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateSettings = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setNotice("");
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setBusy(true);
    try {
      const { error: err } = await supabase
        .from("businesses")
        .update({
          exchange_rate_khr_per_usd: Math.max(100, Number.parseInt(settingsRate, 10) || 4100),
          tax_rate_bps: Math.min(10000, Math.max(0, Number.parseInt(settingsTaxBps, 10) || 0)),
        })
        .eq("id", businessId);
      if (err) throw err;
      await onBusinessUpdated();
      setNotice("Business settings updated.");
    } catch (err) {
      setError(formatError(err, "Could not update settings."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="posLayout">
      <aside className="posSidebar">
        <div className="sidebarBrand">
          <p className="eyebrow">HANG KAFE POS</p>
          <h2>{business?.name ?? "Workspace"}</h2>
          <span className="badge ok">{membership.role}</span>
        </div>

        <nav className="sidebarNav">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={tab === item.key ? "navItem active" : "navItem"}
              onClick={() => {
                setTab(item.key);
                setError("");
                setNotice("");
              }}
            >
              {locale === "km" ? item.km : item.en}
            </button>
          ))}
        </nav>

        <div className="sidebarFooter">
          <Link
            href="/cashier"
            className="primaryBtn"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              textDecoration: "none",
              marginBottom: 12,
              minHeight: 42,
              fontSize: "0.88rem",
            }}
          >
            Open Cashier POS ↗
          </Link>
          <p className="sidebarUser">{session.user.email}</p>
          <button type="button" className="secondaryBtn" style={{ width: "100%" }} onClick={onSignOut}>
            Sign Out
          </button>
        </div>
      </aside>

      <section className="posMain">
        <header className="posTopbar">
          <div>
            <h1>{NAV_ITEMS.find((n) => n.key === tab)?.[locale]}</h1>
            <p className="subtitle">
              {currency} · 1 USD = {exchangeRate} KHR
            </p>
          </div>
          <div className="topActions">
            <Link href="/foundation" className="ghostLink">
              Calculator
            </Link>
            <div className="localeToggle" role="group" aria-label={tShared("common.language", locale)}>
              <button type="button" aria-pressed={locale === "en"} onClick={() => setLocale("en")}>
                EN
              </button>
              <button type="button" aria-pressed={locale === "km"} onClick={() => setLocale("km")}>
                ខ្មែរ
              </button>
            </div>
          </div>
        </header>

        {error && <p className="alert error">{error}</p>}
        {notice && <p className="alert ok">{notice}</p>}
        {loadingData && <p className="subtitle" style={{ marginBottom: 12 }}>Loading live data…</p>}

        {tab === "overview" && (
          <OverviewDashboard
            branchId={activeBranch?.id}
            timezone={activeBranch?.timezone || "Asia/Phnom_Penh"}
            currency={currency}
            rate={exchangeRate}
            locale={locale}
            lowStock={loadingData ? 0 : lowStockCount}
            refreshKey={sales}
            navigate={(destination) => { setTab(destination); setError(""); setNotice(""); }}
          />
        )}

        {tab === "orders" && activeBranch && (
          <AdminOrders key={activeBranch.id} branchId={activeBranch.id} locale={locale} revision={liveRevision}/>
        )}

        {tab === "tables" && (
          <TableManagement
            branchName={business?.name ?? "Hang Kafe"}
            tables={diningTables.filter((t) => !activeBranch || t.branch_id === activeBranch.id)}
            schemaReady={tablesSchemaReady}
            busy={busy}
            onCreateTable={createTableDirect}
            onUpdateTable={updateTableDirect}
            onDeleteTable={deleteTableDirect}
            onSeedSampleTables={seedSampleTables}
          />
        )}

        {tab === "catalog" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {canManageCatalog && productFormOpen && (() => {
              const editingProduct = editingProductId ? products.find(p => p.id === editingProductId) : undefined;
              return (
                <AddProductScreen
                  locale={locale}
                  isEditing={Boolean(editingProductId)}
                  isAvailable={editingProduct?.is_available}
                  onToggleAvailable={editingProduct ? () => void handleToggleProduct(editingProduct) : undefined}
                  onDelete={editingProduct ? () => void handleDeleteProduct(editingProduct) : undefined}
                  prodName={prodName}
                  setProdName={setProdName}
                  prodNameKm={prodNameKm}
                  setProdNameKm={setProdNameKm}
                  prodCategoryId={prodCategoryId}
                  setProdCategoryId={setProdCategoryId}
                  categories={categories}
                  onCreateCategory={createCategoryInline}
                  sizes={draftSizes}
                  setSizes={setDraftSizes}
                  ingredients={ingredients}
                  onQuickCreateIngredient={quickCreateIngredientInline}
                  addonRows={addonRows}
                  addonsSchemaReady={addonsSchemaReady}
                  onToggleAddon={(id, enabled) => updateAddonDirect(id, { is_enabled: enabled })}
                  onUpdateAddonPrice={(id, extraAmount) =>
                    updateAddonDirect(id, { extra_amount: extraAmount })
                  }
                  onCreateAddon={createAddonDirect}
                  prodSku={prodSku}
                  setProdSku={setProdSku}
                  prodBarcode={prodBarcode}
                  setProdBarcode={setProdBarcode}
                  prodPhotoUrl={prodPhotoUrl}
                  setProdPhotoUrl={setProdPhotoUrl}
                  busy={busy}
                  onCancel={closeProductForm}
                  onSubmit={handleCreateProduct}
                />
              );
            })()}
            {!productFormOpen && <CatalogBrowser products={products} categories={categories}
              ingredients={ingredients} stock={ingStockById} locale={locale} canEdit={canManageCatalog}
              businessId={businessId} branchId={activeBranch?.id ?? ""} onChanged={() => loadAll(true)}
              onAdd={() => { closeProductForm(); setProductFormOpen(true); }}
              onEdit={p => { const product = products.find(item => item.id === p.id); if (product) handleStartEditProduct(product); }}
              onInventory={() => setTab("inventory")} addonCount={addonRows.length}
              addonsPanel={canManageCatalog ? <AddonManagerCard
                currency={currency}
                rows={addonRows}
                schemaReady={addonsSchemaReady}
                busy={busy}
                onCreate={createAddonDirect}
                onUpdate={updateAddonDirect}
                onDelete={deleteAddonDirect}
                onSeedDefaults={seedDefaultAddons}
              /> : <p>Only catalog managers can edit add-ons.</p>} />}
          </div>
        )}

        {tab === "purchases" && (canAdjustInventory && activeBranch ? (
          <PurchaseOrdersPage key={activeBranch.id} businessId={businessId} branchId={activeBranch.id}
            products={products} ingredients={ingredients} stockMap={ingStockById} onChanged={loadAll} revision={liveRevision}
            locale={locale} exchangeRate={business?.exchange_rate_khr_per_usd ?? 4100} />
        ) : <p>Purchase orders are available to staff with inventory access.</p>)}

        {tab === "inventory" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {!ingredientSchemaReady ? (
              <div className="alert warn">
                <strong>Ingredient Deduction SQL setup required:</strong> Run{" "}
                <code>supabase/migrations/0002_ingredient_deduction.sql</code> in your Supabase SQL
                Editor to enable illustrated storage rooms, product recipes, auto-deduction on sale,
                and the movement audit log.
              </div>
            ) : (
              <InventoryDashboard
                locale={locale}
                branchName={business?.name ?? "Hang Kafe"}
                businessId={businessId}
                branchId={activeBranch?.id ?? ""}
                onPurchaseChanged={loadAll}
                ingredients={ingredients}
                stockMap={ingStockById}
                recipes={recipes}
                movements={movements}
                products={products}
                canAdjust={canAdjustInventory}
                canManageCatalog={canManageCatalog}
                busy={busy}
                onCreateIngredient={createIngredientDirect}
                onStockIn={stockInDirect}
                onCountCorrection={countCorrectionDirect}
                onWaste={wasteDirect}
                onSeedSampleData={seedSampleCoffeeShop}
              />
            )}

            {products.some(product => product.track_inventory) && <div className="card">
              <h2>Direct Product Stock</h2>
              <div className="tableWrap">
                <table>
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>On Hand</th>
                      {canAdjustInventory && <th>Adjust</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {products.filter(product => product.track_inventory).map((product) => {
                      const qty = invByProduct.get(product.id)?.quantity_on_hand ?? 0;
                      return (
                        <tr key={product.id}>
                          <td>
                            <strong>{product.name}</strong>
                          </td>
                          <td>
                            <strong>{qty}</strong>
                          </td>
                          {canAdjustInventory && (
                            <td>
                              <div className="qtyControls">
                                <button
                                  type="button"
                                  onClick={() => handleAdjustStock(product.id, -1)}
                                >
                                  −1
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleAdjustStock(product.id, 10)}
                                >
                                  +10
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleAdjustStock(product.id, 50)}
                                >
                                  +50
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>}
          </div>
        )}

        {tab === "customers" && (
          <section className="customerDirectory">
            <div className="customerToolbar">
              <h2>{locale === "km" ? "អតិថិជន" : "Customers"} ({customers.length})</h2>
              <input type="search" className="customerSearch" value={customerSearch}
                onChange={e => setCustomerSearch(e.target.value)}
                placeholder={locale === "km" ? "ស្វែងរក…" : "Search customers…"}
                aria-label={locale === "km" ? "ស្វែងរកអតិថិជន" : "Search customers"}/>
              {canSell && <button type="button" className="primaryBtn customerAddBtn" onClick={() => setCustomerFormOpen(true)}>
                {locale === "km" ? "+ បន្ថែម" : "+ Add new"}</button>}
            </div>
            <div className="customerList">
              {customers.filter(c => `${c.name} ${c.phone ?? ""} ${c.email ?? ""}`.toLowerCase().includes(customerSearch.trim().toLowerCase())).map(customer =>
                <article className="customerListRow" key={customer.id}>
                  <span className="overviewReceiptIcon"><WorkspaceIcon name="profile" size={21}/></span>
                  <div><strong>{customer.name}</strong><small>{[customer.phone, customer.email].filter(Boolean).join(" · ") || "—"}</small></div>
                  <span className="customerPoints">{customer.loyalty_points ?? 0} pts</span>
                </article>)}
              {!customers.filter(c => `${c.name} ${c.phone ?? ""} ${c.email ?? ""}`.toLowerCase().includes(customerSearch.trim().toLowerCase())).length &&
                <p className="subtitle">{locale === "km" ? "មិនមានអតិថិជនទេ។" : "No customers found."}</p>}
            </div>
            {customerFormOpen && canSell && <div className="poBackdrop" onClick={() => setCustomerFormOpen(false)}>
              <form className="catalogDetail" role="dialog" aria-modal="true" aria-label="Add customer"
                onClick={e => e.stopPropagation()} onSubmit={handleCreateCustomer}
                onKeyDown={e => { if (e.key === "Escape") setCustomerFormOpen(false); }}>
                <div className="poEditorHeading"><h2>{locale === "km" ? "បន្ថែមអតិថិជន" : "Add customer"}</h2>
                  <button type="button" className="poClose" onClick={() => setCustomerFormOpen(false)}>×</button></div>
                <div className="fieldRow">
                  <label htmlFor="custName">{locale === "km" ? "ឈ្មោះ" : "Name"}</label>
                  <input
                    id="custName"
                    required
                    value={custName}
                    onChange={(event) => setCustName(event.target.value)}
                  />
                </div>
                <div className="fieldRow">
                  <label htmlFor="custPhone">{locale === "km" ? "ទូរស័ព្ទ" : "Phone"}</label>
                  <input
                    id="custPhone"
                    value={custPhone}
                    onChange={(event) => setCustPhone(event.target.value)}
                  />
                </div>
                <div className="fieldRow">
                  <label htmlFor="custEmail">Email</label>
                  <input
                    id="custEmail"
                    type="email"
                    value={custEmail}
                    onChange={(event) => setCustEmail(event.target.value)}
                  />
                </div>
                <button type="submit" className="primaryBtn" disabled={busy}>
                  {locale === "km" ? "រក្សាទុក" : "Save customer"}
                </button>
              </form>
            </div>}
          </section>
        )}

        {tab === "sales" && (
          <section className="customerDirectory">
            <div className="addonManagerHead">
              <h2>{locale === "km" ? "ការលក់ដែលបានបង់" : "Paid sales"} ({filteredReport.length})</h2>
              <button type="button" className="primaryBtn" disabled={reportLoading || !!reportError || !filteredReport.length} onClick={exportPaidSales}>
                <WorkspaceIcon name="receipt" size={18}/> {locale === "km" ? "ទាញយករបាយការណ៍ CSV" : "Export CSV"}
              </button>
            </div>
            <div className="reportFilters">
              <label className="fieldRow">{locale === "km" ? "ស្វែងរកវិក្កយបត្រ" : "Search receipt"}
                <input type="search" value={reportSearch} onChange={e => setReportSearch(e.target.value)} placeholder="Receipt number"/></label>
              <label className="fieldRow">{locale === "km" ? "រយៈពេល" : "Date range"}
                <select value={reportPeriod} onChange={e => setReportPeriod(e.target.value)}>
                  <option value="all">{locale === "km" ? "ទាំងអស់" : "All time"}</option>
                  <option value="today">{locale === "km" ? "ថ្ងៃនេះ" : "Today"}</option>
                  <option value="7days">{locale === "km" ? "៧ ថ្ងៃចុងក្រោយ" : "Last 7 days"}</option>
                  <option value="30days">{locale === "km" ? "៣០ ថ្ងៃចុងក្រោយ" : "Last 30 days"}</option>
                  <option value="custom">{locale === "km" ? "ជ្រើសរើសថ្ងៃ" : "Custom dates"}</option>
                </select></label>
              {reportPeriod === "custom" && <>
                <label className="fieldRow">{locale === "km" ? "ពីថ្ងៃ" : "From"}<input type="date" value={reportFrom}
                  max={reportTo || undefined} onChange={e => setReportFrom(e.target.value)}/></label>
                <label className="fieldRow">{locale === "km" ? "ដល់ថ្ងៃ" : "To"}<input type="date" value={reportTo}
                  min={reportFrom || undefined} onChange={e => setReportTo(e.target.value)}/></label>
              </>}
              <label className="fieldRow">{locale === "km" ? "វិធីបង់ប្រាក់" : "Payment method"}
                <select value={reportMethod} onChange={e => setReportMethod(e.target.value)}>
                  <option value="all">{locale === "km" ? "ទាំងអស់" : "All methods"}</option>
                  <option value="cash">Cash</option><option value="khqr">KHQR</option><option value="card">Card</option>
                  <option value="bank_transfer">Bank transfer</option><option value="store_credit">Store credit</option>
                </select></label>
              <button type="button" className="secondaryBtn" onClick={() => {
                setReportPeriod("all"); setReportFrom(""); setReportTo(""); setReportMethod("all"); setReportSearch("");
              }}>{locale === "km" ? "សម្អាតតម្រង" : "Clear filters"}</button>
            </div>
            {reportLoading && <p role="status">Loading sales…</p>}
            {reportError && <p role="alert">{reportError}</p>}
            {!reportLoading && !reportError && !filteredReport.length && <p className="subtitle">{locale === "km" ? "មិនមានការលក់ទេ។" : "No matching paid sales."}</p>}
            <div className="tableWrap">
              <table>
                <thead><tr>
                  <th>{locale === "km" ? "វិក្កយបត្រ" : "Receipt"}</th>
                  <th>{locale === "km" ? "កាលបរិច្ឆេទ" : "Date"}</th>
                  <th>{locale === "km" ? "ម៉ោង" : "Time"}</th>
                  <th>{locale === "km" ? "ស្ថានភាព" : "Status"}</th>
                  <th>{locale === "km" ? "សរុប" : "Total"}</th>
                  {canManageCatalog && <th>{locale === "km" ? "កែប្រែ" : "Action"}</th>}
                </tr></thead>
                <tbody>{filteredReport.map(sale => <tr key={sale.id}>
                  <td><strong>{sale.receipt_number}</strong></td>
                  <td>{new Date(sale.sold_at).toLocaleDateString(locale === "km" ? "km-KH" : "en-GB", { timeZone: reportTimezone })}</td>
                  <td>{new Date(sale.sold_at).toLocaleTimeString(locale === "km" ? "km-KH" : "en-US", { timeZone: reportTimezone, hour: "2-digit", minute: "2-digit" })}</td>
                  <td><span className="badge ok">{locale === "km" ? "បានបង់" : "Paid"}</span></td>
                  <td>{formatMoney(Number(sale.total_amount), sale.currency, locale)}</td>
                  {canManageCatalog && <td><button type="button" className="miniBtn" onClick={() => {
                    setEditingSale(sale); setSaleMethod(sale.sale_payments?.[0]?.method ?? "cash"); setSaleReason(""); setError("");
                  }}>{locale === "km" ? "កែវិក្កយបត្រ" : "Edit bill"}</button></td>}
                </tr>)}</tbody>
              </table>
            </div>
            {editingSale && canManageCatalog && <div className="poBackdrop" onClick={() => !busy && setEditingSale(null)}>
              <form className="catalogDetail" role="dialog" aria-modal="true" aria-label="Edit bill payment"
                onClick={e => e.stopPropagation()} onSubmit={handleEditSale}
                onKeyDown={e => { if (e.key === "Escape" && !busy) setEditingSale(null); }}>
                <div className="poEditorHeading"><h2>{locale === "km" ? "កែវិក្កយបត្រ" : "Edit bill"}</h2>
                  <button type="button" className="poClose" disabled={busy} onClick={() => setEditingSale(null)}>×</button></div>
                <strong>{editingSale.receipt_number}</strong>
                <p>{locale === "km" ? "កែវិធីបង់ប្រាក់" : "Change payment method"}</p>
                <label className="fieldRow">{locale === "km" ? "វិធីបង់ប្រាក់" : "Payment method"}
                  <select value={saleMethod} onChange={e => setSaleMethod(e.target.value)}>
                    <option value="cash">Cash</option><option value="khqr">KHQR</option><option value="card">Card</option>
                    <option value="bank_transfer">Bank transfer</option><option value="store_credit">Store credit</option>
                  </select>
                </label>
                <label className="fieldRow">{locale === "km" ? "មូលហេតុ" : "Reason for change"}
                  <input required value={saleReason} onChange={e => setSaleReason(e.target.value)}/>
                </label>
                <button className="primaryBtn" type="submit" disabled={busy || !saleReason.trim()}>
                  {locale === "km" ? "រក្សាទុក" : "Save changes"}</button>
              </form>
            </div>}
          </section>
        )}

        {tab === "settings" && (
          <SettingsHub
            locale={locale}
            isOwner={membership.role === "owner"}
            canManageCatalog={canManageCatalog}
            busy={busy}
            settingsRate={settingsRate}
            setSettingsRate={setSettingsRate}
            settingsTaxBps={settingsTaxBps}
            setSettingsTaxBps={setSettingsTaxBps}
            onSaveBusinessSettings={handleUpdateSettings}
            productCardTheme={productCardTheme}
            productThemeDraft={productThemeDraft}
            setProductThemeDraft={setProductThemeDraft}
            onSaveProductCardTheme={saveProductCardTheme}
            publicMenuCard={
              membership.role === "owner" && business?.slug ? (
                <PublicMenuSettingsCard
                  businessId={businessId}
                  slug={business.slug}
                  branches={branches}
                  branchId={activeBranchId}
                  onError={setError}
                  onNotice={setNotice}
                  onSaved={onBusinessUpdated}
                />
              ) : undefined
            }
            sellLayoutCard={
              membership.role === "owner" ? (
                <SellLayoutSettingsCard businessId={businessId} onNotice={setNotice} onError={setError} />
              ) : undefined
            }
            cashierThemeCard={
              membership.role === "owner" ? (
                <CashierThemeSettingsCard businessId={businessId} onError={setError} onNotice={setNotice} />
              ) : undefined
            }
            printerRoutingCard={
              membership.role === "owner" ? (
                <PrinterRoutingSettingsCard
                  businessId={businessId}
                  products={products}
                  onChanged={() => void loadAll(true)}
                  onError={setError}
                />
              ) : undefined
            }
            receiptPrintCard={
              membership.role === "owner" ? (
                <ReceiptPrintSettingsCard businessId={businessId} onNotice={setNotice} />
              ) : undefined
            }
            orderFlowCard={
              membership.role === "owner" ? (
                <OrderFlowSettingsCard businessId={businessId} locale={locale} onNotice={setNotice} onError={setError} />
              ) : undefined
            }
            telegramAlertCard={
              membership.role === "owner" ? (
                <TelegramAlertSettingsCard businessId={businessId} locale={locale} onError={setError} onNotice={setNotice} />
              ) : undefined
            }
            paymentTypesCard={
              canManageCatalog ? (
                <PaymentTypesSettingsCard businessId={businessId} onNotice={setNotice} onError={setError} />
              ) : undefined
            }
          />
        )}
      </section>
      <nav className="workspaceBottomNav" aria-label={locale === "km" ? "ម៉ឺនុយមេ" : "Main menu"}>
        {([
          { key: "overview", en: "Home", km: "ទំព័រដើម" },
          { key: "orders", en: "Orders", km: "ការបញ្ជាទិញ" },
          { key: "inventory", en: "Stock", km: "ស្តុក" },
          { key: "catalog", en: "Products", km: "ផលិតផល" },
          { key: "more", en: "More", km: "ច្រើនទៀត" },
        ] as const).map((item) => (
          <button type="button" key={item.key}
            aria-current={tab === item.key ? "page" : undefined}
            aria-expanded={item.key === "more" ? moreOpen : undefined}
            className={(item.key === "more" ? moreOpen : tab === item.key) ? "selected" : ""}
            onClick={() => {
              if (item.key === "more") { setMoreOpen(!moreOpen); return; }
              setMoreOpen(false); setTab(item.key); setError(""); setNotice("");
            }}>
            <WorkspaceIcon name={{ overview: "home", orders: "orders", inventory: "stock", catalog: "grid", more: "more" }[item.key] as "home" | "orders" | "stock" | "grid" | "more"} /><span>{item[locale]}</span>
          </button>
        ))}
      </nav>
      {moreOpen && <div className="workspaceMoreBackdrop" onClick={() => setMoreOpen(false)}>
        <section className="workspaceMoreSheet" aria-label={locale === "km" ? "ច្រើនទៀត" : "More"} onClick={(event) => event.stopPropagation()}>
          <div className="overviewPanelHead"><h2>{locale === "km" ? "ម៉ឺនុយ" : "More options"}</h2>
            <button type="button" onClick={() => setMoreOpen(false)} aria-label="Close">×</button></div>
          {NAV_ITEMS.filter((item) => !["overview", "orders", "inventory", "catalog"].includes(item.key)).map((item) => (
            <button type="button" key={item.key} onClick={() => {
              setTab(item.key); setMoreOpen(false); setError(""); setNotice("");
              }}>{item[locale]} <WorkspaceIcon name="right" size={17}/></button>
          ))}
            <Link href="/cashier">{locale === "km" ? "បើក Cashier POS" : "Open Cashier POS"} <WorkspaceIcon name="right" size={17}/></Link>
            <Link href="/foundation">{locale === "km" ? "ម៉ាស៊ីនគិតលេខ" : "Calculator"} <WorkspaceIcon name="right" size={17}/></Link>
          <button type="button" onClick={() => { setMoreOpen(false); onSignOut(); }}>{locale === "km" ? "ចាកចេញ" : "Sign out"}</button>
        </section>
      </div>}
    </div>
  );
}

