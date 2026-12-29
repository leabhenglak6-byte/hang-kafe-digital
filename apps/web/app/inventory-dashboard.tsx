"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { getSupabaseBrowserClient } from "../lib/supabase";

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
type PurchaseOrder = { id: string; supplier: string; status: "draft" | "ordered" | "received" | "cancelled";
  cost_currency?: "KHR" | "USD"; discount_amount?: number; shipping_amount?: number; other_amount?: number;
  tax_amount?: number; total_cost?: number | null; invoice_ref?: string | null; due_date?: string | null;
  payment_status?: "paid" | "partial" | "unpaid"; payment_method?: string | null; payment_amount?: number | null; payment_currency?: "KHR" | "USD";
  created_at: string; lines: Array<{ ingredient_id: string; quantity: number; unit: string; name: string; unit_price?: number; price_unit?: string }> };

function statusLabel(status: StatusKey): string {
  if (status === "out") return "Out";
  if (status === "low") return "Low";
  return "OK";
}

function reasonLabel(movementType: string): string {
  switch (movementType) {
    case "sale_deduction":
      return "Sale";
    case "restock":
      return "Stock In";
    case "waste":
      return "Waste";
    case "adjustment":
      return "Count Correction";
    case "refund":
      return "Refund";
    default:
      return movementType;
  }
}

export function InventoryDashboard({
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
  const [search, setSearch] = useState("");
  const [modal, setModal] = useState<ModalMode>("none");
  const [view, setView] = useState<"stock" | "history">("stock");
  const [statusFilter, setStatusFilter] = useState<StatusKey | "all">("all");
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
  const loadPurchaseOrders = async () => {
    const client = getSupabaseBrowserClient();
    if (!client) return;
    const { data, error } = await client.from("purchase_orders").select("*")
      .eq("business_id", businessId).eq("branch_id", branchId).order("created_at", { ascending: false });
    if (error) { setPurchaseError("Could not load purchase orders. Check migration 0012."); return; }
    setPurchaseError(""); setPurchaseOrders((data ?? []) as PurchaseOrder[]);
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
      return { ing, qty, alertLevel, status, rank };
    });

    list.sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      return a.ing.name.localeCompare(b.ing.name);
    });

    const filtered = statusFilter === "all" ? list : list.filter(item => item.status === statusFilter);
    if (!q) return filtered;
    return filtered.filter(
      (item) =>
        item.ing.name.toLowerCase().includes(q) ||
        (item.ing.name_km ?? "").toLowerCase().includes(q) ||
        item.ing.unit.toLowerCase().includes(q),
    );
  }, [ingredients, stockMap, search, statusFilter]);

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
        ? `Bought ${inQty} kg → saved as ${convertedStockInQty} g`
        : inBuyUnit === "l"
          ? `Bought ${inQty} L → saved as ${convertedStockInQty} ml`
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
    const id = ingredientId ?? ingredients[0]?.id ?? "";
    setInIngId(id);
    setInBuyUnit("native");
    setInQty("1");
    setModal("stockin");
  };

  const openCount = (ingredientId?: string) => {
    const id = ingredientId ?? ingredients[0]?.id ?? "";
    setCountIngId(id);
    const current = stockMap.get(id)?.quantity_on_hand ?? 0;
    setCountQty(String(current));
    setModal("count");
  };

  const openCountList = () => {
    setCounts({}); setListMessage(""); setCountListOpen(true); setModal("none");
  };
  const saveCountList = async () => {
    const entries = Object.entries(counts).filter(([, qty]) => qty.trim() !== "");
    if (!entries.length || listSaving) return;
    if (entries.some(([, qty]) => !Number.isFinite(Number(qty)) || Number(qty) < 0)) {
      setListMessage("Enter valid counts of zero or more."); return;
    }
    setListSaving(true); setListMessage("");
    for (const [ingredientId, qty] of entries) {
      const saved = await onCountCorrection({ ingredientId, countedQty: Number(qty), note: "Stock count list" });
      if (!saved) { setListMessage("Some counts could not be saved. Review and retry the remaining entries."); setListSaving(false); return; }
      setCounts(current => { const next = { ...current }; delete next[ingredientId]; return next; });
    }
    setListSaving(false); setCountListOpen(false); setListMessage("Stock count saved.");
  };
  const generatePurchase = () => {
    setEditingPurchaseId(null); setPurchaseOrdersOpen(false); setVendor("");
    setPaymentStatus("unpaid"); setPaymentMethod("cash"); setPaymentAmount(""); setPaymentCurrency("KHR");
    setPayOrderId(null); setPurchaseOpen(false);
    setLineCosts({}); setCostCurrency("KHR"); setCostExtras({ discount: "", shipping: "", other: "", tax: "" });
    setInvoiceRef(""); setDueDate("");
    const draft: Record<string, { qty: string; checked: boolean }> = {};
    for (const ing of ingredients) {
      const stock = stockMap.get(ing.id);
      const qty = Number(stock?.quantity_on_hand ?? 0);
      const threshold = Number(stock?.low_stock_threshold ?? 10);
      if (qty <= 0 || qty <= threshold) {
        draft[ing.id] = { qty: String(Math.max(0.001, Number((Math.max(10, threshold * 2) - qty).toFixed(3)))), checked: false };
      }
    }
    setLowPicker(draft); setCountListOpen(false); setListMessage("");
  };
  const addSelectedPurchase = () => {
    const selected = Object.entries(lowPicker ?? {}).filter(([, p]) => p.checked && Number(p.qty) > 0);
    if (!selected.length) return;
    setPurchase(Object.fromEntries(selected.map(([id, p]) => [id, { qty: p.qty, included: true }])));
    setLowPicker(null); setPurchaseOpen(true);
  };
  const paymentFields = () => ({
    payment_status: paymentStatus, payment_method: paymentStatus !== "unpaid" ? paymentMethod : null,
    payment_amount: paymentStatus !== "unpaid" && paymentAmount.trim() ? Number(paymentAmount) : null,
    payment_currency: paymentCurrency,
  });
  const priceBasis = (unit: string) => unit === "g" ? "kg" : unit === "ml" ? "l" : unit;
  const priceFactor = (unit: string, basis: string) => (unit === "g" && basis === "kg") || (unit === "ml" && basis === "l") ? 1000 : 1;
  const costNumber = (value: string | undefined) => Math.max(0, Number(value) || 0);
  const subtotalCost = Object.entries(purchase).reduce((sum, [id, item]) => {
    const unit = ingredientById.get(id)?.unit ?? "";
    const cost = lineCosts[id];
    return sum + (item.included ? costNumber(item.qty) / priceFactor(unit, cost?.unit ?? priceBasis(unit)) * costNumber(cost?.price) : 0);
  }, 0);
  const totalCost = Math.max(0, subtotalCost - costNumber(costExtras.discount) + costNumber(costExtras.shipping) +
    costNumber(costExtras.other) + costNumber(costExtras.tax));
  const formatCost = (n: number) => costCurrency === "KHR" ? `${Math.round(n).toLocaleString()} KHR` : `$${n.toFixed(2)}`;
  const savePurchase = async (submit = false, receive = false) => {
    const client = getSupabaseBrowserClient();
    if (!client || !branchId || listSaving) return;
    const lines = Object.entries(purchase).filter(([, p]) => p.included && Number(p.qty) > 0)
      .map(([id, p]) => {
        const unit = ingredientById.get(id)?.unit ?? "";
        return { ingredient_id: id, quantity: Number(p.qty), unit, name: ingredientById.get(id)?.name ?? "",
          unit_price: costNumber(lineCosts[id]?.price), price_unit: lineCosts[id]?.unit ?? priceBasis(unit) };
      });
    if (!lines.length) return;
    if (Object.values(costExtras).some(v => v && (!Number.isFinite(Number(v)) || Number(v) < 0))) {
      setPurchaseError("Enter valid non-negative extra costs."); return;
    }
    if (submit && Object.entries(purchase).some(([id, item]) => item.included &&
      (!lineCosts[id]?.price?.trim() || !Number.isFinite(Number(lineCosts[id]?.price)) || Number(lineCosts[id]?.price) < 0))) {
      setPurchaseError("Enter a unit price for each selected ingredient before submitting."); return;
    }
    if (costNumber(costExtras.discount) > subtotalCost) { setPurchaseError("Discount cannot exceed the item subtotal."); return; }
    if (paymentStatus !== "unpaid" && paymentCurrency !== costCurrency) {
      setPurchaseError("Payment currency must match the purchase currency."); return;
    }
    const costs = { cost_currency: costCurrency, discount_amount: costNumber(costExtras.discount),
      shipping_amount: costNumber(costExtras.shipping), other_amount: costNumber(costExtras.other),
      tax_amount: costNumber(costExtras.tax), total_cost: Number(totalCost.toFixed(costCurrency === "KHR" ? 0 : 2)),
      invoice_ref: invoiceRef.trim() || null, due_date: dueDate || null };
    if (receive && !window.confirm("Confirm the goods have arrived. Submit and add these quantities to stock?")) return;
    if (paymentStatus !== "unpaid" && (!paymentAmount || !Number.isFinite(Number(paymentAmount)) || Number(paymentAmount) <= 0)) {
      setPurchaseError("Enter the paid amount."); return;
    }
    setListSaving(true); setPurchaseError("");
    try {
      const result = editingPurchaseId
        ? await client.from("purchase_orders").update({ supplier: vendor.trim(), lines, ...paymentFields(), ...costs, ...(submit ? { status: "ordered" } : {}) })
          .eq("id", editingPurchaseId).eq("branch_id", branchId).eq("status", "draft").select("id").single()
        : await client.from("purchase_orders").insert({ business_id: businessId, branch_id: branchId,
          supplier: vendor.trim(), lines, ...paymentFields(), ...costs, status: submit ? "ordered" : "draft" }).select("id").single();
      if (result.error) throw result.error;
      setPurchaseOpen(false); setEditingPurchaseId(null); setPurchaseOrdersOpen(true);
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
    }
    finally { setListSaving(false); }
  };
  const purchaseAction = async (order: PurchaseOrder, action: "ordered" | "received" | "cancelled") => {
    const client = getSupabaseBrowserClient();
    if (!client || listSaving) return;
    if (action === "received" && !window.confirm("Receive this order and add all quantities to stock?")) return;
    setListSaving(true); setPurchaseError("");
    try {
      const result = action === "received"
        ? await client.rpc("receive_purchase_order", { p_id: order.id })
        : await client.from("purchase_orders").update({ status: action }).eq("id", order.id)
          .eq("branch_id", branchId).eq("status", order.status).select("id").single();
      if (result.error) throw result.error;
      await loadPurchaseOrders();
      if (action === "received") await onPurchaseChanged();
    } catch { setPurchaseError("Could not update purchase order."); }
    finally { setListSaving(false); }
  };
  const editPurchase = (order: PurchaseOrder) => {
    setEditingPurchaseId(order.id); setVendor(order.supplier);
    setPaymentStatus(order.payment_status ?? "unpaid"); setPaymentMethod(order.payment_method ?? "cash");
    setPaymentAmount(order.payment_amount == null ? "" : String(order.payment_amount));
    setPaymentCurrency(order.payment_currency ?? "KHR");
    setCostCurrency(order.cost_currency ?? "KHR"); setInvoiceRef(order.invoice_ref ?? ""); setDueDate(order.due_date ?? "");
    setCostExtras({ discount: String(order.discount_amount || ""), shipping: String(order.shipping_amount || ""),
      other: String(order.other_amount || ""), tax: String(order.tax_amount || "") });
    setLineCosts(Object.fromEntries(order.lines.map(line => [line.ingredient_id, {
      price: line.unit_price == null ? "" : String(line.unit_price), unit: line.price_unit ?? priceBasis(line.unit),
    }])));
    setPurchase(Object.fromEntries(order.lines.map(line => [line.ingredient_id, { qty: String(line.quantity), included: true }])));
    setPurchaseOrdersOpen(false); setPurchaseOpen(true);
  };
  const openPayment = (order: PurchaseOrder) => {
    setPayOrderId(order.id); setPaymentStatus(order.payment_status ?? "unpaid");
    setPaymentMethod(order.payment_method ?? "cash"); setPaymentAmount(order.payment_amount == null ? "" : String(order.payment_amount));
    setPaymentCurrency(order.cost_currency ?? order.payment_currency ?? "KHR");
  };
  const savePayment = async () => {
    const client = getSupabaseBrowserClient();
    if (!client || !payOrderId || listSaving) return;
    if (paymentStatus !== "unpaid" && (!paymentAmount || !Number.isFinite(Number(paymentAmount)) || Number(paymentAmount) <= 0)) {
      setPurchaseError("Enter the paid amount."); return;
    }
    setListSaving(true);
    const { error } = await client.from("purchase_orders").update(paymentFields())
      .eq("id", payOrderId).eq("branch_id", branchId).select("id").single();
    setListSaving(false);
    if (error) { setPurchaseError("Could not save payment details."); return; }
    setPayOrderId(null); await loadPurchaseOrders();
  };
  const downloadPurchase = () => {
    const lines = Object.entries(purchase).filter(([, p]) => p.included && Number(p.qty) > 0);
    if (!lines.length) return;
    const quote = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const csv = [["Purchase draft", vendor, branchName, new Date().toLocaleDateString()],
      ["Ingredient", "Quantity", "Unit", "Unit price", "Price unit", "Line total"], ...lines.map(([id, p]) => {
        const ing = ingredientById.get(id);
        const basis = lineCosts[id]?.unit ?? priceBasis(ing?.unit ?? "");
        const price = costNumber(lineCosts[id]?.price);
        return [ing?.name ?? "", p.qty, ing?.unit ?? "", String(price), basis,
          String(Number(p.qty) / priceFactor(ing?.unit ?? "", basis) * price)];
      }), ["Currency", costCurrency], ["Discount", costExtras.discount || "0"], ["Delivery", costExtras.shipping || "0"],
      ["Other fees", costExtras.other || "0"], ["Tax", costExtras.tax || "0"], ["Total", String(totalCost)],
      ["Invoice", invoiceRef], ["Due", dueDate]];
    const url = URL.createObjectURL(new Blob(["\uFEFF" + csv.map(row => row.map(quote).join(",")).join("\n")], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = "purchase-draft.csv"; a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const openWaste = (ingredientId: string) => {
    setWasteIngId(ingredientId);
    setWasteQty("10");
    setWasteReason("Spilled");
    setModal("waste");
  };

  const paymentControls = <div className="invPaymentFields">
    <label className="fieldRow">Payment status<select value={paymentStatus} onChange={e => setPaymentStatus(e.target.value as "paid" | "partial" | "unpaid")}>
      <option value="unpaid">Unpaid</option><option value="partial">Partially paid</option><option value="paid">Paid</option></select></label>
    {paymentStatus !== "unpaid" && <>
      <label className="fieldRow">Paid by<select value={paymentMethod} onChange={e => setPaymentMethod(e.target.value)}>
        <option value="cash">Cash</option><option value="khqr">KHQR</option><option value="bank">Bank transfer</option><option value="other">Other</option>
      </select></label>
      <label className="fieldRow">Amount<input type="number" min=".01" step=".01" value={paymentAmount} onChange={e => setPaymentAmount(e.target.value)}/></label>
      <label className="fieldRow">Currency<select value={paymentCurrency} onChange={e => setPaymentCurrency(e.target.value as "KHR" | "USD")}>
        <option>KHR</option><option>USD</option></select></label>
    </>}
  </div>;
  const costControls = <div className="invCostPanel">
    <h3>Purchase costs</h3>
    <div className="invPaymentFields">
      <label className="fieldRow">Currency<select value={costCurrency} onChange={e => {
        const currency = e.target.value as "KHR" | "USD"; setCostCurrency(currency); setPaymentCurrency(currency);
      }}><option>KHR</option><option>USD</option></select></label>
      {([["discount", "Discount"], ["shipping", "Delivery"], ["other", "Other fees"], ["tax", "Tax amount"]] as const).map(([key, label]) =>
        <label className="fieldRow" key={key}>{label}<input type="number" min="0" step=".01" value={costExtras[key]}
          onChange={e => setCostExtras(current => ({ ...current, [key]: e.target.value }))} placeholder="0"/></label>)}
      <label className="fieldRow">Supplier invoice / reference<input value={invoiceRef} onChange={e => setInvoiceRef(e.target.value)}/></label>
      <label className="fieldRow">Payment due date<input type="date" value={dueDate} onChange={e => setDueDate(e.target.value)}/></label>
    </div>
    <div className="invCostTotals"><span>Items subtotal <strong>{formatCost(subtotalCost)}</strong></span>
      <span>Order total <strong>{formatCost(totalCost)}</strong></span>
      <span>Balance <strong>{formatCost(Math.max(0, totalCost - (paymentStatus !== "unpaid" ? costNumber(paymentAmount) : 0)))}</strong></span>
    </div>
  </div>;
  return (
    <div className="invSimple">
      {/* 1. Summary at top: Out, Low, OK */}
      <div className="invSummaryGrid">
        <button type="button" className="invSumCard sumOut" aria-pressed={statusFilter === "out"} onClick={() => { setStatusFilter(statusFilter === "out" ? "all" : "out"); setView("stock"); }}>
          <span>Out</span>
          <strong>{summary.out}</strong>
        </button>
        <button type="button" className="invSumCard sumLow" aria-pressed={statusFilter === "low"} onClick={() => { setStatusFilter(statusFilter === "low" ? "all" : "low"); setView("stock"); }}>
          <span>Low</span>
          <strong>{summary.low}</strong>
        </button>
        <button type="button" className="invSumCard sumOk" aria-pressed={statusFilter === "ok"} onClick={() => { setStatusFilter(statusFilter === "ok" ? "all" : "ok"); setView("stock"); }}>
          <span>OK</span>
          <strong>{summary.ok}</strong>
        </button>
      </div>

      {/* Controls: Search, Stock In, Count, Add Ingredient, Sample Data */}
      <div className="invTopbar">
        <div className="invSearchWrap">
          <input
            type="search"
            placeholder="Search ingredient…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="invTopActions">
          <div className="localeToggle">
            <button
              type="button"
              aria-pressed={view === "stock"}
              onClick={() => setView("stock")}
            >
              Stock Table
            </button>
            <button
              type="button"
              aria-pressed={view === "history"}
              onClick={() => setView("history")}
            >
              History ({movements.length})
            </button>
          </div>
          <button type="button" className="secondaryBtn" onClick={() => { setPurchaseOrdersOpen(true); setPurchaseOpen(false); setCountListOpen(false); }}>
            Purchase orders
          </button>
          {canAdjust && (
            <>
              <button
                type="button"
                className="primaryBtn"
                style={{ width: "auto", padding: "0 18px", minHeight: 42 }}
                disabled={ingredients.length === 0}
                onClick={() => openStockIn()}
              >
                Stock In
              </button>
              <button
                type="button"
                className="secondaryBtn"
                disabled={ingredients.length === 0}
                onClick={openCountList}
              >
                Count list
              </button>
              <button
                type="button"
                className="secondaryBtn"
                onClick={() => setModal(modal === "add" ? "none" : "add")}
              >
                + Ingredient
              </button>
            </>
          )}
        </div>
      </div>
      {listMessage && <p role="status" className="subtitle">{listMessage}</p>}
      {purchaseError && <p role="alert" className="alert warn">{purchaseError}</p>}
      {purchaseOrdersOpen && <section className="card">
        <div className="invPanelHeader"><h2>Purchase orders</h2>
          <button type="button" className="primaryBtn" onClick={generatePurchase}>+ New / Generate</button></div>
        <div className="tableWrap"><table className="poTable">
          <thead><tr><th>Order</th><th>Supplier</th><th>Date</th><th>Total</th><th>Status</th><th>Payment</th><th>Actions</th></tr></thead>
          <tbody>{purchaseOrders.map(order => <tr key={order.id}>
            <td><button type="button" className="miniBtn" onClick={() => setExpandedPurchase(expandedPurchase === order.id ? null : order.id)}>
              PO {order.id.slice(0, 8)} · {order.lines.length} items
            </button>
            {expandedPurchase === order.id && <ul>{order.lines.map(line => <li key={line.ingredient_id}>{line.name} · {line.quantity} {line.unit}
              {line.unit_price != null ? ` · ${line.unit_price} / ${line.price_unit ?? line.unit}` : ""}</li>)}</ul>}</td>
            <td>{order.supplier || "—"}</td><td>{new Date(order.created_at).toLocaleDateString()}</td>
            <td>{order.total_cost == null ? "—" : `${Number(order.total_cost).toLocaleString()} ${order.cost_currency ?? "KHR"}`}</td>
            <td><span className="statusPill">{order.status}</span></td>
            <td>{order.payment_status === "paid" || order.payment_status === "partial" ? `${order.payment_status === "paid" ? "Paid" : "Partial"} · ${order.payment_method ?? ""}` : "Unpaid"}</td>
            <td><div className="invStockActions">
              {order.status !== "cancelled" && <button type="button" onClick={() => openPayment(order)}>Payment</button>}
              {order.status === "draft" && <><button type="button" disabled={listSaving} onClick={() => editPurchase(order)}>Edit</button>
                <button type="button" disabled={listSaving} onClick={() => void purchaseAction(order, "ordered")}>Mark ordered</button></>}
              {order.status === "ordered" && <button type="button" disabled={listSaving} onClick={() => void purchaseAction(order, "received")}>Receive</button>}
              {(order.status === "draft" || order.status === "ordered") && <button type="button" disabled={listSaving}
                onClick={() => { if (window.confirm("Cancel this purchase order?")) void purchaseAction(order, "cancelled"); }}>Cancel</button>}
            </div></td>
          </tr>)}</tbody>
        </table></div>
        {!purchaseOrders.length && !purchaseError && <p className="subtitle">No purchase orders yet.</p>}
      </section>}
      {lowPicker && <section className="card invPanelAnim">
        <div className="invPanelHeader"><h2>Choose low-stock ingredients</h2>
          <button type="button" className="linkBtn" onClick={() => setLowPicker(null)}>Close</button></div>
        <p className="subtitle">Check what to buy and adjust the suggested quantities.</p>
        <button type="button" className="miniBtn" onClick={() => setLowPicker(current => current &&
          Object.fromEntries(Object.entries(current).map(([id, p]) => [id, { ...p, checked: true }])))}>Select all</button>
        <div className="invEntryList">{Object.entries(lowPicker).map(([id, item]) => <div className="invEntryRow" key={id}>
          <label className="invInclude"><input type="checkbox" checked={item.checked}
            onChange={e => setLowPicker(current => current && ({ ...current, [id]: { ...item, checked: e.target.checked } }))}/>
            <span><strong>{ingredientById.get(id)?.name}</strong><small>On hand: {stockMap.get(id)?.quantity_on_hand ?? 0} {ingredientById.get(id)?.unit}</small></span>
          </label>
          <label className="invPurchaseQty"><input type="number" min=".001" step=".001" value={item.qty}
            onChange={e => setLowPicker(current => current && ({ ...current, [id]: { ...item, qty: e.target.value } }))}/>{ingredientById.get(id)?.unit}</label>
        </div>)}</div>
        <button type="button" className="primaryBtn" disabled={!Object.values(lowPicker).some(p => p.checked && Number(p.qty) > 0)}
          onClick={addSelectedPurchase}>Add to purchase</button>
      </section>}
      {payOrderId && <section className="card">
        <div className="invPanelHeader"><h2>Record payment</h2><button type="button" className="linkBtn" onClick={() => setPayOrderId(null)}>Close</button></div>
        {paymentControls}
        <button type="button" className="primaryBtn" disabled={listSaving} onClick={() => void savePayment()}>Save payment</button>
      </section>}
      {summary.out + summary.low > 0 && !purchaseOpen && <button type="button" className="invPurchaseAlert" onClick={generatePurchase}>
        {summary.out + summary.low} ingredients need attention · Generate purchase list →
      </button>}
      {countListOpen && <form className="card invPanelAnim" onSubmit={e => { e.preventDefault(); void saveCountList(); }}>
        <div className="invPanelHeader"><h2>Stock count list</h2>
          <button type="button" className="linkBtn" disabled={listSaving} onClick={() => setCountListOpen(false)}>Close</button></div>
        <p className="subtitle">Enter actual quantities. Leave uncounted items blank.</p>
        <div className="invEntryList">{ingredients.map(ing => <label key={ing.id} className="invEntryRow">
          <span><strong>{ing.name}</strong><small>System: {stockMap.get(ing.id)?.quantity_on_hand ?? 0} {ing.unit}</small></span>
          <input type="number" min="0" step=".001" placeholder="Count" value={counts[ing.id] ?? ""}
            onChange={e => setCounts(current => ({ ...current, [ing.id]: e.target.value }))}/>
        </label>)}</div>
        <button type="submit" className="primaryBtn" disabled={listSaving || !Object.values(counts).some(v => v.trim())}>
          {listSaving ? "Saving…" : "Save counts"}
        </button>
      </form>}
      {purchaseOpen && <section className="card invPanelAnim">
        <div className="invPanelHeader"><h2>Purchase order draft</h2>
          <button type="button" className="linkBtn" onClick={() => setPurchaseOpen(false)}>Close</button></div>
        <p className="subtitle">Suggested quantities replenish to twice the alert level (minimum target 10 units). Edit before ordering.</p>
        <label className="fieldRow">Supplier (optional)<input value={vendor} onChange={e => setVendor(e.target.value)} placeholder="Supplier name"/></label>
        {paymentControls}
        <div className="invEntryList">{Object.entries(purchase).map(([id, item]) => {
          const ing = ingredientById.get(id);
          if (!ing) return null;
          return <div className="invEntryRow" key={id}>
            <label className="invInclude"><input type="checkbox" checked={item.included}
              onChange={e => setPurchase(current => ({ ...current, [id]: { ...item, included: e.target.checked } }))}/>
              <span><strong>{ing.name}</strong><small>On hand: {stockMap.get(id)?.quantity_on_hand ?? 0} {ing.unit}</small></span>
            </label>
            <label className="invPurchaseQty"><input type="number" min=".001" step=".001" value={item.qty}
              onChange={e => setPurchase(current => ({ ...current, [id]: { ...item, qty: e.target.value } }))}/>{ing.unit}</label>
            <div className="invLinePrice">
              <label>Unit price <input type="number" min="0" step=".0001" placeholder="Price" value={lineCosts[id]?.price ?? ""}
                onChange={e => setLineCosts(current => ({ ...current, [id]: { unit: current[id]?.unit ?? priceBasis(ing.unit), price: e.target.value } }))}/></label>
              <label>Per <select value={lineCosts[id]?.unit ?? priceBasis(ing.unit)} onChange={e =>
                setLineCosts(current => ({ ...current, [id]: { price: current[id]?.price ?? "", unit: e.target.value } }))}>
                {[...new Set([priceBasis(ing.unit), ing.unit])].map(unit => <option key={unit}>{unit}</option>)}
              </select></label>
              <strong>Line total {formatCost(costNumber(item.qty) / priceFactor(ing.unit, lineCosts[id]?.unit ?? priceBasis(ing.unit)) * costNumber(lineCosts[id]?.price))}</strong>
            </div>
          </div>;
        })}</div>
        <label className="fieldRow">Add another ingredient
          <select value="" onChange={e => { const id = e.target.value; if (id) setPurchase(current => ({ ...current, [id]: { qty: "1", included: true } })); }}>
            <option value="">Select ingredient</option>
            {ingredients.filter(ing => !purchase[ing.id]).map(ing => <option key={ing.id} value={ing.id}>{ing.name}</option>)}
          </select>
        </label>
        {costControls}
        <button type="button" className="primaryBtn" onClick={() => void savePurchase()}
          disabled={listSaving || !Object.values(purchase).some(p => p.included && Number(p.qty) > 0)}>Save purchase draft</button>
        <button type="button" className="primaryBtn" onClick={() => void savePurchase(true)}
          disabled={listSaving || !Object.values(purchase).some(p => p.included && Number(p.qty) > 0)}>Submit purchase order</button>
        <button type="button" className="secondaryBtn" onClick={() => void savePurchase(true, true)}
          disabled={listSaving || !Object.values(purchase).some(p => p.included && Number(p.qty) > 0)}>Submit & receive stock</button>
        <button type="button" className="secondaryBtn" onClick={downloadPurchase}
          disabled={!Object.values(purchase).some(p => p.included && Number(p.qty) > 0)}>Download purchase CSV</button>
      </section>}

      {/* Sample coffee shop loader when empty */}
      {ingredients.length === 0 && canAdjust && (
        <div className="card" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <div>
            <h2 style={{ marginBottom: 4 }}>Start with sample coffee shop data</h2>
            <p className="subtitle">
              Creates real Supabase rows: Coffee Beans, Milk, Caramel Syrup, Cups, Lids, plus
              Iced Latte (18g beans, 150ml milk, 1 cup), Americano, and Caramel Macchiato.
            </p>
          </div>
          <button
            type="button"
            className="primaryBtn"
            style={{ width: "auto", padding: "0 20px" }}
            disabled={busy}
            onClick={() => void onSeedSampleData()}
          >
            {busy ? "Loading…" : "Load Sample Coffee Shop"}
          </button>
        </div>
      )}

      {/* Stock In Panel */}
      {modal === "stockin" && activeStockInIng && (
        <form className="card invPanelAnim" onSubmit={handleStockInSubmit}>
          <div className="invPanelHeader">
            <h2>Stock In — {branchName}</h2>
            <button type="button" className="linkBtn" onClick={() => setModal("none")}>
              Close
            </button>
          </div>
          <div className="invFormGrid">
            <div className="fieldRow">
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
            <div className="fieldRow">
              <label htmlFor="inQty">Quantity</label>
              <input
                id="inQty"
                required
                type="number"
                min="0.001"
                step="0.001"
                value={inQty}
                onChange={(e) => setInQty(e.target.value)}
              />
            </div>
            <div className="fieldRow">
              <label htmlFor="inUnit">Buy Unit</label>
              <select
                id="inUnit"
                value={inBuyUnit}
                onChange={(e) => setInBuyUnit(e.target.value as "native" | "kg" | "l")}
              >
                <option value="native">{activeStockInIng.unit}</option>
                {activeStockInIng.unit === "g" && <option value="kg">kg (saves as g × 1000)</option>}
                {activeStockInIng.unit === "ml" && <option value="l">L (saves as ml × 1000)</option>}
              </select>
            </div>
            <div className="fieldRow">
              <label htmlFor="inCost">Cost</label>
              <input
                id="inCost"
                type="text"
                placeholder="e.g. $18.00"
                value={inCost}
                onChange={(e) => setInCost(e.target.value)}
              />
            </div>
            <div className="fieldRow">
              <label htmlFor="inExpiry">Expiry Date</label>
              <input
                id="inExpiry"
                type="date"
                value={inExpiry}
                onChange={(e) => setInExpiry(e.target.value)}
              />
            </div>
          </div>
          <p className="subtitle" style={{ marginBottom: 12 }}>
            Will add{" "}
            <strong>
              {convertedStockInQty} {activeStockInIng.unit}
            </strong>{" "}
            to stock.
          </p>
          <button type="submit" className="primaryBtn" disabled={busy} style={{ maxWidth: 220 }}>
            {busy ? "Saving…" : "Save Stock In"}
          </button>
        </form>
      )}

      {/* Count Correction Panel */}
      {modal === "count" && activeCountIng && (
        <form className="card invPanelAnim" onSubmit={handleCountSubmit}>
          <div className="invPanelHeader">
            <h2>Physical Stock Count</h2>
            <button type="button" className="linkBtn" onClick={() => setModal("none")}>
              Close
            </button>
          </div>
          <div className="invFormGrid">
            <div className="fieldRow">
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
            <div className="fieldRow">
              <label htmlFor="countQty">Actual Count ({activeCountIng.unit})</label>
              <input
                id="countQty"
                required
                type="number"
                min="0"
                step="0.001"
                value={countQty}
                onChange={(e) => setCountQty(e.target.value)}
              />
            </div>
            <div className="fieldRow">
              <label htmlFor="countNote">Note (optional)</label>
              <input
                id="countNote"
                placeholder="End-of-day count"
                value={countNote}
                onChange={(e) => setCountNote(e.target.value)}
              />
            </div>
          </div>
          <button type="submit" className="primaryBtn" disabled={busy} style={{ maxWidth: 220 }}>
            {busy ? "Saving…" : "Save Count Correction"}
          </button>
        </form>
      )}

      {/* Waste Panel */}
      {modal === "waste" && activeWasteIng && (
        <form className="card invPanelAnim" onSubmit={handleWasteSubmit}>
          <div className="invPanelHeader">
            <h2>Record Waste — {activeWasteIng.name}</h2>
            <button type="button" className="linkBtn" onClick={() => setModal("none")}>
              Close
            </button>
          </div>
          <div className="invFormGrid">
            <div className="fieldRow">
              <label htmlFor="wasteQty">Wasted Quantity ({activeWasteIng.unit})</label>
              <input
                id="wasteQty"
                required
                type="number"
                min="0.001"
                step="0.001"
                value={wasteQty}
                onChange={(e) => setWasteQty(e.target.value)}
              />
            </div>
            <div className="fieldRow">
              <label htmlFor="wasteReason">Reason</label>
              <select
                id="wasteReason"
                value={wasteReason}
                onChange={(e) => setWasteReason(e.target.value)}
              >
                <option value="Spilled">Spilled</option>
                <option value="Expired">Expired</option>
                <option value="Damaged">Damaged</option>
              </select>
            </div>
          </div>
          <button type="submit" className="primaryBtn" disabled={busy} style={{ maxWidth: 220 }}>
            {busy ? "Saving…" : "Subtract Waste"}
          </button>
        </form>
      )}

      {/* Add Ingredient Panel */}
      {modal === "add" && (
        <form className="card invPanelAnim" onSubmit={handleAddSubmit}>
          <div className="invPanelHeader">
            <h2>Add New Ingredient</h2>
            <button type="button" className="linkBtn" onClick={() => setModal("none")}>
              Close
            </button>
          </div>
          <div className="invFormGrid">
            <div className="fieldRow">
              <label htmlFor="newIngName">Ingredient Name</label>
              <input
                id="newIngName"
                required
                placeholder="Coffee Beans"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </div>
            <div className="fieldRow">
              <label htmlFor="newIngUnit">Unit (saved as)</label>
              <select
                id="newIngUnit"
                value={newUnit}
                onChange={(e) => setNewUnit(e.target.value as IngredientUnit)}
              >
                <option value="g">g</option>
                <option value="ml">ml</option>
                <option value="pcs">pcs</option>
                <option value="shot">shot</option>
              </select>
            </div>
            <div className="fieldRow">
              <label htmlFor="newIngQty">Quantity in Stock</label>
              <input
                id="newIngQty"
                type="number"
                min="0"
                step="0.001"
                value={newQty}
                onChange={(e) => setNewQty(e.target.value)}
              />
            </div>
            <div className="fieldRow">
              <label htmlFor="newIngAlert">Alert Level</label>
              <input
                id="newIngAlert"
                type="number"
                min="0"
                step="0.001"
                value={newAlert}
                onChange={(e) => setNewAlert(e.target.value)}
              />
            </div>
          </div>
          <button type="submit" className="primaryBtn" disabled={busy} style={{ maxWidth: 220 }}>
            {busy ? "Saving…" : "Save Ingredient"}
          </button>
        </form>
      )}

      {view === "stock" && <section className="invStockSection">
        <div className="invStockHeading"><h2>Ingredients</h2>
          {statusFilter !== "all" && <button type="button" className="miniBtn" onClick={() => setStatusFilter("all")}>Show all</button>}
        </div>
        {!rows.length && <p className="subtitle">No matching ingredients.</p>}
        <div className="invStockCards">{rows.map(({ ing, qty, alertLevel, status }) =>
          <article className="invStockCard" key={ing.id}>
            <div className="invStockCardTop"><strong>{ing.name}</strong><span className={`statusPill ${status}`}>{statusLabel(status)}</span></div>
            <div className="invStockQuantity">{qty.toLocaleString()} <small>{ing.unit}</small></div>
            <small className="invStockAlert">Alert at {alertLevel} {ing.unit}</small>
            {canAdjust && <div className="invStockActions">
              <button type="button" onClick={() => openStockIn(ing.id)}>+ Stock in</button>
              <button type="button" onClick={() => openCount(ing.id)}>Count</button>
              <button type="button" onClick={() => openWaste(ing.id)}>Waste</button>
            </div>}
          </article>)}</div>
      </section>}

      {/* History Table */}
      {view === "history" && (
        <div className="card">
          <h2>Stock Change History ({movements.length})</h2>
          <div className="tableWrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Ingredient</th>
                  <th>Amount</th>
                  <th>Reason</th>
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                {movements.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ color: "var(--muted)" }}>
                      No stock movements yet.
                    </td>
                  </tr>
                ) : (
                  movements.map((m) => {
                    const ing = ingredientById.get(m.ingredient_id);
                    const delta = Number(m.quantity_delta);
                    return (
                      <tr key={m.id}>
                        <td>{new Date(m.created_at).toLocaleString()}</td>
                        <td>
                          <strong>{ing?.name ?? "Ingredient"}</strong>
                        </td>
                        <td style={{ color: delta >= 0 ? "var(--emerald)" : "var(--coral)", fontWeight: 700 }}>
                          {delta > 0 ? "+" : ""}
                          {delta} {ing?.unit ?? ""}
                        </td>
                        <td>
                          <span className="badge">{reasonLabel(m.movement_type)}</span>
                        </td>
                        <td style={{ color: "var(--muted)" }}>{m.note ?? "—"}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Quick summary of product recipes count */}
      {recipes.length > 0 && view === "stock" && (
        <p className="subtitle">
          {recipes.length} recipe line(s) connected across {products.length} product(s). Selling any
          product deducts its ingredients automatically.
        </p>
      )}
    </div>
  );
}
