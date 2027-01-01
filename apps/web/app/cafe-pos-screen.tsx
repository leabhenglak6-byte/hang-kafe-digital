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
import { usePosRealtime } from "../lib/use-pos-realtime";
import type { DashIngredient, DashRecipe, DashStock } from "./inventory-dashboard";
import { WorkspaceIcon } from "./workspace-icon";
import "./pin-screen.css";
import "./cashier-mobile-nav.css";
import "./product-option-modal.css";
import "./cashier-orders.css";
import "./cashier-cart.css";
import "./payment-modal.css";
import { getEnabledFlowSteps, useOrderFlowSettings } from "./order-flow-settings";
import { useCashierTheme, useSetCashierTheme } from "./cashier-theme";
import type { ProductCardTheme } from "./product-card-theme";
import { useProductCardTheme } from "./use-product-card-theme";
import { receiptPrintStorageKey, type ReceiptPaperWidth } from "./receipt-print-settings-card";
import { useSellLayout } from "./use-sell-layout";
import { CashierLanguageSwitch, cashierText } from "./cashier-language";
import type { Locale } from "@pos/shared";
import type { DiningTableRow } from "./table-management";
import { CashierTablePlan, type TableLayoutUpdate } from "./cashier-table-plan";
import { MenuRequestQueue } from "./menu-request-queue";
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
  printer_id?: string | null;
}

interface PosCustomerOption { id: string; name: string; phone: string | null }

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
  originalUnitRiel?: number;
  priceOverrideBy?: string;
  discountMode?: "fixed" | "percent";
  discountValue?: number;
  discountApprovedBy?: string;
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
    customerId?: string | null;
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
  order_state?: "open" | "completed" | "cancelled";
  delivery_status?: "waiting" | "accepted" | "delivering" | "delivered";
  stand_number: number | null;
  service_type: "stand" | "takeaway";
  customer_name: string | null;
  area: string | null;
  notes: string | null;
  staff_name: string | null;
  total_amount: number;
  paid_amount?: number;
  refunded_amount?: number;
  payment_status?: "paid" | "partial" | "unpaid" | "comp";
  currency: "USD" | "KHR";
  sold_at: string;
  exchange_rate_khr_per_usd?: number;
  sale_payments?: Array<{ method: string; amount: number; currency: "USD" | "KHR" }>;
  items: Array<{
    product_id?: string | null;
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

interface PrinterDestination { id: string; name: string; location: string | null; is_active: boolean }

const AUTO_LOCK_MS = 5 * 60 * 1000; // 5 minutes
const AREAS = ["Indoor", "Outdoor", "Upstairs"] as const;

function categoryIcon(name: string): "coffee" | "tea" | "food" | "grid" {
  const value = name.toLowerCase();
  if (/coffee|espresso|latte|cappuccino|កាហ្វេ/.test(value)) return "coffee";
  if (/tea|matcha|juice|drink|តែ/.test(value)) return "tea";
  if (/food|cake|bread|snack|bakery|pastry|dessert|croissant|sandwich|muffin|cookie|donut|បង្អែម/.test(value)) return "food";
  return "grid";
}

function fmtKhr(amount: number): string {
  return `${Math.round(amount).toLocaleString("en-US")} ៛`;
}

function fmtUsd(khr: number, rate: number): string {
  const safeRate = rate > 0 ? rate : 4100;
  return `$${(khr / safeRate).toFixed(2)}`;
}

function formatStaffDisplayName(name: string): string {
  return name.trim().split(/\s+/).map(part => part ? part[0].toLocaleUpperCase() + part.slice(1) : "").join(" ");
}

function formatWaitTime(soldAtIso: string, nowMs: number): { label: string; minutes: number } {
  const diffSec = Math.max(0, Math.floor((nowMs - Date.parse(soldAtIso)) / 1000));
  const minutes = Math.floor(diffSec / 60);
  const seconds = diffSec % 60;
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const restMinutes = minutes % 60;
  const label = days ? `${days}d ${hours}h` : hours ? `${hours}h ${restMinutes}m` : minutes ? `${minutes}m` : `${seconds}s`;
  return {
    label,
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
  const setCashierTheme = useSetCashierTheme();
  const sellLayout = useSellLayout(businessId);
  // Schema / POS backend state
  const [posSchemaReady, setPosSchemaReady] = useState(true);
  const [staffList, setStaffList] = useState<StaffPinRow[]>([]);
  const [heldOrders, setHeldOrders] = useState<HeldOrderRow[]>([]);
  const [orders, setOrders] = useState<OrderCardRow[]>([]);
  const [printerDestinations, setPrinterDestinations] = useState<PrinterDestination[]>([]);
  const [ticketPrintOrder, setTicketPrintOrder] = useState<OrderCardRow | null>(null);
  const [ticketPrintPrinterId, setTicketPrintPrinterId] = useState<string | null>(null);
  const [receiptReprintOrder, setReceiptReprintOrder] = useState<OrderCardRow | null>(null);
  const [receiptPaperWidth, setReceiptPaperWidth] = useState<ReceiptPaperWidth>("80mm");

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
  const orderFlow = useOrderFlowSettings(businessId);
  const enabledFlowSteps = useMemo(() => getEnabledFlowSteps(orderFlow), [orderFlow]);
  const visibleOrderFilters = useMemo(
    () => (["all", ...enabledFlowSteps, ...(orderFlow.cancelled ? (["cancelled"] as const) : [])] as const),
    [enabledFlowSteps, orderFlow.cancelled],
  );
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
  const [orderFilter, setOrderFilter] = useState<"all" | "waiting" | "preparing" | "ready" | "served" | "cancelled">("all");
  const [orderScope, setOrderScope] = useState<"active" | "inactive" | "all">("active");
  const [orderDateFilter, setOrderDateFilter] = useState<"all" | "today" | "yesterday" | "week">("all");
  const [orderItemDone, setOrderItemDone] = useState<Record<string, number>>(() => {
    if (typeof window === "undefined") return {};
    try {
      const raw = window.localStorage.getItem(`hangkafe:order-item-done:${businessId}`);
      return raw ? (JSON.parse(raw) as Record<string, number>) : {};
    } catch {
      return {};
    }
  });
  const updateOrderItemDone = (key: string, nextCount: number) => {
    setOrderItemDone((current) => {
      const next = { ...current };
      if (nextCount <= 0) delete next[key];
      else next[key] = nextCount;
      try {
        window.localStorage.setItem(`hangkafe:order-item-done:${businessId}`, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };
  const [orderView, setOrderView] = useState<"list" | "cards">("list");
  const [showComboBuilder, setShowComboBuilder] = useState(false);
  const [comboDrinkId, setComboDrinkId] = useState("");
  const [comboBakeryId, setComboBakeryId] = useState("");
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
  const [showTableAssignment, setShowTableAssignment] = useState(false);
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [customerOptions, setCustomerOptions] = useState<PosCustomerOption[]>([]);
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
        setCustomerId(draft.customerId ?? null);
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
      if (cart.length) window.localStorage.setItem(draftKey, JSON.stringify({ cart, serviceType, standNumber, orderTable, customerId, customerName, orderNote, area }));
      else window.localStorage.removeItem(draftKey);
    } catch { setBannerError("This device cannot save the order locally."); }
  }, [draftReady, draftKey, cart, serviceType, standNumber, orderTable, customerId, customerName, orderNote, area]);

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
  const [cartExpanded, setCartExpanded] = useState(true);
  const [cartActionMenuKey, setCartActionMenuKey] = useState<string | null>(null);
  const [customerDropdownOpen, setCustomerDropdownOpen] = useState(false);

  // Payment modal
  const [paymentTypes, setPaymentTypes] = useState<PaymentTypeRow[]>([]);
  const [showPayModal, setShowPayModal] = useState(false);
  const [stockWarnings, setStockWarnings] = useState<string[]>([]);
  const [payMethod, setPayMethod] = useState<PaymentMethodCode>("cash");
  const [splitPayment, setSplitPayment] = useState(false);
  const [splitAmounts, setSplitAmounts] = useState<Partial<Record<PaymentMethodCode, string>>>({});
  const [partialPayment, setPartialPayment] = useState(false);
  const [partialAmount, setPartialAmount] = useState("");
  const [compSale, setCompSale] = useState(false);
  const [compReason, setCompReason] = useState("");
  const [compPin, setCompPin] = useState("");
  const [compApprovedBy, setCompApprovedBy] = useState("");
  const [creditSale, setCreditSale] = useState(false);
  const [creditReason, setCreditReason] = useState("");
  const [creditPin, setCreditPin] = useState("");
  const [creditApprovedBy, setCreditApprovedBy] = useState("");

  // Change payment type on closed bill modal
  const [editingBillOrder, setEditingBillOrder] = useState<OrderCardRow | null>(null);
  const [editBillMethod, setEditBillMethod] = useState<PaymentMethodCode>("khqr");
  const [editBillReason, setEditBillReason] = useState("");
  const [editBillPin, setEditBillPin] = useState("");
  const [balanceOrder, setBalanceOrder] = useState<OrderCardRow | null>(null);
  const [balanceMethod, setBalanceMethod] = useState<PaymentMethodCode>("cash");
  const [balanceAmount, setBalanceAmount] = useState("");
  const [refundOrder, setRefundOrder] = useState<OrderCardRow | null>(null);
  const [refundAmount, setRefundAmount] = useState("");
  const [refundMethod, setRefundMethod] = useState<PaymentMethodCode>("cash");
  const [refundReason, setRefundReason] = useState("");
  const [refundPin, setRefundPin] = useState("");
  const [exchangeRate, setExchangeRate] = useState(defaultExchangeRate || 4100);
  const [cashTenderedKhr, setCashTenderedKhr] = useState("");
  const [discountKhr, setDiscountKhr] = useState("0");
  const [discountMode, setDiscountMode] = useState<"fixed" | "percent">("fixed");
  const [discountPin, setDiscountPin] = useState("");
  const [discountVerified, setDiscountVerified] = useState(false);
  const [discountApprovedBy, setDiscountApprovedBy] = useState("");
  const [itemDiscountTarget, setItemDiscountTarget] = useState<PosCartItem | null>(null);
  const [itemDiscountMode, setItemDiscountMode] = useState<"fixed" | "percent">("percent");
  const [itemDiscountValue, setItemDiscountValue] = useState("");
  const [itemDiscountPin, setItemDiscountPin] = useState("");
  const [promotionProductId, setPromotionProductId] = useState("");
  const [priceOverrideItem, setPriceOverrideItem] = useState<PosCartItem | null>(null);
  const [priceOverrideAmount, setPriceOverrideAmount] = useState("");
  const [priceOverridePin, setPriceOverridePin] = useState("");
  useEffect(() => {
    if (sellLayout.enableDiscounts) return;
    setDiscountKhr("0"); setDiscountVerified(false); setDiscountApprovedBy(""); setPromotionProductId("");
    setCart(current => current.map(item => ({ ...item, discountMode: undefined, discountValue: undefined, discountApprovedBy: undefined })));
  }, [sellLayout.enableDiscounts]);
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

  useEffect(() => {
    const saved = window.localStorage.getItem(receiptPrintStorageKey(businessId));
    if (saved === "58mm" || saved === "80mm" || saved === "A4") setReceiptPaperWidth(saved);
  }, [businessId]);

  useEffect(() => {
    let active = true;
    const loadTheme = async () => {
      const client = getSupabaseBrowserClient();
      if (!client) return;
      const { data, error } = await client.from("businesses").select("cashier_theme_color").eq("id", businessId).single();
      if (active && !error && /^#[0-9a-fA-F]{6}$/.test(data?.cashier_theme_color ?? "")) setCashierTheme(data.cashier_theme_color);
    };
    void loadTheme();
    return () => { active = false; };
  }, [businessId, setCashierTheme]);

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

    const saleSelect = "id, receipt_number, status, order_status, order_state, delivery_status, stand_number, service_type, dining_table_id, table_flow, dining_table: dining_tables!sales_dining_table_id_fkey(name), customer_name, area, notes, staff_name, total_amount, paid_amount, refunded_amount, payment_status, currency, exchange_rate_khr_per_usd, sold_at, sale_items (product_id, product_name, quantity, unit_amount, line_total_amount, size_code, options_json), sale_payments (method, amount, currency)";
    const [staffRes, heldRes, salesRes, servedRes, cancelledRes, ptRes, printerRes, customerRes] = await Promise.all([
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
          "id, receipt_number, status, order_status, order_state, delivery_status, stand_number, service_type, dining_table_id, table_flow, dining_table: dining_tables!sales_dining_table_id_fkey(name), customer_name, area, notes, staff_name, total_amount, paid_amount, refunded_amount, payment_status, currency, exchange_rate_khr_per_usd, sold_at, sale_items (product_id, product_name, quantity, unit_amount, line_total_amount, size_code, options_json), sale_payments (method, amount, currency)",
        )
        .eq("branch_id", branchId)
        .neq("status", "voided")
        .neq("order_status", "served")
        .order("sold_at", { ascending: true })
        .limit(1000),
      supabase.from("sales")
        .select("id, receipt_number, status, order_status, order_state, delivery_status, stand_number, service_type, dining_table_id, table_flow, dining_table: dining_tables!sales_dining_table_id_fkey(name), customer_name, area, notes, staff_name, total_amount, paid_amount, refunded_amount, payment_status, currency, exchange_rate_khr_per_usd, sold_at, sale_items (product_id, product_name, quantity, unit_amount, line_total_amount, size_code, options_json), sale_payments (method, amount, currency)")
        .eq("branch_id", branchId).neq("status", "voided").eq("order_status", "served")
        .order("sold_at", { ascending: false }).limit(80),
      supabase.from("sales")
        .select("id, receipt_number, status, order_status, order_state, delivery_status, stand_number, service_type, dining_table_id, table_flow, dining_table: dining_tables!sales_dining_table_id_fkey(name), customer_name, area, notes, staff_name, total_amount, paid_amount, refunded_amount, payment_status, currency, exchange_rate_khr_per_usd, sold_at, sale_items (product_id, product_name, quantity, unit_amount, line_total_amount, size_code, options_json), sale_payments (method, amount, currency)")
        .eq("branch_id", branchId).eq("status", "voided").order("sold_at", { ascending: false }).limit(80),
      supabase
        .from("payment_types")
        .select("id, code, label, is_enabled")
        .eq("business_id", businessId)
        .order("sort_order"),
      supabase.from("business_printers").select("id, name, location, is_active")
        .eq("business_id", businessId).order("name"),
      supabase.from("customers").select("id, name, phone").eq("business_id", businessId)
        .eq("is_active", true).order("name").limit(250),
    ]);

    if (!printerRes.error) setPrinterDestinations((printerRes.data ?? []) as PrinterDestination[]);
    if (!customerRes.error) setCustomerOptions((customerRes.data ?? []) as PosCustomerOption[]);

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
    const loadedIds = new Set([...(salesRes.data ?? []), ...(servedRes.data ?? []), ...(cancelledRes.data ?? [])].map(row => String(row.id)));
    const missingIds = (occupiedTables ?? []).map(row => String(row.current_sale_id)).filter(id => !loadedIds.has(id));
    const extra = missingIds.length ? await supabase.from("sales").select(saleSelect)
      .eq("branch_id", branchId).in("id", missingIds) : { data: [] };

    const mappedOrders: OrderCardRow[] = ([...(salesRes.data ?? []), ...(servedRes.data ?? []), ...(cancelledRes.data ?? []), ...(extra.data ?? [])] as Array<Record<string, unknown>>).map(
      (row) => ({
        id: String(row.id),
        receipt_number: String(row.receipt_number),
        status: String(row.status),
        order_status: (row.order_status as OrderCardRow["order_status"]) ?? "waiting",
        order_state: (row.order_state as OrderCardRow["order_state"]) ?? "completed",
        delivery_status: (row.delivery_status as OrderCardRow["delivery_status"]) ?? "waiting",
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
        paid_amount: row.paid_amount != null
          ? Number(row.paid_amount)
          : row.payment_status === "paid" || row.payment_status === "comp"
            ? Number(row.total_amount ?? 0)
            : 0,
        refunded_amount: Number(row.refunded_amount ?? 0),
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
    if (!ticketPrintOrder && !receiptReprintOrder) return;
    const clearPrintView = () => { setTicketPrintOrder(null); setTicketPrintPrinterId(null); setReceiptReprintOrder(null); };
    window.addEventListener("afterprint", clearPrintView);
    return () => window.removeEventListener("afterprint", clearPrintView);
  }, [ticketPrintOrder, receiptReprintOrder]);

  const loadTables = useCallback(async () => {
      const client = getSupabaseBrowserClient();
      if (!client) return;
      const { data, error } = await client.from("dining_tables")
        .select("*")
        .eq("branch_id", branchId).eq("is_active", true).order("group_name").order("name");
      setTableError(error?.message ?? "");
      if (!error) setDiningTables((data ?? []) as DiningTableRow[]);
  }, [branchId]);

  usePosRealtime(businessId, () => {
    void loadPosData();
    void onAfterSale();
    if (mode === "tables") void loadTables();
  });
  useEffect(() => { if (mode === "tables") void loadTables(); }, [mode, loadTables]);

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
  const upsellProducts = useMemo(() => {
    const inCart = new Set(cart.map(item => item.productId));
    return products.filter(product => {
      const categoryName = categories.find(category => category.id === product.category_id)?.name ?? "";
      return product.is_available && !inCart.has(product.id) && /pastry|bakery|bread|cake|dessert|snack|sandwich/i.test(`${categoryName} ${product.name}`);
    }).slice(0, 3);
  }, [products, categories, cart]);

  // Order totals: item discounts and promotions reduce their own lines first,
  // then the optional order discount is allocated across the remaining lines.
  const subtotalKhr = useMemo(() => cart.reduce((sum, item) => sum + item.unitRiel * item.quantity, 0), [cart]);
  const itemDiscountsKhr = useMemo(() => cart.map(item => {
    const gross = item.unitRiel * item.quantity;
    const value = Math.max(0, Number(item.discountValue) || 0);
    const amount = item.discountMode === "percent"
      ? Math.round(gross * Math.min(100, value) / 100) : Math.min(gross, Math.round(value));
    return Math.min(gross, amount);
  }), [cart]);
  const promotionDiscountsKhr = useMemo(() => cart.map((item, index) => {
    const gross = item.unitRiel * item.quantity;
    const promotion = item.productId === promotionProductId && item.quantity >= 2
      ? Math.floor(item.quantity / 2) * item.unitRiel : 0;
    return Math.min(Math.max(0, gross - itemDiscountsKhr[index]), promotion);
  }), [cart, promotionProductId, itemDiscountsKhr]);
  const lineDiscountsBeforeOrder = cart.map((_, index) => itemDiscountsKhr[index] + promotionDiscountsKhr[index]);
  const promotionItems = cart.filter(item => item.productId === promotionProductId);
  const promotionFreeQty = promotionItems.reduce((sum, item) => sum + Math.floor(item.quantity / 2), 0);
  const promotionDiscountKhr = promotionDiscountsKhr.reduce((sum, amount) => sum + amount, 0);
  const itemDiscountTotalKhr = itemDiscountsKhr.reduce((sum, amount) => sum + amount, 0);
  const orderDiscountBaseKhr = Math.max(0, subtotalKhr - lineDiscountsBeforeOrder.reduce((sum, amount) => sum + amount, 0));
  const requestedOrderDiscountKhr = discountMode === "percent"
    ? Math.round(orderDiscountBaseKhr * Math.min(100, Math.max(0, Number.parseFloat(discountKhr) || 0)) / 100)
    : Math.max(0, Number.parseInt(discountKhr, 10) || 0);
  const manualDiscountKhr = sellLayout.enableDiscounts && discountVerified
    ? Math.min(orderDiscountBaseKhr, requestedOrderDiscountKhr) : 0;
  const lastDiscountableIndex = cart.reduce((last, item, index) =>
    item.unitRiel * item.quantity > lineDiscountsBeforeOrder[index] ? index : last, -1);
  const globalDiscountAllocations = cart.map((item, index) => {
    const remaining = Math.max(0, item.unitRiel * item.quantity - lineDiscountsBeforeOrder[index]);
    const allocatedBefore = cart.slice(0, index).reduce((sum, beforeItem, beforeIndex) => {
      const beforeRemaining = Math.max(0, beforeItem.unitRiel * beforeItem.quantity - lineDiscountsBeforeOrder[beforeIndex]);
      return sum + (orderDiscountBaseKhr > 0 ? Math.floor(manualDiscountKhr * beforeRemaining / orderDiscountBaseKhr) : 0);
    }, 0);
    const share = index === lastDiscountableIndex ? manualDiscountKhr - allocatedBefore
      : orderDiscountBaseKhr > 0 ? Math.floor(manualDiscountKhr * remaining / orderDiscountBaseKhr) : 0;
    return Math.min(remaining, Math.max(0, share));
  });
  const effectiveDiscountKhr = Math.min(subtotalKhr, lineDiscountsBeforeOrder.reduce((sum, amount) => sum + amount, 0) + manualDiscountKhr);
  const totalKhr = Math.max(0, subtotalKhr - effectiveDiscountKhr);
  const customerLabel = customerName.trim() || "Walk-in Guest";
  const hasCreditCustomer = customerName.trim().length > 0 && customerName.trim().toLowerCase() !== "walk-in guest";
  const cashPaidNum = Math.max(0, Number.parseInt(cashTenderedKhr, 10) || 0);
  const changeKhr = Math.max(0, cashPaidNum - totalKhr);

  const notifyTelegram = async (action: "order_submitted" | "payment_received", receiptNumber: string, amountKhr: number) => {
    const client = getSupabaseBrowserClient();
    if (!client) return;
    const { data } = await client.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;
    try {
      await fetch("/api/telegram/notify", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ businessId, action, receipt: receiptNumber, amountKhr }) });
    } catch { /* Alerts never block a completed cashier action. */ }
  };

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

  const handleRecordBalancePayment = async () => {
    if (!balanceOrder) return;
    const amount = Math.max(0, Number.parseInt(balanceAmount, 10) || 0);
    const due = Math.max(0, balanceOrder.total_amount - (balanceOrder.paid_amount ?? 0));
    if (amount <= 0 || amount > due) { setBannerError(`Payment must be between 1 and ${fmtKhr(due)}.`); return; }
    const client = getSupabaseBrowserClient();
    if (!client) return;
    setPayBusy(true); setBannerError("");
    const { data, error } = await client.rpc("record_sale_payment", {
      p_sale_id: balanceOrder.id, p_method: balanceMethod, p_amount: amount, p_reference: null,
    });
    setPayBusy(false);
    if (error || !(data as { ok?: boolean })?.ok) { setBannerError(error?.message ?? (data as { error?: string })?.error ?? "Could not record payment."); return; }
    if (ingredientSchemaReady) {
      const { data: deductionRows, error: deductionCheckError } = await client.from("ingredient_movements").select("id")
        .eq("reference_sale_id", balanceOrder.id).eq("movement_type", "sale_deduction").limit(1);
      if (deductionCheckError) setBannerError(`Payment recorded. Check stock deduction manually: ${deductionCheckError.message}`);
      else if (!deductionRows?.length) {
        const { error: deductionError } = await client.rpc("deduct_ingredients_for_sale", { p_sale_id: balanceOrder.id });
        if (deductionError) setBannerError(`Payment recorded. Stock deduction needs review: ${deductionError.message}`);
      }
    }
    // Auto-clear table once the order is fully paid
    if (amount >= due) {
      let tableCleared = false;
      if (balanceOrder.dining_table_id) {
        const { error: clearErr } = await client
          .from("dining_tables")
          .update({ status: "free", current_sale_id: null })
          .eq("id", balanceOrder.dining_table_id)
          .eq("business_id", businessId);
        if (!clearErr) tableCleared = true;
      } else {
        const { data: clearedRows } = await client
          .from("dining_tables")
          .update({ status: "free", current_sale_id: null })
          .eq("current_sale_id", balanceOrder.id)
          .eq("business_id", businessId)
          .select("id");
        if (clearedRows?.length) tableCleared = true;
      }
      void notifyTelegram("payment_received", balanceOrder.receipt_number, amount);
      setBalanceOrder(null);
      setBalanceAmount("");
      setBannerOk(
        tableCleared
          ? (locale === "km" ? "បានបង់ប្រាក់រួចរាល់ និងសម្អាតតុស្វ័យប្រវត្តិ។" : "Payment completed and table cleared automatically.")
          : (locale === "km" ? "បានបង់ប្រាក់រួចរាល់។" : "Payment completed."),
      );
      await Promise.all([loadPosData(), onAfterSale()]);
      return;
    }
    void notifyTelegram("payment_received", balanceOrder.receipt_number, amount);
    setBalanceOrder(null); setBalanceAmount(""); setBannerOk("Payment recorded against the order balance.");
    await Promise.all([loadPosData(), onAfterSale()]);
  };

  const handleRefundPayment = async () => {
    if (!refundOrder) return;
    const amount = Math.max(0, Number.parseInt(refundAmount, 10) || 0);
    const refundable = Math.max(0, (refundOrder.paid_amount ?? refundOrder.total_amount) - (refundOrder.refunded_amount ?? 0));
    if (amount <= 0 || amount > refundable || !refundReason.trim() || !/^\d{4}$/.test(refundPin)) {
      setBannerError(`Enter a reason, Owner PIN, and a refund up to ${fmtKhr(refundable)}.`); return;
    }
    const client = getSupabaseBrowserClient();
    if (!client) return;
    setPayBusy(true); setBannerError("");
    const { data, error } = await client.rpc("refund_sale_payment", {
      p_sale_id: refundOrder.id, p_amount: amount, p_method: refundMethod,
      p_reason: refundReason.trim(), p_owner_pin: refundPin,
    });
    setPayBusy(false);
    if (error || !(data as { ok?: boolean })?.ok) { setBannerError(error?.message ?? (data as { error?: string })?.error ?? "Could not process refund."); return; }
    setRefundOrder(null); setRefundAmount(""); setRefundReason(""); setRefundPin("");
    setBannerOk(`Refund recorded: ${fmtKhr(amount)}.`);
    await Promise.all([loadPosData(), onAfterSale()]);
  };

  const enabledPayOptions = useMemo(() => {
    // Store credit is handled by the Owner-approved customer credit workflow, not as cash already received.
    const enabled = paymentTypes.filter((p) => p.is_enabled && p.code !== "store_credit");
    if (enabled.length > 0) return enabled.map((p) => ({ code: p.code, label: p.label }));
    return DEFAULT_PAYMENT_TYPES.slice(0, 3);
  }, [paymentTypes]);
  const splitAllocatedKhr = enabledPayOptions.reduce((sum, option) => sum + Math.max(0, Number.parseInt(splitAmounts[option.code] ?? "0", 10) || 0), 0);
  const splitCashAllocationKhr = Math.max(0, Number.parseInt(splitAmounts.cash ?? "0", 10) || 0);
  const plannedPaymentKhr = compSale || creditSale ? 0 : partialPayment
    ? Math.min(totalKhr, Math.max(0, Number.parseInt(partialAmount, 10) || 0)) : totalKhr;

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

  const handleAddCombo = () => {
    const drink = products.find(product => product.id === comboDrinkId && product.is_available);
    const bakery = products.find(product => product.id === comboBakeryId && product.is_available);
    if (!drink || !bakery) { setBannerError("Choose an available drink and bakery item for the combo."); return; }
    const createComboLine = (product: PosProduct): PosCartItem => {
      const size = productSizes.filter(item => item.product_id === product.id && item.is_active)
        .sort((a, b) => SIZE_CODES.indexOf(a.size_code) - SIZE_CODES.indexOf(b.size_code))[0];
      return {
        key: generateId(), productId: product.id, name: product.name, nameKm: product.name_km,
        sizeCode: size?.size_code ?? null, sweetness: 50, milkName: "Regular", addonNames: [],
        unitRiel: toRiel(size?.unit_amount ?? product.unit_amount, product.currency), quantity: 1,
        note: "Combo package",
      };
    };
    setCart(current => [...current, createComboLine(drink), createComboLine(bakery)]);
    setShowComboBuilder(false); setBannerError(""); setBannerOk(`Combo added: ${drink.name} + ${bakery.name}.`);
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
        : customerLabel;
    const { error } = await supabase.from("held_orders").insert({
      business_id: businessId,
      branch_id: branchId,
      label,
      staff_name: activeStaff?.name ?? null,
      payload: { cart, serviceType, standNumber, orderTable, customerId, customerName, orderNote, area },
    });
    if (error) {
      setBannerError(error.message);
      return;
    }
    setCart([]);
    setStandNumber(null);
    setOrderTable(null);
    setCustomerId(null);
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
    setCustomerId(row.payload.customerId ?? null);
    setCustomerName(row.payload.customerName ?? "");
    setOrderNote(row.payload.orderNote ?? "");
    setArea(row.payload.area ?? "Indoor");
    await supabase.from("held_orders").delete().eq("id", row.id);
    setShowHeldList(false);
    await loadPosData();
  };

  const handleMergeHeldOrder = async (row: HeldOrderRow) => {
    if (!cart.length) { await handleResumeHeldOrder(row); return; }
    const client = getSupabaseBrowserClient();
    if (!client) return;
    const { error } = await client.from("held_orders").delete().eq("id", row.id).eq("branch_id", branchId);
    if (error) { setBannerError(error.message); return; }
    setCart(current => [...current, ...(row.payload.cart ?? []).map(item => ({ ...item, key: generateId() }))]);
    setShowHeldList(false); setBannerOk(`Merged ${row.label} into the current order.`);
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
      setDiscountApprovedBy("");
      return;
    }
    setDiscountVerified(true);
    const ownerName = (data as { owner_name?: string }).owner_name ?? "Owner";
    setDiscountApprovedBy(ownerName);
    setBannerOk(`Discount approved by ${ownerName}.`);
  };

  const handleApplyItemDiscount = async () => {
    if (!itemDiscountTarget) return;
    const amount = Math.max(0, Number.parseFloat(itemDiscountValue) || 0);
    if (amount <= 0) {
      setCart(current => current.map(item => item.key === itemDiscountTarget.key
        ? { ...item, discountMode: undefined, discountValue: undefined, discountApprovedBy: undefined } : item));
      setItemDiscountTarget(null);
      return;
    }
    if (itemDiscountMode === "percent" && amount > 100) { setBannerError("Item discount percent must be 100 or less."); return; }
    const client = getSupabaseBrowserClient();
    if (!client) return;
    const { data, error } = await client.rpc("verify_owner_pin", { p_business_id: businessId, p_pin: itemDiscountPin });
    if (error || !(data as { ok?: boolean })?.ok) { setBannerError("Invalid Owner PIN for item discount."); return; }
    const approvedBy = (data as { owner_name?: string }).owner_name ?? "Owner";
    setCart(current => current.map(item => item.key === itemDiscountTarget.key
      ? { ...item, discountMode: itemDiscountMode, discountValue: amount, discountApprovedBy: approvedBy } : item));
    setItemDiscountTarget(null); setItemDiscountPin(""); setItemDiscountValue("");
    setBannerError(""); setBannerOk(`Item discount approved by ${approvedBy}.`);
  };

  const handleApproveComp = async () => {
    if (!compReason.trim()) { setBannerError("Enter a reason for the no-charge sale."); return; }
    const client = getSupabaseBrowserClient();
    if (!client) return;
    const { data, error } = await client.rpc("verify_owner_pin", { p_business_id: businessId, p_pin: compPin });
    if (error || !(data as { ok?: boolean })?.ok) { setBannerError("Invalid Owner PIN for no-charge sale."); setCompApprovedBy(""); return; }
    setCompApprovedBy((data as { owner_name?: string }).owner_name ?? "Owner");
    setBannerOk("No-charge sale approved."); setBannerError("");
  };

  const handleApproveCredit = async () => {
    if (!hasCreditCustomer || !creditReason.trim()) { setBannerError("Select a named customer and enter a credit reason."); return; }
    const client = getSupabaseBrowserClient();
    if (!client) return;
    const { data, error } = await client.rpc("verify_owner_pin", { p_business_id: businessId, p_pin: creditPin });
    if (error || !(data as { ok?: boolean })?.ok) { setBannerError("Invalid Owner PIN for customer credit."); setCreditApprovedBy(""); return; }
    setCreditApprovedBy((data as { owner_name?: string }).owner_name ?? "Owner"); setBannerError(""); setBannerOk("Customer credit approved.");
  };

  const handleSavePriceOverride = async () => {
    if (!priceOverrideItem) return;
    const amount = Number.parseInt(priceOverrideAmount, 10);
    if (!Number.isFinite(amount) || amount < 0) { setBannerError("Enter a valid price in KHR."); return; }
    const client = getSupabaseBrowserClient();
    if (!client) return;
    const { data, error } = await client.rpc("verify_owner_pin", { p_business_id: businessId, p_pin: priceOverridePin });
    if (error || !(data as { ok?: boolean })?.ok) { setBannerError("Invalid Owner PIN for price override."); return; }
    const ownerName = (data as { owner_name?: string }).owner_name ?? "Owner";
    setCart(current => current.map(item => item.key === priceOverrideItem.key ? {
      ...item, originalUnitRiel: item.originalUnitRiel ?? item.unitRiel, unitRiel: amount, priceOverrideBy: ownerName,
    } : item));
    setPriceOverrideItem(null); setPriceOverridePin(""); setPriceOverrideAmount(""); setBannerError("");
    setBannerOk(`Price override approved by ${ownerName}.`);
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

  const submitUnpaidOrder = async () => {
    if (payLockRef.current || payBusy || cart.length === 0) return;
    payLockRef.current = true;
    setPayBusy(true);
    setBannerError("");
    setBannerOk("");
    try {
      setStockWarnings(await checkCartStock());
      let submitStandNumber = standNumber;
      if (serviceType === "stand" && !orderTable && (!standNumber || busyStands.has(standNumber))) {
        const freeStand = Array.from({ length: 30 }, (_, index) => index + 1).find(number => !busyStands.has(number));
        if (!freeStand) throw new Error("No free stand number is available.");
        submitStandNumber = freeStand;
        setStandNumber(freeStand);
      }
      const client = getSupabaseBrowserClient();
      if (!client) throw new Error("Connection unavailable. Your order is still saved on this device.");
      const clientTxId = generateId();
      const deviceId = getDeviceId();
      const orderNumber = formatReceiptNumber(branchCode, orders.length + 1);
      const { data: sale, error: saleError } = await client.from("sales").insert({
        client_tx_id: clientTxId,
        idempotency_key: createIdempotencyKey(deviceId, clientTxId),
        business_id: businessId,
        branch_id: branchId,
        device_id: deviceId,
        cashier_user_id: userId,
        receipt_number: orderNumber,
        status: "completed",
        order_state: "open",
        order_status: "waiting",
        delivery_status: "waiting",
        stand_number: serviceType === "stand" && !orderTable ? submitStandNumber : null,
        dining_table_id: serviceType === "stand" ? orderTable?.id ?? null : null,
        table_flow: true,
        service_type: serviceType,
        customer_id: customerId,
        customer_name: customerLabel,
        area: serviceType === "stand" ? area : null,
        staff_id: activeStaff?.id ?? null,
        staff_name: activeStaff?.name ?? null,
        currency: "KHR",
        exchange_rate_khr_per_usd: exchangeRate,
        subtotal_amount: subtotalKhr,
        discount_amount: effectiveDiscountKhr,
        promotion_label: promotionDiscountKhr > 0 && promotionItems[0] ? `Buy 1 Get 1: ${promotionItems[0].name}` : null,
        tax_rate_bps: 0,
        tax_amount: 0,
        total_amount: totalKhr,
        paid_amount: 0,
        payment_status: "unpaid",
        notes: [orderNote.trim(), manualDiscountKhr > 0 ? `ORDER DISCOUNT approved by ${discountApprovedBy || "Owner"}` : ""].filter(Boolean).join(" | ") || null,
      }).select("id").single();
      if (saleError || !sale) throw saleError ?? new Error("Could not save the order.");
      const { error: itemsError } = await client.from("sale_items").insert(cart.map((item, index) => {
        const gross = item.unitRiel * item.quantity;
        const discountAmount = Math.min(gross, lineDiscountsBeforeOrder[index] + globalDiscountAllocations[index]);
        return {
          sale_id: sale.id,
          business_id: businessId,
          product_id: item.productId,
          product_name: item.sizeCode ? `${item.name} (${item.sizeCode})` : item.name,
          quantity: item.quantity,
          unit_amount: item.unitRiel,
          discount_amount: discountAmount,
          line_total_amount: Math.max(0, gross - discountAmount),
          original_unit_amount: item.originalUnitRiel ?? null,
          price_override_by: item.priceOverrideBy ?? null,
          size_code: item.sizeCode,
          options_json: { sweetness: item.sweetness, milkName: item.milkName, addonNames: item.addonNames, note: item.note,
            itemDiscount: item.discountValue ? { mode: item.discountMode, value: item.discountValue, approvedBy: item.discountApprovedBy } : undefined },
        };
      }));
      if (itemsError) throw itemsError;
      void notifyTelegram("order_submitted", orderNumber, totalKhr);
      window.localStorage.removeItem(draftKey);
      setCart([]); setStandNumber(null); setOrderTable(null); setShowTableAssignment(false);
      setCustomerId(null); setCustomerName(""); setOrderNote(""); setPromotionProductId("");
      setDiscountKhr("0"); setDiscountVerified(false); setDiscountApprovedBy(""); setMobileCartOpen(false);
      setMode("sell");
      setBannerOk(`Order ${orderNumber} submitted · Unpaid · Pending kitchen. Start a new order whenever you’re ready.`);
      await Promise.all([loadPosData(), onAfterSale()]);
    } catch (error) {
      setBannerError(formatPosError(error, "Could not submit this order."));
    } finally {
      setPayBusy(false);
      payLockRef.current = false;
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
    const paymentRows = compSale || creditSale ? [] : splitPayment
      ? enabledPayOptions.map(option => ({ method: option.code, amount: Math.max(0, Number.parseInt(splitAmounts[option.code] ?? "0", 10) || 0) })).filter(row => row.amount > 0)
      : [{ method: payMethod, amount: plannedPaymentKhr }].filter(row => row.amount > 0);
    const allocatedKhr = paymentRows.reduce((sum, row) => sum + row.amount, 0);
    const cashAllocationKhr = paymentRows.filter(row => row.method === "cash").reduce((sum, row) => sum + row.amount, 0);
    if (serviceType === "stand" && !orderTable && (!standNumber || busyStands.has(standNumber))) {
      setBannerError("Choose an available stand number.");
      return;
    }
    if (compSale && (!compApprovedBy || !compReason.trim())) {
      setBannerError("Owner approval and a reason are required for a no-charge sale."); return;
    }
    if (creditSale && (!creditApprovedBy || !creditReason.trim() || !hasCreditCustomer)) {
      setBannerError("Choose a named customer (not Walk-in Guest), enter a reason, and get Owner approval for credit."); return;
    }
    if (partialPayment && !compSale && (plannedPaymentKhr <= 0 || plannedPaymentKhr > totalKhr)) {
      setBannerError("Enter a payment amount greater than zero and no more than the order total."); return;
    }
    if (!compSale && splitPayment && allocatedKhr !== plannedPaymentKhr) {
      setBannerError(`Split amounts must equal ${fmtKhr(plannedPaymentKhr)}.`);
      return;
    }
    if (!compSale && (splitPayment ? cashAllocationKhr > 0 : payMethod === "cash") && cashPaidNum < (splitPayment ? cashAllocationKhr : plannedPaymentKhr)) {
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
      window.localStorage.setItem(draftKey, JSON.stringify({ cart, serviceType, standNumber, orderTable, customerId, customerName, orderNote, area }));
      window.localStorage.setItem(pendingKey, clientTxId);
      setPendingTx(clientTxId);

      const deviceId = getDeviceId();
      const idempotencyKey = createIdempotencyKey(deviceId, clientTxId);
      const orderNumber = formatReceiptNumber(branchCode, orders.length + 1);
      const paidKhr = plannedPaymentKhr;
      const change = splitPayment ? cashAllocationKhr > 0 ? Math.max(0, cashPaidNum - cashAllocationKhr) : 0
        : payMethod === "cash" ? Math.max(0, cashPaidNum - plannedPaymentKhr) : 0;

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
          order_state: "open",
          order_status: "waiting",
          delivery_status: "waiting",
          stand_number: serviceType === "stand" && !orderTable ? standNumber : null,
          dining_table_id: serviceType === "stand" ? orderTable?.id ?? null : null,
          table_flow: true,
          service_type: serviceType,
          customer_id: customerId,
          customer_name: customerLabel,
          area: serviceType === "stand" ? area : null,
          staff_id: activeStaff?.id ?? null,
          staff_name: activeStaff?.name ?? null,
          currency: "KHR",
          exchange_rate_khr_per_usd: exchangeRate,
          subtotal_amount: subtotalKhr,
          discount_amount: effectiveDiscountKhr,
          promotion_label: promotionDiscountKhr > 0 && promotionItems[0] ? `Buy 1 Get 1: ${promotionItems[0].name}` : null,
          tax_rate_bps: 0,
          tax_amount: 0,
          total_amount: totalKhr,
          paid_amount: paidKhr,
          payment_status: compSale ? "comp" : creditSale ? "unpaid" : paidKhr >= totalKhr ? "paid" : paidKhr > 0 ? "partial" : "unpaid",
          comp_reason: compSale ? `${compReason.trim()} · Approved by ${compApprovedBy}` : null,
          change_amount: change,
          notes: [orderNote.trim(), manualDiscountKhr > 0 ? `ORDER DISCOUNT approved by ${discountApprovedBy || "Owner"}` : "",
            compSale ? `NO-CHARGE approved by ${compApprovedBy}: ${compReason.trim()}` : "",
            creditSale ? `CUSTOMER CREDIT approved by ${creditApprovedBy}: ${creditReason.trim()}` : ""].filter(Boolean).join(" | ") || null,
        })
        .select("id, sold_at")
        .single();
      if (saleErr) throw saleErr;

      const { error: itemsError } = await supabase.from("sale_items").insert(
        cart.map((item, index) => {
          const gross = item.unitRiel * item.quantity;
          const discountAmount = Math.min(gross, lineDiscountsBeforeOrder[index] + globalDiscountAllocations[index]);
          return {
          sale_id: sale.id,
          business_id: businessId,
          product_id: item.productId,
          product_name: item.sizeCode ? `${item.name} (${item.sizeCode})` : item.name,
          quantity: item.quantity,
          unit_amount: item.unitRiel,
          discount_amount: discountAmount,
          line_total_amount: Math.max(0, gross - discountAmount),
          original_unit_amount: item.originalUnitRiel ?? null,
          price_override_by: item.priceOverrideBy ?? null,
          size_code: item.sizeCode,
          options_json: {
            sweetness: item.sweetness,
            milkName: item.milkName,
            addonNames: item.addonNames,
            note: item.note,
            itemDiscount: item.discountValue ? { mode: item.discountMode, value: item.discountValue, approvedBy: item.discountApprovedBy } : undefined,
            priceOverride: item.originalUnitRiel !== undefined ? { regularPriceKhr: item.originalUnitRiel, approvedBy: item.priceOverrideBy } : undefined,
          },
        }; }),
      );
      if (itemsError) throw itemsError;

      if (creditSale) {
        const { data: creditData, error: creditError } = await supabase.rpc("approve_sale_credit", {
          p_sale_id: sale.id, p_owner_pin: creditPin, p_reason: creditReason.trim(),
        });
        if (creditError || !(creditData as { ok?: boolean })?.ok) throw new Error(creditError?.message ?? (creditData as { error?: string })?.error ?? "Could not authorize customer credit.");
      }

      const { error: paymentError } = paymentRows.length ? await supabase.from("sale_payments").insert(paymentRows.map(row => ({
        sale_id: sale.id, business_id: businessId, method: row.method,
        currency: "KHR", amount: row.amount, exchange_rate_khr_per_usd: exchangeRate,
      }))) : { error: null };
      if (paymentError) throw paymentError;

      if (ingredientSchemaReady) {
        const { error: stockError } = await supabase.rpc("deduct_ingredients_for_sale", { p_sale_id: sale.id });
        if (stockError) throw stockError;
      }
      void notifyTelegram("payment_received", orderNumber, paidKhr);

      window.localStorage.removeItem(draftKey);
      window.localStorage.removeItem(pendingKey);
      setPendingTx(null);

      const standLabel =
        orderTable ? `Table ${orderTable.name}` : serviceType === "stand" && standNumber ? `Stand #${standNumber}` : "Takeaway";
      setReceipt({
        orderNumber,
        standLabel,
        customerName: customerLabel,
        area: serviceType === "stand" ? area : "Takeaway",
        staffName: activeStaff?.name ?? "Staff",
        method: compSale ? "No charge" : creditSale ? "Customer credit" : splitPayment ? "Split payment" : payMethod === "khqr" ? "KHQR" : payMethod === "cash" ? "Cash" : payMethod,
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
      setCustomerId(null);
      setCustomerName("");
      setOrderNote("");
      setDiscountKhr("0");
      setDiscountMode("fixed");
      setDiscountPin("");
      setDiscountVerified(false);
      setDiscountApprovedBy("");
      setPromotionProductId("");
      setSplitPayment(false); setSplitAmounts({});
      setPartialPayment(false); setPartialAmount("");
      setCompSale(false); setCompReason(""); setCompPin(""); setCompApprovedBy("");
      setCreditSale(false); setCreditReason(""); setCreditPin(""); setCreditApprovedBy("");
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
    await supabase.from("sales").update({ order_status: nextStatus, ...(nextStatus === "served" ? { order_state: "completed" } : {}) }).eq("id", orderId);
    await loadPosData();
  };

  const handleSetDeliveryStatus = async (orderId: string, deliveryStatus: NonNullable<OrderCardRow["delivery_status"]>) => {
    const client = getSupabaseBrowserClient();
    if (!client) return;
    const { error } = await client.from("sales").update({ delivery_status: deliveryStatus,
      ...(deliveryStatus === "delivered" ? { order_state: "completed", order_status: "served" } : {}) })
      .eq("branch_id", branchId).eq("id", orderId);
    if (error) { setBannerError(error.message); return; }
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
      await supabase.from("sales").update({ order_state: "cancelled" }).eq("branch_id", branchId).eq("id", cancellingOrder.id);
      if (cancellingOrder.dining_table_id) {
        await supabase.from("dining_tables").update({ status: "free", current_sale_id: null })
          .eq("branch_id", branchId).eq("id", cancellingOrder.dining_table_id).eq("current_sale_id", cancellingOrder.id);
      }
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
      payment_status?: string;
      total_amount: number;
      currency: "USD" | "KHR";
      exchange_rate_khr_per_usd: number;
      sale_payments?: Array<{ method: string; amount: number; currency: "USD" | "KHR" }>;
    };
    const fetchShiftRows = async (refunds: boolean) => {
      const rows: ShiftSale[] = [];
      for (let offset = 0; ; offset += 1000) {
        let query = supabase.from("sales")
          .select("id,status,payment_status,total_amount,currency,exchange_rate_khr_per_usd,sale_payments(method,amount,currency)")
          .eq("branch_id", branchId).in("status", ["completed", "voided", "refunded"]);
        query = refunds ? query.eq("status", "voided").gte("updated_at", sinceIso) : query.gte("sold_at", sinceIso);
        const { data, error } = await query.order("id").range(offset, offset + 999);
        if (error) throw error;
        const page = (data ?? []) as ShiftSale[];
        rows.push(...page);
        if (page.length < 1000) return rows;
      }
    };
    let rows: ShiftSale[], refunds: ShiftSale[], refundLedger: Array<{ sale_id: string; amount: number; method: string }>;
    try {
      [rows, refunds] = await Promise.all([fetchShiftRows(false), fetchShiftRows(true)]);
      const { data, error } = await supabase.from("sale_refunds").select("sale_id,amount,method")
        .eq("business_id", businessId).gte("created_at", sinceIso);
      if (error) throw error;
      refundLedger = (data ?? []) as Array<{ sale_id: string; amount: number; method: string }>;
      if (refundLedger.length) {
        const { data: branchSales, error: branchError } = await supabase.from("sales").select("id")
          .eq("branch_id", branchId).in("id", [...new Set(refundLedger.map(refund => refund.sale_id))]);
        if (branchError) throw branchError;
        const branchSaleIds = new Set((branchSales ?? []).map(row => String(row.id)));
        refundLedger = refundLedger.filter(refund => branchSaleIds.has(refund.sale_id));
      }
    }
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
      .reduce((subtotal, payment) => subtotal + inKhr(payment.amount, payment.currency ?? row.currency, row.exchange_rate_khr_per_usd), 0), 0)
      + refundLedger.filter(refund => refund.method === "cash").reduce((sum, refund) => sum + Number(refund.amount), 0);
    const completed = rows.filter((row) => row.status === "completed");
    setShiftSalesCount(completed.length);
    setShiftRevenue(completed.filter(row => row.payment_status !== "comp")
      .reduce((sum, row) => sum + inKhr(row.total_amount, row.currency, row.exchange_rate_khr_per_usd), 0));
    setShiftCashRefunds(refundedCash);
    setShiftExpectedCash((Number.parseInt(openingCash, 10) || 0) + stats.cash.total - refundedCash);
    if (showModal) setShowShiftModal(true);
  }, [businessId, branchId, shiftStartedAt, openingCash, exchangeRate, bumpActivity]);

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
  // RENDER: POS schema setup notice
  // =========================================================================
  if (!posSchemaReady) {
    return (
      <div className="cpScreen">
        <div className="apAlertError">
          <strong>POS database setup needed:</strong> Run{" "}
          <code>supabase/migrations/0006_pos_selling.sql</code> and then
          {" "}<code>supabase/migrations/0008_counter_table_flow.sql</code> and
          {" "}<code>supabase/migrations/0023_cashier_workflows.sql</code> in the Supabase SQL Editor
          if these migrations have not been applied.
        </div>
      </div>
    );
  }

  // =========================================================================
  // RENDER: PIN LOGIN SCREEN
  // =========================================================================
  const pinAutoLocked = pinError.startsWith("Auto-locked");
  const savedOrderItemCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  if (!activeStaff) {
    return (
      <div className="cpPinScreen" lang={locale}>
        <div className="cpPinCard">
          <div className="cpPinTopbar">
            {headerIdentity}
            <CashierLanguageSwitch locale={locale} onChange={changeLocale}/>
          </div>
          {!selectedStaffForPin && (cart.length > 0 || pinAutoLocked) && (
            <div className="cpPinStatusBanner" role="status">
              <WorkspaceIcon name={pinAutoLocked ? "lock" : "waiting"} size={17}/>
              <span>{cart.length > 0 && (locale === "km"
                ? <>បានរក្សាទុកការបញ្ជាទិញ ({savedOrderItemCount} មុខ) · </>
                : <>Order saved ({savedOrderItemCount} item{savedOrderItemCount === 1 ? "" : "s"}) · </>)}
                {pinAutoLocked
                  ? locale === "km" ? "បានចាក់សោស្វ័យប្រវត្តិ។ ដោះសោដើម្បីបន្ត។" : "Auto-locked for security. Unlock to continue."
                  : locale === "km" ? "ជ្រើសរើសប្រវត្តិរូបបុគ្គលិកដើម្បីបន្ត។" : "Select a staff profile to continue."}</span>
            </div>
          )}
          {selectedStaffForPin ? (
            <div className="pinEntryWrap">
              <div className="pinNavRow">
                <button
                  type="button"
                  className="pinBackBtn"
                  onClick={() => {
                    setSelectedStaffForPin(null);
                    setPinInput("");
                    setPinError("");
                  }}
                >
                  <WorkspaceIcon name="left" size={16} />
                  <span>{t("Back")}</span>
                </button>
                <span className="pinRolePill">{selectedStaffForPin.role}</span>
              </div>

              <div className="pinHero">
                <span className="pinAvatarRing" aria-hidden="true">
                  {formatStaffDisplayName(selectedStaffForPin.name).slice(0, 1).toUpperCase()}
                </span>
                <strong className="pinStaffName">{formatStaffDisplayName(selectedStaffForPin.name)}</strong>
                <h1 className="pinHeroTitle">{locale === "km" ? "បញ្ចូល PIN" : "Enter PIN"}</h1>
                <p className="pinHeroSub">{locale === "km" ? "បញ្ចូល PIN ៤ ខ្ទង់របស់អ្នក" : "Enter your 4-digit PIN"}</p>
              </div>
            </div>
          ) : <div className="cpPinHeader cpPinSelectHeader">
            <div><h1>{locale === "km" ? "ជ្រើសរើសបុគ្គលិកដើម្បីបើក" : "Select Staff to Unlock"}</h1>
              <p>{locale === "km" ? "ចុចលើប្រវត្តិរូប រួចបញ្ចូល PIN ៤ ខ្ទង់" : "Tap your profile and enter 4-digit PIN"}</p></div>
            {isAdminAccount && <button type="button" className="cpManageStaffLink" onClick={() => setShowStaffAdmin(v => !v)}>
              {showStaffAdmin ? (locale === "km" ? "រួចរាល់" : "Done") : (locale === "km" ? "គ្រប់គ្រងបុគ្គលិក" : "Manage staff & PINs")}
            </button>}
          </div>}

          {pinError && !pinAutoLocked && <div className="apAlertError">{pinError}</div>}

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
                      <span className="cpAvatar">{formatStaffDisplayName(s.name).slice(0, 1)}</span>
                      <strong>{formatStaffDisplayName(s.name)}</strong>
                      <small>{s.role}</small>
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="pinEntryWrap">
              <div className="pinDotsRow" aria-label={locale === "km" ? `បានបញ្ចូល ${pinInput.length} ពី 4 ខ្ទង់` : `${pinInput.length} of 4 digits entered`}>
                {[0, 1, 2, 3].map((idx) => (
                  <span key={idx} className={`pinDot ${idx < pinInput.length ? "filled" : ""}`} />
                ))}
              </div>
              <div className="pinPad">
                {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
                  <button key={d} type="button" className="pinKey" onClick={() => handleDigitPress(d)}>
                    {d}
                  </button>
                ))}
                <button
                  type="button"
                  className="pinKey ghost"
                  onClick={() => setPinInput("")}
                >
                  {locale === "km" ? "សម្អាត" : "Clear"}
                </button>
                <button type="button" className="pinKey" onClick={() => handleDigitPress("0")}>
                  0
                </button>
                <button
                  type="button"
                  className="pinKey ghost"
                  aria-label={locale === "km" ? "លុបលេខចុងក្រោយ" : "Backspace"}
                  onClick={() => setPinInput((prev) => prev.slice(0, -1))}
                >
                  <WorkspaceIcon name="backspace" size={20} />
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
        <button type="button" className="cpCartHeadingText cpOrderDropdownToggle" aria-expanded={cartExpanded}
          onClick={() => setCartExpanded(open => !open)}>
          <h2>{t("Current order")}</h2>
          <span>{cart.reduce((s, i) => s + i.quantity, 0)} {locale === "km" ? "មុខទំនិញ" : "items"}{cart.length ? ` · ${cart.length} ${locale === "km" ? "ផលិតផល" : cart.length === 1 ? "product" : "products"}` : ""}</span>
          <WorkspaceIcon name="chevron" size={17}/>
        </button>
        <div className="cpOrderMeta" aria-live="polite">
          <span className="cpOrderLocation"><WorkspaceIcon name={orderTable ? "table" : serviceType === "takeaway" ? "sell" : "waiting"} size={15}/>
            {orderTable ? `${t("Table")} ${orderTable.name}${diningTables?.find(table => table.id === orderTable.id)?.group_name ? ` · ${diningTables.find(table => table.id === orderTable.id)?.group_name}` : ""}` : standNumber ? `${t("Stand")} #${standNumber}` : serviceType === "takeaway" ? t("Takeaway") : t("Counter stand")}</span>
          <button type="button" className="cpWaitingCount" onClick={() => { setMode("orders"); setOrderFilter("waiting"); void loadPosData(); }}>
            <WorkspaceIcon name="waiting" size={14}/>{t("Waiting")} {orders.filter(order => order.order_status === "waiting").length}
          </button>
        </div>
        <div className="cpCartHeaderActions">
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
          <button type="button" className="cpCancelDraftButton" disabled={cart.length === 0} onClick={() => {
            if (!window.confirm("Cancel this unpaid order and clear its items?")) return;
            setCart([]); setOrderTable(null); setStandNumber(null); setCustomerId(null); setCustomerName(""); setOrderNote("");
            setPromotionProductId(""); setBannerOk("Unpaid order cancelled.");
          }}>Cancel</button>
        </div>
      </div>

      {/* Choose how the guest receives the order. */}
      <div className="cpCustomerBox">
        <div className="cpCustomerProfile">
          <button type="button" className="cpCustomerDropdown" aria-expanded={customerDropdownOpen}
            onClick={() => setCustomerDropdownOpen(open => !open)}>
            <WorkspaceIcon name="profile" size={19}/>
            <span className="cpCustomerValue"><small>{locale === "km" ? "អតិថិជន" : "Customer"}</small><strong>{customerName.trim() || "Walk-in Guest"}</strong></span>
            <WorkspaceIcon name="chevron" size={16}/>
          </button>
          {customerDropdownOpen && <div className="cpCustomerDropdownBody">
            <input type="text" autoFocus placeholder="Search customer" value={customerName}
              onChange={event => {
                const name = event.target.value;
                setCustomerName(name); setCreditApprovedBy("");
                setCustomerId(customerOptions.find(option => option.name.toLowerCase() === name.trim().toLowerCase())?.id ?? null);
              }} />
            <button type="button" onClick={() => { setCustomerName(""); setCustomerId(null); setCustomerDropdownOpen(false); setCreditApprovedBy(""); }}>Walk-in Guest</button>
          </div>}
          {customerDropdownOpen && customerOptions.length > 0 && <div className="cpCustomerOptions">
            {customerOptions.filter(option => !customerName.trim() || option.name.toLowerCase().includes(customerName.trim().toLowerCase()) || (option.phone ?? "").includes(customerName.trim()))
              .slice(0, 6).map(option => <button type="button" key={option.id} onClick={() => {
                setCustomerName(option.name); setCustomerId(option.id); setCustomerDropdownOpen(false); setCreditApprovedBy("");
              }}><WorkspaceIcon name="profile" size={16}/><span>{option.name}</span>{option.phone && <small>{option.phone}</small>}</button>)}
          </div>}
        </div>
        <label className="cpServiceDropdown">
          <WorkspaceIcon name={orderTable ? "table" : serviceType === "takeaway" ? "sell" : "waiting"} size={18}/>
          <select aria-label={locale === "km" ? "ប្រភេទការបញ្ជាទិញ" : "Order type"}
            value={orderTable ? "table" : serviceType}
            onChange={event => {
              const value = event.target.value;
              if (value === "table") {
                setShowTableAssignment(true);
                if (!diningTables) void loadTables();
                return;
              }
              setShowTableAssignment(false);
              setOrderTable(null); setStandNumber(null);
              setServiceType(value as "stand" | "takeaway");
            }}>
            <option value="stand">{locale === "km" ? "លេខស្តង់" : "Counter stand"}</option>
            <option value="table">{locale === "km" ? "ការបញ្ជាទិញតុ" : "Table order"}</option>
            <option value="takeaway">{t("Takeaway")}</option>
          </select>
          <WorkspaceIcon name="chevron" size={16}/>
        </label>
        {serviceType === "stand" && <button type="button" className="cpChooseTableButton" aria-expanded={showTableAssignment}
          onClick={() => { setShowTableAssignment(open => !open); if (!diningTables) void loadTables(); }}>
          <WorkspaceIcon name="table" size={16}/>{orderTable ? `${locale === "km" ? "ប្តូរតុ" : "Change table"} · ${orderTable.name}` : (locale === "km" ? "ជ្រើសតុ" : "Choose table")}
        </button>}

        {showTableAssignment && <div className="cpTableAssignPicker">
          <label htmlFor="current-order-table">{locale === "km" ? "កំណត់តុ" : "Assign to table"}</label>
          <select id="current-order-table" value={orderTable?.id ?? ""} onChange={event => {
            const selected = diningTables?.find(table => table.id === event.target.value);
            if (selected) { setOrderTable({ id: selected.id, name: selected.name }); setServiceType("stand"); setShowTableAssignment(false); }
          }}>
            <option value="">{locale === "km" ? "ជ្រើសតុទំនេរ" : "Choose a free table"}</option>
            {[...new Set((diningTables ?? []).map(table => table.group_name))].map(group => <optgroup key={group} label={group}>
              {(diningTables ?? []).filter(table => table.group_name === group && (table.status === "free" || table.id === orderTable?.id) && (!table.current_sale_id || table.id === orderTable?.id))
                .map(table => <option key={table.id} value={table.id}>{table.name}{table.seats ? ` · ${table.seats} seats` : ""}</option>)}
            </optgroup>)}
          </select>
          <button type="button" onClick={() => { setOrderTable(null); setShowTableAssignment(false); }}>{locale === "km" ? "មិនកំណត់តុ" : "Unassigned"}</button>
        </div>}

        {serviceType === "stand" && <p className="apHelper">{orderTable
          ? `${locale === "km" ? "តុ" : "Table"} ${orderTable.name}${diningTables?.find(table => table.id === orderTable.id)?.group_name ? ` · ${diningTables.find(table => table.id === orderTable.id)?.group_name}` : ""}`
          : locale === "km" ? "លេខស្តង់នឹងកំណត់ពេលទូទាត់។" : "A free stand number is selected at checkout."}</p>}

        <div className="apGrid2" style={{ gap: 8, marginTop: 8 }}>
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
      {cartExpanded && <div className="cpCartItems">
        {cart.length === 0 ? (
          <p className="apEmptyText" style={{ textAlign: "center", padding: "24px 0" }}>
            Tap a drink on the left to start an order.
          </p>
        ) : (
          cart.map((item, itemIndex) => {
            const lineGross = item.unitRiel * item.quantity;
            const lineDiscount = Math.min(lineGross, lineDiscountsBeforeOrder[itemIndex] + globalDiscountAllocations[itemIndex]);
            const lineTotal = Math.max(0, lineGross - lineDiscount);
            const kmName = (item.nameKm || products.find((p) => p.id === item.productId)?.name_km || "").trim();
            const primaryName = locale === "km" && kmName ? kmName : item.name;
            const secondaryName = kmName && kmName !== item.name ? (locale === "km" ? item.name : kmName) : "";
            return (
            <div key={item.key} className="cpCartRow">
              <div className="cpCartRowInfo">
                <strong className="cpCartItemName">
                  {primaryName}
                  {secondaryName && <span className="cpCartItemSubName"> · {secondaryName}</span>}
                </strong>
                <span className="cpCartVariant">
                  {item.sizeCode ? `${locale === "km" ? "ទំហំ" : "Size"} ${item.sizeCode}` : (locale === "km" ? "ធម្មតា" : "Regular")} · {locale === "km" ? "ផ្អែម" : "Sweet"} {item.sweetness}% · {item.milkName}
                  {item.addonNames.length > 0 ? " · " + item.addonNames.join(", ") : ""}
                </span>
                <button type="button" className="cpCartDeleteIcon" aria-label={"Remove " + item.name}
                  title={t("Remove")} onClick={() => setCart(current => current.filter(row => row.key !== item.key))}>
                  <WorkspaceIcon name="trash" size={18}/>
                </button>
                {item.note && <div className="cpCartNote">{locale === "km" ? "ចំណាំ" : "Note"}: {item.note}</div>}
                <strong className="cpCartLinePrice">
                  {lineDiscount > 0 && <del>{fmtKhr(lineGross)}</del>}
                  {fmtKhr(lineTotal)}
                  {lineDiscount > 0 && <span className="cpItemDiscountBadge">−{fmtKhr(lineDiscount)}</span>}
                  {item.originalUnitRiel !== undefined && <small className="cpOverrideMeta">Override from {fmtKhr(item.originalUnitRiel)} · {item.priceOverrideBy}</small>}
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
                <div className="cpCartDirectActions">
                  <button type="button" className="cpCartIconAction" aria-label={"Change price for " + item.name}
                    title={locale === "km" ? "ប្តូរតម្លៃ" : "Change price"}
                    onClick={() => { setPriceOverrideItem(item); setPriceOverrideAmount(String(item.unitRiel)); setPriceOverridePin(""); }}>
                    <WorkspaceIcon name="edit" size={17}/>
                  </button>
                  {sellLayout.enableDiscounts && <button type="button" className={"cpItemDiscountBtn" + (item.discountValue ? " active" : "")}
                    aria-label={"Discount " + item.name} title={locale === "km" ? "បញ្ចុះតម្លៃ" : "Discount"} onClick={() => {
                    setItemDiscountTarget(item); setItemDiscountMode(item.discountMode ?? "percent");
                    setItemDiscountValue(item.discountValue === undefined ? "" : String(item.discountValue)); setItemDiscountPin("");
                  }}>
                    <WorkspaceIcon name="tag" size={17}/>
                  </button>}
                </div>
                <button type="button" className="cpCartActionMore" aria-label={"More actions for " + item.name}
                  aria-expanded={cartActionMenuKey === item.key}
                  onClick={() => setCartActionMenuKey(current => current === item.key ? null : item.key)}>
                  <WorkspaceIcon name="more" size={18}/>
                </button>
                {cartActionMenuKey === item.key && <div className="cpCartActionMenu">
                  <button type="button" onClick={() => {
                    setPriceOverrideItem(item); setPriceOverrideAmount(String(item.unitRiel)); setPriceOverridePin(""); setCartActionMenuKey(null);
                  }}><WorkspaceIcon name="edit" size={16}/>{locale === "km" ? "ប្តូរតម្លៃ" : "Edit price"}</button>
                  {sellLayout.enableDiscounts && <button type="button" onClick={() => {
                    setItemDiscountTarget(item); setItemDiscountMode(item.discountMode ?? "percent");
                    setItemDiscountValue(item.discountValue === undefined ? "" : String(item.discountValue)); setItemDiscountPin(""); setCartActionMenuKey(null);
                  }}><WorkspaceIcon name="tag" size={16}/>{locale === "km" ? "បញ្ចុះតម្លៃ" : "Discount"}</button>}
                </div>}
              </div>
            </div>
          ); })
        )}
      </div>}

      {cartExpanded && cart.length > 0 && upsellProducts.length > 0 && <section className="cpUpsellBox">
        <strong>{locale === "km" ? "បន្ថែមជាមួយកាហ្វេ" : "Pair it with"}</strong>
        <div>{upsellProducts.map(product => <button type="button" key={product.id} onClick={() => openProductPopup(product)}>
          <span>{locale === "km" ? product.name_km || product.name : product.name}</span>
          <small>{fmtKhr(toRiel(product.unit_amount, product.currency))} · +</small>
        </button>)}</div>
      </section>}

      {/* Total & Submit / Pay actions */}
      <div className="cpCartFooter">
        <div className="cpCartTotals">
          <div><span>{locale === "km" ? "សរុបរង" : "Subtotal"}</span><strong>{fmtKhr(subtotalKhr)}</strong></div>
          {effectiveDiscountKhr > 0 && <div className="discount"><span>{locale === "km" ? "បញ្ចុះតម្លៃ" : "Discount"}</span><strong>−{fmtKhr(effectiveDiscountKhr)}</strong></div>}
        </div>
        <div className="cpTotalRow">
          <span>{t("Total")}</span>
          <div>
            <strong>{fmtKhr(totalKhr)}</strong>
            <small>{fmtUsd(totalKhr, exchangeRate)}</small>
          </div>
        </div>
        <div className="cpCartSubmitActions">
          <button type="button" className="cpSubmitOrderBtn" disabled={cart.length === 0 || payBusy}
            onClick={() => void submitUnpaidOrder()}>
            <WorkspaceIcon name="orders" size={17}/>{locale === "km" ? "ដាក់បញ្ជាទិញ" : "Submit order"}
          </button>
          <button type="button" className="cpPayBigBtn" disabled={cart.length === 0 || payBusy}
            onClick={() => void preparePayment()}>
            <WorkspaceIcon name="receipt" size={18}/>{locale === "km" ? "ទូទាត់" : "Pay"} · {fmtKhr(totalKhr)}
          </button>
        </div>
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
  const transferCashierTable = async (order: OrderCardRow, target: DiningTableRow) => {
    const client = getSupabaseBrowserClient();
    if (!client) throw new Error("Database unavailable.");
    const { data, error } = await client.rpc("transfer_sale_table", { p_sale_id: order.id, p_target_table_id: target.id });
    if (error || !(data as { ok?: boolean })?.ok) throw new Error(error?.message ?? (data as { error?: string })?.error ?? "Could not transfer the order.");
    await Promise.all([loadPosData(), loadTables()]);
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
      style={{ ["--cp-accent" as string]: accentColor, ["--receipt-paper-width" as string]: receiptPaperWidth === "A4" ? "210mm" : receiptPaperWidth }}
    >
      <header className="cpTopbar cashierTopbar">
        {!ordersOnly && <nav className="cashierIconNav" aria-label="Cashier navigation">
          {([
            { key: "home", icon: "home", label: "Home" },
            { key: "sell", icon: "sell", label: "Sell" },
            { key: "orders", icon: "orders", label: "Orders" },
            { key: "tables", icon: "table", label: "Tables" },
          ] as const).map((item) => <button type="button" key={item.key} aria-current={mode === item.key ? "page" : undefined}
            onClick={() => { setMode(item.key); if (item.key === "orders") setOrderFilter("all"); if (item.key === "orders" || item.key === "tables") void loadPosData(); }}>
            <span className="cashierIconBubble"><WorkspaceIcon name={item.icon} size={18}/></span>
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
      <MenuRequestQueue businessId={businessId} branchId={branchId} onReviewed={async () => { await loadPosData(); setMode("orders"); setOrderFilter("all"); }}/>
      {pendingTx && <div className="cashierPending" role="status">
        <strong>{t("Checkout needs review")}</strong>
        <span>Keep this order until its payment and stock status are confirmed. Reference {pendingTx}</span>
        <button type="button" onClick={() => void reviewPendingCheckout()}>{t("Check checkout")}</button>
      </div>}

      {mode === "home" && <section className="cashierHome">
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
          <button type="button" onClick={() => { setMode("orders"); void loadPosData(); }}>{t("View orders")} <WorkspaceIcon name="right" size={18}/></button></div>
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
            onAssign={assignCashierTable} onServe={serveCashierOrder} onTransfer={transferCashierTable}
            onPay={order => { const due = Math.max(0, order.total_amount - (order.paid_amount ?? 0)); setBalanceOrder(order); setBalanceAmount(String(due)); setBalanceMethod("cash"); }}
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
            <button type="button" className="cpComboButton" onClick={() => {
              const drinks = products.filter(product => product.is_available && ["coffee", "tea"].includes(categoryIcon(categories.find(category => category.id === product.category_id)?.name ?? product.name)));
              const bakeryItems = products.filter(product => product.is_available && categoryIcon(categories.find(category => category.id === product.category_id)?.name ?? product.name) === "food");
              setComboDrinkId(drinks[0]?.id ?? ""); setComboBakeryId(bakeryItems[0]?.id ?? ""); setShowComboBuilder(true);
            }}>
              <WorkspaceIcon name="sell" size={16}/>{locale === "km" ? "កញ្ចប់កាហ្វេ + នំ" : "Coffee + bakery combo"}
            </button>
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

          {/* PHONE BOTTOM BAR (hidden when drawer is open) */}
          {!mobileCartOpen && (
            <button
              type="button"
              className="cpMobileBar"
              onClick={() => setMobileCartOpen(true)}
            >
              <span>
                {locale === "km" ? "ការបញ្ជាទិញ" : "Order"} ({cart.reduce((s, i) => s + i.quantity, 0)})
              </span>
              <strong>{fmtKhr(totalKhr)} · {locale === "km" ? "បើក" : "Open"}</strong>
            </button>
          )}

          {mobileCartOpen && (
            <div className="cpMobileDrawerBackdrop" onClick={() => setMobileCartOpen(false)}>
              <div
                className="cpMobileDrawer"
                role="dialog"
                aria-modal="true"
                aria-label={locale === "km" ? "ការបញ្ជាទិញបច្ចុប្បន្ន" : "Current order"}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="cpDrawerTop">
                  <div className="cpDrawerHandle" aria-hidden="true" />
                  <div className="cpDrawerTopRow">
                    <strong>
                      {locale === "km" ? "ការបញ្ជាទិញ" : "Current order"} · {fmtKhr(totalKhr)}
                    </strong>
                    <button
                      type="button"
                      className="cpDrawerClose"
                      aria-label={t("Close")}
                      onClick={() => setMobileCartOpen(false)}
                    >
                      ×
                    </button>
                  </div>
                </div>
                <div className="cpDrawerScroll">{orderPanel}</div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ======================== ORDERS (BARISTA KDS) ======================== */}
      {mode === "orders" && (() => {
        const isOrderActive = (order: OrderCardRow) => {
          const isCancelled = order.order_state === "cancelled" || order.status === "voided";
          if (isCancelled) return false;
          const paidAmt = Math.max(
            Number(order.paid_amount ?? 0),
            (order.sale_payments ?? []).reduce((sum, p) => sum + Number(p.amount ?? 0), 0),
          );
          const isPaid = order.status === "refunded" || order.payment_status === "paid" || order.payment_status === "comp" || (order.total_amount > 0 && paidAmt >= order.total_amount);
          return order.order_status !== "served" || !isPaid;
        };

        const matchesDate = (soldAt: string) => {
          if (orderDateFilter === "all") return true;
          const d = new Date(soldAt);
          if (Number.isNaN(d.getTime())) return true;
          const now = new Date(nowMs);
          const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
          const t = d.getTime();
          if (orderDateFilter === "today") return t >= startOfToday;
          if (orderDateFilter === "yesterday") {
            const startOfYesterday = startOfToday - 86400000;
            return t >= startOfYesterday && t < startOfToday;
          }
          // week: last 7 days including today
          return t >= startOfToday - 6 * 86400000;
        };

        const dateFilteredOrders = orders.filter((order) => matchesDate(order.sold_at));

        const activeOrdersCount = dateFilteredOrders.filter(isOrderActive).length;
        const inactiveOrdersCount = dateFilteredOrders.length - activeOrdersCount;

        const scopedOrders = dateFilteredOrders.filter((order) => {
          if (orderScope === "active") return isOrderActive(order);
          if (orderScope === "inactive") return !isOrderActive(order);
          return true;
        });

        const filteredOrders = scopedOrders
          .filter((order) => orderFilter === "all" || (orderFilter === "cancelled"
            ? order.order_state === "cancelled" || order.status === "voided"
            : order.order_status === orderFilter))
          .slice()
          .sort((a, b) => {
            // Active orders: show newest incoming first so staff notice them immediately
            const aActive = isOrderActive(a);
            const bActive = isOrderActive(b);
            if (aActive !== bActive) return aActive ? -1 : 1;
            return b.sold_at.localeCompare(a.sold_at);
          });

        return <>
        <div className="orderViewToolbar">
          <h2>{t("Orders")}</h2>
          <div className="orderViewSwitch" role="group" aria-label={locale === "km" ? "ទិដ្ឋភាព" : "Order view"}>
            <button type="button" aria-pressed={orderView === "list"} onClick={() => changeOrderView("list")}>
              <WorkspaceIcon name="orders" size={16}/> {locale === "km" ? "បញ្ជី" : "List"}
            </button>
            <button type="button" aria-pressed={orderView === "cards"} onClick={() => changeOrderView("cards")}>
              <WorkspaceIcon name="grid" size={16}/> {locale === "km" ? "កាត" : "Cards"}
            </button>
          </div>
        </div>

        {/* Unified elevated filter control card */}
        <div className="coControlCard">
          {/* Active / Inactive / All scope switcher */}
          <div className="coScopeTabs" role="group" aria-label={locale === "km" ? "ស្ថានភាពសកម្ម" : "Order activity filter"}>
            <button
              type="button"
              className="coScopeBtn"
              aria-pressed={orderScope === "active"}
              onClick={() => { setOrderScope("active"); setOrderFilter("all"); }}
            >
              <span className="coScopeDot active" aria-hidden="true" />
              <span>{locale === "km" ? "សកម្ម" : "Active"}</span>
              <small>{activeOrdersCount}</small>
            </button>
            <button
              type="button"
              className="coScopeBtn"
              aria-pressed={orderScope === "inactive"}
              onClick={() => { setOrderScope("inactive"); setOrderFilter("all"); }}
            >
              <span className="coScopeDot inactive" aria-hidden="true" />
              <span>{locale === "km" ? "បានបញ្ចប់" : "Inactive"}</span>
              <small>{inactiveOrdersCount}</small>
            </button>
            <button
              type="button"
              className="coScopeBtn"
              aria-pressed={orderScope === "all"}
              onClick={() => setOrderScope("all")}
            >
              <span>{locale === "km" ? "ទាំងអស់" : "All"}</span>
              <small>{dateFilteredOrders.length}</small>
            </button>
          </div>

          {/* Date filter & Status chips row */}
          <div className="coFilterRow">
            <label className="coDateSelectWrap" aria-label={locale === "km" ? "តម្រងកាលបរិច្ឆេទ" : "Filter orders by date"}>
              <WorkspaceIcon name="shift" size={14} />
              <select
                value={orderDateFilter}
                onChange={(e) => setOrderDateFilter(e.target.value as "all" | "today" | "yesterday" | "week")}
              >
                <option value="today">{locale === "km" ? "ថ្ងៃនេះ" : "Today"}</option>
                <option value="yesterday">{locale === "km" ? "ម្សិលមិញ" : "Yesterday"}</option>
                <option value="week">{locale === "km" ? "7 ថ្ងៃ" : "Last 7 days"}</option>
                <option value="all">{locale === "km" ? "គ្រប់ពេល" : "All time"}</option>
              </select>
            </label>

            <span className="coFilterDivider" aria-hidden="true" />

            <div className="cashierOrderFilters" role="group" aria-label="Filter orders by status">
              {visibleOrderFilters.map((filter) => {
                const count = scopedOrders.filter((o) => filter === "all" || (filter === "cancelled"
                  ? o.order_state === "cancelled" || o.status === "voided"
                  : o.order_status === filter)).length;
                const label = filter === "cancelled"
                  ? (locale === "km" ? "បានបោះបង់" : "Cancelled")
                  : t(filter);
                return (
                  <button type="button" key={filter} aria-pressed={orderFilter === filter}
                    onClick={() => setOrderFilter(filter)}>
                    {label} <small className="coChipCount">{count}</small>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className={`cpOrdersGrid orderView-${orderView}`}>
          {filteredOrders.length === 0 ? (
            <div className="coEmptyState">
              <WorkspaceIcon name="orders" size={26} />
              <strong>
                {orderScope === "active"
                  ? (locale === "km" ? "មិនមានការបញ្ជាទិញសកម្មទេ" : "No active orders right now")
                  : (locale === "km" ? "មិនមានការបញ្ជាទិញទេ" : "No orders found")}
              </strong>
              <span>
                {orderScope === "active" && inactiveOrdersCount > 0
                  ? (locale === "km"
                    ? `មានការបញ្ជាទិញចាស់ៗ ${inactiveOrdersCount} នៅផ្ទាំង «បានបញ្ចប់»។`
                    : `${inactiveOrdersCount} completed/old order${inactiveOrdersCount === 1 ? "" : "s"} in Inactive.`)
                  : (locale === "km" ? "ការបញ្ជាទិញថ្មីៗនឹងបង្ហាញនៅទីនេះ។" : "New orders will appear here automatically.")}
              </span>
              {orderScope === "active" && inactiveOrdersCount > 0 && (
                <button type="button" className="coFlowNextBtn" style={{ width: "auto", marginTop: 4 }} onClick={() => setOrderScope("inactive")}>
                  {locale === "km" ? "មើលបានបញ្ចប់" : "View inactive orders"}
                </button>
              )}
            </div>
          ) : (
            filteredOrders.map((order) => {
              const activeOrder = isOrderActive(order);
              const wait = formatWaitTime(order.sold_at, nowMs);
              const isNewOrder = activeOrder && wait.minutes < 5;
              const late = activeOrder && wait.minutes >= 10;
              const detailsOpen = orderView === "cards" || expandedOrder === order.id;
              const actualPaid = Math.max(
                Number(order.paid_amount ?? 0),
                (order.sale_payments ?? []).reduce((sum, p) => sum + Number(p.amount ?? 0), 0),
              );
              const paymentLabel = order.status === "refunded" || ((order.refunded_amount ?? 0) > 0 && (order.refunded_amount ?? 0) >= actualPaid)
                ? "Refunded"
                : order.payment_status === "paid" || order.payment_status === "comp" || (order.total_amount > 0 && actualPaid >= order.total_amount)
                  ? "Paid"
                  : order.payment_status === "partial" || actualPaid > 0
                    ? "Partially paid"
                    : "Unpaid";
              const paymentLabelText = locale === "km"
                ? ({ Paid: "បានបង់", "Partially paid": "បង់មួយផ្នែក", Unpaid: "មិនទាន់បង់", Refunded: "បានសងប្រាក់" } as Record<string, string>)[paymentLabel] ?? paymentLabel
                : paymentLabel;
              const isUnpaidOrder = order.status !== "voided" && order.status !== "refunded" && order.order_state !== "cancelled" && paymentLabel !== "Paid" && paymentLabel !== "Refunded";
              const balanceDue = isUnpaidOrder ? Math.max(0, order.total_amount - actualPaid) : 0;
              const refundable = actualPaid > 0 ? Math.max(0, actualPaid - (order.refunded_amount ?? 0)) : 0;
              const kitchenLabel = order.order_status === "waiting" ? "Pending" : order.order_status[0].toUpperCase() + order.order_status.slice(1);
              const kitchenLabelText = locale === "km" ? t(order.order_status) : kitchenLabel;
              const locationLabel = order.dining_table_id || order.stand_number ? "Assigned" : "Unassigned";
              const locationLabelText = locale === "km"
                ? (locationLabel === "Assigned" ? "មានតុ/លេខ" : "មិនទាន់ដាក់")
                : locationLabel;
              const lifecycleLabel = order.status === "voided" || order.order_state === "cancelled" ? "Cancelled"
                : order.order_state === "completed" ? "Completed" : "Open";
              const lifecycleLabelText = locale === "km"
                ? ({ Cancelled: "បានបោះបង់", Completed: "បានបញ្ចប់", Open: "កំពុងបើក" } as Record<string, string>)[lifecycleLabel] ?? lifecycleLabel
                : lifecycleLabel;
              const orderPrinters = printerDestinations.filter(printer => printer.is_active && order.items.some(item =>
                products.some(product => product.id === item.product_id && product.printer_id === printer.id)));
              return (
                <div
                  key={order.id}
                  className={`cpOrderCard ${late ? "late" : ""} ${isNewOrder ? "is-new" : ""} ${!activeOrder ? "is-inactive" : ""} status-${order.order_status}`}
                >
                  <div className="cpOrderCardTop">
                    <div>
                      <span className="cpStandTag">
                        {order.dining_table_name
                          ? `${locale === "km" ? "តុ" : "Table"} ${order.dining_table_name}`
                          : order.service_type === "stand" && order.stand_number
                            ? `${locale === "km" ? "លេខ" : "Stand"} #${order.stand_number}`
                            : (locale === "km" ? "ខ្ចប់ទៅផ្ទះ" : "Takeaway")}
                      </span>
                      <span className="cpOrderNum">{order.receipt_number}</span>
                    </div>
                    <div className="coTimeWrap">
                      {isNewOrder && <span className="coNewBadge">{locale === "km" ? "ថ្មី" : "NEW"}</span>}
                      <strong className={late ? "waitLate" : activeOrder ? "waitOk" : "waitMuted"}>
                        {activeOrder ? wait.label : `${wait.label} ${locale === "km" ? "មុន" : "ago"}`}
                      </strong>
                    </div>
                  </div>
                  <div className="orderSummaryMeta">
                    <span className={`cashierStatus ${order.order_status}`}>{t(order.order_status)}</span>
                    <strong>{order.currency === "KHR" ? fmtKhr(order.total_amount) : `$${(order.total_amount / 100).toFixed(2)}`}</strong>
                    {balanceDue > 0 && <span className="cpBalanceDue">{locale === "km" ? "នៅខ្វះ" : "Due"} {fmtKhr(balanceDue)}</span>}
                    {orderView === "list" && <button type="button" className="orderExpandButton" aria-expanded={detailsOpen}
                      onClick={() => setExpandedOrder(detailsOpen ? null : order.id)}>
                      {detailsOpen ? (locale === "km" ? "បិទ" : "Hide") : (locale === "km" ? "មើល" : "Details")}
                      <WorkspaceIcon name="chevron" size={15}/>
                    </button>}
                  </div>
                  {detailsOpen && <div className="orderDetailBody">

                  <div className="cpOrderMeta">
                    {order.area ?? (locale === "km" ? "ខ្ចប់ទៅផ្ទះ" : "Takeaway")}
                    {order.customer_name ? ` · ${order.customer_name}` : ""}
                    {order.staff_name ? ` · ${locale === "km" ? "ដោយ" : "By"} ${order.staff_name}` : ""}
                  </div>

                  <div className="cpOrderLifecycle" aria-label={locale === "km" ? "ស្ថានភាពការបញ្ជាទិញ" : "Order status summary"}>
                    <span><small>{locale === "km" ? "ការទូទាត់" : "Payment"}</small><strong className={`state-${paymentLabel.toLowerCase().replaceAll(" ", "-")}`}>{paymentLabelText}</strong></span>
                    <span><small>{locale === "km" ? "ផ្ទះបាយ" : "Kitchen"}</small><strong className={`state-${order.order_status}`}>{kitchenLabelText}</strong></span>
                    <span><small>{locale === "km" ? "ទីតាំង" : "Location"}</small><strong className={`state-${locationLabel.toLowerCase()}`}>{locationLabelText}</strong></span>
                    <span><small>{locale === "km" ? "ការបញ្ជាទិញ" : "Order"}</small><strong className={`state-${lifecycleLabel.toLowerCase()}`}>{lifecycleLabelText}</strong></span>
                    {order.service_type === "takeaway" && <span className="cpDeliveryState"><small>{locale === "km" ? "ការដឹកជញ្ជូន" : "Delivery"}</small>
                      <select aria-label={`Delivery status for ${order.receipt_number}`} value={order.delivery_status ?? "waiting"}
                        onChange={event => void handleSetDeliveryStatus(order.id, event.target.value as NonNullable<OrderCardRow["delivery_status"]>)}>
                        <option value="waiting">{locale === "km" ? "រង់ចាំ" : "Waiting"}</option>
                        <option value="accepted">{locale === "km" ? "បានទទួល" : "Accepted"}</option>
                        <option value="delivering">{locale === "km" ? "កំពុងដឹក" : "Delivering"}</option>
                        <option value="delivered">{locale === "km" ? "បានដឹកដល់" : "Delivered"}</option>
                      </select>
                    </span>}
                  </div>

                  <ul className="coCheckItems">
                    {order.items.map((it, idx) => {
                      const itemKey = `${order.id}:${idx}`;
                      const totalQty = Math.max(1, Number(it.quantity) || 1);
                      const doneQty = Math.min(totalQty, orderItemDone[itemKey] ?? 0);
                      const isAllDone = doneQty >= totalQty;
                      const prodMatch = products.find((p) => p.id === it.product_id);
                      const displayName =
                        locale === "km" && prodMatch?.name_km?.trim()
                          ? prodMatch.name_km
                          : it.product_name;
                      const subName =
                        locale === "km" && prodMatch?.name_km?.trim() && prodMatch.name_km.trim() !== it.product_name
                          ? it.product_name
                          : null;
                      return (
                        <li key={idx} className={`coCheckRow ${isAllDone ? "done" : ""}`}>
                          <input
                            type="checkbox"
                            className="coItemCheck"
                            checked={isAllDone}
                            aria-label={`${displayName} done`}
                            onChange={() => updateOrderItemDone(itemKey, isAllDone ? 0 : totalQty)}
                          />
                          <div
                            className="coCheckInfo"
                            onClick={() => updateOrderItemDone(itemKey, isAllDone ? 0 : doneQty + 1)}
                          >
                            <strong>
                              <span className="coCheckQty">{totalQty}×</span> {displayName}
                            </strong>
                            {subName && <small className="coCheckSub">{subName}</small>}
                            {it.options_json && (
                              <div className="cpCartMeta">
                                {locale === "km" ? "ផ្អែម" : "Sweet"} {it.options_json.sweetness ?? 50}%
                                {it.options_json.milkName ? ` · ${it.options_json.milkName}` : ""}
                                {it.options_json.addonNames?.length
                                  ? ` · ${it.options_json.addonNames.join(", ")}`
                                  : ""}
                                {it.options_json.note ? ` · ${locale === "km" ? "ចំណាំ" : "Note"}: ${it.options_json.note}` : ""}
                              </div>
                            )}
                          </div>
                          {totalQty > 1 && (
                            <button
                              type="button"
                              className={`coQtyCounter ${isAllDone ? "done" : doneQty > 0 ? "partial" : ""}`}
                              title={locale === "km" ? "ចុចដើម្បីរាប់កែវរួចរាល់" : "Tap to count completed items"}
                              onClick={() => updateOrderItemDone(itemKey, isAllDone ? 0 : doneQty + 1)}
                            >
                              {isAllDone ? `✓ ${doneQty}/${totalQty}` : `${doneQty}/${totalQty}`}
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>

                  {order.notes && <div className="cpCartNote">{locale === "km" ? "ចំណាំការបញ្ជាទិញ" : "Order note"}: {order.notes}</div>}

                  {balanceDue > 0 && (
                    <button
                      type="button"
                      className="coPayBtn"
                      onClick={() => {
                        setBalanceOrder(order);
                        setBalanceAmount(String(balanceDue));
                        setBalanceMethod("cash");
                      }}
                    >
                      <WorkspaceIcon name="revenue" size={17} />
                      <span>
                        {locale === "km" ? "ទទួលការបង់ប្រាក់" : "Record payment"} · {fmtKhr(balanceDue)}
                      </span>
                    </button>
                  )}

                  {/* Visual dynamic kitchen status flow (controlled from Settings) */}
                  {(() => {
                    const steps = enabledFlowSteps;
                    const rawIdx = steps.indexOf(order.order_status as (typeof steps)[number]);
                    const currentIdx = rawIdx >= 0 ? rawIdx : 0;
                    const nextStep = currentIdx < steps.length - 1 ? steps[currentIdx + 1] : null;
                    const progressPct = steps.length > 1 ? (currentIdx / (steps.length - 1)) * 100 : 100;
                    const nextLabelMap: Record<(typeof steps)[number], string> =
                      locale === "km"
                        ? { waiting: "រង់ចាំ", preparing: "ចាប់ផ្តើមរៀបចំ", ready: "ដាក់ថា រួចរាល់", served: "បានបម្រើរួច" }
                        : { waiting: "Waiting", preparing: "Start preparing", ready: "Mark ready", served: "Mark served" };
                    return (
                      <div className="coFlowWrap" aria-label={locale === "km" ? "លំដាប់ការងារផ្ទះបាយ" : "Kitchen progress"}>
                        <div className="coFlowTrack" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
                          {steps.length > 1 && (
                            <div
                              className="coFlowLine"
                              aria-hidden="true"
                              style={{ left: `${50 / steps.length}%`, right: `${50 / steps.length}%` }}
                            >
                              <span style={{ width: `${progressPct}%` }} />
                            </div>
                          )}
                          {steps.map((st, idx) => {
                            const done = idx < currentIdx;
                            const active = idx === currentIdx;
                            return (
                              <button
                                key={st}
                                type="button"
                                className={`coFlowStep ${done ? "done" : ""} ${active ? "active" : ""}`}
                                aria-current={active ? "step" : undefined}
                                onClick={() => void handleAdvanceOrder(order.id, st)}
                              >
                                <span className="coFlowDot">{done ? "✓" : idx + 1}</span>
                                <span className="coFlowLabel">{locale === "km" ? t(st) : st[0].toUpperCase() + st.slice(1)}</span>
                              </button>
                            );
                          })}
                        </div>
                        {nextStep && order.status !== "voided" && (
                          <button
                            type="button"
                            className="coFlowNextBtn"
                            onClick={() => void handleAdvanceOrder(order.id, nextStep)}
                          >
                            <span>{nextLabelMap[nextStep]}</span>
                            <WorkspaceIcon name="right" size={16} />
                          </button>
                        )}
                      </div>
                    );
                  })()}

                  <div className="coActionGrid">
                    {order.status !== "voided" && (
                      <button
                        type="button"
                        className="coSubAction"
                        onClick={() => {
                          setReceiptReprintOrder(order);
                          window.setTimeout(() => window.print(), 80);
                        }}
                      >
                        <WorkspaceIcon name="receipt" size={15} />
                        <span>{locale === "km" ? "ព្រីនឡើងវិញ" : "Reprint"}</span>
                      </button>
                    )}
                    {refundable > 0 && order.status === "completed" && (
                      <button
                        type="button"
                        className="coSubAction warn"
                        onClick={() => {
                          setRefundOrder(order);
                          setRefundAmount(String(refundable));
                          setRefundMethod((order.sale_payments?.[0]?.method as PaymentMethodCode) ?? "cash");
                          setRefundReason("");
                          setRefundPin("");
                        }}
                      >
                        <span>{locale === "km" ? "សងប្រាក់" : "Refund"}</span>
                      </button>
                    )}
                    {actualPaid > 0 && (
                      <button
                        type="button"
                        className="coSubAction"
                        onClick={() => {
                          setEditingBillOrder(order);
                          setEditBillMethod("khqr");
                          setEditBillReason("");
                          setEditBillPin("");
                        }}
                      >
                        <span>{t("Change payment type")}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="coSubAction danger"
                      onClick={() => {
                        setCancellingOrder(order);
                        setCancelReason("");
                        setCancelPin("");
                        setCancelDrinkMade(order.order_status === "ready");
                      }}
                    >
                      <span>{locale === "km" ? "បោះបង់" : "Cancel"}</span>
                    </button>
                  </div>

                  {orderPrinters.length > 0 && (
                    <div className="cpPrinterTicketActions">
                      {orderPrinters.map((printer) => (
                        <button
                          type="button"
                          className="cpPrintTicketButton"
                          key={printer.id}
                          onClick={() => {
                            setTicketPrintOrder(order);
                            setTicketPrintPrinterId(printer.id);
                            window.setTimeout(() => window.print(), 80);
                          }}
                        >
                          <WorkspaceIcon name="orders" size={16} />
                          {locale === "km" ? `បោះពុម្ព · ${printer.name}` : `Print · ${printer.name}`}
                        </button>
                      ))}
                    </div>
                  )}
                  </div>}
                </div>
              );
            })
          )}
        </div>
      </>;
      })()}

      {/* ======================== CHOOSE PRODUCT POPUP ======================== */}
      {choosingProduct && (() => {
        const shortages = getRecipeShortages(choosingProduct.id, optSize, optQty);
        return (
          <div className="pmodBackdrop" onClick={() => setChoosingProduct(null)}>
            <div
              className="pmodCard"
              role="dialog"
              aria-modal="true"
              aria-label={choosingProduct.name}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="pmodHandle" aria-hidden="true" />
              <div className="pmodHead">
                <div className="pmodTitleGroup">
                  <h2>{choosingProduct.name}</h2>
                  <span className="pmodPriceTag">{fmtKhr(choosingUnitRiel)}</span>
                </div>
                <button
                  type="button"
                  className="pmodCloseBtn"
                  aria-label={t("Close")}
                  onClick={() => setChoosingProduct(null)}
                >
                  ×
                </button>
              </div>

              <div className="pmodBody">
                {choosingProductSizes.length > 0 && (
                  <div className="pmodSection">
                    <p className="pmodLabel">{t("Size")}</p>
                    <div className="pmodChips">
                      {choosingProductSizes.map((s) => (
                        <button
                          key={s.size_code}
                          type="button"
                          className={`pmodChip ${optSize === s.size_code ? "active" : ""}`}
                          onClick={() => setOptSize(s.size_code)}
                        >
                          {s.size_code} · {fmtKhr(toRiel(s.unit_amount, choosingProduct.currency))}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="pmodSection">
                  <p className="pmodLabel">{t("Sweetness")}</p>
                  <div className="pmodChips sweetGrid">
                    {SWEETNESS_LEVELS.map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        className={`pmodChip ${optSweet === pct ? "active" : ""}`}
                        onClick={() => setOptSweet(pct)}
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                </div>

                {milkAddons.length > 0 && (
                  <div className="pmodSection">
                    <p className="pmodLabel">{t("Milk")}</p>
                    <div className="pmodChips">
                      {milkAddons.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          className={`pmodChip ${optMilk === m.name ? "active" : ""}`}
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
                  <div className="pmodSection">
                    <p className="pmodLabel">{t("Add-ons")}</p>
                    <div className="pmodChips">
                      {extraAddons.map((a) => {
                        const active = optAddons.includes(a.name);
                        return (
                          <button
                            key={a.id}
                            type="button"
                            className={`pmodChip ${active ? "active" : ""}`}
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

                <div className="pmodQtyRow">
                  <p className="pmodLabel">{t("Quantity")}</p>
                  <div className="pmodStepper">
                    <button
                      type="button"
                      aria-label="Decrease quantity"
                      disabled={optQty <= 1}
                      onClick={() => setOptQty((q) => Math.max(1, q - 1))}
                    >
                      −
                    </button>
                    <span>{optQty}</span>
                    <button
                      type="button"
                      aria-label="Increase quantity"
                      onClick={() => setOptQty((q) => q + 1)}
                    >
                      +
                    </button>
                  </div>
                </div>

                <div className="pmodSection">
                  <label className="pmodLabel" htmlFor="pmodNoteInput">
                    {t("Item note")}
                  </label>
                  <input
                    id="pmodNoteInput"
                    type="text"
                    className="pmodNoteInput"
                    placeholder={t("Less ice, hot...")}
                    value={optNote}
                    onChange={(e) => setOptNote(e.target.value)}
                  />
                </div>

                {shortages.length > 0 && (
                  <div className="pmodWarn" role="status">
                    <WorkspaceIcon name="waiting" size={17} />
                    <span>
                      {locale === "km" ? "ប្រយ័ត្ន — ស្តុកទាប៖ " : "Low stock: "}
                      {shortages.join(", ")}
                    </span>
                  </div>
                )}
              </div>

              <div className="pmodFooter">
                <button
                  type="button"
                  className="pmodSubmitBtn"
                  onClick={handleAddConfiguredToCart}
                >
                  <span>{t("Add to order")}</span>
                  <span>·</span>
                  <span>{fmtKhr(choosingUnitRiel * optQty)}</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {showComboBuilder && <div className="modalBackdrop" onClick={() => setShowComboBuilder(false)}>
        <div className="cpModalCard cpComboModal" role="dialog" aria-modal="true" aria-label="Build coffee and bakery combo" onClick={event => event.stopPropagation()}>
          <div className="cpCartHeader"><h2>{locale === "km" ? "កញ្ចប់កាហ្វេ + នំ" : "Coffee + bakery combo"}</h2>
            <button type="button" className="apBtnSmall" onClick={() => setShowComboBuilder(false)}>{t("Close")}</button></div>
          <p className="apHelper">Choose one drink and one food product. Both items are added to the order at their regular prices.</p>
          <label className="cpPromotionField">Drink
            <select value={comboDrinkId} onChange={event => setComboDrinkId(event.target.value)}>
              {products.filter(product => product.is_available && ["coffee", "tea"].includes(categoryIcon(categories.find(category => category.id === product.category_id)?.name ?? product.name)))
                .map(product => <option key={product.id} value={product.id}>{product.name}</option>)}
            </select>
          </label>
          <label className="cpPromotionField">Bakery or food item
            <select value={comboBakeryId} onChange={event => setComboBakeryId(event.target.value)}>
              {products.filter(product => product.is_available && categoryIcon(categories.find(category => category.id === product.category_id)?.name ?? product.name) === "food")
                .map(product => <option key={product.id} value={product.id}>{product.name}</option>)}
            </select>
          </label>
          <button type="button" className="cpPayBigBtn" disabled={!comboDrinkId || !comboBakeryId} onClick={handleAddCombo}>Add combo to order</button>
        </div>
      </div>}

      {priceOverrideItem && <div className="modalBackdrop" onClick={() => setPriceOverrideItem(null)}>
        <form className="cpModalCard cpPriceOverrideModal" role="dialog" aria-modal="true" aria-label="Authorized price override"
          onClick={event => event.stopPropagation()} onSubmit={event => { event.preventDefault(); void handleSavePriceOverride(); }}>
          <div className="cpCartHeader"><h2>Override item price</h2>
            <button type="button" className="apBtnSmall" onClick={() => setPriceOverrideItem(null)}>{t("Close")}</button></div>
          <p className="apHelper">{priceOverrideItem.name}{priceOverrideItem.sizeCode ? ` (${priceOverrideItem.sizeCode})` : ""}. Owner PIN is required and the original price will be recorded.</p>
          <label className="cpPromotionField">New unit price (KHR)
            <input type="number" min="0" step="100" value={priceOverrideAmount} onChange={event => setPriceOverrideAmount(event.target.value)} required/>
          </label>
          <label className="cpPromotionField">Owner PIN
            <input type="password" inputMode="numeric" maxLength={4} value={priceOverridePin}
              onChange={event => setPriceOverridePin(event.target.value.replace(/\D/g, "").slice(0, 4))} required/>
          </label>
          <button type="submit" className="cpPayBigBtn" disabled={priceOverridePin.length !== 4 || !priceOverrideAmount}>Approve price</button>
        </form>
      </div>}

      {balanceOrder && (() => {
        const balanceDue = Math.max(0, balanceOrder.total_amount - (balanceOrder.paid_amount ?? 0));
        return (
          <div className="pmBackdrop" onClick={() => !payBusy && setBalanceOrder(null)}>
            <form
              className="pmCard"
              role="dialog"
              aria-modal="true"
              aria-label={locale === "km" ? "ទទួលការបង់ប្រាក់" : "Record order payment"}
              onClick={(event) => event.stopPropagation()}
              onSubmit={(event) => {
                event.preventDefault();
                void handleRecordBalancePayment();
              }}
            >
              <div className="pmHandle" aria-hidden="true" />
              <div className="pmHead">
                <div>
                  <h2>{locale === "km" ? "ទទួលការបង់ប្រាក់" : "Record payment"}</h2>
                  <small>{balanceOrder.receipt_number}</small>
                </div>
                <button type="button" className="pmClose" disabled={payBusy} aria-label={t("Close")} onClick={() => setBalanceOrder(null)}>
                  ×
                </button>
              </div>
              <div className="pmBody">
                {bannerError && <p className="apAlertError" role="alert" style={{ margin: 0 }}>{bannerError}</p>}
                <div className="pmTotalCard">
                  <div>
                    <span>{locale === "km" ? "នៅខ្វះ (KHR)" : "Balance due (KHR)"}</span>
                    <strong>{fmtKhr(balanceDue)}</strong>
                  </div>
                  <div>
                    <span>{locale === "km" ? "នៅខ្វះ (USD)" : "Balance due (USD)"}</span>
                    <strong>{fmtUsd(balanceDue, exchangeRate)}</strong>
                  </div>
                </div>
                <div>
                  <p className="pmSectionLabel" style={{ marginBottom: 6 }}>{locale === "km" ? "វិធីទូទាត់" : "Payment method"}</p>
                  <div className="pmMethods">
                    {enabledPayOptions.map((opt) => (
                      <button
                        key={opt.code}
                        type="button"
                        className={`pmMethodBtn ${balanceMethod === opt.code ? "active" : ""}`}
                        onClick={() => setBalanceMethod(opt.code)}
                      >
                        {t(opt.label)}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="pmField">
                  <label htmlFor="balanceAmtInput">{locale === "km" ? "ចំនួនប្រាក់ទទួល (KHR)" : "Amount received (KHR)"}</label>
                  <input
                    id="balanceAmtInput"
                    type="number"
                    min="1"
                    max={balanceDue}
                    step="1"
                    value={balanceAmount}
                    onChange={(event) => setBalanceAmount(event.target.value)}
                    required
                  />
                </div>
              </div>
              <div className="pmFooter">
                <button type="submit" className="pmSubmitBtn" disabled={payBusy}>
                  {payBusy ? (locale === "km" ? "កំពុងរក្សាទុក…" : "Saving…") : `${locale === "km" ? "រក្សាទុកការបង់ប្រាក់" : "Save payment"} · ${fmtKhr(Number(balanceAmount) || 0)}`}
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {refundOrder && <div className="modalBackdrop" onClick={() => !payBusy && setRefundOrder(null)}>
        <form className="cpModalCard cpBalanceModal" role="dialog" aria-modal="true" aria-label="Refund sale payment"
          onClick={event => event.stopPropagation()} onSubmit={event => { event.preventDefault(); void handleRefundPayment(); }}>
          <div className="cpCartHeader"><h2>Refund payment</h2>
            <button type="button" className="apBtnSmall" disabled={payBusy} onClick={() => setRefundOrder(null)}>{t("Close")}</button></div>
          <p className="apHelper">{refundOrder.receipt_number} · Refundable {fmtKhr(Math.max(0, (refundOrder.paid_amount ?? refundOrder.total_amount) - (refundOrder.refunded_amount ?? 0)))}</p>
          <label className="cpPromotionField">Refund method<select value={refundMethod} onChange={event => setRefundMethod(event.target.value as PaymentMethodCode)}>
            {enabledPayOptions.map(option => <option key={option.code} value={option.code}>{option.label}</option>)}
          </select></label>
          <label className="cpPromotionField">Refund amount (KHR)<input type="number" min="1" max={Math.max(0, (refundOrder.paid_amount ?? refundOrder.total_amount) - (refundOrder.refunded_amount ?? 0))}
            step="1" value={refundAmount} onChange={event => setRefundAmount(event.target.value)} required/></label>
          <label className="cpPromotionField">Reason<input value={refundReason} onChange={event => setRefundReason(event.target.value)} required/></label>
          <label className="cpPromotionField">Owner PIN<input type="password" inputMode="numeric" maxLength={4} value={refundPin}
            onChange={event => setRefundPin(event.target.value.replace(/\D/g, "").slice(0, 4))} required/></label>
          <button type="submit" className="cpRefundButton" disabled={payBusy}>{payBusy ? "Saving…" : "Confirm refund"}</button>
        </form>
      </div>}

      {/* ======================== PAYMENT MODAL ======================== */}
      {showPayModal && (
        <div className="pmBackdrop" onClick={() => !payBusy && setShowPayModal(false)}>
          <div className="pmCard" role="dialog" aria-modal="true" aria-label={t("Payment")} onClick={(e) => e.stopPropagation()}>
            <div className="pmHandle" aria-hidden="true" />
            <div className="pmHead">
              <h2>{t("Payment")}</h2>
              <button type="button" className="pmClose" aria-label={t("Close")} onClick={() => setShowPayModal(false)}>
                ×
              </button>
            </div>

            <div className="pmBody">
              {bannerError && <p className="apAlertError" role="alert" style={{ margin: 0 }}>{bannerError}</p>}
              {stockWarnings.length > 0 && (
                <p className="apHelper" role="status" style={{ margin: 0 }}>
                  {locale === "km" ? "ស្តុកមិនគ្រប់គ្រាន់។ អាចបន្តការលក់បាន។" : "Low stock. You can still complete this sale."}{" "}
                  {stockWarnings.join(", ")}
                </p>
              )}

              {/* Hero Total Card */}
              <div className="pmTotalCard">
                <div>
                  <span>{t("Total (KHR)")}</span>
                  <strong>{fmtKhr(totalKhr)}</strong>
                </div>
                <div>
                  <span>{t("Total (USD)")}</span>
                  <strong>{fmtUsd(totalKhr, exchangeRate)}</strong>
                </div>
              </div>

              {/* Stand number & Exchange rate side-by-side */}
              <div className={serviceType === "stand" && !orderTable ? "pmRow2" : ""}>
                {serviceType === "stand" && (orderTable ? (
                  <p className="apHelper" style={{ margin: "0 0 8px" }}>
                    {locale === "km" ? "តុ" : "Table"} {orderTable.name}
                  </p>
                ) : (
                  <div className="pmField">
                    <label htmlFor="cashier-stand-number">{locale === "km" ? "លេខស្តង់" : "Stand #"}</label>
                    <select
                      id="cashier-stand-number"
                      value={standNumber ?? ""}
                      onChange={(e) => setStandNumber(e.target.value ? Number(e.target.value) : null)}
                    >
                      <option value="">{locale === "km" ? "ជ្រើសលេខ" : "Select"}</option>
                      {Array.from({ length: 30 }, (_, i) => i + 1).map((n) => (
                        <option key={n} value={n} disabled={busyStands.has(n)}>
                          #{n}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}

                <div className="pmField">
                  <label>{locale === "km" ? "អត្រាប្តូរ (1 USD)" : "Rate (KHR / $1)"}</label>
                  <input
                    type="number"
                    min="100"
                    value={exchangeRate}
                    onChange={(e) => setExchangeRate(Math.max(100, Number.parseInt(e.target.value, 10) || 4100))}
                  />
                </div>
              </div>

              {/* Payment method chips front & center */}
              {!compSale && !creditSale && !splitPayment && (
                <div>
                  <p className="pmSectionLabel" style={{ marginBottom: 6 }}>
                    {locale === "km" ? "វិធីទូទាត់" : "Payment method"}
                  </p>
                  <div className="pmMethods">
                    {enabledPayOptions.map((opt) => (
                      <button
                        key={opt.code}
                        type="button"
                        className={`pmMethodBtn ${payMethod === opt.code ? "active" : ""}`}
                        onClick={() => setPayMethod(opt.code)}
                      >
                        {t(opt.label)}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {!compSale && !creditSale && partialPayment && (
                <div className="pmField">
                  <label>{locale === "km" ? "ប្រាក់បង់ឥឡូវ (KHR)" : "Amount paid now (KHR)"}</label>
                  <input
                    type="number"
                    min="1"
                    max={totalKhr}
                    step="1"
                    inputMode="numeric"
                    value={partialAmount}
                    placeholder={`Up to ${totalKhr.toLocaleString("en-US")}`}
                    onChange={(event) => setPartialAmount(event.target.value)}
                  />
                </div>
              )}

              {!compSale && !creditSale && splitPayment && (
                <div className="cpSplitPayments">
                  <p>{locale === "km" ? "បញ្ចូលចំនួនប្រាក់សម្រាប់វិធីនីមួយៗ។" : "Enter the amount for each method."}</p>
                  {enabledPayOptions.map((option) => (
                    <label key={option.code}>
                      {t(option.label)}
                      <input
                        type="number"
                        min="0"
                        step="1"
                        inputMode="numeric"
                        value={splitAmounts[option.code] ?? ""}
                        placeholder="0 KHR"
                        onChange={(event) => setSplitAmounts((current) => ({ ...current, [option.code]: event.target.value }))}
                      />
                    </label>
                  ))}
                  <strong className={splitAllocatedKhr === plannedPaymentKhr ? "balanced" : "unbalanced"}>
                    {locale === "km" ? "បានបែងចែក" : "Allocated"} {fmtKhr(splitAllocatedKhr)} / {fmtKhr(plannedPaymentKhr)}
                  </strong>
                </div>
              )}

              {/* Cash quick-tender & change */}
              {!compSale && !creditSale && ((!splitPayment && payMethod === "cash") || (splitPayment && splitCashAllocationKhr > 0)) ? (
                <>
                  <div className="pmQuickRow">
                    {[splitPayment ? splitCashAllocationKhr : plannedPaymentKhr, 10000, 20000, 50000, 100000].map((amt, i) => (
                      <button
                        key={i}
                        type="button"
                        className="pmQuickChip"
                        onClick={() => setCashTenderedKhr(String(amt))}
                      >
                        {i === 0 ? (locale === "km" ? "លុយគ្រប់" : "Exact") : fmtKhr(amt)}
                      </button>
                    ))}
                  </div>
                  <div className="pmField">
                    <label>{t("Cash received (៛)")}</label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={cashTenderedKhr}
                      onChange={(e) => setCashTenderedKhr(e.target.value)}
                    />
                  </div>
                  <div className="pmChangeBar">
                    <span>{t("Change")}</span>
                    <strong>{fmtKhr(splitPayment ? Math.max(0, cashPaidNum - splitCashAllocationKhr) : changeKhr)}</strong>
                  </div>
                </>
              ) : !compSale && !creditSale && ((!splitPayment && payMethod !== "cash") || (splitPayment && Number.parseInt(splitAmounts.khqr ?? "0", 10) > 0)) ? (
                <div className="cpKhqrBox">
                  {khqrUrl ? (
                    <img src={khqrUrl} alt="KHQR Payment" className="cpKhqrImg" />
                  ) : (
                    <p className="apEmptyText">{locale === "km" ? "បញ្ចូលតំណរូបភាព KHQR ខាងក្រោម។" : "Paste your KHQR image URL below to show it here."}</p>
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
              ) : null}

              {/* Discounts accordion */}
              {sellLayout.enableDiscounts && (
                <details className="pmMore">
                  <summary>
                    <span>{locale === "km" ? "បញ្ចុះតម្លៃ និងប្រូម៉ូសិន" : "Discounts & promotions"}</span>
                    {effectiveDiscountKhr > 0 && <strong style={{ color: "#156242" }}>−{fmtKhr(effectiveDiscountKhr)}</strong>}
                  </summary>
                  <div className="pmMoreBody">
                    <div className="cpDiscountMode" role="group" aria-label="Discount type">
                      <button type="button" aria-pressed={discountMode === "fixed"} onClick={() => { setDiscountMode("fixed"); setDiscountVerified(false); setDiscountApprovedBy(""); }}>
                        {locale === "km" ? "ចំនួនទឹកប្រាក់" : "Fixed amount"}
                      </button>
                      <button type="button" aria-pressed={discountMode === "percent"} onClick={() => { setDiscountMode("percent"); setDiscountVerified(false); setDiscountApprovedBy(""); }}>
                        {locale === "km" ? "ភាគរយ (%)" : "Percentage"}
                      </button>
                    </div>
                    <label className="cpPromotionField">
                      {discountMode === "percent" ? (locale === "km" ? "ភាគរយបញ្ចុះតម្លៃ" : "Discount percent") : (locale === "km" ? "ទឹកប្រាក់បញ្ចុះ (KHR)" : "Discount amount (KHR)")}
                      <input
                        type="number"
                        min="0"
                        max={discountMode === "percent" ? 100 : undefined}
                        step={discountMode === "percent" ? "1" : "100"}
                        placeholder={discountMode === "percent" ? "10%" : "5,000"}
                        value={discountKhr}
                        onChange={(e) => { setDiscountKhr(e.target.value); setDiscountVerified(false); setDiscountApprovedBy(""); }}
                      />
                    </label>
                    <div className="cpDiscountAuthorize">
                      <input type="password" inputMode="numeric" maxLength={4} placeholder="Owner PIN" value={discountPin}
                        onChange={(e) => { setDiscountPin(e.target.value.replace(/\D/g, "").slice(0, 4)); setDiscountVerified(false); setDiscountApprovedBy(""); }} />
                      <button type="button" className="apBtnSmall" onClick={() => void handleVerifyDiscountPin()}>{discountVerified ? "Approved" : "Approve"}</button>
                    </div>
                    <label className="cpPromotionField">Buy 1 Get 1 free
                      <select value={promotionProductId} onChange={(e) => setPromotionProductId(e.target.value)}>
                        <option value="">No promotion</option>
                        {cart.filter((item) => item.quantity >= 2).map((item) => <option key={item.key} value={item.productId}>{item.name} · {Math.floor(item.quantity / 2)} free</option>)}
                      </select>
                    </label>
                    {promotionDiscountKhr > 0 && <p className="cpPromotionApplied">{promotionFreeQty} free · −{fmtKhr(promotionDiscountKhr)}</p>}
                  </div>
                </details>
              )}

              {/* Advanced options collapsed cleanly */}
              <details className="pmMore" open={compSale || creditSale || splitPayment || partialPayment || undefined}>
                <summary>
                  <span>{locale === "km" ? "ជម្រើសបន្ថែម (បង់ចែក, បង់ខ្លះ, ជំពាក់)" : "More options (Split, Partial, Credit, Comp)"}</span>
                </summary>
                <div className="pmMoreBody">
                  <label className="pmOptionRow">
                    <input type="checkbox" checked={splitPayment} onChange={(event) => { setSplitPayment(event.target.checked); if (event.target.checked) { setPartialPayment(false); setCompSale(false); setCreditSale(false); } }} />
                    <span>{locale === "km" ? "បង់ចែកច្រើនវិធី" : "Split payment across methods"}</span>
                  </label>
                  <label className="pmOptionRow">
                    <input type="checkbox" checked={partialPayment} onChange={(event) => { setPartialPayment(event.target.checked); setSplitAmounts({}); if (event.target.checked) { setSplitPayment(false); setCompSale(false); setCreditSale(false); } }} />
                    <span>{locale === "km" ? "បង់មួយផ្នែក (នៅខ្វះ)" : "Partial payment (leave balance due)"}</span>
                  </label>
                  <label className="pmOptionRow">
                    <input type="checkbox" checked={compSale} onChange={(event) => { setCompSale(event.target.checked); setCompApprovedBy(""); if (event.target.checked) { setSplitPayment(false); setPartialPayment(false); setCreditSale(false); setCreditApprovedBy(""); } }} />
                    <span>{locale === "km" ? "ឥតគិតថ្លៃ (PIN ម្ចាស់)" : "Authorized no-charge sale"}</span>
                  </label>
                  {compSale && (
                    <div className="cpCompFields">
                      <input value={compReason} onChange={(event) => { setCompReason(event.target.value); setCompApprovedBy(""); }} placeholder="Reason for complimentary sale" />
                      <input type="password" inputMode="numeric" maxLength={4} value={compPin} onChange={(event) => { setCompPin(event.target.value.replace(/\D/g, "").slice(0, 4)); setCompApprovedBy(""); }} placeholder="Owner PIN" />
                      <button type="button" className="apBtnSmall" onClick={() => void handleApproveComp()}>{compApprovedBy ? `Approved · ${compApprovedBy}` : "Approve"}</button>
                    </div>
                  )}
                  <label className="pmOptionRow">
                    <input type="checkbox" checked={creditSale} onChange={(event) => { setCreditSale(event.target.checked); setCreditApprovedBy(""); if (event.target.checked) { setCompSale(false); setSplitPayment(false); setPartialPayment(false); } }} />
                    <span>{locale === "km" ? "ជំពាក់គណនីអតិថិជន" : "Charge to customer account (pay later)"}</span>
                  </label>
                  {creditSale && (
                    <div className="cpCompFields">
                      <input value={customerName} onChange={(event) => {
                        const name = event.target.value; setCustomerName(name); setCreditApprovedBy("");
                        setCustomerId(customerOptions.find((option) => option.name.toLowerCase() === name.trim().toLowerCase())?.id ?? null);
                      }} placeholder="Customer name" />
                      <input value={creditReason} onChange={(event) => { setCreditReason(event.target.value); setCreditApprovedBy(""); }} placeholder="Credit reason" />
                      <input type="password" inputMode="numeric" maxLength={4} value={creditPin} onChange={(event) => { setCreditPin(event.target.value.replace(/\D/g, "").slice(0, 4)); setCreditApprovedBy(""); }} placeholder="Owner PIN" />
                      <button type="button" className="apBtnSmall" onClick={() => void handleApproveCredit()}>{creditApprovedBy ? `Approved · ${creditApprovedBy}` : "Approve"}</button>
                    </div>
                  )}
                </div>
              </details>
            </div>

            {/* Sticky primary CTA */}
            <div className="pmFooter">
              <button
                type="button"
                className="pmSubmitBtn"
                disabled={payBusy || (compSale && (!compApprovedBy || !compReason.trim())) || (creditSale && (!creditApprovedBy || !hasCreditCustomer || !creditReason.trim())) || (!compSale && !creditSale && !splitPayment && payMethod === "cash" && cashPaidNum < plannedPaymentKhr) ||
                  (splitPayment && !compSale && !creditSale && (splitAllocatedKhr !== plannedPaymentKhr || (splitCashAllocationKhr > 0 && cashPaidNum < splitCashAllocationKhr))) ||
                  (serviceType === "stand" && !orderTable && (!standNumber || busyStands.has(standNumber)))}
                onClick={() => void handleCompletePayment()}
              >
                {payBusy
                  ? (locale === "km" ? "កំពុងដំណើរការ…" : "Processing…")
                  : compSale
                    ? (locale === "km" ? "បញ្ចប់ការលក់ឥតគិតថ្លៃ" : "Complete no-charge sale")
                    : creditSale
                      ? `${locale === "km" ? "កត់ត្រាជំពាក់" : "Charge account"} · ${fmtKhr(totalKhr)}`
                      : splitPayment
                        ? `${locale === "km" ? "បញ្ជាក់ការបង់ចែក" : "Confirm split payment"} · ${fmtKhr(plannedPaymentKhr)}`
                        : partialPayment
                          ? `${locale === "km" ? "កត់ត្រាបង់ខ្លះ" : "Record payment"} · ${fmtKhr(plannedPaymentKhr)}`
                          : payMethod === "khqr"
                            ? t("Confirm money received")
                            : `${locale === "km" ? "បញ្ជាក់ការទូទាត់" : "Complete payment"} · ${fmtKhr(totalKhr)}`}
              </button>
            </div>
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

      {ticketPrintOrder && <div className="cpKitchenPrint" aria-hidden="true">
        <h1>{branchName}</h1>
        <div className="cpKitchenPrintOrder">{ticketPrintOrder.receipt_number}</div>
        <p>{ticketPrintOrder.dining_table_name ? `Table ${ticketPrintOrder.dining_table_name}` : ticketPrintOrder.service_type === "stand" && ticketPrintOrder.stand_number ? `Stand #${ticketPrintOrder.stand_number}` : "Takeaway"}</p>
        <p>{new Date(ticketPrintOrder.sold_at).toLocaleString()}</p>
        {printerDestinations.filter(printer => printer.id === ticketPrintPrinterId && printer.is_active).map(printer => {
          const routedItems = ticketPrintOrder.items.filter(item => products.some(product => product.id === item.product_id && product.printer_id === printer.id));
          if (!routedItems.length) return null;
          return <section className="cpKitchenPrintGroup" key={printer.id}>
            <h2>{printer.name}{printer.location ? ` · ${printer.location}` : ""}</h2>
            {routedItems.map((item, index) => <div className="cpKitchenPrintItem" key={`${item.product_id}-${index}`}>
              <strong>{item.quantity}× {item.product_name}{item.size_code ? ` (${item.size_code})` : ""}</strong>
              {item.options_json && <small>
                {item.options_json.sweetness !== undefined ? `Sweet ${item.options_json.sweetness}%` : ""}
                {item.options_json.milkName ? ` · ${item.options_json.milkName}` : ""}
                {item.options_json.addonNames?.length ? ` · ${item.options_json.addonNames.join(", ")}` : ""}
                {item.options_json.note ? ` · ${item.options_json.note}` : ""}
              </small>}
            </div>)}
          </section>;
        })}
        {ticketPrintOrder.notes && <p className="cpKitchenPrintNote">Order note: {ticketPrintOrder.notes}</p>}
      </div>}

      {receiptReprintOrder && <div className="cpReprintPrint" aria-hidden="true">
        <h1>{branchName}</h1>
        <div className="cpKitchenPrintOrder">REPRINT · {receiptReprintOrder.receipt_number}</div>
        <p>{receiptReprintOrder.dining_table_name ? `Table ${receiptReprintOrder.dining_table_name}` : receiptReprintOrder.service_type === "stand" && receiptReprintOrder.stand_number ? `Stand #${receiptReprintOrder.stand_number}` : "Takeaway"}</p>
        {receiptReprintOrder.customer_name && <p>Customer: {receiptReprintOrder.customer_name}</p>}
        <p>{new Date(receiptReprintOrder.sold_at).toLocaleString()}</p>
        <hr/>
        {receiptReprintOrder.items.map((item, index) => <div className="cpKitchenPrintItem" key={`${item.product_id}-${index}`}>
          <strong>{item.quantity}× {item.product_name}</strong>
          <small>{fmtKhr(Number(item.line_total_amount ?? item.unit_amount ?? 0))}</small>
        </div>)}
        <hr/>
        <div className="cpKitchenPrintItem"><strong>Total</strong><strong>{fmtKhr(receiptReprintOrder.total_amount)}</strong></div>
        <div className="cpKitchenPrintItem"><strong>Paid</strong><strong>{fmtKhr(receiptReprintOrder.paid_amount ?? receiptReprintOrder.total_amount)}</strong></div>
        {receiptReprintOrder.status === "completed" && (receiptReprintOrder.payment_status === "partial" || receiptReprintOrder.payment_status === "unpaid") &&
          Math.max(0, receiptReprintOrder.total_amount - (receiptReprintOrder.paid_amount ?? 0)) > 0 &&
          <div className="cpKitchenPrintItem"><strong>Balance due</strong><strong>{fmtKhr(receiptReprintOrder.total_amount - (receiptReprintOrder.paid_amount ?? 0))}</strong></div>}
        <p>Payment: {receiptReprintOrder.sale_payments?.map(payment => payment.method).join(" + ") || "No-charge"}</p>
        <p>Status: {receiptReprintOrder.order_status}</p>
        <p>REPRINT</p>
      </div>}

      {itemDiscountTarget && <div className="modalBackdrop" onClick={() => setItemDiscountTarget(null)}>
        <div className="cpModalCard cpItemDiscountModal" role="dialog" aria-modal="true" aria-label="Discount item" onClick={event => event.stopPropagation()}>
          <div className="cpCartHeader"><h2>Discount item</h2>
            <button type="button" className="apBtnSmall" onClick={() => setItemDiscountTarget(null)}>×</button></div>
          <p className="apHelper">{itemDiscountTarget.name} · {itemDiscountTarget.quantity} × {fmtKhr(itemDiscountTarget.unitRiel)}</p>
          <div className="cpDiscountMode" role="group" aria-label="Item discount type">
            <button type="button" aria-pressed={itemDiscountMode === "percent"} onClick={() => setItemDiscountMode("percent")}>Percent</button>
            <button type="button" aria-pressed={itemDiscountMode === "fixed"} onClick={() => setItemDiscountMode("fixed")}>Fixed KHR</button>
          </div>
          <label className="cpPromotionField">{itemDiscountMode === "percent" ? "Discount percent" : "Discount amount (KHR)"}
            <input type="number" min="0" max={itemDiscountMode === "percent" ? 100 : undefined}
              step={itemDiscountMode === "percent" ? "1" : "100"} inputMode="numeric" value={itemDiscountValue}
              placeholder={itemDiscountMode === "percent" ? "10%" : "5,000"} onChange={event => setItemDiscountValue(event.target.value)}/>
          </label>
          <label className="cpPromotionField">Owner PIN
            <input type="password" inputMode="numeric" maxLength={4} value={itemDiscountPin}
              onChange={event => setItemDiscountPin(event.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="4-digit PIN"/>
          </label>
          <div className="cpItemDiscountActions">
            <button type="button" className="apBtnCancel" onClick={() => setItemDiscountTarget(null)}>Cancel</button>
            {itemDiscountTarget.discountValue !== undefined && <button type="button" className="apBtnCancel" onClick={() => {
              setCart(current => current.map(item => item.key === itemDiscountTarget.key
                ? { ...item, discountMode: undefined, discountValue: undefined, discountApprovedBy: undefined } : item));
              setItemDiscountTarget(null);
            }}>Remove discount</button>}
            <button type="button" className="apBtnSave" disabled={!itemDiscountValue || Number(itemDiscountValue) <= 0 || itemDiscountPin.length !== 4}
              onClick={() => void handleApplyItemDiscount()}>Apply discount</button>
          </div>
        </div>
      </div>}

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
                  <div className="cpHeldActions">
                    {cart.length > 0 && <button type="button" className="apBtnSmall" onClick={() => void handleMergeHeldOrder(h)}>Merge</button>}
                    <button type="button" className="apBtnSave" onClick={() => void handleResumeHeldOrder(h)}>{t("Resume")}</button>
                  </div>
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
