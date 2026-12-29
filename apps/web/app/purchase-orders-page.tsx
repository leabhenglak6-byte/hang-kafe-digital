"use client";
import { useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "../lib/supabase";
import type { DashIngredient, DashStock } from "./inventory-dashboard";
import { WorkspaceIcon } from "./workspace-icon";

type Product = { id: string; name: string };
type Line = { ingredient_id?: string; product_id?: string; name: string; unit: string; quantity: number; unit_price: number; price_unit: string };
type Order = { id: string; supplier: string; status: string; created_at: string; lines: Line[];
  cost_currency?: "KHR" | "USD"; total_cost?: number | null; discount_amount?: number; shipping_amount?: number;
  other_amount?: number; tax_amount?: number; invoice_ref?: string; due_date?: string;
  payment_status?: string; payment_method?: string; payment_amount?: number; payment_currency?: "KHR" | "USD" };
type Row = { key: number; item: string; qty: string; price: string; basis: string };
export function PurchaseOrdersPage({ businessId, branchId, products, ingredients, stockMap, onChanged }: {
  businessId: string; branchId: string; products: Product[]; ingredients: DashIngredient[];
  stockMap: Map<string, DashStock>; onChanged: () => Promise<void>;
}) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [editing, setEditing] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [nextKey, setNextKey] = useState(1);
  const [supplier, setSupplier] = useState("");
  const [currency, setCurrency] = useState<"KHR" | "USD">("KHR");
  const [extras, setExtras] = useState({ discount: "", shipping: "", other: "", tax: "" });
  const [invoice, setInvoice] = useState("");
  const [due, setDue] = useState("");
  const [paid, setPaid] = useState("unpaid");
  const [method, setMethod] = useState("cash");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [paymentOrder, setPaymentOrder] = useState<Order | null>(null);
  const [pickerKey, setPickerKey] = useState<number | null>(null);
  const [pickerSearch, setPickerSearch] = useState("");
  const [pickerKind, setPickerKind] = useState<"ingredients" | "products">("ingredients");
  const load = async () => {
    const client = getSupabaseBrowserClient();
    if (!client) return;
    const { data, error } = await client.from("purchase_orders").select("*").eq("business_id", businessId)
      .eq("branch_id", branchId).order("created_at", { ascending: false });
    if (error) setError(error.message); else setOrders((data ?? []) as Order[]);
  };
  useEffect(() => { setError(""); void load(); }, [businessId, branchId]);
  const itemInfo = (item: string) => {
    const [kind, id] = item.split(":");
    if (kind === "i") {
      const ing = ingredients.find(i => i.id === id);
      return ing ? { id, kind, name: ing.name, unit: ing.unit } : null;
    }
    const product = products.find(p => p.id === id);
    return product ? { id, kind, name: product.name, unit: "pcs" } : null;
  };
  const basisFor = (unit: string) => unit === "g" ? "kg" : unit === "ml" ? "l" : unit;
  const factor = (unit: string, basis: string) => (unit === "g" && basis === "kg") || (unit === "ml" && basis === "l") ? 1000 : 1;
  const number = (s: string) => Math.max(0, Number(s) || 0);
  const lineTotal = (r: Row) => number(r.qty) / factor(itemInfo(r.item)?.unit ?? "", r.basis) * number(r.price);
  const subtotal = rows.reduce((sum, r) => sum + lineTotal(r), 0);
  const total = Math.max(0, subtotal - number(extras.discount) + number(extras.shipping) + number(extras.other) + number(extras.tax));
  const money = (n: number) => currency === "KHR" ? `${Math.round(n).toLocaleString()} KHR` : `$${n.toFixed(2)}`;
  const start = () => {
    setEditId(null); setRows([{ key: 0, item: "", qty: "1", price: "", basis: "" }]); setNextKey(1);
    setSupplier(""); setCurrency("KHR"); setExtras({ discount: "", shipping: "", other: "", tax: "" });
    setInvoice(""); setDue(""); setPaid("unpaid"); setMethod("cash"); setAmount(""); setError(""); setEditing(true);
  };
  const updateRow = (key: number, patch: Partial<Row>) => setRows(current => current.map(r => r.key === key ? { ...r, ...patch } : r));
  const openPicker = (key: number) => {
    const row = rows.find(r => r.key === key);
    setPickerKind(row?.item.startsWith("p:") ? "products" : "ingredients");
    setPickerSearch(""); setPickerKey(key);
  };
  const chooseItem = (item: string) => {
    if (pickerKey === null) return;
    updateRow(pickerKey, { item, basis: basisFor(itemInfo(item)?.unit ?? "") }); setPickerKey(null);
  };
  const edit = (o: Order) => {
    setEditId(o.id); setSupplier(o.supplier); setCurrency(o.cost_currency ?? "KHR");
    setRows(o.lines.map((l, key) => ({ key, item: l.product_id ? `p:${l.product_id}` : `i:${l.ingredient_id}`,
      qty: String(l.quantity), price: String(l.unit_price ?? ""), basis: l.price_unit ?? basisFor(l.unit) })));
    setNextKey(o.lines.length); setExtras({ discount: String(o.discount_amount || ""), shipping: String(o.shipping_amount || ""),
      other: String(o.other_amount || ""), tax: String(o.tax_amount || "") });
    setInvoice(o.invoice_ref ?? ""); setDue(o.due_date ?? ""); setPaid(o.payment_status ?? "unpaid");
    setMethod(o.payment_method ?? "cash"); setAmount(o.payment_amount == null ? "" : String(o.payment_amount));
    setError(""); setEditing(true);
  };
  const save = async (submit: boolean) => {
    const client = getSupabaseBrowserClient();
    if (!client || busy || !branchId) return;
    if (!rows.length || rows.some(r => !itemInfo(r.item) || !Number.isFinite(Number(r.qty)) || Number(r.qty) <= 0 ||
      (submit && r.price.trim() === "") || Number(r.price) < 0 || !Number.isFinite(Number(r.price)))) {
      setError("Choose an item, quantity and price for each row."); return;
    }
    if (rows.some(r => itemInfo(r.item)?.kind === "p" && !Number.isInteger(Number(r.qty)))) {
      setError("Product quantities must be whole pieces."); return;
    }
    if (Object.values(extras).some(v => v && (!Number.isFinite(Number(v)) || Number(v) < 0)) ||
      number(extras.discount) > subtotal || (paid !== "unpaid" && (!Number.isFinite(Number(amount)) || number(amount) <= 0 ||
        number(amount) > total || (paid === "paid" && number(amount) < total) || (paid === "partial" && number(amount) >= total)))) {
      setError("Check the discount and payment amount."); return;
    }
    const lines = rows.map(r => {
      const item = itemInfo(r.item)!;
      return { ...(item.kind === "p" ? { product_id: item.id } : { ingredient_id: item.id }),
        name: item.name, unit: item.unit, quantity: Number(r.qty), unit_price: number(r.price), price_unit: r.basis };
    });
    const values = { supplier: supplier.trim(), lines, cost_currency: currency, discount_amount: number(extras.discount),
      shipping_amount: number(extras.shipping), other_amount: number(extras.other), tax_amount: number(extras.tax),
      total_cost: Number(total.toFixed(currency === "KHR" ? 0 : 2)), invoice_ref: invoice.trim() || null, due_date: due || null,
      payment_status: paid, payment_method: paid === "unpaid" ? null : method,
      payment_amount: paid === "unpaid" ? null : number(amount), payment_currency: currency,
      status: submit ? "ordered" : "draft" };
    setBusy(true); setError("");
    try {
      const result = editId ? await client.from("purchase_orders").update(values).eq("id", editId)
        .eq("branch_id", branchId).eq("status", "draft").select("id").single()
        : await client.from("purchase_orders").insert({ ...values, business_id: businessId, branch_id: branchId }).select("id").single();
      if (result.error) throw result.error;
      setEditing(false); await load();
    } catch (e) { setError(e && typeof e === "object" && "message" in e ? String(e.message) : "Could not save purchase order."); }
    finally { setBusy(false); }
  };
  const action = async (o: Order, receive: boolean) => {
    if (busy) return;
    if (!window.confirm(receive ? "Receive these goods and add them to stock?" : "Cancel this purchase order?")) return;
    const client = getSupabaseBrowserClient();
    if (!client) return;
    setBusy(true); setError("");
    try {
      const result = receive ? await client.rpc("receive_purchase_order", { p_id: o.id })
        : await client.from("purchase_orders").update({ status: "cancelled" }).eq("id", o.id).eq("branch_id", branchId).eq("status", o.status).select("id").single();
      if (result.error) setError(result.error.message);
      else { await load(); if (receive) await onChanged(); }
    } catch { setError("Could not update purchase order. Refresh to check its status."); }
    finally { setBusy(false); }
  };
  const openPayment = (o: Order) => {
    setPaymentOrder(o); setPaid((o.payment_status as string) ?? "unpaid"); setMethod(o.payment_method ?? "cash");
    setAmount(o.payment_amount == null ? "" : String(o.payment_amount)); setError("");
  };
  const savePayment = async () => {
    const client = getSupabaseBrowserClient();
    if (!client || !paymentOrder || busy) return;
    const limit = Number(paymentOrder.total_cost ?? 0);
    if (paid !== "unpaid" && (!Number.isFinite(Number(amount)) || number(amount) <= 0 || number(amount) > limit ||
      (paid === "paid" && number(amount) !== limit) || (paid === "partial" && number(amount) >= limit))) {
      setError("Enter a valid payment amount for the selected status."); return;
    }
    setBusy(true); setError("");
    try {
      const { error } = await client.from("purchase_orders").update({ payment_status: paid,
        payment_method: paid === "unpaid" ? null : method, payment_amount: paid === "unpaid" ? null : number(amount),
        payment_currency: paymentOrder.cost_currency ?? "KHR" }).eq("id", paymentOrder.id).eq("branch_id", branchId);
      if (error) throw error;
      setPaymentOrder(null); await load();
    } catch (e) { setError(e && typeof e === "object" && "message" in e ? String(e.message) : "Could not save payment."); }
    finally { setBusy(false); }
  };
  return <section className="poPage">
    {!editing && <div className="orderViewToolbar"><h2>Purchase orders</h2>
      <button type="button" className="primaryBtn" onClick={start}>+ New purchase order</button></div>}
    {error && <p role="alert" className="alert warn">{error}</p>}
    {editing ? <div className="poEditor">
      <div className="poEditorHeading"><div><span className="poEyebrow">PURCHASING</span><h2>{editId ? "Edit purchase order" : "New purchase order"}</h2></div>
        <button type="button" className="poClose" aria-label="Close editor" onClick={() => setEditing(false)}>×</button></div>
      <section className="poSection">
      <h3><span className="poStep">1</span> Order details</h3>
      <div className="poDetails">
        <label className="fieldRow">Supplier<input placeholder="Supplier name" value={supplier} onChange={e => setSupplier(e.target.value)}/></label>
        <label className="fieldRow">Currency<select value={currency} onChange={e => setCurrency(e.target.value as "KHR" | "USD")}><option>KHR</option><option>USD</option></select></label>
        <label className="fieldRow">Invoice reference<input placeholder="Optional" value={invoice} onChange={e => setInvoice(e.target.value)}/></label>
        <label className="fieldRow">Due date<input type="date" value={due} onChange={e => setDue(e.target.value)}/></label>
      </div>
      </section>
      <section className="poSection">
      <h3><span className="poStep">2</span> Items <small>{rows.length} rows</small></h3>
      {rows.map(r => {
        const info = itemInfo(r.item);
        return <div className="poItemRow" key={r.key}>
          <div className="poItemChoice"><span className="poRowNumber">{rows.indexOf(r) + 1}</span>
            <button type="button" className="poChoose" onClick={() => openPicker(r.key)}>
              <strong>{info?.name ?? "Choose product or ingredient"}</strong><small>{info ? (info.kind === "p" ? "Product" : "Ingredient") : "Tap to search"}</small>
            </button><button type="button" className="poRemove" aria-label="Remove row" onClick={() => setRows(current => current.filter(x => x.key !== r.key))}>×</button></div>
          {info && <>
          <label className="fieldRow">Quantity {info?.unit}<input type="number" min=".001" step={info?.kind === "p" ? "1" : ".001"}
            value={r.qty} onChange={e => updateRow(r.key, { qty: e.target.value })}/></label>
          <label className="fieldRow">Unit price<input type="number" min="0" step=".0001" value={r.price} onChange={e => updateRow(r.key, { price: e.target.value })}/></label>
          <label className="fieldRow">Per<select value={r.basis} onChange={e => updateRow(r.key, { basis: e.target.value })}>
            {[...new Set([basisFor(info?.unit ?? ""), info?.unit ?? ""])].map(u => <option key={u} value={u}>{u || "—"}</option>)}
          </select></label>
          <strong className="poLineTotal">{money(lineTotal(r))}</strong></>}
        </div>;
      })}
      <button type="button" className="poAdd" onClick={() => {
        setRows(current => [...current, { key: nextKey, item: "", qty: "1", price: "", basis: "" }]); setNextKey(nextKey + 1);
      }}>+ Add row</button>
      <p className="poHint">Choose ingredients for recipe-based drinks. Product rows add direct product stock.</p>
      </section>
      <section className="poSection">
      <h3><span className="poStep">3</span> Costs & payment</h3>
      <details className="poDetailsFold"><summary>Additional costs</summary>
      <div className="poDetails">{(["discount", "shipping", "other", "tax"] as const).map(k =>
        <label className="fieldRow" key={k}>{k}<input type="number" min="0" step=".01" value={extras[k]}
          onChange={e => setExtras(current => ({ ...current, [k]: e.target.value }))}/></label>)}</div></details>
      <div className="poDetails">
        <label className="fieldRow">Payment<select value={paid} onChange={e => setPaid(e.target.value)}>
          <option value="unpaid">Unpaid</option><option value="partial">Partially paid</option><option value="paid">Paid</option></select></label>
        {paid !== "unpaid" && <><label className="fieldRow">Method<select value={method} onChange={e => setMethod(e.target.value)}>
          <option value="cash">Cash</option><option value="khqr">KHQR</option><option value="bank">Bank</option><option value="other">Other</option></select></label>
          <label className="fieldRow">Paid amount<input type="number" min=".01" value={amount} onChange={e => setAmount(e.target.value)}/></label></>}
      </div>
      </section>
      <div className="poCheckout"><div className="poSummary"><span>Subtotal <b>{money(subtotal)}</b></span>
        <span>Balance <b>{money(Math.max(0, total - (paid === "unpaid" ? 0 : number(amount))))}</b></span>
        <strong>Total <b>{money(total)}</b></strong></div>
        <div className="poActions"><button type="button" disabled={busy} onClick={() => void save(false)}>Save draft</button>
        <button type="button" className="primaryBtn" disabled={busy} onClick={() => void save(true)}>Submit order</button></div></div>
    </div> : <div className="card">
      {!orders.length && <p>No purchase orders yet.</p>}
      <div className="tableWrap"><table><thead><tr><th>Order</th><th>Supplier</th><th>Total</th><th>Status</th><th>Payment</th><th>Actions</th></tr></thead>
        <tbody>{orders.map(o => <tr key={o.id}><td><button type="button" className="miniBtn" onClick={() => setExpanded(expanded === o.id ? null : o.id)}>PO {o.id.slice(0, 8)}</button>
          {expanded === o.id && <ul>{o.lines.map((l, i) => <li key={i}>{l.name} · {l.quantity} {l.unit}</li>)}</ul>}</td>
          <td>{o.supplier || "—"}</td><td>{o.total_cost == null ? "—" : `${o.total_cost} ${o.cost_currency ?? "KHR"}`}</td>
          <td>{o.status}</td><td>{o.payment_status ?? "unpaid"}</td><td><div className="poActions">
            {o.status !== "cancelled" && <button type="button" onClick={() => openPayment(o)}>Payment</button>}
            {o.status === "draft" && <button type="button" onClick={() => edit(o)}>Edit</button>}
            {o.status === "ordered" && <button type="button" disabled={busy} onClick={() => void action(o, true)}>Receive</button>}
            {(o.status === "draft" || o.status === "ordered") && <button type="button" disabled={busy} onClick={() => void action(o, false)}>Cancel</button>}
          </div></td></tr>)}</tbody></table></div>
    </div>}
    {pickerKey !== null && <div className="poBackdrop" onClick={() => setPickerKey(null)}>
      <div className="poPicker" role="dialog" aria-modal="true" aria-label="Choose item" onClick={e => e.stopPropagation()}
        onKeyDown={e => { if (e.key === "Escape") setPickerKey(null); }}>
        <div className="poEditorHeading"><h2>Choose item</h2><button type="button" className="poClose" aria-label="Close picker" onClick={() => setPickerKey(null)}>×</button></div>
        <input autoFocus className="poSearch" placeholder="Search items…" value={pickerSearch} onChange={e => setPickerSearch(e.target.value)}/>
        <div className="poPickerTabs">{(["ingredients", "products"] as const).map(kind =>
          <button type="button" key={kind} aria-pressed={pickerKind === kind} onClick={() => setPickerKind(kind)}>{kind === "ingredients" ? "Ingredients" : "Products"}</button>)}</div>
        <div className="poPickerList">{(pickerKind === "ingredients" ? ingredients : products)
          .filter(item => item.name.toLowerCase().includes(pickerSearch.trim().toLowerCase())).map(item =>
            <button type="button" key={item.id} onClick={() => chooseItem(`${pickerKind === "ingredients" ? "i" : "p"}:${item.id}`)}>
              <span className="poPickerIcon"><WorkspaceIcon name={pickerKind === "ingredients" ? "stock" : "coffee"} size={20}/></span>
              <span><strong>{item.name}</strong>{pickerKind === "ingredients" && stockMap.has(item.id) &&
                <small>On hand: {stockMap.get(item.id)!.quantity_on_hand} {(item as DashIngredient).unit}</small>}</span>
              <span className="poPickArrow">›</span>
            </button>)}
          {!(pickerKind === "ingredients" ? ingredients : products).some(item => item.name.toLowerCase().includes(pickerSearch.trim().toLowerCase())) && <p>No matching items.</p>}
        </div>
      </div>
    </div>}
    {paymentOrder && <div className="card poEditor" role="dialog" aria-label="Purchase payment">
      <h3>Payment · PO {paymentOrder.id.slice(0, 8)}</h3>
      <p>Total {Number(paymentOrder.total_cost ?? 0).toLocaleString()} {paymentOrder.cost_currency ?? "KHR"}</p>
      <div className="invPaymentFields">
        <label className="fieldRow">Status<select value={paid} onChange={e => setPaid(e.target.value)}><option value="unpaid">Unpaid</option><option value="partial">Partially paid</option><option value="paid">Paid</option></select></label>
        {paid !== "unpaid" && <><label className="fieldRow">Method<select value={method} onChange={e => setMethod(e.target.value)}><option value="cash">Cash</option><option value="khqr">KHQR</option><option value="bank">Bank</option><option value="other">Other</option></select></label>
          <label className="fieldRow">Paid amount<input type="number" min="0" value={amount} onChange={e => setAmount(e.target.value)}/></label></>}
      </div>
      <div className="poActions"><button type="button" onClick={() => setPaymentOrder(null)}>Close</button><button type="button" disabled={busy} onClick={() => void savePayment()}>Save payment</button></div>
    </div>}
  </section>;
}
