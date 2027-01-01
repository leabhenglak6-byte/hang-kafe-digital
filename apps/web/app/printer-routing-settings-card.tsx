"use client";

import { useCallback, useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "../lib/supabase";

type PrinterRow = { id: string; name: string; location: string | null; is_active: boolean };
type ProductOption = { id: string; name: string; name_km?: string | null; printer_id?: string | null };

export function PrinterRoutingSettingsCard({ businessId, products, onChanged, onError }: {
  businessId: string;
  products: ProductOption[];
  onChanged: () => void;
  onError: (message: string) => void;
}) {
  const [printers, setPrinters] = useState<PrinterRow[]>([]);
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");

  const load = useCallback(async () => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    const { data, error } = await supabase.from("business_printers")
      .select("id, name, location, is_active").eq("business_id", businessId).order("name");
    if (error) { setLoadError(error.message); return; }
    setLoadError("");
    setPrinters((data ?? []) as PrinterRow[]);
  }, [businessId]);

  useEffect(() => { void load(); }, [load]);

  const addPrinter = async (event: React.FormEvent) => {
    event.preventDefault();
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !name.trim()) return;
    setBusy(true);
    const { error } = await supabase.from("business_printers").insert({
      business_id: businessId, name: name.trim(), location: location.trim() || null, is_active: true,
    });
    setBusy(false);
    if (error) { onError(error.message); return; }
    setName(""); setLocation(""); await load();
  };

  const assign = async (productId: string, printerId: string) => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setBusy(true);
    const { error } = await supabase.from("products").update({ printer_id: printerId || null })
      .eq("business_id", businessId).eq("id", productId);
    setBusy(false);
    if (error) { onError(error.message); return; }
    onChanged();
  };

  const toggle = async (printer: PrinterRow) => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setBusy(true);
    const { error } = await supabase.from("business_printers").update({ is_active: !printer.is_active })
      .eq("business_id", businessId).eq("id", printer.id);
    setBusy(false);
    if (error) { onError(error.message); return; }
    await load();
  };

  const remove = async (printer: PrinterRow) => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setBusy(true);
    const { error } = await supabase.from("business_printers").delete()
      .eq("business_id", businessId).eq("id", printer.id);
    setBusy(false);
    if (error) { onError(error.message); return; }
    await load(); onChanged();
  };

  return <section className="card printerRoutingCard">
    <div className="printerRoutingHeading">
      <div><h2>Printer setup</h2><p className="apHelper">Create ticket destinations, then route each product to the right printer.</p></div>
      <span className="printerRoutingCount">{printers.length} {printers.length === 1 ? "printer" : "printers"}</span>
    </div>
    {loadError && <p className="alert warn">Run migration <code>0021_product_printer_routing.sql</code>, then reload this page. {loadError}</p>}
    <form className="printerAddForm" onSubmit={event => void addPrinter(event)}>
      <label>Printer name<input value={name} onChange={event => setName(event.target.value)} placeholder="Bar printer" required /></label>
      <label>Location <span>(optional)</span><input value={location} onChange={event => setLocation(event.target.value)} placeholder="Kitchen or counter" /></label>
      <button type="submit" className="primaryBtn" disabled={busy || !name.trim()}>+ Add printer</button>
    </form>
    {printers.length > 0 && <div className="printerDestinations">
      {printers.map(printer => <div className="printerDestination" key={printer.id}>
        <span className={`printerState ${printer.is_active ? "active" : "paused"}`} />
        <strong>{printer.name}</strong><small>{printer.location || "No location"}</small>
        <button type="button" className="miniBtn" disabled={busy} onClick={() => void toggle(printer)}>{printer.is_active ? "Pause" : "Enable"}</button>
        <button type="button" className="miniBtn danger" disabled={busy} onClick={() => void remove(printer)}>Remove</button>
      </div>)}
    </div>}
    <div className="printerAssignmentHeading"><h3>Product routing</h3><span>{products.length} products</span></div>
    <div className="printerAssignments">
      {products.map(product => <label className="printerAssignment" key={product.id}>
        <span><strong>{product.name}</strong>{product.name_km && <small>{product.name_km}</small>}</span>
        <select value={product.printer_id ?? ""} disabled={busy} onChange={event => void assign(product.id, event.target.value)} aria-label={`Printer for ${product.name}`}>
          <option value="">No printer</option>
          {printers.map(printer => <option key={printer.id} value={printer.id} disabled={!printer.is_active}>{printer.name}{printer.location ? ` · ${printer.location}` : ""}{printer.is_active ? "" : " (paused)"}</option>)}
        </select>
      </label>)}
      {!products.length && <p className="apHelper">Add products before assigning printer destinations.</p>}
    </div>
    <p className="printerRoutingNote">Order tickets can be printed from Orders. The browser will show its print dialog so staff can choose the connected printer.</p>
  </section>;
}
