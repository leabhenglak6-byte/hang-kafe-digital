"use client";
import { useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "../lib/supabase";
import type { DashIngredient, DashStock } from "./inventory-dashboard";
import { WorkspaceIcon } from "./workspace-icon";
import { PosSelect } from "./pos-controls";
import { PurchasePaymentDialog } from "./purchase-payment-dialog";
import type { Locale } from "@pos/shared";
import "./purchase-orders.css";

type Product = { id: string; name: string };
type Line = { ingredient_id?: string; product_id?: string; name: string; unit: string; quantity: number; unit_price: number; price_unit: string };
type Order = { id: string; supplier: string; status: string; created_at: string; lines: Line[];
  cost_currency?: "KHR" | "USD"; total_cost?: number | null; discount_amount?: number; shipping_amount?: number;
  other_amount?: number; tax_amount?: number; invoice_ref?: string; due_date?: string;
  payment_status?: string; payment_method?: string; payment_amount?: number; payment_currency?: "KHR" | "USD" };
type Row = { key: number; item: string; qty: string; price: string; basis: string; amount: string };
export function PurchaseOrdersPage({ businessId, branchId, products, ingredients, stockMap, onChanged, revision, locale, exchangeRate }: {
  businessId: string; branchId: string; products: Product[]; ingredients: DashIngredient[];
  stockMap: Map<string, DashStock>; onChanged: () => Promise<void>; revision: number; locale: Locale; exchangeRate: number;
}) {
  const t = (en: string, km: string) => locale === "km" ? km : en;
  const [orders, setOrders] = useState<Order[]>([]);
  const [editing, setEditing] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [nextKey, setNextKey] = useState(1);
  const [editingRowKey, setEditingRowKey] = useState<number | null>(0);
  const [supplier, setSupplier] = useState("");
  const [currency, setCurrency] = useState<"KHR" | "USD">("KHR");
  const [extras, setExtras] = useState({ discount: "", shipping: "", other: "", tax: "" });
  const [invoice, setInvoice] = useState("");
  const [due, setDue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [paymentOrder, setPaymentOrder] = useState<Order | null>(null);
  const [pickerKey, setPickerKey] = useState<number | null>(null);
  const [pickerSearch, setPickerSearch] = useState("");
  const [pickerKind, setPickerKind] = useState<"ingredients" | "products">("ingredients");
  const [filter, setFilter] = useState<"all" | "unpaid" | "draft" | "ordered" | "received" | "cancelled">("all");
  const filteredOrders = orders.filter((o) => {
    if (filter === "all") return true;
    if (filter === "unpaid") return o.status !== "cancelled" && (o.payment_status ?? "unpaid") !== "paid";
    return o.status === filter;
  });
  const awaitingCount = orders.filter((o) => o.status === "ordered").length;
  const unpaidCount = orders.filter((o) => o.status !== "cancelled" && (o.payment_status ?? "unpaid") !== "paid").length;
  const load = async () => {
    const client = getSupabaseBrowserClient();
    if (!client) return;
    const { data, error } = await client.from("purchase_orders").select("*").eq("business_id", businessId)
      .eq("branch_id", branchId).order("created_at", { ascending: false });
    if (error) setError(error.message); else setOrders((data ?? []) as Order[]);
  };
  useEffect(() => { void load(); }, [businessId, branchId, revision]);
  const itemInfo = (item: string) => {
    const [kind, id] = item.split(":");
    if (kind === "i") {
      const ing = ingredients.find(i => i.id === id);
      return ing ? { id, kind, name: ing.name, unit: ing.unit } : null;
    }
    const product = products.find(p => p.id === id);
    return product ? { id, kind, name: product.name, unit: "pcs" } : null;
  };
  const basisFor = (unit: string) => unit;
  const factor = (unit: string, basis: string) => (unit === "g" && basis === "kg") || (unit === "ml" && basis === "l") ? 1000 : 1;
  const number = (s: string) => Math.max(0, Number(s) || 0);
  const lineTotal = (r: Row) => number(r.qty) / factor(itemInfo(r.item)?.unit ?? "", r.basis) * number(r.price);
  const updateQuantity = (key: number, qty: string) => setRows(current => current.map(r => {
    if (r.key !== key) return r;
    const convertedQty = number(qty) / factor(itemInfo(r.item)?.unit ?? "", r.basis);
    return { ...r, qty, price: convertedQty > 0 && r.amount ? String(number(r.amount) / convertedQty) : r.price };
  }));
  const updateAmount = (key: number, amount: string) => setRows(current => current.map(r => {
    if (r.key !== key) return r;
    const convertedQty = number(r.qty) / factor(itemInfo(r.item)?.unit ?? "", r.basis);
    return { ...r, amount, price: convertedQty > 0 && amount ? String(number(amount) / convertedQty) : "" };
  }));
  const subtotal = rows.reduce((sum, r) => sum + lineTotal(r), 0);
  const total = Math.max(0, subtotal - number(extras.discount) + number(extras.shipping) + number(extras.other) + number(extras.tax));
  const money = (n: number, unit: "KHR" | "USD" = currency) => unit === "KHR" ? `${Math.round(n).toLocaleString()} KHR` : `$${n.toFixed(2)} USD`;
  const dualMoney = (n: number, unit: "KHR" | "USD" = currency) => unit === "KHR"
    ? { khr: n, usd: n / exchangeRate } : { khr: n * exchangeRate, usd: n };
  const dualLabel = (n: number, unit: "KHR" | "USD" = currency) => {
    const converted = dualMoney(n, unit);
    return `${money(converted.khr, "KHR")} · ${money(converted.usd, "USD")}`;
  };
  const start = () => {
    setEditId(null); setRows([{ key: 0, item: "", qty: "1", price: "", basis: "", amount: "" }]); setNextKey(1); setEditingRowKey(0);
    setSupplier(""); setCurrency("KHR"); setExtras({ discount: "", shipping: "", other: "", tax: "" });
    setInvoice(""); setDue(""); setError(""); setEditing(true);
  };
  const updateRow = (key: number, patch: Partial<Row>) => setRows(current => current.map(r => r.key === key ? { ...r, ...patch } : r));
  const openPicker = (key: number) => {
    const row = rows.find(r => r.key === key);
    setPickerKind(row?.item.startsWith("p:") ? "products" : "ingredients");
    setPickerSearch(""); setPickerKey(key);
  };
  const chooseItem = (item: string) => {
    if (pickerKey === null) return;
    updateRow(pickerKey, { item, basis: basisFor(itemInfo(item)?.unit ?? ""), price: "", amount: "" }); setPickerKey(null);
  };
  const edit = (o: Order) => {
    setEditId(o.id); setSupplier(o.supplier); setCurrency(o.cost_currency ?? "KHR");
    const draftRows = o.lines.map((l, key) => {
      const oldBasis = l.price_unit ?? basisFor(l.unit);
      const amount = Number(l.quantity) / factor(l.unit, oldBasis) * Number(l.unit_price ?? 0);
      return { key, item: l.product_id ? `p:${l.product_id}` : `i:${l.ingredient_id}`,
        qty: String(l.quantity), price: String(amount / Math.max(Number(l.quantity), .000001)),
        basis: basisFor(l.unit), amount: String(amount) };
    });
    setRows(draftRows.length ? draftRows : [{ key: 0, item: "", qty: "1", price: "", basis: "", amount: "" }]);
    setNextKey(Math.max(1, draftRows.length)); setEditingRowKey(draftRows[0]?.key ?? null); setExtras({ discount: String(o.discount_amount || ""), shipping: String(o.shipping_amount || ""),
      other: String(o.other_amount || ""), tax: String(o.tax_amount || "") });
    setInvoice(o.invoice_ref ?? ""); setDue(o.due_date ?? "");
    setError(""); setEditing(true);
  };
  const save = async (submit: boolean, openPayments = false) => {
    const client = getSupabaseBrowserClient();
    if (!client || busy || !branchId) return;
    const usedRows = submit ? rows : rows.filter(r => r.item);
    if ((submit && !usedRows.length) || usedRows.some(r => !itemInfo(r.item) || !Number.isFinite(Number(r.qty)) || Number(r.qty) <= 0 ||
      (submit && r.amount.trim() === "") || Number(r.amount) < 0 || !Number.isFinite(Number(r.amount)))) {
      setError(t("Choose an item, quantity and price for each row.", "សូមជ្រើសរើសទំនិញ បរិមាណ និងតម្លៃសម្រាប់រាល់ជួរ។")); return;
    }
    if (usedRows.some(r => itemInfo(r.item)?.kind === "p" && !Number.isInteger(Number(r.qty)))) {
      setError(t("Product quantities must be whole pieces.", "បរិមាណផលិតផលត្រូវជាចំនួនគត់។")); return;
    }
    if (Object.values(extras).some(v => v && (!Number.isFinite(Number(v)) || Number(v) < 0)) ||
      number(extras.discount) > subtotal) {
      setError(t("Check the additional costs and discount.", "សូមពិនិត្យចំណាយបន្ថែម និងការបញ្ចុះតម្លៃ។")); return;
    }
    const lines = usedRows.map(r => {
      const item = itemInfo(r.item)!;
      return { ...(item.kind === "p" ? { product_id: item.id } : { ingredient_id: item.id }),
        name: item.name, unit: item.unit, quantity: Number(r.qty),
        unit_price: number(r.price), price_unit: item.unit };
    });
    const values = { supplier: supplier.trim(), lines, cost_currency: currency, discount_amount: number(extras.discount),
      shipping_amount: number(extras.shipping), other_amount: number(extras.other), tax_amount: number(extras.tax),
      total_cost: Number(total.toFixed(currency === "KHR" ? 0 : 2)), invoice_ref: invoice.trim() || null, due_date: due || null,
      payment_currency: currency,
      status: submit ? "ordered" : "draft" };
    setBusy(true); setError("");
    try {
      const result = editId ? await client.from("purchase_orders").update(values).eq("id", editId)
        .eq("branch_id", branchId).eq("status", "draft").select("*").single()
        : await client.from("purchase_orders").insert({ ...values, business_id: businessId, branch_id: branchId }).select("*").single();
      if (result.error) throw result.error;
      setEditing(false); await load();
      if (openPayments) setPaymentOrder(result.data as Order);
    } catch (e) { setError(e && typeof e === "object" && "message" in e ? String(e.message) : t("Could not save purchase order.", "មិនអាចរក្សាទុកការបញ្ជាទិញបានទេ។")); }
    finally { setBusy(false); }
  };
  const action = async (o: Order, receive: boolean) => {
    if (busy) return;
    if (!window.confirm(receive ? t("Receive these goods and add them to stock?", "ទទួលទំនិញទាំងនេះ ហើយបន្ថែមទៅស្តុកឬ?") : t("Cancel this purchase order?", "បោះបង់ការបញ្ជាទិញនេះឬ?"))) return;
    const client = getSupabaseBrowserClient();
    if (!client) return;
    setBusy(true); setError("");
    try {
      const result = receive ? await client.rpc("receive_purchase_order", { p_id: o.id })
        : await client.from("purchase_orders").update({ status: "cancelled" }).eq("id", o.id).eq("branch_id", branchId).eq("status", o.status).select("id").single();
      if (result.error) setError(result.error.message);
      else { await load(); if (receive) await onChanged(); }
    } catch { setError(t("Could not update purchase order. Refresh to check its status.", "មិនអាចកែប្រែការបញ្ជាទិញបានទេ។ សូមផ្ទុកឡើងវិញដើម្បីពិនិត្យស្ថានភាព។")); }
    finally { setBusy(false); }
  };
  return <section className="poPage">
    {!editing && <div className="orderViewToolbar"><h2>{t("Purchase orders", "ការបញ្ជាទិញ")}</h2>
      <button type="button" className="primaryBtn" onClick={start}>{t("+ New purchase order", "+ បញ្ជាទិញថ្មី")}</button></div>}
    {error && !editing && <p role="alert" className="alert warn">{error}</p>}
    {editing ? <div className="poEditor">
      <div className="poEditorHeading"><div><span className="poEyebrow">{t("PURCHASING", "ការទិញ")}</span><h2>{editId ? t("Edit purchase order", "កែការបញ្ជាទិញ") : t("New purchase order", "ការបញ្ជាទិញថ្មី")}</h2></div>
        <button type="button" className="poEditorClose" aria-label={t("Close purchase order", "បិទការបញ្ជាទិញ")} onClick={() => setEditing(false)}>
          <span aria-hidden="true">×</span><span>{t("Close", "បិទ")}</span></button></div>
      <section className="poSection">
      <h3><span className="poStep">1</span> {t("Order details", "ព័ត៌មានការបញ្ជាទិញ")}</h3>
      <div className="poDetails">
        <label className="fieldRow">{t("Supplier", "អ្នកផ្គត់ផ្គង់")}<input placeholder={t("Supplier name", "ឈ្មោះអ្នកផ្គត់ផ្គង់")} value={supplier} onChange={e => setSupplier(e.target.value)}/></label>
        <div className="fieldRow">{t("Currency", "រូបិយប័ណ្ណ")}<PosSelect label={t("Currency", "រូបិយប័ណ្ណ")} placeholder={t("Currency", "រូបិយប័ណ្ណ")} value={currency}
          options={["KHR", "USD"].map(v => ({ value: v, label: v }))} onChange={v => setCurrency(v as "KHR" | "USD")}/></div>
        <label className="fieldRow">{t("Invoice reference", "លេខយោងវិក្កយបត្រ")}<input placeholder={t("Optional", "មិនចាំបាច់")} value={invoice} onChange={e => setInvoice(e.target.value)}/></label>
        <label className="fieldRow">{t("Due date", "ថ្ងៃកំណត់បង់")}<input type="date" value={due} onChange={e => setDue(e.target.value)}/></label>
      </div>
      </section>
      <section className="poSection">
      <h3><span className="poStep">2</span> {t("Items", "ទំនិញ")} <small>{rows.length} {t("rows", "ជួរ")}</small></h3>
      {rows.map(r => {
        const info = itemInfo(r.item);
        const isEditing = editingRowKey === r.key || !info;
        if (!isEditing && info) return <article className="poLineSummary" key={r.key}>
          <div className="poLineSummaryHead"><div><strong>{info.name}</strong><small>{r.qty} {info.unit} · {t("Unit price", "តម្លៃឯកតា")} {money(number(r.price))} / {info.unit}</small></div>
            <strong className="poLineSummaryTotal">{money(lineTotal(r))}</strong></div>
          <small className="poLineSummaryDual">{dualLabel(lineTotal(r))}</small>
          <div className="poLineSummaryActions">
            <button type="button" className="miniBtn" onClick={() => setEditingRowKey(r.key)}>{t("Edit", "កែប្រែ")}</button>
            <button type="button" className="miniBtn danger" onClick={() => {
              setRows(current => current.filter(x => x.key !== r.key));
              if (editingRowKey === r.key) setEditingRowKey(null);
            }}>{t("Remove", "លុប")}</button>
          </div>
        </article>;
        return <div className="poItemRow" key={r.key}>
          <div className="poItemChoice"><span className="poRowNumber">{rows.indexOf(r) + 1}</span>
            <button type="button" className="poChoose" onClick={() => openPicker(r.key)}>
              <strong>{info?.name ?? t("Choose product or ingredient", "ជ្រើសរើសផលិតផល ឬគ្រឿងផ្សំ")}</strong><small>{info ? (info.kind === "p" ? t("Product", "ផលិតផល") : t("Ingredient", "គ្រឿងផ្សំ")) : t("Tap to search", "ចុចដើម្បីស្វែងរក")}</small>
            </button><button type="button" className="poRemove" aria-label="Remove row" onClick={() => setRows(current => current.filter(x => x.key !== r.key))}>×</button></div>
          {info && <>
          <label className="fieldRow"><span className="poFieldLabel"><span>{t("Quantity", "បរិមាណ")}</span><small>{info?.unit}</small></span>
            <input type="number" aria-label={`${t("Quantity", "បរិមាណ")} in ${info?.unit}`}
              min=".001" step={info?.kind === "p" ? "1" : ".001"}
              value={r.qty} onChange={e => updateQuantity(r.key, e.target.value)}/></label>
          <label className="fieldRow">{t("Item total", "តម្លៃសរុបទំនិញ")} ({currency})<input type="number" min="0" step={currency === "KHR" ? "1" : ".01"}
            value={r.amount} onChange={e => updateAmount(r.key, e.target.value)}/></label>
          <div className="poAutoUnitPrice"><small>{t("Unit price (automatic)", "តម្លៃឯកតា (គណនាស្វ័យប្រវត្តិ)")}</small>
            <strong>{money(number(r.price))} / {info?.unit}</strong></div>
          <div className="poItemRowActions">
            <button type="button" className="miniBtn" disabled={!r.amount || number(r.qty) <= 0} onClick={() => setEditingRowKey(null)}>{t("Done", "រួចរាល់")}</button>
          </div></>}
        </div>;
      })}
      <button type="button" className="poAdd" onClick={() => {
        setRows(current => [...current, { key: nextKey, item: "", qty: "1", price: "", basis: "", amount: "" }]);
        setEditingRowKey(nextKey); setNextKey(nextKey + 1);
      }}>{t("+ Add row", "+ បន្ថែមជួរ")}</button>
      <p className="poHint">{t("Choose ingredients for recipe-based drinks. Product rows add direct product stock.", "ជ្រើសរើសគ្រឿងផ្សំសម្រាប់ភេសជ្ជៈតាមរូបមន្ត។ ជួរផលិតផលបន្ថែមស្តុកផលិតផលផ្ទាល់។")}</p>
      </section>
      <section className="poSection">
      <h3><span className="poStep">3</span> {t("Costs", "ចំណាយ")}</h3>
      <details className="poDetailsFold"><summary>{t("Additional costs", "ចំណាយបន្ថែម")}</summary>
      <div className="poDetails">{(["discount", "shipping", "other", "tax"] as const).map(k =>
        <label className="fieldRow" key={k}>{t(({discount:"Discount",shipping:"Shipping",other:"Other fees",tax:"Tax"})[k], ({discount:"បញ្ចុះតម្លៃ",shipping:"ដឹកជញ្ជូន",other:"ថ្លៃផ្សេងៗ",tax:"ពន្ធ"})[k])}<input type="number" min="0" step=".01" value={extras[k]}
          onChange={e => setExtras(current => ({ ...current, [k]: e.target.value }))}/></label>)}</div></details>
      <p className="poHint">{t("Save a draft to finish later, or submit and open the payment popup.", "រក្សាទុកព្រាងដើម្បីបន្តពេលក្រោយ ឬដាក់បញ្ជូនហើយបើកការទូទាត់។")}</p>
      </section>
      <div className="poCheckout"><div className="poSummary"><span>{t("Subtotal", "សរុបរង")} <b>{dualLabel(subtotal)}</b></span>
        <strong>{t("Total", "សរុប")} <b>{dualLabel(total)}</b></strong></div>
        {error && <p role="alert" className="alert warn">{error}</p>}
        <div className="poActions"><button type="button" className="poDraftBtn" disabled={busy} onClick={() => void save(false)}>{t("Save draft", "រក្សាទុកព្រាង")}</button>
        <button type="button" className="poPayBtn" disabled={busy} onClick={() => void save(true, true)}>{t("Submit & pay", "បញ្ជូន & បង់")}</button>
        <button type="button" className="primaryBtn" disabled={busy} onClick={() => void save(true)}>{t("Submit order", "បញ្ជូនការបញ្ជាទិញ")}</button></div></div>
    </div> : <section className="poOrderList">
      {orders.length > 0 && (
        <>
          <div className="poSummaryStrip">
            <div className="poSummaryTile">
              <span>{t("Total orders", "បញ្ជាទិញសរុប")}</span>
              <strong>{orders.length}</strong>
            </div>
            <div className="poSummaryTile info">
              <span>{t("Awaiting delivery", "កំពុងរង់ចាំ")}</span>
              <strong>{awaitingCount}</strong>
            </div>
            <div className="poSummaryTile warn">
              <span>{t("Unpaid / Partial", "មិនទាន់បង់គ្រប់")}</span>
              <strong>{unpaidCount}</strong>
            </div>
          </div>

          <div className="poFilterChips" role="group" aria-label={t("Filter purchase orders", "ច្រោះការបញ្ជាទិញ")}>
            {(
              [
                ["all", t("All", "ទាំងអស់"), orders.length],
                ["unpaid", t("Unpaid", "មិនទាន់បង់"), unpaidCount],
                ["draft", t("Draft", "ព្រាង"), orders.filter((o) => o.status === "draft").length],
                ["ordered", t("Ordered", "បានបញ្ជាទិញ"), awaitingCount],
                ["received", t("Received", "បានទទួល"), orders.filter((o) => o.status === "received").length],
                ["cancelled", t("Cancelled", "បានបោះបង់"), orders.filter((o) => o.status === "cancelled").length],
              ] as const
            ).map(([key, label, count]) => (
              <button key={key} type="button" className="poFilterChip" aria-pressed={filter === key} onClick={() => setFilter(key)}>
                {label} <small>{count}</small>
              </button>
            ))}
          </div>
        </>
      )}
      {!filteredOrders.length && <p>{orders.length ? t("No orders match this filter.", "មិនមានការបញ្ជាទិញត្រូវនឹងតម្រងនេះទេ។") : t("No purchase orders yet.", "មិនទាន់មានការបញ្ជាទិញទេ។")}</p>}
      <div className="poOrderCards">{filteredOrders.map(o => {
        const statusEn = ({ draft: "Draft", ordered: "Ordered", received: "Received", cancelled: "Cancelled" } as Record<string, string>)[o.status] ?? o.status;
        const statusKm = ({ draft: "ព្រាង", ordered: "បានបញ្ជាទិញ", received: "បានទទួល", cancelled: "បានបោះបង់" } as Record<string, string>)[o.status] ?? o.status;
        const paymentEn = ({ unpaid: "Unpaid", partial: "Partially paid", paid: "Paid" } as Record<string, string>)[o.payment_status ?? "unpaid"] ?? o.payment_status ?? "Unpaid";
        const paymentKm = ({ unpaid: "មិនទាន់បង់", partial: "បង់មួយផ្នែក", paid: "បានបង់" } as Record<string, string>)[o.payment_status ?? "unpaid"] ?? o.payment_status ?? "មិនទាន់បង់";
        return <article className={`poOrderCard ${o.status}`} key={o.id}>
          <div className="poOrderBanner">
            <div><small>{t("Purchase order", "ការបញ្ជាទិញ")}</small><strong>PO {o.id.slice(0, 8)}</strong></div>
            <span className="poStatus">{t(statusEn, statusKm)}</span>
          </div>
          <div className="poOrderBody">
            <div className="poOrderSupplier"><small>{t("Supplier", "អ្នកផ្គត់ផ្គង់")}</small><strong>{o.supplier || "—"}</strong></div>
            <div className="poOrderTotal"><small>{t("Total", "សរុប")}</small><strong>{o.total_cost == null ? "—" : dualLabel(Number(o.total_cost), o.cost_currency ?? "KHR")}</strong></div>
            <div className="poOrderMeta">
              <span>{t("Payment", "ការទូទាត់")} <em className={`poStatus ${o.payment_status ?? "unpaid"}`}>{t(paymentEn, paymentKm)}</em></span>
              <small>{new Date(o.created_at).toLocaleDateString(locale === "km" ? "km-KH" : "en-GB")}</small>
            </div>
            <button type="button" className="poItemsToggle" aria-expanded={expanded === o.id}
              onClick={() => setExpanded(expanded === o.id ? null : o.id)}>
              <span>{t("Items", "ទំនិញ")} ({o.lines.length})</span><WorkspaceIcon name={expanded === o.id ? "down" : "chevron"} size={16}/>
            </button>
            {expanded === o.id && <ul className="poOrderLines">{o.lines.map((line, i) =>
              <li key={i}><span>{line.name}<small>{line.quantity} {line.unit} · {money(Number(line.unit_price ?? 0), o.cost_currency ?? "KHR")} / {line.price_unit ?? line.unit}</small></span>
                <strong>{dualLabel(Number(line.quantity) / factor(line.unit, line.price_unit ?? line.unit) * Number(line.unit_price ?? 0), o.cost_currency ?? "KHR")}</strong></li>)}</ul>}
            <div className="poOrderActions">
              {(o.status === "ordered" || o.status === "received") && (
                <button
                  type="button"
                  className={(o.payment_status ?? "unpaid") !== "paid" ? "poPayAction" : undefined}
                  onClick={() => { setPaymentOrder(o); setError(""); }}
                >
                  {(o.payment_status ?? "unpaid") !== "paid" ? t("Pay", "បង់ប្រាក់") : t("Payments", "ការទូទាត់")}
                </button>
              )}
              {o.status === "draft" && !Number(o.payment_amount ?? 0) && <button type="button" onClick={() => edit(o)}>{t("Edit", "កែប្រែ")}</button>}
              {o.status === "ordered" && <button type="button" disabled={busy} onClick={() => void action(o, true)}>{t("Receive", "ទទួលទំនិញ")}</button>}
              {(o.status === "draft" || o.status === "ordered") && !Number(o.payment_amount ?? 0) && <button type="button" disabled={busy} onClick={() => void action(o, false)}>{t("Cancel", "បោះបង់")}</button>}
            </div>
          </div>
        </article>;
      })}</div>
    </section>}
    {pickerKey !== null && <div className="poBackdrop" onClick={() => setPickerKey(null)}>
      <div className="poPicker" role="dialog" aria-modal="true" aria-label={t("Choose item", "ជ្រើសរើសទំនិញ")} onClick={e => e.stopPropagation()}
        onKeyDown={e => { if (e.key === "Escape") setPickerKey(null); }}>
        <div className="poEditorHeading"><h2>{t("Choose item", "ជ្រើសរើសទំនិញ")}</h2><button type="button" className="poClose" aria-label={t("Close picker", "បិទ")} onClick={() => setPickerKey(null)}>×</button></div>
        <input autoFocus className="poSearch" placeholder={t("Search items…", "ស្វែងរកទំនិញ…")} value={pickerSearch} onChange={e => setPickerSearch(e.target.value)}/>
        <div className="poPickerTabs">{(["ingredients", "products"] as const).map(kind =>
          <button type="button" key={kind} aria-pressed={pickerKind === kind} onClick={() => setPickerKind(kind)}>{kind === "ingredients" ? t("Ingredients", "គ្រឿងផ្សំ") : t("Products", "ផលិតផល")}</button>)}</div>
        <div className="poPickerList">{(pickerKind === "ingredients" ? ingredients : products)
          .filter(item => item.name.toLowerCase().includes(pickerSearch.trim().toLowerCase())).map(item =>
            <button type="button" key={item.id} onClick={() => chooseItem(`${pickerKind === "ingredients" ? "i" : "p"}:${item.id}`)}>
              <span className="poPickerIcon"><WorkspaceIcon name={pickerKind === "ingredients" ? "stock" : "coffee"} size={20}/></span>
              <span><strong>{item.name}</strong>{pickerKind === "ingredients" && stockMap.has(item.id) &&
                <small>{t("On hand", "ស្តុកបច្ចុប្បន្ន")}: {stockMap.get(item.id)!.quantity_on_hand} {(item as DashIngredient).unit}</small>}</span>
              <span className="poPickArrow">›</span>
            </button>)}
          {!(pickerKind === "ingredients" ? ingredients : products).some(item => item.name.toLowerCase().includes(pickerSearch.trim().toLowerCase())) && <p>{t("No matching items.", "មិនមានទំនិញដែលត្រូវគ្នាទេ។")}</p>}
        </div>
      </div>
    </div>}
    {paymentOrder && <PurchasePaymentDialog key={paymentOrder.id} order={paymentOrder}
      onClose={() => setPaymentOrder(null)} onSaved={load} locale={locale} exchangeRate={exchangeRate} />}
  </section>;
}
