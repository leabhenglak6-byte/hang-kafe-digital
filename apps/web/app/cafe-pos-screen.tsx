"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  createIdempotencyKey,
  formatReceiptNumber,
  generateId,
  roundToStep,
} from "@pos/shared";
import { getSupabaseBrowserClient } from "../lib/supabase";
import type { DashIngredient, DashRecipe, DashStock } from "./inventory-dashboard";
import { WorkspaceIcon } from "./workspace-icon";
import { useCashierTheme } from "./cashier-theme";
import type { ProductCardTheme } from "./product-card-theme";
import { useProductCardTheme } from "./use-product-card-theme";
import { useSellLayout } from "./use-sell-layout";
import { CashierLanguageSwitch, cashierText } from "./cashier-language";
import type { Locale } from "@pos/shared";
import type { DiningTableRow } from "./table-management";
import { CashierTablePlan, type TableLayoutUpdate } from "./cashier-table-plan";
import {
  SIZE_CODES,
  SWEETNESS_LEVELS,
  type AddonRow,
  type SizeCode,
} from "./product-editor";

export interface PosCategory {
  id: string;
  name: string;
  name_km: string | null;
}

export interface PosProduct {
  id: string;
  category_id: string | null;
  name: string;
  name_km: string | null;
  sku: string | null;
  barcode: string | null;
  image_url?: string | null;
  currency: "USD" | "KHR";
  unit_amount: number;
  is_available: boolean;
  track_inventory: boolean;
}

export interface PosSizeRow {
  id: string;
  product_id: string;
  size_code: SizeCode;
  unit_amount: number;
  is_active: boolean;
}

export interface PosSizeRecipeRow {
  id: string;
  product_size_id: string;
  ingredient_id: string;
  quantity_required: number;
}

export type PaymentMethodCode = "cash" | "khqr" | "card" | "bank_transfer" | "store_credit";

interface PaymentTypeRow {
  id: string;
  code: PaymentMethodCode;
  label: string;
  is_enabled: boolean;
}

const DEFAULT_PAYMENT_TYPES: ReadonlyArray<{ code: PaymentMethodCode; label: string }> = [
  { code: "cash", label: "Cash" },
  { code: "khqr", label: "KHQR" },
  { code: "card", label: "Card" },
  { code: "bank_transfer", label: "Bank Transfer" },
  { code: "store_credit", label: "Store Credit" },
];

interface StaffPinRow {
  id: string;
  business_id: string;
  name: string;
  role: "owner" | "manager" | "cashier" | "barista";
  can_edit_bill?: boolean;
  is_active: boolean;
  locked_until: string | null;
}

interface ActiveStaff {
  id: string;
  name: string;
  role: string;
  can_edit_bill?: boolean;
}

interface PosCartItem {
  key: string;
  productId: string;
  name: string;
  nameKm: string | null;
  sizeCode: SizeCode | null;
  sweetness: number;
  milkName: string;
  addonNames: string[];
  unitRiel: number;
  quantity: number;
  note: string;
}

interface HeldOrderRow {
  id: string;
  label: string;
  staff_name: string | null;
  created_at: string;
  payload: {
    cart: PosCartItem[];
    serviceType: "stand" | "takeaway";
    standNumber: number | null;
    orderTable?: { id: string; name: string } | null;
    customerName: string;
    orderNote: string;
    area: "Indoor" | "Outdoor" | "Upstairs";
  };
}

export interface OrderCardRow {
  dining_table_id?: string | null;
  dining_table_name?: string | null;
  table_flow?: boolean;
  id: string;
  receipt_number: string;
  status: string;
  order_status: "waiting" | "preparing" | "ready" | "served";
  stand_number: number | null;
  service_type: "stand" | "takeaway";
  customer_name: string | null;
  area: string | null;
  notes: string | null;
  staff_name: string | null;
  total_amount: number;
  currency: "USD" | "KHR";
  sold_at: string;
  exchange_rate_khr_per_usd?: number;
  sale_payments?: Array<{ method: string; amount: number; currency: "USD" | "KHR" }>;
  items: Array<{
    product_name: string;
    quantity: number;
    unit_amount?: number;
    line_total_amount?: number;
    size_code: string | null;
    options_json: {
      sweetness?: number;
      milkName?: string;
      addonNames?: string[];
      note?: string;
    } | null;
  }>;
}

const AUTO_LOCK_MS = 5 * 60 * 1000; // 5 minutes
const AREAS = ["Indoor", "Outdoor", "Upstairs"] as const;

function categoryIcon(name: string): "coffee" | "tea" | "food" | "grid" {
  const value = name.toLowerCase();
  if (/coffee|espresso|latte|cappuccino|កាហ្វេ/.test(value)) return "coffee";
  if (/tea|matcha|juice|drink|តែ/.test(value)) return "tea";
  if (/food|cake|bread|snack|បង្អែម/.test(value)) return "food";
  return "grid";
}

function fmtKhr(amount: number): string {
  return `${Math.round(amount).toLocaleString("en-US")} ៛`;
}

function fmtUsd(khr: number, rate: number): string {
  const safeRate = rate > 0 ? rate : 4100;
  return `$${(khr / safeRate).toFixed(2)}`;
}

function formatWaitTime(soldAtIso: string, nowMs: number): { label: string; minutes: number } {
  const diffSec = Math.max(0, Math.floor((nowMs - Date.parse(soldAtIso)) / 1000));
  const minutes = Math.floor(diffSec / 60);
  const seconds = diffSec % 60;
  return {
    label: `${minutes}:${String(seconds).padStart(2, "0")}`,
    minutes,
  };
}

function formatPosError(err: unknown, fallback: string): string {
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

function getDeviceId(): string {
  if (typeof window === "undefined") return "web-ssr";
  const key = "hang-kafe-pos-device-id";
  const existing = window.localStorage.getItem(key);
  if (existing) return existing;
  const created = `web-${generateId().slice(0, 8)}`;
  window.localStorage.setItem(key, created);
  return created;
}

export function CafePosScreen({
  businessId,
  branchId,
  branchCode,
  branchName,
  userId,
  defaultExchangeRate,
  productCardTheme,
  isAdminAccount,
  categories,
  products,
  productSizes,
  productSizeRecipes,
  baseRecipes,
  ingredients,
  stockMap,
  addonRows,
  ingredientSchemaReady,
  onAfterSale,
  initialMode = "home",
  ordersOnly = false,
  headerIdentity,
  adminHref,
}: {
  businessId: string;
  branchId: string;
  branchCode: string;
  branchName: string;
  userId: string;
  defaultExchangeRate: number;
  productCardTheme?: ProductCardTheme;
  isAdminAccount: boolean;
  categories: PosCategory[];
  products: PosProduct[];
  productSizes: PosSizeRow[];
  productSizeRecipes: PosSizeRecipeRow[];
  baseRecipes: DashRecipe[];
  ingredients: DashIngredient[];
  stockMap: Map<string, DashStock>;
  addonRows: AddonRow[];
  ingredientSchemaReady: boolean;
  onAfterSale: () => Promise<void>;
  initialMode?: "home" | "sell" | "orders";
  ordersOnly?: boolean;
  headerIdentity?: ReactNode;
  adminHref?: string;
}) {
  const [savedCardTheme] = useProductCardTheme(businessId, !productCardTheme);
  const sellLayout = useSellLayout(businessId);
  // Schema / POS backend state
  const [posSchemaReady, setPosSchemaReady] = useState(true);
  const [staffList, setStaffList] = useState<StaffPinRow[]>([]);
  const [heldOrders, setHeldOrders] = useState<HeldOrderRow[]>([]);
  const [orders, setOrders] = useState<OrderCardRow[]>([]);

  // Active locked / unlocked staff
  const [activeStaff, setActiveStaff] = useState<ActiveStaff | null>(null);
  const [selectedStaffForPin, setSelectedStaffForPin] = useState<StaffPinRow | null>(null);
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState("");
  const [pinBusy, setPinBusy] = useState(false);

  // Manage Staff & PINs (owner)
  const [showStaffAdmin, setShowStaffAdmin] = useState(false);
  const [newStaffName, setNewStaffName] = useState("");
  const [newStaffRole, setNewStaffRole] = useState<"owner" | "manager" | "cashier" | "barista">("cashier");
  const [newStaffPin, setNewStaffPin] = useState("");

  // Screen & layout state
  const [mode, setMode] = useState<"home" | "sell" | "orders" | "tables">(initialMode);
  const [profileOpen, setProfileOpen] = useState(false);
  const [locale, setLocale] = useState<Locale>("en");
  const t = (text: string) => cashierText(text, locale);
  useEffect(() => {
    const saved = window.localStorage.getItem("hang-kafe-cashier-language");
    if (saved === "en" || saved === "km") setLocale(saved);
  }, []);
  const changeLocale = (next: Locale) => {
    setLocale(next);
    window.localStorage.setItem("hang-kafe-cashier-language", next);
  };
  const [diningTables, setDiningTables] = useState<DiningTableRow[] | null>(null);
  const [tableError, setTableError] = useState("");
  const [orderFilter, setOrderFilter] = useState<"all" | "waiting" | "preparing" | "ready" | "served">("all");
  const [orderView, setOrderView] = useState<"list" | "cards">("list");
  const [expandedOrder, setExpandedOrder] = useState<string | null>(null);
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(`pos-order-view-${businessId}`);
      setOrderView(saved === "cards" ? "cards" : "list");
    } catch { setOrderView("list"); }
  }, [businessId]);
  const changeOrderView = (view: "list" | "cards") => {
    setOrderView(view); setExpandedOrder(null);
    try { window.localStorage.setItem(`pos-order-view-${businessId}`, view); } catch { /* View still works without storage. */ }
  };
  const [search, setSearch] = useState("");
  const [catId, setCatId] = useState<string>("all");
  const catalogTop = useRef<HTMLDivElement>(null);
  const catalogSections = useRef(new Map<string, HTMLElement>());
  useEffect(() => { setCatId("all"); }, [sellLayout.categoryMode]);
  const selectCategory = (id: string) => {
    setCatId(id);
    if (sellLayout.categoryMode !== "sections") return;
    setSearch("");
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      const target = id === "all" ? catalogTop.current : catalogSections.current.get(id);
      target?.scrollIntoView({ behavior: "smooth", block: "start" });
    }));
  };
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [bannerError, setBannerError] = useState("");
  const [bannerOk, setBannerOk] = useState("");

  // Order state (preserved across 5-min auto-lock!)
  const [cart, setCart] = useState<PosCartItem[]>([]);
  const [serviceType, setServiceType] = useState<"stand" | "takeaway">("stand");
  const [standNumber, setStandNumber] = useState<number | null>(null);
  const [orderTable, setOrderTable] = useState<{ id: string; name: string } | null>(null);
  const [customerName, setCustomerName] = useState("");
  const [orderNote, setOrderNote] = useState("");
  const [area, setArea] = useState<"Indoor" | "Outdoor" | "Upstairs">("Indoor");
  const draftKey = `hang-kafe-cashier-draft-${businessId}-${branchId}`;
  const pendingKey = `hang-kafe-cashier-pending-${businessId}-${branchId}`;
  const [draftReady, setDraftReady] = useState(false);
  const [pendingTx, setPendingTx] = useState<string | null>(null);
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(draftKey);
      if (saved) {
        const draft = JSON.parse(saved);
        if (Array.isArray(draft.cart)) setCart(draft.cart);
        if (draft.serviceType === "stand" || draft.serviceType === "takeaway") setServiceType(draft.serviceType);
        setStandNumber(draft.standNumber ?? null);
        setOrderTable(draft.orderTable ?? null);
        setCustomerName(draft.customerName ?? "");
        setOrderNote(draft.orderNote ?? "");
        if (["Indoor", "Outdoor", "Upstairs"].includes(draft.area)) setArea(draft.area);
      }
      setPendingTx(window.localStorage.getItem(pendingKey));
    } catch { setBannerError("Saved order could not be restored. Please review the device before taking payment."); }
    setDraftReady(true);
  }, [draftKey, pendingKey]);
  useEffect(() => {
    if (!draftReady) return;
    try {
      if (cart.length) window.localStorage.setItem(draftKey, JSON.stringify({ cart, serviceType, standNumber, orderTable, customerName, orderNote, area }));
      else window.localStorage.removeItem(draftKey);
    } catch { setBannerError("This device cannot save the order locally."); }
  }, [draftReady, draftKey, cart, serviceType, standNumber, orderTable, customerName, orderNote, area]);

  // Product options popup
  const [choosingProduct, setChoosingProduct] = useState<PosProduct | null>(null);
  const [optSize, setOptSize] = useState<SizeCode | null>(null);
  const [optSweet, setOptSweet] = useState<number>(50);
  const [optMilk, setOptMilk] = useState<string>("Regular");
  const [optAddons, setOptAddons] = useState<string[]>([]);
  const [optQty, setOptQty] = useState<number>(1);
  const [optNote, setOptNote] = useState("");

  // Hold / resume popup
  const [showHeldList, setShowHeldList] = useState(false);

  // Payment modal
  const [paymentTypes, setPaymentTypes] = useState<PaymentTypeRow[]>([]);
  const [showPayModal, setShowPayModal] = useState(false);
  const [stockWarnings, setStockWarnings] = useState<string[]>([]);
  const [payMethod, setPayMethod] = useState<PaymentMethodCode>("cash");

  // Change payment type on closed bill modal
  const [editingBillOrder, setEditingBillOrder] = useState<OrderCardRow | null>(null);
  const [editBillMethod, setEditBillMethod] = useState<PaymentMethodCode>("khqr");
  const [editBillReason, setEditBillReason] = useState("");
  const [editBillPin, setEditBillPin] = useState("");
  const [exchangeRate, setExchangeRate] = useState(defaultExchangeRate || 4100);
  const [cashTenderedKhr, setCashTenderedKhr] = useState("");
  const [discountKhr, setDiscountKhr] = useState("0");
  const [discountPin, setDiscountPin] = useState("");
  const [discountVerified, setDiscountVerified] = useState(false);
  const [khqrUrl, setKhqrUrl] = useState(() =>
    typeof window !== "undefined"
      ? window.localStorage.getItem(`hang-kafe-khqr-${businessId}`) ?? ""
      : "",
  );
  const [payBusy, setPayBusy] = useState(false);
  const payLockRef = useRef(false); // prevents double-payment on double tap

  // Receipt modal
  const [receipt, setReceipt] = useState<{
    orderNumber: string;
    standLabel: string;
    customerName: string;
    area: string;
    staffName: string;
    method: string;
    totalKhr: number;
    paidKhr: number;
    changeKhr: number;
    discountKhr: number;
    soldAt: string;
    items: PosCartItem[];
  } | null>(null);

  // Cancel paid sale modal (Owner PIN required)
  const [cancellingOrder, setCancellingOrder] = useState<OrderCardRow | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelPin, setCancelPin] = useState("");
  const [cancelDrinkMade, setCancelDrinkMade] = useState(false);

  // End of shift & payment type breakdown
  const [showShiftModal, setShowShiftModal] = useState(false);
  const [openingCash, setOpeningCash] = useState(() => typeof window !== "undefined"
    ? window.localStorage.getItem(`hang-kafe-shift-cash-${branchId}`) ?? "0" : "0");
  const [shiftStartedAt, setShiftStartedAt] = useState<string | null>(() =>
    typeof window !== "undefined"
      ? window.localStorage.getItem(`hang-kafe-shift-start-${branchId}`)
      : null,
  );
  const [countedCash, setCountedCash] = useState("");
  const [shiftNotes, setShiftNotes] = useState("");
  const [shiftExpectedCash, setShiftExpectedCash] = useState(0);
  const [shiftSalesCount, setShiftSalesCount] = useState(0);
  const [shiftRevenue, setShiftRevenue] = useState(0);
  const [shiftCashRefunds, setShiftCashRefunds] = useState(0);
  const [paymentStats, setPaymentStats] = useState<{
    cash: { count: number; total: number };
    khqr: { count: number; total: number };
    card: { count: number; total: number };
  }>({
    cash: { count: 0, total: 0 },
    khqr: { count: 0, total: 0 },
    card: { count: 0, total: 0 },
  });

  const accentColor = useCashierTheme();

  // Timer tick for waiting times & auto-lock
  const [nowMs, setNowMs] = useState(() => Date.now());
  const lastActivityRef = useRef<number>(Date.now());

  const bumpActivity = useCallback(() => {
    lastActivityRef.current = Date.now();
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (activeStaff && current - lastActivityRef.current >= AUTO_LOCK_MS) {
        setActiveStaff(null);
        setSelectedStaffForPin(null);
        setPinInput("");
        setPinError("Auto-locked after 5 minutes. Your current order is kept.");
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeStaff]);

  // Helper lookups
  const ingredientById = useMemo(() => {
    const map = new Map<string, DashIngredient>();
    for (const ing of ingredients) map.set(ing.id, ing);
    return map;
  }, [ingredients]);

  const toRiel = useCallback(
    (amount: number, currency: "USD" | "KHR") => {
      if (currency === "KHR") return Math.round(amount);
      return roundToStep(Math.round((amount * exchangeRate) / 100), 100);
    },
    [exchangeRate],
  );

  const loadPosData = useCallback(async () => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;

    const saleSelect = "id, receipt_number, status, order_status, stand_number, service_type, dining_table_id, table_flow, dining_table: dining_tables!sales_dining_table_id_fkey(name), customer_name, area, notes, staff_name, total_amount, currency, exchange_rate_khr_per_usd, sold_at, sale_items (product_name, quantity, unit_amount, line_total_amount, size_code, options_json), sale_payments (method, amount, currency)";
    const [staffRes, heldRes, salesRes, servedRes, ptRes] = await Promise.all([
      supabase
        .from("staff_pins")
        .select("id, business_id, name, role, is_active, locked_until")
        .eq("business_id", businessId)
        .eq("is_active", true)
        .order("name"),
      supabase
        .from("held_orders")
        .select("id, label, staff_name, created_at, payload")
        .eq("branch_id", branchId)
        .order("created_at", { ascending: false }),
      supabase
        .from("sales")
        .select(
          "id, receipt_number, status, order_status, stand_number, service_type, dining_table_id, table_flow, dining_table: dining_tables!sales_dining_table_id_fkey(name), customer_name, area, notes, staff_name, total_amount, currency, exchange_rate_khr_per_usd, sold_at, sale_items (product_name, quantity, unit_amount, line_total_amount, size_code, options_json), sale_payments (method, amount, currency)",
        )
        .eq("branch_id", branchId)
        .neq("status", "voided")
        .neq("order_status", "served")
        .order("sold_at", { ascending: true })
        .limit(1000),
      supabase.from("sales")
        .select("id, receipt_number, status, order_status, stand_number, service_type, dining_table_id, table_flow, dining_table: dining_tables!sales_dining_table_id_fkey(name), customer_name, area, notes, staff_name, total_amount, currency, exchange_rate_khr_per_usd, sold_at, sale_items (product_name, quantity, unit_amount, line_total_amount, size_code, options_json), sale_payments (method, amount, currency)")
        .eq("branch_id", branchId).neq("status", "voided").eq("order_status", "served")
        .order("sold_at", { ascending: false }).limit(80),
      supabase
        .from("payment_types")
        .select("id, code, label, is_enabled")
        .eq("business_id", businessId)
        .order("sort_order"),
    ]);

    if (!ptRes.error && ptRes.data) {
      setPaymentTypes(ptRes.data as PaymentTypeRow[]);
    }

    if (staffRes.error || heldRes.error || salesRes.error || servedRes.error) {
      setPosSchemaReady(false);
      return;
    }

    setPosSchemaReady(true);
    setStaffList((staffRes.data ?? []) as StaffPinRow[]);
    setHeldOrders((heldRes.data ?? []) as HeldOrderRow[]);

    // A served bill can remain on a table longer than the recent-orders window.
    const { data: occupiedTables } = await supabase.from("dining_tables")
      .select("current_sale_id").eq("branch_id", branchId).not("current_sale_id", "is", null);
    const loadedIds = new Set([...(salesRes.data ?? []), ...(servedRes.data ?? [])].map(row => String(row.id)));
    const missingIds = (occupiedTables ?? []).map(row => String(row.current_sale_id)).filter(id => !loadedIds.has(id));
    const extra = missingIds.length ? await supabase.from("sales").select(saleSelect)
      .eq("branch_id", branchId).in("id", missingIds) : { data: [] };

    const mappedOrders: OrderCardRow[] = ([...(salesRes.data ?? []), ...(servedRes.data ?? []), ...(extra.data ?? [])] as Array<Record<string, unknown>>).map(
      (row) => ({
        id: String(row.id),
        receipt_number: String(row.receipt_number),
        status: String(row.status),
        order_status: (row.order_status as OrderCardRow["order_status"]) ?? "waiting",
        stand_number: row.stand_number === null ? null : Number(row.stand_number),
        dining_table_id: (row.dining_table_id as string | null) ?? null,
        dining_table_name: (row.dining_table as { name: string } | null)?.name ?? null,
        table_flow: Boolean(row.table_flow),
        service_type: (row.service_type as "stand" | "takeaway") ?? "takeaway",
        customer_name: (row.customer_name as string | null) ?? null,
        area: (row.area as string | null) ?? null,
        notes: (row.notes as string | null) ?? null,
        staff_name: (row.staff_name as string | null) ?? null,
        total_amount: Number(row.total_amount ?? 0),
        currency: (row.currency as "USD" | "KHR") ?? "KHR",
        exchange_rate_khr_per_usd: Number(row.exchange_rate_khr_per_usd ?? defaultExchangeRate),
        sale_payments: (row.sale_payments as OrderCardRow["sale_payments"]) ?? [],
        sold_at: String(row.sold_at),
        items: ((row.sale_items as OrderCardRow["items"]) ?? []),
      }),
    ).sort((a, b) => a.sold_at.localeCompare(b.sold_at));
    setOrders(mappedOrders);
  }, [businessId, branchId, defaultExchangeRate]);

  useEffect(() => {
    void loadPosData();
  }, [loadPosData]);

  useEffect(() => {
    if (!activeStaff) return;
    const timer = window.setInterval(() => void loadPosData(), 30000);
    return () => window.clearInterval(timer);
  }, [activeStaff, loadPosData]);

  useEffect(() => {
    if (mode !== "tables") return;
    let current = true;
    const load = async () => {
      const client = getSupabaseBrowserClient();
      if (!client) return;
      const { data, error } = await client.from("dining_tables")
        .select("*")
        .eq("branch_id", branchId).eq("is_active", true).order("group_name").order("name");
      if (!current) return;
      setTableError(error?.message ?? "");
      if (!error) setDiningTables((data ?? []) as DiningTableRow[]);
    };
    void load();
    const timer = window.setInterval(() => void load(), 15000);
    return () => { current = false; window.clearInterval(timer); };
  }, [mode, branchId]);

  // Occupied stand numbers (from orders not yet served)
  const busyStands = useMemo(() => {
    const set = new Set<number>();
    for (const o of orders) {
      if (o.order_status !== "served" && o.stand_number !== null) {
        set.add(o.stand_number);
      }
    }
    return set;
  }, [orders]);

  // Check ingredient stock shortage for a product/size
  const getRecipeShortages = useCallback(
    (productId: string, sizeCode: SizeCode | null, qty: number): string[] => {
      const sizeObj = sizeCode
        ? productSizes.find((ps) => ps.product_id === productId && ps.size_code === sizeCode)
        : undefined;
      const sizeRecs = sizeObj
        ? productSizeRecipes.filter((sr) => sr.product_size_id === sizeObj.id)
        : [];
      const lines =
        sizeRecs.length > 0
          ? sizeRecs.map((sr) => ({
              ingredient_id: sr.ingredient_id,
              qtyNeeded: Number(sr.quantity_required) * qty,
            }))
          : baseRecipes
              .filter((r) => r.product_id === productId)
              .map((r) => ({
                ingredient_id: r.ingredient_id,
                qtyNeeded: Number(r.quantity_required) * qty,
              }));

      const missing: string[] = [];
      for (const line of lines) {
        const onHand = Number(stockMap.get(line.ingredient_id)?.quantity_on_hand ?? 0);
        if (onHand < line.qtyNeeded) {
          const ing = ingredientById.get(line.ingredient_id);
          missing.push(`${ing?.name ?? "Item"} (${onHand}/${line.qtyNeeded} ${ing?.unit ?? ""})`);
        }
      }
      return missing;
    },
    [productSizes, productSizeRecipes, baseRecipes, stockMap, ingredientById],
  );

  const milkAddons = useMemo(
    () => addonRows.filter((a) => a.group_type === "milk" && a.is_enabled),
    [addonRows],
  );
  const extraAddons = useMemo(
    () =>
      addonRows.filter(
        (a) => (a.group_type === "topping" || a.group_type === "extra_shot") && a.is_enabled,
      ),
    [addonRows],
  );

  // Filtered products
  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (sellLayout.categoryMode === "filter" && catId !== "all" && p.category_id !== catId) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.name_km ?? "").toLowerCase().includes(q) ||
        (p.sku ?? "").toLowerCase().includes(q) ||
        (p.barcode ?? "").toLowerCase().includes(q)
      );
    });
  }, [products, catId, search, sellLayout.categoryMode]);

  // Order totals
  const subtotalKhr = useMemo(
    () => cart.reduce((sum, item) => sum + item.unitRiel * item.quantity, 0),
    [cart],
  );
  const effectiveDiscountKhr = discountVerified
    ? Math.min(subtotalKhr, Math.max(0, Number.parseInt(discountKhr, 10) || 0))
    : 0;
  const totalKhr = Math.max(0, subtotalKhr - effectiveDiscountKhr);
  const cashPaidNum = Math.max(0, Number.parseInt(cashTenderedKhr, 10) || 0);
  const changeKhr = Math.max(0, cashPaidNum - totalKhr);

  // -------------------------------------------------------------------------
  // PIN Actions
  // -------------------------------------------------------------------------
  const handleVerifyPin = async (pinToCheck: string) => {
    if (!selectedStaffForPin) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setPinBusy(true);
    setPinError("");
    try {
      const { data, error } = await supabase.rpc("verify_staff_pin", {
        p_staff_id: selectedStaffForPin.id,
        p_pin: pinToCheck,
      });
      if (error) throw error;
      const res = data as { ok: boolean; error?: string; staff?: ActiveStaff };
      if (res.ok && res.staff) {
        setActiveStaff(res.staff);
        setSelectedStaffForPin(null);
        setPinInput("");
        bumpActivity();
      } else {
        setPinError(res.error ?? "Wrong PIN");
        setPinInput("");
      }
      await loadPosData();
    } catch (err) {
      setPinError(formatPosError(err, "Could not verify PIN."));
    } finally {
      setPinBusy(false);
    }
  };

  const handleDigitPress = (digit: string) => {
    if (pinBusy || pinInput.length >= 4) return;
    const next = pinInput + digit;
    setPinInput(next);
    if (next.length === 4) {
      void handleVerifyPin(next);
    }
  };

  const handleToggleStaffEditBill = async (staffId: string, nextValue: boolean) => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    const { error } = await supabase.rpc("set_staff_edit_bill_permission", {
      p_staff_id: staffId,
      p_can_edit_bill: nextValue,
    });
    if (error) {
      setPinError(formatPosError(error, "Run 0007_payment_types_and_bill_edit.sql first."));
      return;
    }
    setStaffList((prev) =>
      prev.map((s) => (s.id === staffId ? { ...s, can_edit_bill: nextValue } : s)),
    );
  };

  const handleConfirmChangePayment = async () => {
    if (!editingBillOrder) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setPayBusy(true);
    setBannerError("");
    try {
      const { data, error } = await supabase.rpc("change_sale_payment_method", {
        p_sale_id: editingBillOrder.id,
        p_new_method: editBillMethod,
        p_reason: editBillReason.trim(),
        p_owner_pin: editBillPin.trim(),
        p_staff_id: activeStaff?.id ?? null,
      });
      if (error) throw error;
      const res = data as { ok: boolean; error?: string; old_method?: string; new_method?: string };
      if (!res.ok) {
        setBannerError(res.error ?? "Permission denied.");
        return;
      }
      setBannerOk(
        `Bill ${editingBillOrder.receipt_number} payment changed to ${editBillMethod.toUpperCase()}.`,
      );
      setEditingBillOrder(null);
      setEditBillReason("");
      setEditBillPin("");
      await Promise.all([loadPosData(), onAfterSale()]);
    } catch (err) {
      setBannerError(formatPosError(err, "Could not change payment type."));
    } finally {
      setPayBusy(false);
    }
  };

  const enabledPayOptions = useMemo(() => {
    const enabled = paymentTypes.filter((p) => p.is_enabled);
    if (enabled.length > 0) return enabled.map((p) => ({ code: p.code, label: p.label }));
    return DEFAULT_PAYMENT_TYPES.slice(0, 3);
  }, [paymentTypes]);

  const handleSaveStaffPin = async () => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !newStaffName.trim() || !/^\d{4}$/.test(newStaffPin)) {
      setPinError("Enter a name and a 4-digit PIN (e.g. 1234).");
      return;
    }
    setPinBusy(true);
    setPinError("");
    try {
      const { error } = await supabase.rpc("upsert_staff_pin", {
        p_business_id: businessId,
        p_name: newStaffName.trim(),
        p_role: newStaffRole,
        p_pin: newStaffPin,
        p_staff_id: null,
      });
      if (error) throw error;
      setNewStaffName("");
      setNewStaffPin("");
      setShowStaffAdmin(false);
      await loadPosData();
    } catch (err) {
      setPinError(formatPosError(err, "Could not save staff PIN."));
    } finally {
      setPinBusy(false);
    }
  };

  // -------------------------------------------------------------------------
  // Product Options Modal Actions
  // -------------------------------------------------------------------------
  const openProductPopup = (product: PosProduct) => {
    bumpActivity();
    const pSizes = productSizes
      .filter((ps) => ps.product_id === product.id && ps.is_active)
      .sort((a, b) => SIZE_CODES.indexOf(a.size_code) - SIZE_CODES.indexOf(b.size_code));
    setChoosingProduct(product);
    setOptSize(pSizes[0]?.size_code ?? null);
    setOptSweet(50);
    setOptMilk(milkAddons[0]?.name ?? "Regular");
    setOptAddons([]);
    setOptQty(1);
    setOptNote("");
  };

  const choosingProductSizes = useMemo(() => {
    if (!choosingProduct) return [];
    return productSizes
      .filter((ps) => ps.product_id === choosingProduct.id && ps.is_active)
      .sort((a, b) => SIZE_CODES.indexOf(a.size_code) - SIZE_CODES.indexOf(b.size_code));
  }, [choosingProduct, productSizes]);

  const choosingUnitRiel = useMemo(() => {
    if (!choosingProduct) return 0;
    const sizeObj = choosingProductSizes.find((s) => s.size_code === optSize);
    const base = toRiel(
      sizeObj?.unit_amount ?? choosingProduct.unit_amount,
      choosingProduct.currency,
    );
    const milkExtra =
      milkAddons.find((m) => m.name === optMilk)?.extra_amount ?? 0;
    const extrasSum = optAddons.reduce((sum, name) => {
      const a = extraAddons.find((x) => x.name === name);
      return sum + Number(a?.extra_amount ?? 0);
    }, 0);
    return base + Number(milkExtra) + extrasSum;
  }, [choosingProduct, choosingProductSizes, optSize, optMilk, optAddons, milkAddons, extraAddons, toRiel]);

  const handleAddConfiguredToCart = () => {
    if (!choosingProduct) return;
    bumpActivity();
    const key = [
      choosingProduct.id,
      optSize ?? "base",
      optSweet,
      optMilk,
      [...optAddons].sort().join(","),
      optNote.trim(),
    ].join("|");

    setCart((prev) => {
      const idx = prev.findIndex((item) => item.key === key);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + optQty };
        return next;
      }
      return [
        ...prev,
        {
          key,
          productId: choosingProduct.id,
          name: choosingProduct.name,
          nameKm: choosingProduct.name_km,
          sizeCode: optSize,
          sweetness: optSweet,
          milkName: optMilk,
          addonNames: [...optAddons],
          unitRiel: choosingUnitRiel,
          quantity: optQty,
          note: optNote.trim(),
        },
      ];
    });
    setChoosingProduct(null);
  };

  // -------------------------------------------------------------------------
  // Hold / Resume Orders
  // -------------------------------------------------------------------------
  const handleHoldOrder = async () => {
    if (cart.length === 0) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    bumpActivity();
    const label =
      serviceType === "stand" && standNumber
        ? `Stand #${standNumber}`
        : customerName.trim() || "Takeaway";
    const { error } = await supabase.from("held_orders").insert({
      business_id: businessId,
      branch_id: branchId,
      label,
      staff_name: activeStaff?.name ?? null,
      payload: { cart, serviceType, standNumber, orderTable, customerName, orderNote, area },
    });
    if (error) {
      setBannerError(error.message);
      return;
    }
    setCart([]);
    setStandNumber(null);
    setOrderTable(null);
    setCustomerName("");
    setOrderNote("");
    setBannerOk(`Order held (${label}).`);
    await loadPosData();
  };

  const handleResumeHeldOrder = async (row: HeldOrderRow) => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    bumpActivity();
    setCart(row.payload.cart ?? []);
    setServiceType(row.payload.serviceType ?? "stand");
    setStandNumber(row.payload.standNumber ?? null);
    setOrderTable(row.payload.orderTable ?? null);
    setCustomerName(row.payload.customerName ?? "");
    setOrderNote(row.payload.orderNote ?? "");
    setArea(row.payload.area ?? "Indoor");
    await supabase.from("held_orders").delete().eq("id", row.id);
    setShowHeldList(false);
    await loadPosData();
  };

  // -------------------------------------------------------------------------
  // Discount Owner PIN check
  // -------------------------------------------------------------------------
  const handleVerifyDiscountPin = async () => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    const { data, error } = await supabase.rpc("verify_owner_pin", {
      p_business_id: businessId,
      p_pin: discountPin,
    });
    if (error || !(data as { ok: boolean })?.ok) {
      setBannerError("Invalid Owner PIN for discount.");
      setDiscountVerified(false);
      return;
    }
    setDiscountVerified(true);
    setBannerOk("Discount approved by Owner.");
  };

  // -------------------------------------------------------------------------
  // Complete Payment (double-tap protected!)
  // -------------------------------------------------------------------------
  const checkCartStock = async () => {
    const client = getSupabaseBrowserClient();
    if (!client) throw new Error("Connection unavailable. Your order is still open.");
    if (!ingredientSchemaReady) throw new Error("Ingredient stock is unavailable. Check stock before payment.");
    const needed = new Map<string, number>();
    for (const item of cart) {
      const size = productSizes.find((row) => row.product_id === item.productId && row.size_code === item.sizeCode);
      const sizeLines = size ? productSizeRecipes.filter((row) => row.product_size_id === size.id) : [];
      const lines = sizeLines.length ? sizeLines : baseRecipes.filter((row) => row.product_id === item.productId);
      for (const line of lines) needed.set(line.ingredient_id, (needed.get(line.ingredient_id) ?? 0) + Number(line.quantity_required) * item.quantity);
    }
    if (!needed.size) return [];
    const { data, error } = await client.from("ingredient_stock").select("ingredient_id,quantity_on_hand")
      .eq("branch_id", branchId).in("ingredient_id", [...needed.keys()]);
    if (error) throw error;
    const available = new Map((data ?? []).map((row) => [String(row.ingredient_id), Number(row.quantity_on_hand)]));
    const short = [...needed].filter(([id, qty]) => (available.get(id) ?? 0) < qty);
    return short.map(([id]) => ingredientById.get(id)?.name ?? "Ingredient");
  };

  const preparePayment = async () => {
    setBannerError("");
    try {
      setStockWarnings(await checkCartStock());
      if (serviceType === "stand" && !orderTable && (!standNumber || busyStands.has(standNumber))) {
        setStandNumber(Array.from({ length: 30 }, (_, i) => i + 1).find(n => !busyStands.has(n)) ?? null);
      }
      setCashTenderedKhr(String(totalKhr));
      setShowPayModal(true);
    } catch (error) {
      setBannerError(formatPosError(error, "Could not check stock."));
    }
  };

  const reviewPendingCheckout = async () => {
    const client = getSupabaseBrowserClient();
    if (!client || !pendingTx) return;
    const { data, error } = await client.from("sales").select("receipt_number")
      .eq("business_id", businessId).eq("client_tx_id", pendingTx).maybeSingle();
    if (error) { setBannerError(error.message); return; }
    if (!data) { setBannerOk("No sale found yet. You can retry the same checkout when connected."); return; }
    if (window.confirm(`Order ${data.receipt_number} exists. Check its items, payment and stock in your records before clearing this local checkout. Have you completed that review?`)) {
      window.localStorage.removeItem(draftKey);
      window.localStorage.removeItem(pendingKey);
      setPendingTx(null);
      setCart([]);
      setShowPayModal(false);
      setMobileCartOpen(false);
      setBannerOk(`Local checkout for ${data.receipt_number} cleared after review.`);
    }
  };

  const handleCompletePayment = async () => {
    if (payLockRef.current || payBusy || cart.length === 0) return;
    if (serviceType === "stand" && !orderTable && (!standNumber || busyStands.has(standNumber))) {
      setBannerError("Choose an available stand number.");
      return;
    }
    if (payMethod === "cash" && cashPaidNum < totalKhr) {
      setBannerError("Cash received is less than total.");
      return;
    }
    payLockRef.current = true;
    setPayBusy(true);
    setBannerError("");
    setBannerOk("");
    bumpActivity();

    try {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) return;

      let clientTxId = window.localStorage.getItem(pendingKey);
      if (clientTxId) {
        const { data, error } = await supabase.from("sales").select("id,receipt_number")
          .eq("business_id", businessId).eq("client_tx_id", clientTxId).maybeSingle();
        if (error) throw error;
        if (data) throw new Error(`Order ${data.receipt_number} already exists. Review the pending checkout before taking payment again.`);
      }
      await checkCartStock();
      clientTxId ??= generateId();
      window.localStorage.setItem(draftKey, JSON.stringify({ cart, serviceType, standNumber, orderTable, customerName, orderNote, area }));
      window.localStorage.setItem(pendingKey, clientTxId);
      setPendingTx(clientTxId);

      const deviceId = getDeviceId();
      const idempotencyKey = createIdempotencyKey(deviceId, clientTxId);
      const orderNumber = formatReceiptNumber(branchCode, orders.length + 1);
      const paidKhr = payMethod === "cash" ? cashPaidNum : totalKhr;
      const change = Math.max(0, paidKhr - totalKhr);

      const { data: sale, error: saleErr } = await supabase
        .from("sales")
        .insert({
          client_tx_id: clientTxId,
          idempotency_key: idempotencyKey,
          business_id: businessId,
          branch_id: branchId,
          device_id: deviceId,
          cashier_user_id: userId,
          receipt_number: orderNumber,
          status: "completed",
          order_status: "waiting",
          stand_number: serviceType === "stand" && !orderTable ? standNumber : null,
          dining_table_id: serviceType === "stand" ? orderTable?.id ?? null : null,
          table_flow: true,
          service_type: serviceType,
          customer_name: customerName.trim() || null,
          area: serviceType === "stand" ? area : null,
          staff_id: activeStaff?.id ?? null,
          staff_name: activeStaff?.name ?? null,
          currency: "KHR",
          exchange_rate_khr_per_usd: exchangeRate,
          subtotal_amount: subtotalKhr,
          discount_amount: effectiveDiscountKhr,
          tax_rate_bps: 0,
          tax_amount: 0,
          total_amount: totalKhr,
          paid_amount: paidKhr,
          change_amount: change,
          notes: orderNote.trim() || null,
        })
        .select("id, sold_at")
        .single();
      if (saleErr) throw saleErr;

      const { error: itemsError } = await supabase.from("sale_items").insert(
        cart.map((item) => ({
          sale_id: sale.id,
          business_id: businessId,
          product_id: item.productId,
          product_name: item.sizeCode ? `${item.name} (${item.sizeCode})` : item.name,
          quantity: item.quantity,
          unit_amount: item.unitRiel,
          discount_amount: 0,
          line_total_amount: item.unitRiel * item.quantity,
          size_code: item.sizeCode,
          options_json: {
            sweetness: item.sweetness,
            milkName: item.milkName,
            addonNames: item.addonNames,
            note: item.note,
          },
        })),
      );
      if (itemsError) throw itemsError;

      const { error: paymentError } = await supabase.from("sale_payments").insert({
        sale_id: sale.id,
        business_id: businessId,
        method: payMethod,
        currency: "KHR",
        amount: totalKhr,
        exchange_rate_khr_per_usd: exchangeRate,
      });
      if (paymentError) throw paymentError;

      if (ingredientSchemaReady) {
        const { error: stockError } = await supabase.rpc("deduct_ingredients_for_sale", { p_sale_id: sale.id });
        if (stockError) throw stockError;
      }

      window.localStorage.removeItem(draftKey);
      window.localStorage.removeItem(pendingKey);
      setPendingTx(null);

      const standLabel =
        orderTable ? `Table ${orderTable.name}` : serviceType === "stand" && standNumber ? `Stand #${standNumber}` : "Takeaway";
      setReceipt({
        orderNumber,
        standLabel,
        customerName: customerName.trim(),
        area: serviceType === "stand" ? area : "Takeaway",
        staffName: activeStaff?.name ?? "Staff",
        method: payMethod === "khqr" ? "KHQR" : "Cash",
        totalKhr,
        paidKhr,
        changeKhr: change,
        discountKhr: effectiveDiscountKhr,
        soldAt: sale.sold_at,
        items: cart,
      });

      // Reset order
      setCart([]);
      setStandNumber(null);
      setOrderTable(null);
      setCustomerName("");
      setOrderNote("");
      setDiscountKhr("0");
      setDiscountPin("");
      setDiscountVerified(false);
      setCashTenderedKhr("");
      setShowPayModal(false);
      setMobileCartOpen(false);
      await Promise.all([loadPosData(), onAfterSale()]);
    } catch (err) {
      setBannerError(formatPosError(err, "Payment failed."));
    } finally {
      setPayBusy(false);
      payLockRef.current = false;
    }
  };

  // -------------------------------------------------------------------------
  // Barista Order Status & Cancel Sale
  // -------------------------------------------------------------------------
  const handleAdvanceOrder = async (
    orderId: string,
    nextStatus: "waiting" | "preparing" | "ready" | "served",
  ) => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    bumpActivity();
    await supabase.from("sales").update({ order_status: nextStatus }).eq("id", orderId);
    await loadPosData();
  };

  const handleConfirmCancelOrder = async () => {
    if (!cancellingOrder || !cancelReason.trim() || !/^\d{4}$/.test(cancelPin)) {
      setBannerError("Enter a reason and 4-digit Owner PIN.");
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setPayBusy(true);
    try {
      const { data, error } = await supabase.rpc("cancel_paid_sale", {
        p_sale_id: cancellingOrder.id,
        p_owner_pin: cancelPin,
        p_reason: cancelReason.trim(),
        p_drink_made: cancelDrinkMade,
      });
      if (error) throw error;
      const res = data as { ok: boolean; error?: string; returned_stock?: boolean };
      if (!res.ok) {
        setBannerError(res.error ?? "Invalid Owner PIN.");
        return;
      }
      setBannerOk(
        res.returned_stock
          ? `Order ${cancellingOrder.receipt_number} cancelled & stock returned.`
          : `Order ${cancellingOrder.receipt_number} cancelled (recorded as waste).`,
      );
      setCancellingOrder(null);
      setCancelReason("");
      setCancelPin("");
      setCancelDrinkMade(false);
      await Promise.all([loadPosData(), onAfterSale()]);
    } finally {
      setPayBusy(false);
    }
  };

  // -------------------------------------------------------------------------
  // Shift Working & Payment Type Counts (from real Supabase sale_payments)
  // -------------------------------------------------------------------------
  const openShiftSummary = useCallback(async (showModal = true) => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    if (showModal) bumpActivity();
    const sinceIso = shiftStartedAt ?? `${new Date().toISOString().slice(0, 10)}T00:00:00Z`;
    type ShiftSale = {
      id: string;
      status: string;
      total_amount: number;
      currency: "USD" | "KHR";
      exchange_rate_khr_per_usd: number;
      sale_payments?: Array<{ method: string; amount: number; currency: "USD" | "KHR" }>;
    };
    const fetchShiftRows = async (refunds: boolean) => {
      const rows: ShiftSale[] = [];
      for (let offset = 0; ; offset += 1000) {
        let query = supabase.from("sales")
          .select("id,status,total_amount,currency,exchange_rate_khr_per_usd,sale_payments(method,amount,currency)")
          .eq("branch_id", branchId).in("status", ["completed", "voided", "refunded"]);
        query = refunds ? query.in("status", ["voided", "refunded"]).gte("updated_at", sinceIso) : query.gte("sold_at", sinceIso);
        const { data, error } = await query.order("id").range(offset, offset + 999);
        if (error) throw error;
        const page = (data ?? []) as ShiftSale[];
        rows.push(...page);
        if (page.length < 1000) return rows;
      }
    };
    let rows: ShiftSale[], refunds: ShiftSale[];
    try { [rows, refunds] = await Promise.all([fetchShiftRows(false), fetchShiftRows(true)]); }
    catch (error) { setBannerError(formatPosError(error, "Could not load shift totals.")); return; }
    const inKhr = (amount: number, currency: "USD" | "KHR", rate: number) =>
      currency === "USD" ? Math.round(Number(amount) * Number(rate || exchangeRate) / 100) : Number(amount);

    const stats = {
      cash: { count: 0, total: 0 },
      khqr: { count: 0, total: 0 },
      card: { count: 0, total: 0 },
    };
    for (const sale of rows) {
      const payments = sale.sale_payments ?? [];
      if (payments.length > 0) {
        for (const p of payments) {
          const amount = inKhr(p.amount, p.currency ?? sale.currency, sale.exchange_rate_khr_per_usd);
          if (p.method === "khqr") {
            stats.khqr.count += 1;
            stats.khqr.total += amount;
          } else if (p.method === "card") {
            stats.card.count += 1;
            stats.card.total += amount;
          } else if (p.method === "cash") {
            stats.cash.count += 1;
            stats.cash.total += amount;
          }
        }
      }
    }

    setPaymentStats(stats);
    const refundedCash = refunds.reduce((sum, row) => sum + (row.sale_payments ?? [])
      .filter((payment) => payment.method === "cash")
      .reduce((subtotal, payment) => subtotal + inKhr(payment.amount, payment.currency ?? row.currency, row.exchange_rate_khr_per_usd), 0), 0);
    const completed = rows.filter((row) => row.status === "completed");
    setShiftSalesCount(completed.length);
    setShiftRevenue(completed.reduce((sum, row) => sum + inKhr(row.total_amount, row.currency, row.exchange_rate_khr_per_usd), 0));
    setShiftCashRefunds(refundedCash);
    setShiftExpectedCash((Number.parseInt(openingCash, 10) || 0) + stats.cash.total - refundedCash);
    if (showModal) setShowShiftModal(true);
  }, [branchId, shiftStartedAt, openingCash, exchangeRate, bumpActivity]);

  useEffect(() => {
    if (!activeStaff || !shiftStartedAt || mode !== "home") return;
    void openShiftSummary(false);
    const timer = window.setInterval(() => void openShiftSummary(false), 30000);
    return () => window.clearInterval(timer);
  }, [activeStaff, shiftStartedAt, mode, openShiftSummary]);

  const handleStartShift = () => {
    const cash = Number(openingCash);
    if (!Number.isSafeInteger(cash) || cash < 0) {
      setBannerError("Enter a valid opening cash amount in KHR.");
      return;
    }
    const nowIso = new Date().toISOString();
    setShiftStartedAt(nowIso);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(`hang-kafe-shift-start-${branchId}`, nowIso);
      window.localStorage.setItem(`hang-kafe-shift-cash-${branchId}`, String(cash));
    }
    setBannerOk("Shift started.");
  };

  const handleCloseShift = async () => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    if (!shiftStartedAt || countedCash.trim() === "" || !Number.isSafeInteger(Number(countedCash)) || Number(countedCash) < 0) {
      setBannerError("Enter the counted cash in KHR for an active shift.");
      return;
    }
    const counted = Number.parseInt(countedCash, 10) || 0;
    const opening = Number.parseInt(openingCash, 10) || 0;
    const paymentSummary = `Cash: ${paymentStats.cash.count} (${fmtKhr(paymentStats.cash.total)}) · KHQR: ${paymentStats.khqr.count} (${fmtKhr(paymentStats.khqr.total)}) · Card: ${paymentStats.card.count} (${fmtKhr(paymentStats.card.total)})`;
    const { error } = await supabase.from("pos_shifts").insert({
      business_id: businessId,
      branch_id: branchId,
      staff_id: activeStaff?.id ?? null,
      staff_name: activeStaff?.name ?? null,
      opening_cash_khr: opening,
      expected_cash_khr: shiftExpectedCash,
      counted_cash_khr: counted,
      diff_cash_khr: counted - shiftExpectedCash,
      sales_count: shiftSalesCount,
      opened_at: shiftStartedAt ?? new Date().toISOString(),
      notes: [paymentSummary, shiftNotes.trim()].filter(Boolean).join(" | "),
    });
    if (error) {
      setBannerError(error.message);
      return;
    }
    setShiftStartedAt(null);
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(`hang-kafe-shift-start-${branchId}`);
      window.localStorage.removeItem(`hang-kafe-shift-cash-${branchId}`);
    }
    setBannerOk("Shift closed & saved with payment type counts.");
    setShowShiftModal(false);
    setMode("home");
    setOpeningCash("0");
    setCountedCash("");
    setShiftNotes("");
  };

  // =========================================================================
  // RENDER: Setup Notice if 0006_pos_selling.sql not yet run
  // =========================================================================
  if (!posSchemaReady) {
    return (
      <div className="cpScreen">
        <div className="apAlertError">
          <strong>POS database setup needed:</strong> Run{" "}
          <code>supabase/migrations/0006_pos_selling.sql</code> and then
          {" "}<code>supabase/migrations/0008_counter_table_flow.sql</code> in the Supabase SQL Editor
          if these migrations have not been applied.
        </div>
      </div>
    );
  }

  // =========================================================================
  // RENDER: PIN LOGIN SCREEN
  // =========================================================================
  if (!activeStaff) {
    return (
      <div className="cpPinScreen" lang={locale}>
        <div className="cpPinCard">
          {headerIdentity}
          <CashierLanguageSwitch locale={locale} onChange={changeLocale}/>
          <div className="cpPinHeader">
            <div>
              <h1>{branchName}</h1>
              <p>{t("Tap your name and enter your 4-digit PIN")}</p>
            </div>
            {isAdminAccount && (
              <button
                type="button"
                className="apBtnSmall"
                onClick={() => setShowStaffAdmin((v) => !v)}
              >
                {showStaffAdmin ? "Done" : "Manage staff & PINs"}
              </button>
            )}
          </div>

          {cart.length > 0 && (
            <div className="cpKeptBanner">
              Current order ({cart.length} item{cart.length > 1 ? "s" : ""}) is saved — unlock to
              continue.
            </div>
          )}

          {pinError && <div className="apAlertError">{pinError}</div>}

          {showStaffAdmin ? (
            <div className="cpStaffAdminBox">
              <h3>Add new staff member</h3>
              <div className="apGrid2">
                <input
                  type="text"
                  placeholder="Staff name"
                  value={newStaffName}
                  onChange={(e) => setNewStaffName(e.target.value)}
                />
                <select
                  value={newStaffRole}
                  onChange={(e) =>
                    setNewStaffRole(e.target.value as "owner" | "manager" | "cashier" | "barista")
                  }
                >
                  <option value="owner">Owner</option>
                  <option value="manager">Manager</option>
                  <option value="cashier">Cashier</option>
                  <option value="barista">Barista</option>
                </select>
              </div>
              <div className="cpInlinePinRow">
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  placeholder="4-digit PIN"
                  value={newStaffPin}
                  onChange={(e) => setNewStaffPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                />
                <button
                  type="button"
                  className="apBtnSave"
                  disabled={pinBusy}
                  onClick={() => void handleSaveStaffPin()}
                >
                  {t("Save PIN")}
                </button>
              </div>
              <p className="apHelper">PINs are hashed securely with bcrypt on Supabase.</p>

              {staffList.length > 0 && (
                <div style={{ marginTop: 14, borderTop: "1px dashed #d5dcd7", paddingTop: 12 }}>
                  <strong style={{ fontSize: "0.9rem" }}>Staff Permissions</strong>
                  {staffList.map((s) => (
                    <div
                      key={s.id}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        padding: "8px 0",
                        borderBottom: "1px solid #eef1ef",
                      }}
                    >
                      <span>
                        <strong>{s.name}</strong>{" "}
                        <small style={{ color: "#556159" }}>({s.role})</small>
                      </span>
                      <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "0.86rem", cursor: "pointer" }}>
                        <input
                          type="checkbox"
                          checked={Boolean(s.can_edit_bill || s.role === "owner" || s.role === "manager")}
                          disabled={s.role === "owner"}
                          onChange={(e) => void handleToggleStaffEditBill(s.id, e.target.checked)}
                        />
                        Can edit bill
                      </label>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : !selectedStaffForPin ? (
            <>
              {staffList.length === 0 ? (
                <div className="cpEmptyStaff">
                  <p>No staff PINs yet. Owner: click &ldquo;Manage staff &amp; PINs&rdquo; to add yourself first.</p>
                </div>
              ) : (
                <div className="cpStaffGrid">
                  {staffList.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      className="cpStaffTile"
                      onClick={() => {
                        setSelectedStaffForPin(s);
                        setPinInput("");
                        setPinError("");
                      }}
                    >
                      <span className="cpAvatar">{s.name.slice(0, 1).toUpperCase()}</span>
                      <strong>{s.name}</strong>
                      <small>{s.role}</small>
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="cpPinPadWrap">
              <p className="cpPinTarget">
                PIN for <strong>{selectedStaffForPin.name}</strong>
              </p>
              <div className="cpPinDots">
                {[0, 1, 2, 3].map((idx) => (
                  <span key={idx} className={idx < pinInput.length ? "filled" : ""} />
                ))}
              </div>
              <div className="cpKeypad">
                {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
                  <button key={d} type="button" onClick={() => handleDigitPress(d)}>
                    {d}
                  </button>
                ))}
                <button
                  type="button"
                  className="muted"
                  onClick={() => {
                    setSelectedStaffForPin(null);
                    setPinInput("");
                    setPinError("");
                  }}
                >
                  {t("Back")}
                </button>
                <button type="button" onClick={() => handleDigitPress("0")}>
                  0
                </button>
                <button
                  type="button"
                  className="muted"
                  onClick={() => setPinInput((prev) => prev.slice(0, -1))}
                >
                  ⌫
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (!shiftStartedAt && mode !== "orders") {
    return <div className="cpScreen cashierFlow" lang={locale}>
      <section className="cashierStartCard">
        {headerIdentity}
        <CashierLanguageSwitch locale={locale} onChange={changeLocale}/>
        <span className="cashierEyebrow">{branchName}</span>
        <h1>{t("Start your shift")}</h1>
        <p>{t("Welcome")}, {activeStaff.name}. {locale === "km" ? "បញ្ចូលសាច់ប្រាក់ក្នុងថតដើម្បីចាប់ផ្តើម។" : "Enter the cash in your drawer to begin."}</p>
        {bannerError && <p className="apAlertError">{bannerError}</p>}
        <form onSubmit={(event) => { event.preventDefault(); handleStartShift(); }}>
          <label htmlFor="cashierOpeningCash">{t("Opening cash (KHR)")}</label>
          <input id="cashierOpeningCash" type="number" min="0" step="1" required
            value={openingCash} onChange={(event) => setOpeningCash(event.target.value)} />
          <button className="cashierPrimary" type="submit">{t("Start shift")}</button>
        </form>
      </section>
    </div>;
  }

  // =========================================================================
  // RENDER: ORDER CART CONTENT (Shared between Tablet Right Pane & Phone Drawer)
  // =========================================================================
  const orderPanel = (
    <div className="cpCartInner">
      <div className="cpCartHeader">
        <h2>Current order ({cart.reduce((s, i) => s + i.quantity, 0)})</h2>
        <div style={{ display: "flex", gap: 6 }}>
          <button
            type="button"
            className="apBtnSmall"
            onClick={() => setShowHeldList(true)}
          >
            Held ({heldOrders.length})
          </button>
          <button
            type="button"
            className="apBtnSmall"
            disabled={cart.length === 0}
            onClick={() => void handleHoldOrder()}
          >
            {t("Hold")}
          </button>
        </div>
      </div>

      {/* Choose how the guest receives the order. */}
      <div className="cpCustomerBox">
        <div className="cpSegRow">
          <button
            type="button"
            className={serviceType === "stand" && !orderTable ? "active" : ""}
            onClick={() => { setServiceType("stand"); setOrderTable(null); }}
          >
            {locale === "km" ? "លេខស្តង់" : "Counter stand"}
          </button>
          <button type="button" className={orderTable ? "active" : ""}
            onClick={() => { setMobileCartOpen(false); setMode("tables"); void loadPosData(); }}>
            {locale === "km" ? "ជ្រើសតុ" : "Table order"}
          </button>
          <button
            type="button"
            className={serviceType === "takeaway" ? "active" : ""}
            onClick={() => {
              setServiceType("takeaway");
              setStandNumber(null);
              setOrderTable(null);
            }}
          >
            {t("Takeaway")}
          </button>
        </div>

        {serviceType === "stand" && <p className="apHelper">{orderTable
          ? `${locale === "km" ? "តុ" : "Table"} ${orderTable.name}`
          : locale === "km" ? "លេខស្តង់នឹងកំណត់ពេលទូទាត់។" : "A free stand number is selected at checkout."}</p>}

        <div className="apGrid2" style={{ gap: 8, marginTop: 8 }}>
          <input
            type="text"
            placeholder={t("Customer name (optional)")}
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            style={{ minHeight: 38, fontSize: "0.9rem" }}
          />
          <input
            type="text"
            placeholder={t("Order note (optional)")}
            value={orderNote}
            onChange={(e) => setOrderNote(e.target.value)}
            style={{ minHeight: 38, fontSize: "0.9rem" }}
          />
        </div>
      </div>

      {/* Cart Items */}
      <div className="cpCartItems">
        {cart.length === 0 ? (
          <p className="apEmptyText" style={{ textAlign: "center", padding: "24px 0" }}>
            Tap a drink on the left to start an order.
          </p>
        ) : (
          cart.map((item) => (
            <div key={item.key} className="cpCartRow">
              <div className="cpCartRowInfo">
                <strong>
                  {item.name}
                  {item.sizeCode ? ` (${item.sizeCode})` : ""}
                </strong>
                <div className="cpCartMeta">
                  Sweet {item.sweetness}% · {item.milkName}
                  {item.addonNames.length > 0 ? ` · ${item.addonNames.join(", ")}` : ""}
                </div>
                {item.note && <div className="cpCartNote">Note: {item.note}</div>}
                <strong className="cpCartLinePrice">
                  {fmtKhr(item.unitRiel * item.quantity)}
                </strong>
              </div>
              <div className="cpCartRowActions">
                <div className="cpQtyPad">
                  <button
                    type="button"
                    onClick={() =>
                      setCart((prev) =>
                        prev
                          .map((x) =>
                            x.key === item.key ? { ...x, quantity: x.quantity - 1 } : x,
                          )
                          .filter((x) => x.quantity > 0),
                      )
                    }
                  >
                    −
                  </button>
                  <span>{item.quantity}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setCart((prev) =>
                        prev.map((x) =>
                          x.key === item.key ? { ...x, quantity: x.quantity + 1 } : x,
                        ),
                      )
                    }
                  >
                    +
                  </button>
                </div>
                <button
                  type="button"
                  className="cpRemoveBtn"
                  onClick={() => setCart((prev) => prev.filter((x) => x.key !== item.key))}
                >
                  {t("Remove")}
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Total & Big Pay Button */}
      <div className="cpCartFooter">
        <div className="cpTotalRow">
          <span>{t("Total")}</span>
          <div>
            <strong>{fmtKhr(totalKhr)}</strong>
            <small>{fmtUsd(totalKhr, exchangeRate)}</small>
          </div>
        </div>
        <button
          type="button"
          className="cpPayBigBtn"
          disabled={cart.length === 0 || payBusy}
          onClick={() => void preparePayment()}
        >
          Pay · {fmtKhr(totalKhr)}
        </button>
      </div>
    </div>
  );

  const clearCashierTable = async (table: DiningTableRow, related: OrderCardRow[]) => {
    const client = getSupabaseBrowserClient();
    if (!client) throw new Error("Database unavailable.");
    if (related.some(order => order.order_status !== "served")) throw new Error("Mark the order served first.");
    if (!table.id.startsWith("stand-")) {
      const query = client.from("dining_tables").update({ status: "free", current_sale_id: null })
        .eq("branch_id", branchId).eq("id", table.id);
      const { data, error } = await (table.current_sale_id
        ? query.eq("current_sale_id", table.current_sale_id) : query.is("current_sale_id", null))
        .select("id").maybeSingle();
      if (!error && !data) throw new Error("Table changed. Refresh and try again.");
      if (error) {
        await loadPosData();
        throw new Error(error.message);
      }
      setDiningTables(current => current?.map(item => item.id === table.id ? { ...item, status: "free" } : item) ?? null);
    }
    await loadPosData();
  };
  const assignCashierTable = async (table: DiningTableRow, order: OrderCardRow) => {
    const client = getSupabaseBrowserClient();
    if (!client) throw new Error("Database unavailable.");
    const { data, error } = await client.from("sales")
      .update({ dining_table_id: table.id })
      .eq("branch_id", branchId).eq("id", order.id).eq("table_flow", true)
      .neq("order_status", "served").eq("status", "completed").is("dining_table_id", null)
      .select("id").maybeSingle();
    if (error || !data) throw new Error(error?.message ?? "Order is no longer available.");
    setDiningTables(current => current?.map(t => t.id === table.id ? { ...t, status: "occupied", current_sale_id: order.id } : t) ?? null);
    await loadPosData();
  };
  const serveCashierOrder = async (order: OrderCardRow) => {
    const client = getSupabaseBrowserClient();
    if (!client) throw new Error("Database unavailable.");
    const { error } = await client.from("sales").update({ order_status: "served" })
      .eq("branch_id", branchId).eq("id", order.id);
    if (error) throw new Error(error.message);
    await loadPosData();
  };
  const saveCashierTableLayout = async (changes: TableLayoutUpdate[], newTables: DiningTableRow[]) => {
    const client = getSupabaseBrowserClient();
    if (!client) throw new Error("Database unavailable.");
    for (const change of changes) {
      const { data, error } = await client.from("dining_tables")
        .update({ pos_x: change.pos_x, pos_y: change.pos_y, group_name: change.group_name,
          seats: change.seats, shape: change.shape,
          layout_width: change.layout_width, layout_height: change.layout_height })
        .eq("branch_id", branchId).eq("id", change.id).select("id").single();
      if (error || !data) throw new Error(error?.message ?? "Could not save table position.");
      setDiningTables(current => current?.map(table => table.id === change.id ? { ...table, ...change } : table) ?? null);
    }
    if (newTables.length) {
      const rows = newTables.map(table => ({
        business_id: businessId, branch_id: branchId, name: table.name,
        group_name: table.group_name, shape: table.shape, seats: table.seats,
        pos_x: table.pos_x, pos_y: table.pos_y, status: "free", is_active: true,
        layout_width: table.layout_width ?? null, layout_height: table.layout_height ?? null,
      }));
      const { data, error } = await client.from("dining_tables").insert(rows).select("*");
      if (error) throw new Error(error.message);
      setDiningTables(current => [...(current ?? []), ...((data ?? []) as DiningTableRow[])]);
    }
  };

  const renderProductCard = (product: PosProduct) => {
                const soldOut = !product.is_available;
                const pSizes = productSizes.filter(
                  (ps) => ps.product_id === product.id && ps.is_active,
                );
                const minPrice =
                  pSizes.length > 0
                    ? Math.min(...pSizes.map((s) => toRiel(s.unit_amount, product.currency)))
                    : toRiel(product.unit_amount, product.currency);
                return (
                  <div className="cashierProductTile" key={product.id}>
                  <button
                    type="button"
                    disabled={soldOut}
                    className={`cpProdCard ${soldOut ? "soldOut" : ""}`}
                    onClick={() => openProductPopup(product)}
                  >
                    {product.image_url ? (
                      <img src={product.image_url} alt={product.name} className="cpProdImg" />
                    ) : (
                      <div className="cpProdImg placeholder">{product.name.slice(0, 1)}</div>
                    )}
                    <div className="cpProdBody">
                      <strong>{locale === "km" ? product.name_km || product.name : product.name}</strong>
                      {locale === "en" && product.name_km && <span className="cpProdKm">{product.name_km}</span>}
                      <span className="cpProdPrice">
                        {soldOut ? t("Sold out") : fmtKhr(minPrice)}
                      </span>
                      {!soldOut && <small className="cashierProductHint">{t("Tap for options")}</small>}
                    </div>
                  </button>
                  </div>
                );
  };

  // =========================================================================
  // RENDER: MAIN POS SHELL
  // =========================================================================
  return (
    <div
      className="cpScreen cashierFlow"
      lang={locale}
      onClick={bumpActivity}
      style={{ ["--cp-accent" as string]: accentColor }}
    >
      <header className="cpTopbar cashierTopbar">
        <div className="cashierShiftBar">
          <span className="cashierShiftDot" aria-hidden="true"/>
          <strong>{activeStaff.name}</strong>
          <span>{shiftStartedAt ? `${t("Shift since")} ${new Date(shiftStartedAt).toLocaleTimeString(locale === "km" ? "km-KH" : "en", { hour: "2-digit", minute: "2-digit" })}` : t("No active shift")}</span>
        </div>
        {!ordersOnly && <nav className="cashierIconNav" aria-label="Cashier navigation">
          {([
            { key: "home", icon: "home", label: "Home" },
            { key: "sell", icon: "sell", label: "Sell" },
            { key: "orders", icon: "orders", label: "Orders" },
            { key: "tables", icon: "table", label: "Tables" },
          ] as const).map((item) => <button type="button" key={item.key} aria-current={mode === item.key ? "page" : undefined}
            onClick={() => { setMode(item.key); if (item.key === "orders") setOrderFilter("all"); if (item.key === "orders" || item.key === "tables") void loadPosData(); }}>
            <small>{t(item.label)}</small>
            {item.key === "orders" && orders.filter((o) => o.order_status === "waiting").length > 0 &&
              <b className="cashierCount" aria-label={`${t("Waiting orders")}: ${orders.filter(o => o.order_status === "waiting").length}`}>
                {orders.filter((o) => o.order_status === "waiting").length}
              </b>}
          </button>)}
        </nav>}
        <CashierLanguageSwitch locale={locale} onChange={changeLocale}/>
        <div className="cashierProfile">
          <button type="button" className="cashierProfileButton" aria-label={`${t("Account")}: ${activeStaff.name}`} aria-expanded={profileOpen} onClick={() => setProfileOpen(!profileOpen)}>
            <span className="cashierIconBubble"><WorkspaceIcon name="profile" size={20}/></span>
            <strong>{activeStaff.name}</strong>
            <WorkspaceIcon name="chevron" size={16}/>
          </button>
          {profileOpen && <div className="cashierProfileMenu">
            <div className="cashierMenuIdentity">{headerIdentity ?? <div className="cashierBrand">
              <span className="cashierBrandMark"><WorkspaceIcon name="coffee" size={23}/></span>
              <span><strong>{branchName}</strong><small>Cashier POS</small></span>
            </div>}</div>
            <strong>{activeStaff.name}</strong>
            {shiftStartedAt && <small className="cashierMenuShift">{t("Shift since")} {new Date(shiftStartedAt).toLocaleTimeString(locale === "km" ? "km-KH" : "en", { hour: "2-digit", minute: "2-digit" })}</small>}
            <span className="cashierThemeLabel"><i style={{ background: accentColor }}/> {t("Theme color")}</span>
            {([
              { mode: "home", icon: "home", label: "Home" }, { mode: "sell", icon: "sell", label: "Sell" },
              { mode: "orders", icon: "orders", label: "Orders" }, { mode: "tables", icon: "table", label: "Tables" },
            ] as const).filter(item => !ordersOnly || item.mode === "orders").map((item) => <button type="button" key={item.mode} onClick={() => {
              setMode(item.mode); setProfileOpen(false);
              if (item.mode === "orders") setOrderFilter("all");
              if (item.mode === "orders" || item.mode === "tables") void loadPosData();
            }}><span className="cashierIconBubble"><WorkspaceIcon name={item.icon} size={17}/></span>{t(item.label)}</button>)}
            <button type="button" onClick={() => { setProfileOpen(false); void openShiftSummary(); }}><WorkspaceIcon name="shift" size={18}/> {t("Shift report")}</button>
            {adminHref && <Link href={adminHref} className="cashierProfileLink">↗ {t("Back to Admin")}</Link>}
            <button type="button" onClick={() => {
              setProfileOpen(false); setActiveStaff(null); setSelectedStaffForPin(null); setPinInput(""); setPinError("");
            }}><WorkspaceIcon name="lock" size={18}/> {t("Lock screen")}</button>
          </div>}
        </div>
      </header>

      {bannerError && <div className="apAlertError" style={{ marginBottom: 12 }}>{bannerError}</div>}
      {bannerOk && <div className="cpOkBanner">{bannerOk}</div>}
      {pendingTx && <div className="cashierPending" role="status">
        <strong>{t("Checkout needs review")}</strong>
        <span>Keep this order until its payment and stock status are confirmed. Reference {pendingTx}</span>
        <button type="button" onClick={() => void reviewPendingCheckout()}>{t("Check checkout")}</button>
      </div>}

      {mode === "home" && <section className="cashierHome">
        <div className="cashierHomeIntro">
          <div><span className="cashierEyebrow">{t("Cashier home")}</span><h1>{t("Welcome")}, {activeStaff.name}</h1>
            <p>{branchName} · {t("Shift in progress")}</p></div>
          <button type="button" className="cashierPrimary" onClick={() => setMode("sell")}>
            <WorkspaceIcon name="sell" size={21}/> {t("New order")}
          </button>
        </div>
        <div className="cashierStats">
          <div className="cashierStat peach"><WorkspaceIcon name="revenue"/><span>{t("Shift sales")}</span><strong>{fmtKhr(shiftRevenue)}</strong>
            <small>{fmtUsd(shiftRevenue, exchangeRate)}</small></div>
          <div className="cashierStat lavender"><WorkspaceIcon name="orders"/><span>{t("Orders")}</span><strong>{shiftSalesCount}</strong></div>
          <div className="cashierStat mint"><WorkspaceIcon name="revenue"/><span>{t("Expected cash")}</span><strong>{fmtKhr(shiftExpectedCash)}</strong></div>
          <button type="button" className="cashierStat butter" onClick={() => { setMode("orders"); setOrderFilter("waiting"); void loadPosData(); }}>
            <WorkspaceIcon name="waiting"/><span>{t("Waiting orders")}</span><strong>{orders.filter((o) => o.order_status === "waiting").length}</strong>
          </button>
        </div>
        <div className="cashierHomePanels">
          <section className="cashierPanel">
            <div className="cashierPanelHead"><h2>{t("Shift orders")}</h2>
              <button type="button" onClick={() => { setMode("orders"); void loadPosData(); }}>{t("View orders →")}</button></div>
            <div className="cashierTableWrap"><table className="cashierTable">
              <thead><tr><th>{t("Order")}</th><th>{t("Stand")}</th><th>{t("Total")}</th><th>{t("Status")}</th></tr></thead>
              <tbody>{orders.filter((order) => shiftStartedAt && order.sold_at >= shiftStartedAt).slice().reverse().map((order) =>
                <tr key={order.id} onClick={() => { setMode("orders"); void loadPosData(); }}>
                  <td>{order.receipt_number}</td><td>{order.dining_table_name ? `Table ${order.dining_table_name}` : order.stand_number ? `#${order.stand_number}` : t("Takeaway")}</td>
                  <td>{order.currency === "KHR" ? fmtKhr(order.total_amount) : `$${(order.total_amount / 100).toFixed(2)}`}</td>
                  <td><span className={`cashierStatus ${order.order_status}`}>{t(order.order_status)}</span></td>
                </tr>)}
              </tbody>
            </table></div>
            {!orders.some((order) => shiftStartedAt && order.sold_at >= shiftStartedAt) && <p className="apHelper">{t("No orders in this shift yet.")}</p>}
          </section>
          <section className="cashierPanel cashierHomeActions"><h2>{t("Shift actions")}</h2>
            <button type="button" onClick={() => void openShiftSummary()}>{t("Shift report")}</button>
            <button type="button" onClick={() => void openShiftSummary()}>{t("End shift")}</button>
          </section>
        </div>
        <section className="cashierPanel">
          <div className="cashierPanelHead"><h2>{t("Waiting numbers")}</h2>
            <button type="button" onClick={() => { setOrderFilter("waiting"); setMode("orders"); void loadPosData(); }}>{t("View queue")}</button></div>
          <div className="cashierWaitingNumbers">{orders.filter((o) => o.order_status === "waiting").map((order) =>
            <button type="button" key={order.id} onClick={() => { setOrderFilter("waiting"); setMode("orders"); }}>
              <WorkspaceIcon name="waiting" size={17}/> {order.receipt_number}
            </button>)}
            {!orders.some((o) => o.order_status === "waiting") && <p className="apHelper">{t("No waiting orders.")}</p>}
          </div>
        </section>
      </section>}

      {mode === "tables" && <section className="cashierTables">
        {tableError ? <p className="apAlertError">{tableError}</p> : !diningTables ? <p>{t("Loading tables…")}</p> :
          <CashierTablePlan tables={diningTables}
            selectingTable={cart.length > 0}
            onSaveLayout={saveCashierTableLayout}
            orders={orders} rate={exchangeRate} locale={locale} onClear={clearCashierTable}
            onAssign={assignCashierTable} onServe={serveCashierOrder}
            onNewOrder={table => {
              setServiceType("stand"); setStandNumber(null);
              setOrderTable({ id: table.id, name: table.name }); setMode("sell"); setMobileCartOpen(false);
            }}
          />}
      </section>}

      {/* ======================== SELL VIEW ======================== */}
      {mode === "sell" && (
        <div className="cpSellLayout">
          {/* LEFT: Search, Category Tabs, Product Cards */}
          <div className="cpCatalogPane">
            <input
              type="search"
              className="cpSearchInput"
              placeholder={locale === "km" ? "ស្វែងរកផលិតផល…" : "Search products…"}
              aria-label={locale === "km" ? "ស្វែងរកផលិតផល" : "Search products"}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <div className={`cpCatTabs ${sellLayout.categoryMode === "sections" ? "sectionTabs" : ""}`}>
              <button
                type="button"
                aria-pressed={catId === "all"}
                className={catId === "all" ? "active" : ""}
                onClick={() => selectCategory("all")}
              >
                {sellLayout.showCategoryIcons && <span className="cashierIconBubble"><WorkspaceIcon name="grid" size={16}/></span>}<small>{t("All")}</small>
              </button>
              {categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={catId === c.id}
                  className={catId === c.id ? "active" : ""}
                  onClick={() => selectCategory(c.id)}
                >
                  {sellLayout.showCategoryIcons && <span className="cashierIconBubble"><WorkspaceIcon size={16} name={categoryIcon(c.name)}/></span>}<small>{locale === "km" ? c.name_km || c.name : c.name}</small>
                </button>
              ))}
            </div>

            <div ref={catalogTop} className="cpCatalogSections">
              {sellLayout.categoryMode === "sections" ? <>
                {categories.map(c => {
                  const items = filteredProducts.filter(p => p.category_id === c.id);
                  return items.length > 0 && <section key={c.id} className="cpCategorySection"
                    ref={el => { if (el) catalogSections.current.set(c.id, el); else catalogSections.current.delete(c.id); }}>
                    <h3>{locale === "km" ? c.name_km || c.name : c.name}</h3>
                    <div className={`cpProdGrid cpProductTheme-${productCardTheme ?? savedCardTheme}`}>{items.map(renderProductCard)}</div>
                  </section>;
                })}
                {(() => {
                  const other = filteredProducts.filter(p => !categories.some(c => c.id === p.category_id));
                  return other.length > 0 && <section className="cpCategorySection">
                    <h3>{locale === "km" ? "ផ្សេងៗ" : "Other"}</h3>
                    <div className={`cpProdGrid cpProductTheme-${productCardTheme ?? savedCardTheme}`}>{other.map(renderProductCard)}</div>
                  </section>;
                })()}
              </> : <div className={`cpProdGrid cpProductTheme-${productCardTheme ?? savedCardTheme}`}>
                {filteredProducts.map(renderProductCard)}
              </div>}
              {!filteredProducts.length && <p className="apHelper">{locale === "km" ? "មិនមានផលិតផល" : "No products found."}</p>}
            </div>
          </div>

          {/* RIGHT: Current Order (Tablet/Desktop) */}
          <aside className="cpOrderPane">{orderPanel}</aside>

          {/* PHONE BOTTOM BAR */}
          <button
            type="button"
            className="cpMobileBar"
            onClick={() => setMobileCartOpen(true)}
          >
            <span>
              Order ({cart.reduce((s, i) => s + i.quantity, 0)})
            </span>
            <strong>{fmtKhr(totalKhr)} · Open</strong>
          </button>

          {mobileCartOpen && (
            <div className="modalBackdrop" onClick={() => setMobileCartOpen(false)}>
              <div
                className="cpMobileDrawer"
                onClick={(e) => e.stopPropagation()}
              >
                <div style={{ textAlign: "right", paddingBottom: 8 }}>
                  <button
                    type="button"
                    className="apBtnSmall"
                    onClick={() => setMobileCartOpen(false)}
                  >
                    {t("Close")}
                  </button>
                </div>
                {orderPanel}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ======================== ORDERS (BARISTA KDS) ======================== */}
      {mode === "orders" && <>
        <div className="orderViewToolbar">
          <h2>{t("Orders")}</h2>
          <div className="orderViewSwitch" role="group" aria-label={locale === "km" ? "ទិដ្ឋភាព" : "Order view"}>
            <button type="button" aria-pressed={orderView === "list"} onClick={() => changeOrderView("list")}>
              <WorkspaceIcon name="orders" size={17}/> {locale === "km" ? "បញ្ជី" : "List"}
            </button>
            <button type="button" aria-pressed={orderView === "cards"} onClick={() => changeOrderView("cards")}>
              <WorkspaceIcon name="grid" size={17}/> {locale === "km" ? "កាត" : "Cards"}
            </button>
          </div>
        </div>
        <div className="cashierOrderFilters" role="group" aria-label="Filter orders by status">
          {(["all", "waiting", "preparing", "ready", "served"] as const).map((filter) =>
            <button type="button" key={filter} aria-pressed={orderFilter === filter}
              onClick={() => setOrderFilter(filter)}>{t(filter)}</button>)}
        </div>
        <div className={`cpOrdersGrid orderView-${orderView}`}>
          {orders.filter((order) => orderFilter === "all" || order.order_status === orderFilter).length === 0 ? (
            <div className="apCard">
              <p style={{ margin: 0, color: "#556159" }}>{t("No waiting orders right now.")}</p>
            </div>
          ) : (
            orders.filter((order) => orderFilter === "all" || order.order_status === orderFilter).map((order) => {
              const wait = formatWaitTime(order.sold_at, nowMs);
              const late = wait.minutes >= 10;
              const detailsOpen = orderView === "cards" || expandedOrder === order.id;
              return (
                <div
                  key={order.id}
                  className={`cpOrderCard ${late ? "late" : ""} status-${order.order_status}`}
                >
                  <div className="cpOrderCardTop">
                    <div>
                      <span className="cpStandTag">
                        {order.dining_table_name ? `Table ${order.dining_table_name}` : order.service_type === "stand" && order.stand_number
                          ? `Stand #${order.stand_number}`
                          : "Takeaway"}
                      </span>
                      <span className="cpOrderNum">{order.receipt_number}</span>
                    </div>
                    <strong className={late ? "waitLate" : "waitOk"}>
                      {wait.label} min
                    </strong>
                  </div>
                  <div className="orderSummaryMeta">
                    <span className={`cashierStatus ${order.order_status}`}>{t(order.order_status)}</span>
                    <strong>{order.currency === "KHR" ? fmtKhr(order.total_amount) : `$${(order.total_amount / 100).toFixed(2)}`}</strong>
                    {orderView === "list" && <button type="button" className="orderExpandButton" aria-expanded={detailsOpen}
                      onClick={() => setExpandedOrder(detailsOpen ? null : order.id)}>
                      {detailsOpen ? (locale === "km" ? "បិទ" : "Hide") : (locale === "km" ? "មើល" : "Details")}
                      <WorkspaceIcon name="chevron" size={15}/>
                    </button>}
                  </div>
                  {detailsOpen && <div className="orderDetailBody">

                  <div className="cpOrderMeta">
                    {order.area ?? "Takeaway"}
                    {order.customer_name ? ` · ${order.customer_name}` : ""}
                    {order.staff_name ? ` · By ${order.staff_name}` : ""}
                  </div>

                  <ul className="cpOrderItems">
                    {order.items.map((it, idx) => (
                      <li key={idx}>
                        <strong>
                          {it.quantity}× {it.product_name}
                        </strong>
                        {it.options_json && (
                          <div className="cpCartMeta">
                            Sweet {it.options_json.sweetness ?? 50}%
                            {it.options_json.milkName ? ` · ${it.options_json.milkName}` : ""}
                            {it.options_json.addonNames?.length
                              ? ` · ${it.options_json.addonNames.join(", ")}`
                              : ""}
                            {it.options_json.note ? ` · Note: ${it.options_json.note}` : ""}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>

                  {order.notes && <div className="cpCartNote">Order note: {order.notes}</div>}

                  <div className="cpOrderStatusBtns">
                    {(["waiting", "preparing", "ready", "served"] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        className={order.order_status === st ? "active" : ""}
                        onClick={() => void handleAdvanceOrder(order.id, st)}
                      >
                        {locale === "km" ? t(st) : st[0].toUpperCase() + st.slice(1)}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    className="apBtnSmall"
                    style={{ width: "100%", marginTop: 8 }}
                    onClick={() => {
                      setEditingBillOrder(order);
                      setEditBillMethod("khqr");
                      setEditBillReason("");
                      setEditBillPin("");
                    }}
                  >
                    {t("Change payment type")}
                  </button>

                  <button
                    type="button"
                    className="apBtnRemove"
                    style={{ width: "100%", marginTop: 6 }}
                    onClick={() => {
                      setCancellingOrder(order);
                      setCancelReason("");
                      setCancelPin("");
                      setCancelDrinkMade(order.order_status === "ready");
                    }}
                  >
                    Cancel paid order (Owner PIN)
                  </button>
                  </div>}
                </div>
              );
            })
          )}
        </div>
      </>}

      {/* ======================== CHOOSE PRODUCT POPUP ======================== */}
      {choosingProduct && (
        <div className="modalBackdrop">
          <div className="cpModalCard">
            <div className="cpCartHeader">
              <h2>{choosingProduct.name}</h2>
              <button type="button" className="apBtnSmall" onClick={() => setChoosingProduct(null)}>
                {t("Close")}
              </button>
            </div>

            {choosingProductSizes.length > 0 && (
              <div className="cpOptBlock">
                <label>{t("Size")}</label>
                <div className="apChipRow">
                  {choosingProductSizes.map((s) => (
                    <button
                      key={s.size_code}
                      type="button"
                      className={optSize === s.size_code ? "apChip active" : "apChip"}
                      onClick={() => setOptSize(s.size_code)}
                    >
                      {s.size_code} · {fmtKhr(toRiel(s.unit_amount, choosingProduct.currency))}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="cpOptBlock">
              <label>{t("Sweetness")}</label>
              <div className="apChipRow">
                {SWEETNESS_LEVELS.map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    className={optSweet === pct ? "apChip active" : "apChip"}
                    onClick={() => setOptSweet(pct)}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>

            {milkAddons.length > 0 && (
              <div className="cpOptBlock">
                <label>{t("Milk")}</label>
                <div className="apChipRow">
                  {milkAddons.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className={optMilk === m.name ? "apChip active" : "apChip"}
                      onClick={() => setOptMilk(m.name)}
                    >
                      {m.name}
                      {Number(m.extra_amount) > 0 ? ` (+${fmtKhr(Number(m.extra_amount))})` : ""}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {extraAddons.length > 0 && (
              <div className="cpOptBlock">
                <label>{t("Add-ons")}</label>
                <div className="apChipRow">
                  {extraAddons.map((a) => {
                    const active = optAddons.includes(a.name);
                    return (
                      <button
                        key={a.id}
                        type="button"
                        className={active ? "apChip active" : "apChip"}
                        onClick={() =>
                          setOptAddons((prev) =>
                            active ? prev.filter((x) => x !== a.name) : [...prev, a.name],
                          )
                        }
                      >
                        {a.name} (+{fmtKhr(Number(a.extra_amount))})
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="apGrid2" style={{ marginTop: 12 }}>
              <div className="apField">
                <label>{t("Quantity")}</label>
                <div className="cpQtyPad big">
                  <button type="button" onClick={() => setOptQty((q) => Math.max(1, q - 1))}>
                    −
                  </button>
                  <span>{optQty}</span>
                  <button type="button" onClick={() => setOptQty((q) => q + 1)}>
                    +
                  </button>
                </div>
              </div>
              <div className="apField">
                <label>{t("Item note")}</label>
                <input
                  type="text"
                  placeholder={t("Less ice, hot...")}
                  value={optNote}
                  onChange={(e) => setOptNote(e.target.value)}
                />
              </div>
            </div>

            {getRecipeShortages(choosingProduct.id, optSize, optQty).length > 0 && (
              <div className="apAlertError" style={{ marginTop: 8 }}>
                Warning — low stock:{" "}
                {getRecipeShortages(choosingProduct.id, optSize, optQty).join(", ")}
              </div>
            )}

            <button
              type="button"
              className="cpPayBigBtn"
              style={{ marginTop: 14 }}
              onClick={handleAddConfiguredToCart}
            >
              {t("Add to order")} · {fmtKhr(choosingUnitRiel * optQty)}
            </button>
          </div>
        </div>
      )}

      {/* ======================== PAYMENT MODAL ======================== */}
      {showPayModal && (
        <div className="modalBackdrop">
          <div className="cpModalCard">
            <div className="cpCartHeader">
              <h2>{t("Payment")}</h2>
              <button type="button" className="apBtnSmall" onClick={() => setShowPayModal(false)}>
                {t("Close")}
              </button>
            </div>
            {bannerError && <p className="apAlertError" role="alert">{bannerError}</p>}
            {stockWarnings.length > 0 && <p className="apHelper" role="status">
              {locale === "km" ? "ស្តុកមិនគ្រប់គ្រាន់។ អាចបន្តការលក់បាន។" : "Low stock. You can still complete this sale."}
              {" "}{stockWarnings.join(", ")}
            </p>}

            <div className="cpPayTotalBox">
              <div>
                <span>{t("Total (KHR)")}</span>
                <strong>{fmtKhr(totalKhr)}</strong>
              </div>
              <div>
                <span>{t("Total (USD)")}</span>
                <strong>{fmtUsd(totalKhr, exchangeRate)}</strong>
              </div>
            </div>

            {serviceType === "stand" && (orderTable ? <p className="apHelper">
              {locale === "km" ? "តុ" : "Table"} {orderTable.name}
            </p> : <div className="apField">
              <label htmlFor="cashier-stand-number">{locale === "km" ? "លេខស្តង់" : "Stand number"}</label>
              <select id="cashier-stand-number" value={standNumber ?? ""}
                onChange={e => setStandNumber(e.target.value ? Number(e.target.value) : null)}>
                <option value="">{locale === "km" ? "ជ្រើសលេខ" : "Select a free stand"}</option>
                {Array.from({ length: 30 }, (_, i) => i + 1).map(n =>
                  <option key={n} value={n} disabled={busyStands.has(n)}>#{n}</option>)}
              </select>
            </div>)}

            <div className="apField" style={{ marginTop: 12 }}>
              <label>{t("Exchange rate (KHR per $1 USD)")}</label>
              <input
                type="number"
                min="100"
                value={exchangeRate}
                onChange={(e) => setExchangeRate(Math.max(100, Number.parseInt(e.target.value, 10) || 4100))}
              />
            </div>

            {/* Optional discount (Owner PIN required) */}
            <details style={{ marginBottom: 14 }}>
              <summary style={{ cursor: "pointer", fontWeight: 600 }}>
                Optional discount {discountVerified ? `(−${fmtKhr(effectiveDiscountKhr)})` : "(Owner PIN)"}
              </summary>
              <div className="apGrid2" style={{ marginTop: 8 }}>
                <input
                  type="number"
                  min="0"
                  step="100"
                  placeholder="Discount (៛)"
                  value={discountKhr}
                  onChange={(e) => {
                    setDiscountKhr(e.target.value);
                    setDiscountVerified(false);
                  }}
                />
                <div style={{ display: "flex", gap: 6 }}>
                  <input
                    type="password"
                    maxLength={4}
                    placeholder="Owner PIN"
                    value={discountPin}
                    onChange={(e) => setDiscountPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                  />
                  <button type="button" className="apBtnSmall" onClick={() => void handleVerifyDiscountPin()}>
                    OK
                  </button>
                </div>
              </div>
            </details>

            <div className="apChipRow" style={{ marginBottom: 14 }}>
              {enabledPayOptions.map((opt) => (
                <button
                  key={opt.code}
                  type="button"
                  className={payMethod === opt.code ? "apChip active" : "apChip"}
                  onClick={() => setPayMethod(opt.code)}
                >
                  {t(opt.label)}
                </button>
              ))}
            </div>

            {payMethod === "cash" ? (
              <>
                <div className="apChipRow" style={{ marginBottom: 10 }}>
                  {[totalKhr, 10000, 20000, 50000, 100000].map((amt, i) => (
                    <button
                      key={i}
                      type="button"
                      className="apChip"
                      onClick={() => setCashTenderedKhr(String(amt))}
                    >
                      {i === 0 ? "Exact" : fmtKhr(amt)}
                    </button>
                  ))}
                </div>
                <div className="apField">
                  <label>{t("Cash received (៛)")}</label>
                  <input
                    type="number"
                    min="0"
                    step="100"
                    value={cashTenderedKhr}
                    onChange={(e) => setCashTenderedKhr(e.target.value)}
                  />
                </div>
                <div className="cpTotalRow" style={{ marginBottom: 12 }}>
                  <span>{t("Change")}</span>
                  <strong style={{ color: "#166534" }}>{fmtKhr(changeKhr)}</strong>
                </div>
              </>
            ) : (
              <div className="cpKhqrBox">
                {khqrUrl ? (
                  <img src={khqrUrl} alt="KHQR Payment" className="cpKhqrImg" />
                ) : (
                  <p className="apEmptyText">Paste your KHQR image URL below to show it here.</p>
                )}
                <input
                  type="url"
                  placeholder="KHQR image URL"
                  value={khqrUrl}
                  onChange={(e) => {
                    setKhqrUrl(e.target.value);
                    if (typeof window !== "undefined") {
                      window.localStorage.setItem(`hang-kafe-khqr-${businessId}`, e.target.value);
                    }
                  }}
                />
              </div>
            )}

            <button
              type="button"
              className="cpPayBigBtn"
              disabled={payBusy || (payMethod === "cash" && cashPaidNum < totalKhr) ||
                (serviceType === "stand" && !orderTable && (!standNumber || busyStands.has(standNumber)))}
              onClick={() => void handleCompletePayment()}
            >
              {payBusy
                ? "Processing…"
                : payMethod === "khqr"
                  ? t("Confirm money received")
                  : `${locale === "km" ? "បញ្ជាក់ការទូទាត់" : "Complete payment"} · ${fmtKhr(totalKhr)}`}
            </button>
          </div>
        </div>
      )}

      {/* ======================== RECEIPT MODAL ======================== */}
      {receipt && (
        <div className="modalBackdrop">
          <div className="cpModalCard">
            <div style={{ textAlign: "center", marginBottom: 12 }}>
              <h2 style={{ margin: 0 }}>{branchName}</h2>
              <p className="apHelper" style={{ marginTop: 4 }}>
                Order {receipt.orderNumber} · {receipt.standLabel} · Staff: {receipt.staffName}
              </p>
              <p className="apHelper">{new Date(receipt.soldAt).toLocaleString()}</p>
            </div>
            <div className="cpReceiptLines">
              {receipt.items.map((it) => (
                <div key={it.key} className="apProfitRow">
                  <span>
                    {it.quantity}× {it.name}
                    {it.sizeCode ? ` (${it.sizeCode})` : ""}
                  </span>
                  <strong>{fmtKhr(it.unitRiel * it.quantity)}</strong>
                </div>
              ))}
              {receipt.discountKhr > 0 && (
                <div className="apProfitRow">
                  <span>{t("Discount")}</span>
                  <strong>−{fmtKhr(receipt.discountKhr)}</strong>
                </div>
              )}
              <div className="apProfitDivider" />
              <div className="apProfitRow total">
                <span>{t("Total")}</span>
                <strong>{fmtKhr(receipt.totalKhr)}</strong>
              </div>
              <div className="apProfitRow">
                <span>Paid ({receipt.method})</span>
                <strong>{fmtKhr(receipt.paidKhr)}</strong>
              </div>
              <div className="apProfitRow">
                <span>{t("Change")}</span>
                <strong>{fmtKhr(receipt.changeKhr)}</strong>
              </div>
            </div>
            <div className="apGrid2" style={{ marginTop: 16 }}>
              <button type="button" className="apBtnCancel" onClick={() => window.print()}>
                {t("Print receipt")}
              </button>
              <button type="button" className="apBtnSave" onClick={() => { setReceipt(null); setMode("sell"); }}>
                {t("New order")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================== HELD ORDERS MODAL ======================== */}
      {showHeldList && (
        <div className="modalBackdrop">
          <div className="cpModalCard">
            <div className="cpCartHeader">
              <h2>Held orders ({heldOrders.length})</h2>
              <button type="button" className="apBtnSmall" onClick={() => setShowHeldList(false)}>
                {t("Close")}
              </button>
            </div>
            {heldOrders.length === 0 ? (
              <p className="apEmptyText">{t("No held orders.")}</p>
            ) : (
              heldOrders.map((h) => (
                <div key={h.id} className="cpHeldRow">
                  <div>
                    <strong>{h.label}</strong>
                    <div className="cpCartMeta">
                      {h.payload.cart?.length ?? 0} item(s) · {new Date(h.created_at).toLocaleTimeString()}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="apBtnSave"
                    style={{ minHeight: 40, padding: "0 14px" }}
                    onClick={() => void handleResumeHeldOrder(h)}
                  >
                    {t("Resume")}
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ======================== CHANGE PAYMENT TYPE MODAL ======================== */}
      {editingBillOrder && (
        <div className="modalBackdrop">
          <div className="cpModalCard">
            <div className="cpCartHeader">
              <h2>Change payment — {editingBillOrder.receipt_number}</h2>
              <button type="button" className="apBtnSmall" onClick={() => setEditingBillOrder(null)}>
                {t("Close")}
              </button>
            </div>
            <p className="apHelper">
              Requires &ldquo;Can edit bill&rdquo; permission or a 4-digit Owner PIN. Updates Shift
              payment counts automatically.
            </p>
            <div className="apChipRow" style={{ margin: "12px 0" }}>
              {enabledPayOptions.map((opt) => (
                <button
                  key={opt.code}
                  type="button"
                  className={editBillMethod === opt.code ? "apChip active" : "apChip"}
                  onClick={() => setEditBillMethod(opt.code)}
                >
                  {t(opt.label)}
                </button>
              ))}
            </div>
            <div className="apField">
              <label>Reason (optional)</label>
              <input
                type="text"
                placeholder="Customer paid by KHQR instead of cash"
                value={editBillReason}
                onChange={(e) => setEditBillReason(e.target.value)}
              />
            </div>
            <div className="apField">
              <label>Owner PIN (only needed if staff lacks edit-bill permission)</label>
              <input
                type="password"
                maxLength={4}
                placeholder="4-digit Owner PIN"
                value={editBillPin}
                onChange={(e) => setEditBillPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
              />
            </div>
            <div className="apGrid2">
              <button type="button" className="apBtnCancel" onClick={() => setEditingBillOrder(null)}>
                {t("Cancel")}
              </button>
              <button
                type="button"
                className="apBtnSave"
                disabled={payBusy}
                onClick={() => void handleConfirmChangePayment()}
              >
                Save new payment
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================== CANCEL PAID ORDER MODAL ======================== */}
      {cancellingOrder && (
        <div className="modalBackdrop">
          <div className="cpModalCard">
            <h2>Cancel order {cancellingOrder.receipt_number}</h2>
            <p className="apHelper">Owner PIN required to cancel a paid sale.</p>
            <div className="apField" style={{ marginTop: 12 }}>
              <label>Reason</label>
              <input
                type="text"
                placeholder="Customer changed mind, wrong order..."
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
              />
            </div>
            <label className="checkboxRow" style={{ marginTop: 0, marginBottom: 12, color: "#18201b" }}>
              <input
                type="checkbox"
                checked={cancelDrinkMade}
                onChange={(e) => setCancelDrinkMade(e.target.checked)}
              />
              Drink was already made (record as waste instead of returning stock)
            </label>
            <div className="apField">
              <label>Owner 4-digit PIN</label>
              <input
                type="password"
                maxLength={4}
                value={cancelPin}
                onChange={(e) => setCancelPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
              />
            </div>
            <div className="apGrid2">
              <button type="button" className="apBtnCancel" onClick={() => setCancellingOrder(null)}>
                {t("Back")}
              </button>
              <button
                type="button"
                className="apBtnRemove"
                disabled={payBusy}
                onClick={() => void handleConfirmCancelOrder()}
              >
                {t("Confirm cancel")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================== SHIFT & PAYMENT COUNTS MODAL ======================== */}
      {showShiftModal && (
        <div className="modalBackdrop">
          <div className="cpModalCard">
            <div className="cpCartHeader">
              <h2>Shift Working &amp; Payment Counts</h2>
              <button type="button" className="apBtnSmall" onClick={() => setShowShiftModal(false)}>
                {t("Close")}
              </button>
            </div>

            {!shiftStartedAt ? (
              <div style={{ margin: "12px 0", padding: 12, borderRadius: 12, background: "#fef9c3" }}>
                <p style={{ margin: "0 0 8px", fontWeight: 600, color: "#854d0e" }}>
                  No active shift started yet.
                </p>
                <button
                  type="button"
                  className="apBtnSave"
                  style={{ background: accentColor, width: "100%" }}
                  onClick={handleStartShift}
                >
                  {t("Start shift now")}
                </button>
              </div>
            ) : (
              <p className="apHelper" style={{ marginBottom: 10 }}>
                Shift started at {new Date(shiftStartedAt).toLocaleString()}
              </p>
            )}

            <div className="apProfitRow">
              <span>{t("Orders in shift")}</span>
              <strong>{shiftSalesCount}</strong>
            </div>

            {/* Real Backend Payment Type Counts */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(3, 1fr)",
                gap: 8,
                margin: "12px 0",
              }}
            >
              <div style={{ padding: 10, borderRadius: 12, background: "#dcfce7", color: "#166534" }}>
                <small style={{ display: "block", fontWeight: 700 }}>Cash ({paymentStats.cash.count})</small>
                <strong>{fmtKhr(paymentStats.cash.total)}</strong>
              </div>
              <div style={{ padding: 10, borderRadius: 12, background: "#e0e7ff", color: "#3730a3" }}>
                <small style={{ display: "block", fontWeight: 700 }}>KHQR ({paymentStats.khqr.count})</small>
                <strong>{fmtKhr(paymentStats.khqr.total)}</strong>
              </div>
              <div style={{ padding: 10, borderRadius: 12, background: "#f1f5f9", color: "#334155" }}>
                <small style={{ display: "block", fontWeight: 700 }}>Card ({paymentStats.card.count})</small>
                <strong>{fmtKhr(paymentStats.card.total)}</strong>
              </div>
            </div>

            <div className="apProfitRow">
              <span>{t("Cash refunds (voided or refunded sales)")}</span>
              <strong>{fmtKhr(shiftCashRefunds)}</strong>
            </div>
            <div className="apProfitRow">
              <span>{t("Expected cash (opening + cash sales − cash refunds)")}</span>
              <strong>{fmtKhr(shiftExpectedCash)}</strong>
            </div>
            <div className="apField" style={{ marginTop: 12 }}>
              <label>Opening cash (៛)</label>
              <input
                type="number"
                value={openingCash}
                readOnly
              />
            </div>
            <div className="apField">
              <label>{t("Counted cash in drawer (៛)")}</label>
              <input
                type="number"
                value={countedCash}
                onChange={(e) => setCountedCash(e.target.value)}
              />
            </div>
            {countedCash && (
              <div className="apProfitRow total">
                <span>{t("Difference")}</span>
                <strong
                  className={
                    (Number.parseInt(countedCash, 10) || 0) - shiftExpectedCash < 0
                      ? "loss"
                      : "gain"
                  }
                >
                  {fmtKhr((Number.parseInt(countedCash, 10) || 0) - shiftExpectedCash)}
                </strong>
              </div>
            )}
            <div className="apField" style={{ marginTop: 8 }}>
              <label>{t("Notes")}</label>
              <input
                type="text"
                value={shiftNotes}
                onChange={(e) => setShiftNotes(e.target.value)}
              />
            </div>
            <button
              type="button"
              className="apBtnSave"
              style={{ width: "100%", background: accentColor }}
              onClick={() => void handleCloseShift()}
            >
              End shift &amp; save report
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
