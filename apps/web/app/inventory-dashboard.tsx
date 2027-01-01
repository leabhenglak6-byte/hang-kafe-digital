"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { WorkspaceIcon } from "./workspace-icon";
import { getSupabaseBrowserClient } from "../lib/supabase";
import type { Locale } from "@pos/shared";
import "./inventory.css";

export type IngredientUnit = "g" | "kg" | "ml" | "l" | "pcs" | "shot";

export interface DashIngredient {
  id: string;
  name: string;
  name_km: string | null;
  unit: IngredientUnit;
  cost_per_unit_amount?: number | null;
  is_active: boolean;
}

export interface DashStock {
  id: string;
  branch_id: string;
  ingredient_id: string;
  quantity_on_hand: number;
  low_stock_threshold: number;
}

export interface DashRecipe {
  id: string;
  product_id: string;
  ingredient_id: string;
  quantity_required: number;
}

export interface DashMovement {
  id: string;
  branch_id: string;
  ingredient_id: string;
  movement_type: string;
  quantity_delta: number;
  note: string | null;
  created_at: string;
}

export interface DashProduct {
  id: string;
  name: string;
}

type ModalMode = "none" | "add" | "stockin" | "count" | "waste";
type StatusKey = "out" | "low" | "ok";
type PurchaseOrder = {
  id: string;
  supplier: string;
  status: "draft" | "ordered" | "received" | "cancelled";
  cost_currency?: "KHR" | "USD";
  discount_amount?: number;
  shipping_amount?: number;
  other_amount?: number;
  tax_amount?: number;
  total_cost?: number | null;
  invoice_ref?: string | null;
  due_date?: string | null;
  payment_status?: "paid" | "partial" | "unpaid";
  payment_method?: string | null;
  payment_amount?: number | null;
  payment_currency?: "KHR" | "USD";
  created_at: string;
  lines: Array<{ ingredient_id: string; quantity: number; unit: string; name: string; unit_price?: number; price_unit?: string }>;
};

function statusLabel(status: StatusKey, locale: Locale = "en"): string {
  if (status === "out") return locale === "km" ? "អស់ស្តុក" : "Out";
  if (status === "low") return locale === "km" ? "ជិតអស់" : "Low";
  return locale === "km" ? "មាន" : "OK";
}

function reasonLabel(movementType: string, locale: Locale = "en"): string {
  switch (movementType) {
    case "sale_deduction":
      return locale === "km" ? "ការលក់" : "Sale";
    case "restock":
      return locale === "km" ? "បញ្ចូលស្តុក" : "Stock In";
    case "waste":
      return locale === "km" ? "ខូចខាត" : "Waste";
    case "adjustment":
      return locale === "km" ? "កែតម្រូវស្តុក" : "Count Correction";
    case "refund":
      return locale === "km" ? "សងប្រាក់" : "Refund";
    default:
      return movementType;
  }
}

function stockMeterPercent(qty: number, alertLevel: number): number {
  if (qty <= 0) return 0;
  const target = Math.max(alertLevel * 2, 10);
  return Math.max(4, Math.min(100, Math.round((qty / target) * 100)));
}

export function InventoryDashboard({
  locale = "en",
  branchName,
  businessId,
  branchId,
  onPurchaseChanged,
  ingredients,
  stockMap,
  recipes,
  movements,
  products,
  canAdjust,
  busy,
  onCreateIngredient,
  onStockIn,
  onCountCorrection,
  onWaste,
  onSeedSampleData,
}: {
  locale?: Locale;
  branchName: string;
  businessId: string;
  branchId: string;
  onPurchaseChanged: () => Promise<void>;
  ingredients: DashIngredient[];
  stockMap: Map<string, DashStock>;
  recipes: DashRecipe[];
  movements: DashMovement[];
  products: DashProduct[];
  canAdjust: boolean;
  canManageCatalog: boolean;
  busy: boolean;
  onCreateIngredient: (input: {
    name: string;
    nameKm: string;
    unit: IngredientUnit;
    initialQty: number;
    threshold: number;
  }) => Promise<void>;
  onStockIn: (input: {
    ingredientId: string;
    baseQuantity: number;
    costText: string;
    expiryDate: string;
    note: string;
  }) => Promise<void>;
  onCountCorrection: (input: {
    ingredientId: string;
    countedQty: number;
    note: string;
  }) => Promise<boolean>;
  onWaste: (input: {
    ingredientId: string;
    quantity: number;
    reason: string;
  }) => Promise<void>;
  onSeedSampleData: () => Promise<void>;
}) {
  const t = (en: string, km: string) => (locale === "km" ? km : en);
  const [search, setSearch] = useState("");
  const [modal, setModal] = useState<ModalMode>("none");
  const [view, setView] = useState<"stock" | "history">("stock");
  const [displayMode, setDisplayMode] = useState<"cards" | "table">("cards");
  const [statusFilter, setStatusFilter] = useState<StatusKey | "all">("all");
  const [historyFilter, setHistoryFilter] = useState<string>("all");
  const [countListOpen, setCountListOpen] = useState(false);
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [purchaseOpen, setPurchaseOpen] = useState(false);
  const [purchase, setPurchase] = useState<Record<string, { qty: string; included: boolean }>>({});
  const [vendor, setVendor] = useState("");
  const [lineCosts, setLineCosts] = useState<Record<string, { price: string; unit: string }>>({});
  const [costCurrency, setCostCurrency] = useState<"KHR" | "USD">("KHR");
  const [costExtras, setCostExtras] = useState({ discount: "", shipping: "", other: "", tax: "" });
  const [invoiceRef, setInvoiceRef] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [lowPicker, setLowPicker] = useState<Record<string, { qty: string; checked: boolean }> | null>(null);
  const [paymentStatus, setPaymentStatus] = useState<"paid" | "partial" | "unpaid">("unpaid");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentCurrency, setPaymentCurrency] = useState<"KHR" | "USD">("KHR");
  const [payOrderId, setPayOrderId] = useState<string | null>(null);
  const [listMessage, setListMessage] = useState("");
  const [listSaving, setListSaving] = useState(false);
  const [purchaseOrdersOpen, setPurchaseOrdersOpen] = useState(false);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [purchaseError, setPurchaseError] = useState("");
  const [editingPurchaseId, setEditingPurchaseId] = useState<string | null>(null);
  const [expandedPurchase, setExpandedPurchase] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const activeTool = purchaseOrdersOpen ? "purchases" : countListOpen ? "count" : modal === "stockin" ? "stockin" : "";

  useEffect(() => {
    if (activeTool) panelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [activeTool]);

  const loadPurchaseOrders = async () => {
    const client = getSupabaseBrowserClient();
    if (!client) return;
    const { data, error } = await client
      .from("purchase_orders")
      .select("*")
      .eq("business_id", businessId)
      .eq("branch_id", branchId)
      .order("created_at", { ascending: false });
    if (error) {
      setPurchaseError("Could not load purchase orders. Check migration 0012.");
      return;
    }
    setPurchaseError("");
    setPurchaseOrders((data ?? []) as PurchaseOrder[]);
  };

  useEffect(() => {
    if (purchaseOrdersOpen) void loadPurchaseOrders();
  }, [purchaseOrdersOpen, businessId, branchId]);

  // Add Ingredient state
  const [newName, setNewName] = useState("");
  const [newUnit, setNewUnit] = useState<IngredientUnit>("g");
  const [newQty, setNewQty] = useState("1000");
  const [newAlert, setNewAlert] = useState("200");

  // Stock In state
  const [inIngId, setInIngId] = useState("");
  const [inQty, setInQty] = useState("1");
  const [inBuyUnit, setInBuyUnit] = useState<"native" | "kg" | "l">("native");
  const [inCost, setInCost] = useState("");
  const [inExpiry, setInExpiry] = useState("");

  // Count state
  const [countIngId, setCountIngId] = useState("");
  const [countQty, setCountQty] = useState("");
  const [countNote, setCountNote] = useState("");

  // Waste state
  const [wasteIngId, setWasteIngId] = useState("");
  const [wasteQty, setWasteQty] = useState("10");
  const [wasteReason, setWasteReason] = useState("Spilled");

  const ingredientById = useMemo(() => {
    const map = new Map<string, DashIngredient>();
    for (const ing of ingredients) map.set(ing.id, ing);
    return map;
  }, [ingredients]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = ingredients.map((ing) => {
      const stock = stockMap.get(ing.id);
      const qty = Number(stock?.quantity_on_hand ?? 0);
      const alertLevel = Number(stock?.low_stock_threshold ?? 10);
      const status: StatusKey = qty <= 0 ? "out" : qty <= alertLevel ? "low" : "ok";
      const rank = status === "out" ? 0 : status === "low" ? 1 : 2;
      const pct = stockMeterPercent(qty, alertLevel);
      return { ing, qty, alertLevel, status, rank, pct };
    });

    list.sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      return a.ing.name.localeCompare(b.ing.name);
    });

    const filtered = statusFilter === "all" ? list : list.filter((item) => item.status === statusFilter);
    if (!q) return filtered;
    return filtered.filter(
      (item) =>
        item.ing.name.toLowerCase().includes(q) ||
        (item.ing.name_km ?? "").toLowerCase().includes(q) ||
        item.ing.unit.toLowerCase().includes(q),
    );
  }, [ingredients, stockMap, search, statusFilter]);

  const filteredMovements = useMemo(() => {
    const q = search.trim().toLowerCase();
    return movements.filter((m) => {
      if (historyFilter !== "all" && m.movement_type !== historyFilter) return false;
      if (!q) return true;
      const ingName = (ingredientById.get(m.ingredient_id)?.name ?? "").toLowerCase();
      return (
        ingName.includes(q) ||
        (m.note ?? "").toLowerCase().includes(q) ||
        reasonLabel(m.movement_type).toLowerCase().includes(q)
      );
    });
  }, [movements, historyFilter, search, ingredientById]);

  const summary = useMemo(() => {
    let out = 0;
    let low = 0;
    let ok = 0;
    for (const ing of ingredients) {
      const stock = stockMap.get(ing.id);
      const qty = Number(stock?.quantity_on_hand ?? 0);
      const alertLevel = Number(stock?.low_stock_threshold ?? 10);
      if (qty <= 0) out += 1;
      else if (qty <= alertLevel) low += 1;
      else ok += 1;
    }
    return { out, low, ok };
  }, [ingredients, stockMap]);

  const activeStockInIng = ingredientById.get(inIngId) ?? ingredients[0] ?? null;
  const activeCountIng = ingredientById.get(countIngId) ?? ingredients[0] ?? null;
  const activeWasteIng = ingredientById.get(wasteIngId) ?? ingredients[0] ?? null;

  const convertedStockInQty = (() => {
    const raw = Number.parseFloat(inQty) || 0;
    if (inBuyUnit === "kg" && activeStockInIng?.unit === "g") return raw * 1000;
    if (inBuyUnit === "l" && activeStockInIng?.unit === "ml") return raw * 1000;
    return raw;
  })();

  const handleAddSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!newName.trim()) return;
    await onCreateIngredient({
      name: newName.trim(),
      nameKm: "",
      unit: newUnit,
      initialQty: Number.parseFloat(newQty) || 0,
      threshold: Math.max(0, Number.parseFloat(newAlert) || 0),
    });
    setNewName("");
    setNewQty("1000");
    setNewAlert("200");
    setModal("none");
  };

  const handleStockInSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!activeStockInIng || convertedStockInQty <= 0) return;
    const unitNote =
      inBuyUnit === "kg"
        ? `Bought ${inQty} kg · saved as ${convertedStockInQty} g`
        : inBuyUnit === "l"
          ? `Bought ${inQty} L · saved as ${convertedStockInQty} ml`
          : `Stock In`;
    await onStockIn({
      ingredientId: activeStockInIng.id,
      baseQuantity: convertedStockInQty,
      costText: inCost.trim(),
      expiryDate: inExpiry,
      note: unitNote,
    });
    setInCost("");
    setInExpiry("");
    setInQty("1");
    setInBuyUnit("native");
    setModal("none");
  };

  const handleCountSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!activeCountIng) return;
    const qty = Number.parseFloat(countQty);
    if (!Number.isFinite(qty) || qty < 0) return;
    const saved = await onCountCorrection({
      ingredientId: activeCountIng.id,
      countedQty: qty,
      note: countNote.trim() || "Physical count correction",
    });
    if (!saved) return;
    setCountQty("");
    setCountNote("");
    setModal("none");
  };

  const handleWasteSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!activeWasteIng) return;
    const qty = Number.parseFloat(wasteQty);
    if (!Number.isFinite(qty) || qty <= 0) return;
    await onWaste({
      ingredientId: activeWasteIng.id,
      quantity: qty,
      reason: wasteReason,
    });
    setWasteQty("10");
    setModal("none");
  };

  const openStockIn = (ingredientId?: string) => {
    setPurchaseOrdersOpen(false);
    setPurchaseOpen(false);
    setCountListOpen(false);
    setLowPicker(null);
    const id = ingredientId ?? ingredients[0]?.id ?? "";
    setInIngId(id);
    setInBuyUnit("native");
    setInQty("1");
    setModal("stockin");
  };

  const openCount = (ingredientId?: string) => {
    setPurchaseOrdersOpen(false);
    setPurchaseOpen(false);
    setCountListOpen(false);
    setLowPicker(null);
    const id = ingredientId ?? ingredients[0]?.id ?? "";
    setCountIngId(id);
    const current = stockMap.get(id)?.quantity_on_hand ?? 0;
    setCountQty(String(current));
    setModal("count");
  };

  const openCountList = () => {
    setPurchaseOrdersOpen(false);
    setPurchaseOpen(false);
    setLowPicker(null);
    setCounts({});
    setListMessage("");
    setCountListOpen(true);
    setModal("none");
  };

  const saveCountList = async () => {
    const entries = Object.entries(counts).filter(([, qty]) => qty.trim() !== "");
    if (!entries.length || listSaving) return;
    if (entries.some(([, qty]) => !Number.isFinite(Number(qty)) || Number(qty) < 0)) {
      setListMessage("Enter valid counts of zero or more.");
      return;
    }
    setListSaving(true);
    setListMessage("");
    for (const [ingredientId, qty] of entries) {
      const saved = await onCountCorrection({ ingredientId, countedQty: Number(qty), note: "Stock count list" });
      if (!saved) {
        setListMessage("Some counts could not be saved. Review and retry the remaining entries.");
        setListSaving(false);
        return;
      }
      setCounts((current) => {
        const next = { ...current };
        delete next[ingredientId];
        return next;
      });
    }
    setListSaving(false);
    setCountListOpen(false);
    setListMessage("Stock count saved.");
  };

  const generatePurchase = () => {
    setEditingPurchaseId(null);
    setPurchaseOrdersOpen(false);
    setVendor("");
    setPaymentStatus("unpaid");
    setPaymentMethod("cash");
    setPaymentAmount("");
    setPaymentCurrency("KHR");
    setPayOrderId(null);
    setPurchaseOpen(false);
    setLineCosts({});
    setCostCurrency("KHR");
    setCostExtras({ discount: "", shipping: "", other: "", tax: "" });
    setInvoiceRef("");
    setDueDate("");
    const draft: Record<string, { qty: string; checked: boolean }> = {};
    for (const ing of ingredients) {
      const stock = stockMap.get(ing.id);
      const qty = Number(stock?.quantity_on_hand ?? 0);
      const threshold = Number(stock?.low_stock_threshold ?? 10);
      if (qty <= 0 || qty <= threshold) {
        draft[ing.id] = { qty: String(Math.max(0.001, Number((Math.max(10, threshold * 2) - qty).toFixed(3)))), checked: false };
      }
    }
    setLowPicker(draft);
    setCountListOpen(false);
    setListMessage("");
  };

  const addSelectedPurchase = () => {
    const selected = Object.entries(lowPicker ?? {}).filter(([, p]) => p.checked && Number(p.qty) > 0);
    if (!selected.length) return;
    setPurchase(Object.fromEntries(selected.map(([id, p]) => [id, { qty: p.qty, included: true }])));
    setLowPicker(null);
    setPurchaseOpen(true);
  };

  const paymentFields = () => ({
    payment_status: paymentStatus,
    payment_method: paymentStatus !== "unpaid" ? paymentMethod : null,
    payment_amount: paymentStatus !== "unpaid" && paymentAmount.trim() ? Number(paymentAmount) : null,
    payment_currency: paymentCurrency,
  });

  const priceBasis = (unit: string) => (unit === "g" ? "kg" : unit === "ml" ? "l" : unit);
  const priceFactor = (unit: string, basis: string) =>
    (unit === "g" && basis === "kg") || (unit === "ml" && basis === "l") ? 1000 : 1;
  const costNumber = (value: string | undefined) => Math.max(0, Number(value) || 0);
  const subtotalCost = Object.entries(purchase).reduce((sum, [id, item]) => {
    const unit = ingredientById.get(id)?.unit ?? "";
    const cost = lineCosts[id];
    return sum + (item.included ? (costNumber(item.qty) / priceFactor(unit, cost?.unit ?? priceBasis(unit))) * costNumber(cost?.price) : 0);
  }, 0);
  const totalCost = Math.max(
    0,
    subtotalCost - costNumber(costExtras.discount) + costNumber(costExtras.shipping) + costNumber(costExtras.other) + costNumber(costExtras.tax),
  );
  const formatCost = (n: number) => (costCurrency === "KHR" ? `${Math.round(n).toLocaleString()} KHR` : `$${n.toFixed(2)}`);

  const savePurchase = async (submit = false, receive = false) => {
    const client = getSupabaseBrowserClient();
    if (!client || !branchId || listSaving) return;
    const lines = Object.entries(purchase)
      .filter(([, p]) => p.included && Number(p.qty) > 0)
      .map(([id, p]) => {
        const unit = ingredientById.get(id)?.unit ?? "";
        return {
          ingredient_id: id,
          quantity: Number(p.qty),
          unit,
          name: ingredientById.get(id)?.name ?? "",
          unit_price: costNumber(lineCosts[id]?.price),
          price_unit: lineCosts[id]?.unit ?? priceBasis(unit),
        };
      });
    if (!lines.length) return;
    if (Object.values(costExtras).some((v) => v && (!Number.isFinite(Number(v)) || Number(v) < 0))) {
      setPurchaseError("Enter valid non-negative extra costs.");
      return;
    }
    if (
      submit &&
      Object.entries(purchase).some(
        ([id, item]) =>
          item.included && (!lineCosts[id]?.price?.trim() || !Number.isFinite(Number(lineCosts[id]?.price)) || Number(lineCosts[id]?.price) < 0),
      )
    ) {
      setPurchaseError("Enter a unit price for each selected ingredient before submitting.");
      return;
    }
    if (costNumber(costExtras.discount) > subtotalCost) {
      setPurchaseError("Discount cannot exceed the item subtotal.");
      return;
    }
    if (paymentStatus !== "unpaid" && paymentCurrency !== costCurrency) {
      setPurchaseError("Payment currency must match the purchase currency.");
      return;
    }
    const costs = {
      cost_currency: costCurrency,
      discount_amount: costNumber(costExtras.discount),
      shipping_amount: costNumber(costExtras.shipping),
      other_amount: costNumber(costExtras.other),
      tax_amount: costNumber(costExtras.tax),
      total_cost: Number(totalCost.toFixed(costCurrency === "KHR" ? 0 : 2)),
      invoice_ref: invoiceRef.trim() || null,
      due_date: dueDate || null,
    };
    if (receive && !window.confirm("Confirm the goods have arrived. Submit and add these quantities to stock?")) return;
    if (paymentStatus !== "unpaid" && (!paymentAmount || !Number.isFinite(Number(paymentAmount)) || Number(paymentAmount) <= 0)) {
      setPurchaseError("Enter the paid amount.");
      return;
    }
    setListSaving(true);
    setPurchaseError("");
    try {
      const result = editingPurchaseId
        ? await client
            .from("purchase_orders")
            .update({ supplier: vendor.trim(), lines, ...paymentFields(), ...costs, ...(submit ? { status: "ordered" } : {}) })
            .eq("id", editingPurchaseId)
            .eq("branch_id", branchId)
            .eq("status", "draft")
            .select("id")
            .single()
        : await client
            .from("purchase_orders")
            .insert({
              business_id: businessId,
              branch_id: branchId,
              supplier: vendor.trim(),
              lines,
              ...paymentFields(),
              ...costs,
              status: submit ? "ordered" : "draft",
            })
            .select("id")
            .single();
      if (result.error) throw result.error;
      setPurchaseOpen(false);
      setEditingPurchaseId(null);
      setPurchaseOrdersOpen(true);
      let receiveFailed = false;
      if (receive && result.data) {
        const { error } = await client.rpc("receive_purchase_order", { p_id: result.data.id });
        if (error) receiveFailed = true;
        else await onPurchaseChanged();
      }
      await loadPurchaseOrders();
      if (receiveFailed) setPurchaseError("Order submitted, but receiving failed. Use Receive on the order to retry.");
    } catch (error) {
      const detail = error && typeof error === "object" && "message" in error ? String(error.message) : String(error);
      setPurchaseError(`Could not save purchase order: ${detail}. Ensure migrations 0012 and 0013 are applied.`);
    } finally {
      setListSaving(false);
    }
  };

  const purchaseAction = async (order: PurchaseOrder, action: "ordered" | "received" | "cancelled") => {
    const client = getSupabaseBrowserClient();
    if (!client || listSaving) return;
    if (action === "received" && !window.confirm("Receive this order and add all quantities to stock?")) return;
    setListSaving(true);
    setPurchaseError("");
    try {
      const result =
        action === "received"
          ? await client.rpc("receive_purchase_order", { p_id: order.id })
          : await client
              .from("purchase_orders")
              .update({ status: action })
              .eq("id", order.id)
              .eq("branch_id", branchId)
              .eq("status", order.status)
              .select("id")
              .single();
      if (result.error) throw result.error;
      await loadPurchaseOrders();
      if (action === "received") await onPurchaseChanged();
    } catch {
      setPurchaseError("Could not update purchase order.");
    } finally {
      setListSaving(false);
    }
  };

  const editPurchase = (order: PurchaseOrder) => {
    setEditingPurchaseId(order.id);
    setVendor(order.supplier);
    setPaymentStatus(order.payment_status ?? "unpaid");
    setPaymentMethod(order.payment_method ?? "cash");
    setPaymentAmount(order.payment_amount == null ? "" : String(order.payment_amount));
    setPaymentCurrency(order.payment_currency ?? "KHR");
    setCostCurrency(order.cost_currency ?? "KHR");
    setInvoiceRef(order.invoice_ref ?? "");
    setDueDate(order.due_date ?? "");
    setCostExtras({
      discount: String(order.discount_amount || ""),
      shipping: String(order.shipping_amount || ""),
      other: String(order.other_amount || ""),
      tax: String(order.tax_amount || ""),
    });
    setLineCosts(
      Object.fromEntries(
        order.lines.map((line) => [
          line.ingredient_id,
          {
            price: line.unit_price == null ? "" : String(line.unit_price),
            unit: line.price_unit ?? priceBasis(line.unit),
          },
        ]),
      ),
    );
    setPurchase(Object.fromEntries(order.lines.map((line) => [line.ingredient_id, { qty: String(line.quantity), included: true }])));
    setPurchaseOrdersOpen(false);
    setPurchaseOpen(true);
  };

  const openPayment = (order: PurchaseOrder) => {
    setPayOrderId(order.id);
    setPaymentStatus(order.payment_status ?? "unpaid");
    setPaymentMethod(order.payment_method ?? "cash");
    setPaymentAmount(order.payment_amount == null ? "" : String(order.payment_amount));
    setPaymentCurrency(order.cost_currency ?? order.payment_currency ?? "KHR");
  };

  const savePayment = async () => {
    const client = getSupabaseBrowserClient();
    if (!client || !payOrderId || listSaving) return;
    if (paymentStatus !== "unpaid" && (!paymentAmount || !Number.isFinite(Number(paymentAmount)) || Number(paymentAmount) <= 0)) {
      setPurchaseError("Enter the paid amount.");
      return;
    }
    setListSaving(true);
    const { error } = await client.from("purchase_orders").update(paymentFields()).eq("id", payOrderId).eq("branch_id", branchId).select("id").single();
    setListSaving(false);
    if (error) {
      setPurchaseError("Could not save payment details.");
      return;
    }
    setPayOrderId(null);
    await loadPurchaseOrders();
  };

  const downloadPurchase = () => {
    const lines = Object.entries(purchase).filter(([, p]) => p.included && Number(p.qty) > 0);
    if (!lines.length) return;
    const quote = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const csv = [
      ["Purchase draft", vendor, branchName, new Date().toLocaleDateString()],
      ["Ingredient", "Quantity", "Unit", "Unit price", "Price unit", "Line total"],
      ...lines.map(([id, p]) => {
        const ing = ingredientById.get(id);
        const basis = lineCosts[id]?.unit ?? priceBasis(ing?.unit ?? "");
        const price = costNumber(lineCosts[id]?.price);
        return [ing?.name ?? "", p.qty, ing?.unit ?? "", String(price), basis, String((Number(p.qty) / priceFactor(ing?.unit ?? "", basis)) * price)];
      }),
      ["Currency", costCurrency],
      ["Discount", costExtras.discount || "0"],
      ["Delivery", costExtras.shipping || "0"],
      ["Other fees", costExtras.other || "0"],
      ["Tax", costExtras.tax || "0"],
      ["Total", String(totalCost)],
      ["Invoice", invoiceRef],
      ["Due", dueDate],
    ];
    const url = URL.createObjectURL(new Blob(["\uFEFF" + csv.map((row) => row.map(quote).join(",")).join("\n")], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "purchase-draft.csv";
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const openWaste = (ingredientId: string) => {
    setPurchaseOrdersOpen(false);
    setPurchaseOpen(false);
    setCountListOpen(false);
    setLowPicker(null);
    setWasteIngId(ingredientId);
    setWasteQty("10");
    setWasteReason("Spilled");
    setModal("waste");
  };

  const paymentControls = (
    <div className="invFormFields">
      <label className="invField">
        Payment status
        <select value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value as "paid" | "partial" | "unpaid")}>
          <option value="unpaid">Unpaid</option>
          <option value="partial">Partially paid</option>
          <option value="paid">Paid</option>
        </select>
      </label>
      {paymentStatus !== "unpaid" && (
        <>
          <label className="invField">
            Paid by
            <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
              <option value="cash">Cash</option>
              <option value="khqr">KHQR</option>
              <option value="bank">Bank transfer</option>
              <option value="other">Other</option>
            </select>
          </label>
          <label className="invField">
            Amount
            <input type="number" min=".01" step=".01" value={paymentAmount} onChange={(e) => setPaymentAmount(e.target.value)} />
          </label>
          <label className="invField">
            Currency
            <select value={paymentCurrency} onChange={(e) => setPaymentCurrency(e.target.value as "KHR" | "USD")}>
              <option>KHR</option>
              <option>USD</option>
            </select>
          </label>
        </>
      )}
    </div>
  );

  const costControls = (
    <div className="invCostBox">
      <h4>Purchase costs</h4>
      <div className="invFormFields">
        <label className="invField">
          Currency
          <select
            value={costCurrency}
            onChange={(e) => {
              const currency = e.target.value as "KHR" | "USD";
              setCostCurrency(currency);
              setPaymentCurrency(currency);
            }}
          >
            <option>KHR</option>
            <option>USD</option>
          </select>
        </label>
        {(
          [
            ["discount", "Discount"],
            ["shipping", "Delivery"],
            ["other", "Other fees"],
            ["tax", "Tax amount"],
          ] as const
        ).map(([key, label]) => (
          <label className="invField" key={key}>
            {label}
            <input
              type="number"
              min="0"
              step=".01"
              value={costExtras[key]}
              onChange={(e) => setCostExtras((current) => ({ ...current, [key]: e.target.value }))}
              placeholder="0"
            />
          </label>
        ))}
        <label className="invField">
          Supplier invoice / reference
          <input value={invoiceRef} onChange={(e) => setInvoiceRef(e.target.value)} />
        </label>
        <label className="invField">
          Payment due date
          <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
        </label>
      </div>
      <div className="invCostSummary">
        <span className="invCostStat">
          Items subtotal
          <strong>{formatCost(subtotalCost)}</strong>
        </span>
        <span className="invCostStat">
          Order total
          <strong>{formatCost(totalCost)}</strong>
        </span>
        <span className="invCostStat">
          Balance
          <strong>{formatCost(Math.max(0, totalCost - (paymentStatus !== "unpaid" ? costNumber(paymentAmount) : 0)))}</strong>
        </span>
      </div>
    </div>
  );

  return (
    <div className="invRedesign">
      {/* 1. Primary quick actions */}
      {canAdjust && (
        <div className="invHeader">
          <div className="invHeaderActions">
            <button
              type="button"
              className="invBtnSecondary"
              disabled={ingredients.length === 0}
              onClick={() => (activeTool === "stockin" ? setModal("none") : openStockIn())}
            >
              <WorkspaceIcon name="stock" size={16} />
              {t("Stock In", "បញ្ចូលស្តុក")}
            </button>
            <button
              type="button"
              className="invBtnSecondary"
              disabled={ingredients.length === 0}
              onClick={() => (activeTool === "count" ? setCountListOpen(false) : openCountList())}
            >
              <WorkspaceIcon name="shift" size={16} />
              {t("Count list", "រាប់ស្តុក")}
            </button>
            <button
              type="button"
              className="invBtnPrimary"
              onClick={() => {
                setPurchaseOrdersOpen(false);
                setPurchaseOpen(false);
                setCountListOpen(false);
                setLowPicker(null);
                setModal(modal === "add" ? "none" : "add");
              }}
            >
              {t("+ Ingredient", "+ គ្រឿងផ្សំ")}
            </button>
          </div>
        </div>
      )}

      {/* 2. KPI Summary Filter Strip */}
      <div className="invKpiGrid" role="group" aria-label="Filter inventory by stock status">
        <button
          type="button"
          className="invKpiCard out"
          aria-label={`Out of stock: ${summary.out}`}
          aria-pressed={statusFilter === "out"}
          onClick={() => {
            setStatusFilter(statusFilter === "out" ? "all" : "out");
            setView("stock");
          }}
        >
          <span className="invKpiIcon">
            <WorkspaceIcon name="stock" size={20} />
          </span>
          <span className="invKpiText">
            <span className="invKpiLabel">{t("Out of stock", "អស់ស្តុក")}</span>
            <strong className="invKpiValue">{summary.out}</strong>
            <span className="invKpiHint">{t("Tap to filter", "ចុចដើម្បីច្រោះ")}</span>
          </span>
        </button>

        <button
          type="button"
          className="invKpiCard low"
          aria-label={`Low stock: ${summary.low}`}
          aria-pressed={statusFilter === "low"}
          onClick={() => {
            setStatusFilter(statusFilter === "low" ? "all" : "low");
            setView("stock");
          }}
        >
          <span className="invKpiIcon">
            <WorkspaceIcon name="waiting" size={20} />
          </span>
          <span className="invKpiText">
            <span className="invKpiLabel">{t("Low stock", "ជិតអស់")}</span>
            <strong className="invKpiValue">{summary.low}</strong>
            <span className="invKpiHint">{t("Below alert level", "ក្រោមកម្រិតប្រាប់")}</span>
          </span>
        </button>

        <button
          type="button"
          className="invKpiCard ok"
          aria-label={`In stock: ${summary.ok}`}
          aria-pressed={statusFilter === "ok"}
          onClick={() => {
            setStatusFilter(statusFilter === "ok" ? "all" : "ok");
            setView("stock");
          }}
        >
          <span className="invKpiIcon">
            <WorkspaceIcon name="grid" size={20} />
          </span>
          <span className="invKpiText">
            <span className="invKpiLabel">{t("Healthy stock", "ស្តុកគ្រប់គ្រាន់")}</span>
            <strong className="invKpiValue">{summary.ok}</strong>
            <span className="invKpiHint">{t("Ready to sell", "រួចរាល់សម្រាប់លក់")}</span>
          </span>
        </button>
      </div>

      {/* 3. Attention Banner */}
      {summary.out + summary.low > 0 && !purchaseOpen && (
        <div className="invAttentionBanner">
          <div className="invAttentionInfo">
            <span className="invAttentionDot">
              <WorkspaceIcon name="waiting" size={18} />
            </span>
            <span>
              <strong>{summary.out + summary.low}</strong>{" "}
              {locale === "km"
                ? `គ្រឿងផ្សំត្រូវពិនិត្យ (${summary.out} អស់, ${summary.low} ជិតអស់)`
                : `ingredient${summary.out + summary.low === 1 ? "" : "s"} need attention (${summary.out} out, ${summary.low} low)`}
            </span>
          </div>
          <button type="button" className="invAttentionBtn" onClick={generatePurchase}>
            {t("Create purchase list", "បង្កើតបញ្ជីទិញ")} <WorkspaceIcon name="right" size={15} />
          </button>
        </div>
      )}

      {/* 4. Unified Command Toolbar */}
      <div className="invToolbar">
        <div className="invSegmented" role="group" aria-label="Inventory views">
          <button
            type="button"
            aria-pressed={view === "stock" && !purchaseOrdersOpen}
            onClick={() => {
              setPurchaseOrdersOpen(false);
              setView("stock");
            }}
          >
            {t("Stock", "ស្តុក")}
            <span className="invSegmentedCount">{ingredients.length}</span>
          </button>
          <button
            type="button"
            aria-pressed={view === "history" && !purchaseOrdersOpen}
            onClick={() => {
              setPurchaseOrdersOpen(false);
              setView("history");
            }}
          >
            {t("History", "ប្រវត្តិ")}
            <span className="invSegmentedCount">{movements.length}</span>
          </button>
          <button
            type="button"
            aria-pressed={purchaseOrdersOpen}
            onClick={() => {
              setPurchaseOrdersOpen(!purchaseOrdersOpen);
              setPurchaseOpen(false);
              setCountListOpen(false);
              setModal("none");
              setLowPicker(null);
            }}
          >
            {t("Orders", "បញ្ជាទិញ")}
          </button>
        </div>

        <div className="invToolbarRight">
          <div className="invSearchBox">
            <input
              type="search"
              placeholder={view === "history" ? t("Search history…", "ស្វែងរកប្រវត្តិ…") : t("Search ingredient or unit…", "ស្វែងរកគ្រឿងផ្សំ…")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {view === "stock" && (
            <div className="invDisplayToggle" role="group" aria-label="Stock layout">
              <button type="button" aria-pressed={displayMode === "cards"} onClick={() => setDisplayMode("cards")}>
                <WorkspaceIcon name="grid" size={15} />
                {t("Cards", "កាត")}
              </button>
              <button type="button" aria-pressed={displayMode === "table"} onClick={() => setDisplayMode("table")}>
                <WorkspaceIcon name="orders" size={15} />
                {t("Table", "តារាង")}
              </button>
            </div>
          )}
        </div>
      </div>

      <div ref={panelRef} className="invToolAnchor" aria-hidden="true" />
      {listMessage && (
        <p role="status" className="invStatusNote">
          {listMessage}
        </p>
      )}
      {purchaseError && (
        <p role="alert" className="invErrorNote">
          {purchaseError}
        </p>
      )}

      {/* 5. Purchase Orders Panel */}
      {purchaseOrdersOpen && (
        <section className="invPanel">
          <div className="invPanelHead invPoPanelHead">
            <h3>{t("Purchase orders", "បញ្ជាទិញ")}</h3>
            <button type="button" className="invPanelClose" onClick={() => setPurchaseOrdersOpen(false)}>
              {t("Close", "បិទ")}
            </button>
            <button type="button" className="invBtnPrimary invPoNewBtn" onClick={generatePurchase}>
              {t("+ New / Generate", "+ បង្កើតថ្មី")}
            </button>
          </div>

          {purchaseOrders.length === 0 ? (
            <div className="invEmpty" style={{ padding: "24px 16px" }}>
              <p>{purchaseError ? t("Unable to load purchase orders.", "មិនអាចទាញបញ្ជាទិញបានទេ។") : t("No purchase orders yet.", "មិនទាន់មានបញ្ជាទិញ។")}</p>
            </div>
          ) : (
            <>
              {/* Desktop table */}
              <div className="invTableCard invPoDesktopOnly">
                <div className="invTableScroll">
                  <table className="invTable">
                    <thead>
                      <tr>
                        <th>{t("Order", "លេខបញ្ជា")}</th>
                        <th>{t("Supplier", "អ្នកផ្គត់ផ្គង់")}</th>
                        <th>{t("Date", "កាលបរិច្ឆេទ")}</th>
                        <th>{t("Total", "សរុប")}</th>
                        <th>{t("Status", "ស្ថានភាព")}</th>
                        <th>{t("Payment", "ការទូទាត់")}</th>
                        <th>{t("Actions", "សកម្មភាព")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {purchaseOrders.map((order) => (
                        <tr key={order.id}>
                          <td>
                            <button
                              type="button"
                              className="invPoChip"
                              onClick={() => setExpandedPurchase(expandedPurchase === order.id ? null : order.id)}
                            >
                              PO {order.id.slice(0, 8)} · {order.lines.length} item{order.lines.length === 1 ? "" : "s"}
                            </button>
                            {expandedPurchase === order.id && (
                              <ul className="invPoLinesList">
                                {order.lines.map((line) => (
                                  <li key={line.ingredient_id}>
                                    {line.name} · {line.quantity} {line.unit}
                                    {line.unit_price != null ? ` · ${line.unit_price} / ${line.price_unit ?? line.unit}` : ""}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </td>
                          <td>{order.supplier || "—"}</td>
                          <td style={{ whiteSpace: "nowrap" }}>{new Date(order.created_at).toLocaleDateString()}</td>
                          <td style={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                            {order.total_cost == null ? "—" : `${Number(order.total_cost).toLocaleString()} ${order.cost_currency ?? "KHR"}`}
                          </td>
                          <td>
                            <span className={`invBadge ${order.status === "received" || order.status === "ordered" ? "ok" : order.status === "cancelled" ? "out" : "neutral"}`}>
                              {order.status}
                            </span>
                          </td>
                          <td style={{ whiteSpace: "nowrap" }}>
                            {order.payment_status === "paid" || order.payment_status === "partial"
                              ? `${order.payment_status === "paid" ? "Paid" : "Partial"} · ${order.payment_method ?? ""}`
                              : "Unpaid"}
                          </td>
                          <td>
                            <div className="invRowActions">
                              {order.status !== "cancelled" && (
                                <button type="button" className="invCardAction" onClick={() => openPayment(order)}>
                                  Payment
                                </button>
                              )}
                              {order.status === "draft" && (
                                <>
                                  <button type="button" className="invCardAction" disabled={listSaving} onClick={() => editPurchase(order)}>
                                    Edit
                                  </button>
                                  <button type="button" className="invCardAction" disabled={listSaving} onClick={() => void purchaseAction(order, "ordered")}>
                                    Mark ordered
                                  </button>
                                </>
                              )}
                              {order.status === "ordered" && (
                                <button type="button" className="invCardAction" disabled={listSaving} onClick={() => void purchaseAction(order, "received")}>
                                  Receive
                                </button>
                              )}
                              {(order.status === "draft" || order.status === "ordered") && (
                                <button
                                  type="button"
                                  className="invCardAction waste"
                                  disabled={listSaving}
                                  onClick={() => {
                                    if (window.confirm("Cancel this purchase order?")) void purchaseAction(order, "cancelled");
                                  }}
                                >
                                  Cancel
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Mobile card list (no horizontal scroll) */}
              <div className="invPoMobileList">
                {purchaseOrders.map((order) => {
                  const isExpanded = expandedPurchase === order.id;
                  const payText =
                    order.payment_status === "paid" || order.payment_status === "partial"
                      ? `${order.payment_status === "paid" ? "Paid" : "Partial"} · ${order.payment_method ?? ""}`
                      : "Unpaid";
                  return (
                    <article className="invPoCard" key={order.id}>
                      <div className="invPoCardTop">
                        <div className="invPoCardId">
                          <strong>PO {order.id.slice(0, 8)}</strong>
                          <small>
                            {order.supplier || "No supplier"} · {new Date(order.created_at).toLocaleDateString()}
                          </small>
                        </div>
                        <span className={`invBadge ${order.status === "received" || order.status === "ordered" ? "ok" : order.status === "cancelled" ? "out" : "neutral"}`}>
                          {order.status}
                        </span>
                      </div>

                      <div className="invPoCardMeta">
                        <div>
                          <small>Total</small>
                          <strong>
                            {order.total_cost == null ? "—" : `${Number(order.total_cost).toLocaleString()} ${order.cost_currency ?? "KHR"}`}
                          </strong>
                        </div>
                        <div>
                          <small>Payment</small>
                          <strong>{payText}</strong>
                        </div>
                      </div>

                      <button
                        type="button"
                        className="invPoItemsToggle"
                        aria-expanded={isExpanded}
                        onClick={() => setExpandedPurchase(isExpanded ? null : order.id)}
                      >
                        <span>
                          {order.lines.length} item{order.lines.length === 1 ? "" : "s"}
                        </span>
                        <WorkspaceIcon name={isExpanded ? "up" : "down"} size={14} />
                      </button>

                      {isExpanded && (
                        <ul className="invPoLinesList invPoCardLines">
                          {order.lines.map((line) => (
                            <li key={line.ingredient_id}>
                              <span>{line.name}</span>
                              <strong>
                                {line.quantity} {line.unit}
                                {line.unit_price != null ? ` · ${line.unit_price}/${line.price_unit ?? line.unit}` : ""}
                              </strong>
                            </li>
                          ))}
                        </ul>
                      )}

                      <div className="invPoCardActions">
                        {order.status !== "cancelled" && (
                          <button type="button" className="invCardAction" onClick={() => openPayment(order)}>
                            Payment
                          </button>
                        )}
                        {order.status === "draft" && (
                          <>
                            <button type="button" className="invCardAction" disabled={listSaving} onClick={() => editPurchase(order)}>
                              Edit
                            </button>
                            <button type="button" className="invCardAction" disabled={listSaving} onClick={() => void purchaseAction(order, "ordered")}>
                              Mark ordered
                            </button>
                          </>
                        )}
                        {order.status === "ordered" && (
                          <button type="button" className="invCardAction" disabled={listSaving} onClick={() => void purchaseAction(order, "received")}>
                            Receive
                          </button>
                        )}
                        {(order.status === "draft" || order.status === "ordered") && (
                          <button
                            type="button"
                            className="invCardAction waste"
                            disabled={listSaving}
                            onClick={() => {
                              if (window.confirm("Cancel this purchase order?")) void purchaseAction(order, "cancelled");
                            }}
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          )}
        </section>
      )}

      {/* Low-stock picker */}
      {lowPicker && (
        <section className="invPanel">
          <div className="invPanelHead">
            <h3>Choose low-stock ingredients</h3>
            <button type="button" className="invPanelClose" onClick={() => setLowPicker(null)}>
              Close
            </button>
          </div>
          <p className="invPanelSub">Select what to restock and adjust the suggested quantities.</p>
          <div>
            <button
              type="button"
              className="invClearFilter"
              onClick={() =>
                setLowPicker((current) => current && Object.fromEntries(Object.entries(current).map(([id, p]) => [id, { ...p, checked: true }])))
              }
            >
              Select all
            </button>
          </div>
          <div className="invListWrap">
            {Object.entries(lowPicker).map(([id, item]) => (
              <div className="invListRow" key={id}>
                <label className="invCheckRow">
                  <input
                    type="checkbox"
                    checked={item.checked}
                    onChange={(e) => setLowPicker((current) => current && { ...current, [id]: { ...item, checked: e.target.checked } })}
                  />
                  <span className="invListRowInfo">
                    <strong>{ingredientById.get(id)?.name}</strong>
                    <small>
                      On hand: {stockMap.get(id)?.quantity_on_hand ?? 0} {ingredientById.get(id)?.unit}
                    </small>
                  </span>
                </label>
                <label className="invQtyWrap">
                  <input
                    type="number"
                    min=".001"
                    step=".001"
                    value={item.qty}
                    onChange={(e) => setLowPicker((current) => current && { ...current, [id]: { ...item, qty: e.target.value } })}
                  />
                  {ingredientById.get(id)?.unit}
                </label>
              </div>
            ))}
          </div>
          <div className="invPanelFoot">
            <span className="invPanelSub">{Object.values(lowPicker).filter((p) => p.checked).length} selected</span>
            <button
              type="button"
              className="invBtnPrimary"
              disabled={!Object.values(lowPicker).some((p) => p.checked && Number(p.qty) > 0)}
              onClick={addSelectedPurchase}
            >
              Add to purchase
            </button>
          </div>
        </section>
      )}

      {/* Record payment panel */}
      {payOrderId && (
        <section className="invPanel">
          <div className="invPanelHead">
            <h3>Record payment</h3>
            <button type="button" className="invPanelClose" onClick={() => setPayOrderId(null)}>
              Close
            </button>
          </div>
          {paymentControls}
          <div className="invPanelFoot">
            <span />
            <button type="button" className="invBtnPrimary" disabled={listSaving} onClick={() => void savePayment()}>
              Save payment
            </button>
          </div>
        </section>
      )}

      {/* Count list panel */}
      {countListOpen && (
        <form
          className="invPanel"
          onSubmit={(e) => {
            e.preventDefault();
            void saveCountList();
          }}
        >
          <div className="invPanelHead">
            <h3>Stock count list</h3>
            <button type="button" className="invPanelClose" disabled={listSaving} onClick={() => setCountListOpen(false)}>
              Close
            </button>
          </div>
          <p className="invPanelSub">Enter actual physical quantities. Leave uncounted items blank.</p>
          <div className="invListWrap">
            {ingredients.map((ing) => (
              <label key={ing.id} className="invListRow">
                <span className="invListRowInfo">
                  <strong>{ing.name}</strong>
                  <small>
                    System: {stockMap.get(ing.id)?.quantity_on_hand ?? 0} {ing.unit}
                  </small>
                </span>
                <input
                  type="number"
                  min="0"
                  step=".001"
                  placeholder={ing.unit}
                  value={counts[ing.id] ?? ""}
                  onChange={(e) => setCounts((current) => ({ ...current, [ing.id]: e.target.value }))}
                />
              </label>
            ))}
          </div>
          <div className="invPanelFoot">
            <span className="invPanelSub">{Object.values(counts).filter((v) => v.trim()).length} entered</span>
            <button type="submit" className="invBtnPrimary" disabled={listSaving || !Object.values(counts).some((v) => v.trim())}>
              {listSaving ? "Saving…" : "Save counts"}
            </button>
          </div>
        </form>
      )}

      {/* Purchase order draft panel */}
      {purchaseOpen && (
        <section className="invPanel">
          <div className="invPanelHead">
            <h3>Purchase order draft</h3>
            <button type="button" className="invPanelClose" onClick={() => setPurchaseOpen(false)}>
              Close
            </button>
          </div>
          <p className="invPanelSub">Suggested quantities replenish to twice the alert level (minimum target 10 units). Edit before ordering.</p>
          <label className="invField">
            Supplier (optional)
            <input value={vendor} onChange={(e) => setVendor(e.target.value)} placeholder="Supplier name" />
          </label>
          {paymentControls}
          <div className="invListWrap">
            {Object.entries(purchase).map(([id, item]) => {
              const ing = ingredientById.get(id);
              if (!ing) return null;
              return (
                <div className="invListRow" key={id}>
                  <label className="invCheckRow">
                    <input
                      type="checkbox"
                      checked={item.included}
                      onChange={(e) => setPurchase((current) => ({ ...current, [id]: { ...item, included: e.target.checked } }))}
                    />
                    <span className="invListRowInfo">
                      <strong>{ing.name}</strong>
                      <small>
                        On hand: {stockMap.get(id)?.quantity_on_hand ?? 0} {ing.unit}
                      </small>
                    </span>
                  </label>
                  <label className="invQtyWrap">
                    <input
                      type="number"
                      min=".001"
                      step=".001"
                      value={item.qty}
                      onChange={(e) => setPurchase((current) => ({ ...current, [id]: { ...item, qty: e.target.value } }))}
                    />
                    {ing.unit}
                  </label>
                  <div className="invLinePrice">
                    <label>
                      Unit price{" "}
                      <input
                        type="number"
                        min="0"
                        step=".0001"
                        placeholder="Price"
                        value={lineCosts[id]?.price ?? ""}
                        onChange={(e) =>
                          setLineCosts((current) => ({
                            ...current,
                            [id]: { unit: current[id]?.unit ?? priceBasis(ing.unit), price: e.target.value },
                          }))
                        }
                      />
                    </label>
                    <label>
                      Per{" "}
                      <select
                        value={lineCosts[id]?.unit ?? priceBasis(ing.unit)}
                        onChange={(e) =>
                          setLineCosts((current) => ({ ...current, [id]: { price: current[id]?.price ?? "", unit: e.target.value } }))
                        }
                      >
                        {[...new Set([priceBasis(ing.unit), ing.unit])].map((unit) => (
                          <option key={unit}>{unit}</option>
                        ))}
                      </select>
                    </label>
                    <strong>
                      Line total{" "}
                      {formatCost((costNumber(item.qty) / priceFactor(ing.unit, lineCosts[id]?.unit ?? priceBasis(ing.unit))) * costNumber(lineCosts[id]?.price))}
                    </strong>
                  </div>
                </div>
              );
            })}
          </div>
          <label className="invField">
            Add another ingredient
            <select
              value=""
              onChange={(e) => {
                const id = e.target.value;
                if (id) setPurchase((current) => ({ ...current, [id]: { qty: "1", included: true } }));
              }}
            >
              <option value="">Select ingredient</option>
              {ingredients
                .filter((ing) => !purchase[ing.id])
                .map((ing) => (
                  <option key={ing.id} value={ing.id}>
                    {ing.name}
                  </option>
                ))}
            </select>
          </label>
          {costControls}
          <div className="invPanelFoot">
            <button
              type="button"
              className="invBtnGhost"
              onClick={downloadPurchase}
              disabled={!Object.values(purchase).some((p) => p.included && Number(p.qty) > 0)}
            >
              Download CSV
            </button>
            <div className="invPanelFootActions">
              <button
                type="button"
                className="invBtnSecondary"
                onClick={() => void savePurchase()}
                disabled={listSaving || !Object.values(purchase).some((p) => p.included && Number(p.qty) > 0)}
              >
                Save draft
              </button>
              <button
                type="button"
                className="invBtnSecondary"
                onClick={() => void savePurchase(true, true)}
                disabled={listSaving || !Object.values(purchase).some((p) => p.included && Number(p.qty) > 0)}
              >
                Submit &amp; receive
              </button>
              <button
                type="button"
                className="invBtnPrimary"
                onClick={() => void savePurchase(true)}
                disabled={listSaving || !Object.values(purchase).some((p) => p.included && Number(p.qty) > 0)}
              >
                Submit order
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Sample coffee shop loader when empty */}
      {ingredients.length === 0 && canAdjust && (
        <div className="invEmpty">
          <span className="invEmptyIcon">
            <WorkspaceIcon name="stock" size={26} />
          </span>
          <h3>Start with sample coffee shop data</h3>
          <p>
            Creates real Supabase rows: Coffee Beans, Milk, Caramel Syrup, Cups, Lids, plus Iced Latte (18g beans, 150ml milk, 1 cup), Americano,
            and Caramel Macchiato.
          </p>
          <button type="button" className="invBtnPrimary" disabled={busy} onClick={() => void onSeedSampleData()}>
            {busy ? "Loading…" : "Load Sample Coffee Shop"}
          </button>
        </div>
      )}

      {/* Stock In Panel */}
      {modal === "stockin" && activeStockInIng && (
        <form className="invPanel" onSubmit={handleStockInSubmit}>
          <div className="invPanelHead">
            <h3>Stock In — {branchName}</h3>
            <button type="button" className="invPanelClose" onClick={() => setModal("none")}>
              Close
            </button>
          </div>
          <div className="invFormFields">
            <div className="invField">
              <label htmlFor="inIng">Ingredient</label>
              <select
                id="inIng"
                value={activeStockInIng.id}
                onChange={(e) => {
                  setInIngId(e.target.value);
                  setInBuyUnit("native");
                }}
              >
                {ingredients.map((ing) => (
                  <option key={ing.id} value={ing.id}>
                    {ing.name} (saved as {ing.unit})
                  </option>
                ))}
              </select>
            </div>
            <div className="invField">
              <label htmlFor="inQty">Quantity</label>
              <input id="inQty" required type="number" min="0.001" step="0.001" value={inQty} onChange={(e) => setInQty(e.target.value)} />
            </div>
            <div className="invField">
              <label htmlFor="inUnit">Buy Unit</label>
              <select id="inUnit" value={inBuyUnit} onChange={(e) => setInBuyUnit(e.target.value as "native" | "kg" | "l")}>
                <option value="native">{activeStockInIng.unit}</option>
                {activeStockInIng.unit === "g" && <option value="kg">kg (saves as g × 1000)</option>}
                {activeStockInIng.unit === "ml" && <option value="l">L (saves as ml × 1000)</option>}
              </select>
            </div>
            <div className="invField">
              <label htmlFor="inCost">Cost</label>
              <input id="inCost" type="text" placeholder="e.g. $18.00" value={inCost} onChange={(e) => setInCost(e.target.value)} />
            </div>
            <div className="invField">
              <label htmlFor="inExpiry">Expiry Date</label>
              <input id="inExpiry" type="date" value={inExpiry} onChange={(e) => setInExpiry(e.target.value)} />
            </div>
          </div>
          <div className="invPanelFoot">
            <span className="invPanelSub">
              Will add{" "}
              <strong>
                {convertedStockInQty.toLocaleString()} {activeStockInIng.unit}
              </strong>{" "}
              to stock.
            </span>
            <button type="submit" className="invBtnPrimary" disabled={busy}>
              {busy ? "Saving…" : "Save Stock In"}
            </button>
          </div>
        </form>
      )}

      {/* Count Correction Panel */}
      {modal === "count" && activeCountIng && (
        <form className="invPanel" onSubmit={handleCountSubmit}>
          <div className="invPanelHead">
            <h3>Physical Stock Count</h3>
            <button type="button" className="invPanelClose" onClick={() => setModal("none")}>
              Close
            </button>
          </div>
          <div className="invFormFields">
            <div className="invField">
              <label htmlFor="countIng">Ingredient</label>
              <select
                id="countIng"
                value={activeCountIng.id}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setCountIngId(nextId);
                  setCountQty(String(stockMap.get(nextId)?.quantity_on_hand ?? 0));
                }}
              >
                {ingredients.map((ing) => (
                  <option key={ing.id} value={ing.id}>
                    {ing.name} (system: {stockMap.get(ing.id)?.quantity_on_hand ?? 0} {ing.unit})
                  </option>
                ))}
              </select>
            </div>
            <div className="invField">
              <label htmlFor="countQty">Actual Count ({activeCountIng.unit})</label>
              <input id="countQty" required type="number" min="0" step="0.001" value={countQty} onChange={(e) => setCountQty(e.target.value)} />
            </div>
            <div className="invField">
              <label htmlFor="countNote">Note (optional)</label>
              <input id="countNote" placeholder="End-of-day count" value={countNote} onChange={(e) => setCountNote(e.target.value)} />
            </div>
          </div>
          <div className="invPanelFoot">
            <span className="invPanelSub">
              System stock: {stockMap.get(activeCountIng.id)?.quantity_on_hand ?? 0} {activeCountIng.unit}
            </span>
            <button type="submit" className="invBtnPrimary" disabled={busy}>
              {busy ? "Saving…" : "Save Count Correction"}
            </button>
          </div>
        </form>
      )}

      {/* Waste Panel */}
      {modal === "waste" && activeWasteIng && (
        <form className="invPanel" onSubmit={handleWasteSubmit}>
          <div className="invPanelHead">
            <h3>Record Waste — {activeWasteIng.name}</h3>
            <button type="button" className="invPanelClose" onClick={() => setModal("none")}>
              Close
            </button>
          </div>
          <div className="invFormFields">
            <div className="invField">
              <label htmlFor="wasteQty">Wasted Quantity ({activeWasteIng.unit})</label>
              <input id="wasteQty" required type="number" min="0.001" step="0.001" value={wasteQty} onChange={(e) => setWasteQty(e.target.value)} />
            </div>
            <div className="invField">
              <label htmlFor="wasteReason">Reason</label>
              <select id="wasteReason" value={wasteReason} onChange={(e) => setWasteReason(e.target.value)}>
                <option value="Spilled">Spilled</option>
                <option value="Expired">Expired</option>
                <option value="Damaged">Damaged</option>
              </select>
            </div>
          </div>
          <div className="invPanelFoot">
            <span className="invPanelSub">This will be logged in stock history.</span>
            <button type="submit" className="invBtnPrimary" disabled={busy}>
              {busy ? "Saving…" : "Subtract Waste"}
            </button>
          </div>
        </form>
      )}

      {/* Add Ingredient Panel */}
      {modal === "add" && (
        <form className="invPanel" onSubmit={handleAddSubmit}>
          <div className="invPanelHead">
            <h3>Add New Ingredient</h3>
            <button type="button" className="invPanelClose" onClick={() => setModal("none")}>
              Close
            </button>
          </div>
          <div className="invFormFields">
            <div className="invField">
              <label htmlFor="newIngName">Ingredient Name</label>
              <input id="newIngName" required placeholder="Coffee Beans" value={newName} onChange={(e) => setNewName(e.target.value)} />
            </div>
            <div className="invField">
              <label htmlFor="newIngUnit">Unit (saved as)</label>
              <select id="newIngUnit" value={newUnit} onChange={(e) => setNewUnit(e.target.value as IngredientUnit)}>
                <option value="g">g</option>
                <option value="ml">ml</option>
                <option value="pcs">pcs</option>
                <option value="shot">shot</option>
              </select>
            </div>
            <div className="invField">
              <label htmlFor="newIngQty">Quantity in Stock</label>
              <input id="newIngQty" type="number" min="0" step="0.001" value={newQty} onChange={(e) => setNewQty(e.target.value)} />
            </div>
            <div className="invField">
              <label htmlFor="newIngAlert">Alert Level</label>
              <input id="newIngAlert" type="number" min="0" step="0.001" value={newAlert} onChange={(e) => setNewAlert(e.target.value)} />
            </div>
          </div>
          <div className="invPanelFoot">
            <span className="invPanelSub">New ingredients appear immediately in recipe linking.</span>
            <button type="submit" className="invBtnPrimary" disabled={busy}>
              {busy ? "Saving…" : "Save Ingredient"}
            </button>
          </div>
        </form>
      )}

      {/* 6. Stock View (Cards or Table) */}
      {view === "stock" && ingredients.length > 0 && (
        <>
          <div className="invSectionMeta">
            <h3>
              {locale === "km"
                ? `បង្ហាញ ${rows.length} ពី ${ingredients.length} គ្រឿងផ្សំ`
                : `Showing ${rows.length} of ${ingredients.length} ingredient${ingredients.length === 1 ? "" : "s"}`}
              {statusFilter !== "all" ? ` · ${statusLabel(statusFilter, locale)}` : ""}
            </h3>
            {(statusFilter !== "all" || search.trim() !== "") && (
              <button
                type="button"
                className="invClearFilter"
                onClick={() => {
                  setStatusFilter("all");
                  setSearch("");
                }}
              >
                {t("Clear filters", "សម្អាតតម្រង")}
              </button>
            )}
          </div>

          {rows.length === 0 ? (
            <div className="invEmpty">
              <h3>{t("No matching ingredients", "រកមិនឃើញគ្រឿងផ្សំ")}</h3>
              <p>{t("Try a different search term or clear the active status filter.", "សាកស្វែងរកពាក្យផ្សេង ឬសម្អាតតម្រង។")}</p>
              <button
                type="button"
                className="invBtnSecondary"
                onClick={() => {
                  setStatusFilter("all");
                  setSearch("");
                }}
              >
                {t("Show all ingredients", "បង្ហាញទាំងអស់")}
              </button>
            </div>
          ) : displayMode === "cards" ? (
            <div className="invCardGrid">
              {rows.map(({ ing, qty, alertLevel, status, pct }) => (
                <article className={`invCard ${status}`} key={ing.id}>
                  <div className="invCardHead">
                    <div className="invCardTitle">
                      <strong>{locale === "km" && ing.name_km ? ing.name_km : ing.name}</strong>
                      {locale === "km" ? ing.name_km && <small>{ing.name}</small> : ing.name_km && <small>{ing.name_km}</small>}
                    </div>
                    <span className={`invBadge ${status}`}>{statusLabel(status, locale)}</span>
                  </div>

                  <div className="invCardStat">
                    <div className="invCardQty">
                      {qty.toLocaleString()}
                      <span>{ing.unit}</span>
                    </div>
                    <span className="invCardAlertText">
                      {t("Alert at", "ប្រាប់នៅ")} {alertLevel.toLocaleString()}
                    </span>
                  </div>

                  <div className="invMeter" aria-label={`${pct}% of target stock level`}>
                    <div className={`invMeterFill ${status}`} style={{ width: `${pct}%` }} />
                  </div>

                  {canAdjust && (
                    <div className="invCardActions">
                      <button type="button" className="invCardAction" onClick={() => openStockIn(ing.id)}>
                        <WorkspaceIcon name="stock" size={14} />
                        {t("Stock in", "បញ្ចូល")}
                      </button>
                      <button type="button" className="invCardAction" onClick={() => openCount(ing.id)}>
                        <WorkspaceIcon name="shift" size={14} />
                        {t("Count", "រាប់")}
                      </button>
                      <button type="button" className="invCardAction waste" onClick={() => openWaste(ing.id)}>
                        <WorkspaceIcon name="trash" size={14} />
                        {t("Waste", "ខូចខាត")}
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          ) : (
            <div className="invTableCard">
              <div className="invTableScroll">
                <table className="invTable">
                  <thead>
                    <tr>
                      <th>{t("Ingredient", "គ្រឿងផ្សំ")}</th>
                      <th>{t("Status", "ស្ថានភាព")}</th>
                      <th>{t("On hand", "ស្តុក")}</th>
                      <th>{t("Stock level", "កម្រិត")}</th>
                      <th>{t("Alert at", "ប្រាប់នៅ")}</th>
                      {canAdjust && <th>{t("Actions", "សកម្មភាព")}</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(({ ing, qty, alertLevel, status, pct }) => (
                      <tr key={ing.id}>
                        <td>
                          <strong>{locale === "km" && ing.name_km ? ing.name_km : ing.name}</strong>
                          {ing.name_km && <div style={{ fontSize: "0.78rem", color: "#7d6f8d" }}>{locale === "km" ? ing.name : ing.name_km}</div>}
                        </td>
                        <td>
                          <span className={`invBadge ${status}`}>{statusLabel(status, locale)}</span>
                        </td>
                        <td style={{ fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                          {qty.toLocaleString()} <span style={{ color: "#7c6d8e", fontWeight: 500 }}>{ing.unit}</span>
                        </td>
                        <td className="invTableMeterCell">
                          <div className="invMeter">
                            <div className={`invMeterFill ${status}`} style={{ width: `${pct}%` }} />
                          </div>
                        </td>
                        <td style={{ color: "#746684", fontVariantNumeric: "tabular-nums" }}>
                          {alertLevel.toLocaleString()} {ing.unit}
                        </td>
                        {canAdjust && (
                          <td>
                            <div className="invRowActions">
                              <button type="button" className="invCardAction" onClick={() => openStockIn(ing.id)}>
                                {t("Stock in", "បញ្ចូល")}
                              </button>
                              <button type="button" className="invCardAction" onClick={() => openCount(ing.id)}>
                                {t("Count", "រាប់")}
                              </button>
                              <button type="button" className="invCardAction waste" onClick={() => openWaste(ing.id)}>
                                {t("Waste", "ខូចខាត")}
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* 7. History Table View */}
      {view === "history" && (
        <div className="invTableCard">
          <div className="invFilterChips" role="group" aria-label="Filter movement history">
            {(
              [
                ["all", t("All", "ទាំងអស់")],
                ["restock", t("Stock In", "បញ្ចូលស្តុក")],
                ["sale_deduction", t("Sale", "ការលក់")],
                ["adjustment", t("Count Correction", "កែតម្រូវ")],
                ["waste", t("Waste", "ខូចខាត")],
                ["refund", t("Refund", "សងប្រាក់")],
              ] as const
            ).map(([key, label]) => (
              <button key={key} type="button" className="invChip" aria-pressed={historyFilter === key} onClick={() => setHistoryFilter(key)}>
                {label}
              </button>
            ))}
          </div>
          <div className="invTableScroll">
            <table className="invTable">
              <thead>
                <tr>
                  <th>{t("Date", "កាលបរិច្ឆេទ")}</th>
                  <th>{t("Ingredient", "គ្រឿងផ្សំ")}</th>
                  <th>{t("Amount", "ចំនួន")}</th>
                  <th>{t("Reason", "មូលហេតុ")}</th>
                  <th>{t("Note", "កំណត់ចំណាំ")}</th>
                </tr>
              </thead>
              <tbody>
                {filteredMovements.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ color: "#7c6d8e", textAlign: "center", padding: "28px 14px" }}>
                      {t("No stock movements match this filter.", "មិនមានប្រវត្តិស្តុកត្រូវនឹងតម្រងនេះទេ។")}
                    </td>
                  </tr>
                ) : (
                  filteredMovements.map((m) => {
                    const ing = ingredientById.get(m.ingredient_id);
                    const delta = Number(m.quantity_delta);
                    return (
                      <tr key={m.id}>
                        <td style={{ whiteSpace: "nowrap", color: "#6e5f80" }}>{new Date(m.created_at).toLocaleString()}</td>
                        <td>
                          <strong>{locale === "km" && ing?.name_km ? ing.name_km : (ing?.name ?? t("Ingredient", "គ្រឿងផ្សំ"))}</strong>
                        </td>
                        <td>
                          <span className={`invDeltaPill ${delta >= 0 ? "pos" : "neg"}`}>
                            {delta > 0 ? "+" : ""}
                            {delta.toLocaleString()} {ing?.unit ?? ""}
                          </span>
                        </td>
                        <td>
                          <span className="invBadge neutral">{reasonLabel(m.movement_type, locale)}</span>
                        </td>
                        <td style={{ color: "#6e5f80" }}>{m.note ?? "—"}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 8. Recipe connection footer */}
      {recipes.length > 0 && view === "stock" && (
        <div className="invRecipeFooter">
          <WorkspaceIcon name="tag" size={16} />
          <span>
            {locale === "km"
              ? `មានរូបមន្ត ${recipes.length} ជួរ ភ្ជាប់ជាមួយផលិតផល ${products.length}។ ការលក់នឹងកាត់ស្តុកស្វ័យប្រវត្តិ។`
              : (
                <>
                  <strong>{recipes.length}</strong> recipe line{recipes.length === 1 ? "" : "s"} linked across <strong>{products.length}</strong> product
                  {products.length === 1 ? "" : "s"}. Selling any product deducts its ingredients automatically.
                </>
              )}
          </span>
        </div>
      )}
    </div>
  );
}
