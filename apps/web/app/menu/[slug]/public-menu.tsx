"use client";

import { useEffect, useRef, useState } from "react";
import { getSupabaseBrowserClient } from "../../../lib/supabase";
import "./menu.css";

type Size = { code: string; amount: number };
type Product = { id: string; category_id: string | null; name: string; name_km: string | null; description: string | null;
  image_url: string | null; currency: "KHR" | "USD"; unit_amount: number; sizes: Size[] };
type Menu = { name: string; slug: string; logo_url: string | null; locale: "en" | "km"; rate: number;
  table_name: string | null; categories: { id: string; name: string; name_km: string | null }[]; products: Product[] };
type Line = { product: Product; size: string | null; quantity: number; unit: number };

export function PublicMenu({ slug, tableId }: { slug: string; tableId?: string }) {
  const [menu, setMenu] = useState<Menu | null>(null);
  const [error, setError] = useState("");
  const [locale, setLocale] = useState<"en" | "km">("en");
  const [category, setCategory] = useState("all");
  const [choosing, setChoosing] = useState<Product | null>(null);
  const [size, setSize] = useState<string | null>(null);
  const [cart, setCart] = useState<Line[]>([]);
  const [note, setNote] = useState("");
  const [cartOpen, setCartOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState("");
  const requestKey = useRef<string | null>(null);
  const km = locale === "km";
  useEffect(() => {
    let active = true;
    const load = async () => {
      const client = getSupabaseBrowserClient();
      if (!client) { setError("Menu service unavailable."); return; }
      if (tableId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tableId)) {
        setError("Invalid table link. Scan the QR code again."); return;
      }
      const { data, error: loadError } = await client.rpc("get_public_menu", { p_slug: slug, p_table_id: tableId ?? null });
      if (!active) return;
      if (loadError || !data) { setError("Menu unavailable. Please ask staff for help."); return; }
      const result = data as Menu;
      setMenu(result); setLocale(result.locale === "km" ? "km" : "en");
    };
    void load().catch(() => { if (active) setError("Menu unavailable. Please try again."); });
    return () => { active = false; };
  }, [slug, tableId]);
  const price = (p: Product, selected: string | null) => {
    const amount = p.sizes.find(s => s.code === selected)?.amount ?? p.unit_amount;
    return p.currency === "KHR" ? Math.round(amount) : Math.round(amount * (menu?.rate ?? 4100) / 10000) * 100;
  };
  const money = (amount: number) => Math.round(amount).toLocaleString("en-US") + " ៛";
  const name = (p: Product) => km ? p.name_km || p.name : p.name;
  const add = (p: Product, selected: string | null) => {
    const unit = price(p, selected);
    setCart(current => {
      const found = current.find(l => l.product.id === p.id && l.size === selected);
      return found ? current.map(l => l === found ? { ...l, quantity: Math.min(20, l.quantity + 1) } : l)
        : [...current, { product: p, size: selected, quantity: 1, unit }];
    });
    requestKey.current = null; setChoosing(null);
  };
  const changeQty = (index: number, delta: number) => {
    setCart(current => current.map((l, i) => i === index ? { ...l, quantity: Math.min(20, l.quantity + delta) } : l).filter(l => l.quantity > 0));
    requestKey.current = null;
  };
  const total = cart.reduce((sum, l) => sum + l.unit * l.quantity, 0);
  const count = cart.reduce((sum, l) => sum + l.quantity, 0);
  const submit = async () => {
    const client = getSupabaseBrowserClient();
    if (!client || !tableId || !cart.length || busy) return;
    setBusy(true); setError("");
    requestKey.current ??= crypto.randomUUID();
    try {
      const { data, error: submitError } = await client.rpc("submit_public_menu_order", {
        p_slug: slug, p_table_id: tableId, p_request_key: requestKey.current, p_note: note,
        p_items: cart.map(l => ({ product_id: l.product.id, size: l.size, quantity: l.quantity })),
      });
      if (submitError || !data?.id) throw new Error(submitError?.message || "Could not send order.");
      setSent("QR-" + String(data.id).replaceAll("-", "").slice(0, 12).toUpperCase() + " · " + money(Number(data.total_khr ?? total)));
      setCart([]); setNote(""); setCartOpen(false); requestKey.current = null;
    } catch (e) { setError(e instanceof Error ? e.message : "Could not send order. Please try again."); }
    finally { setBusy(false); }
  };
  if (!menu) return <main className="publicMenu"><div className="pmEmpty">{error || "Loading menu…"}</div></main>;
  return <main className="publicMenu">
    <header className="pmHeader">
      <div className="pmBrand">{menu.logo_url ? <img src={menu.logo_url} alt=""/> : <span>☕</span>}
        <div><h1>{menu.name}</h1><small>{menu.table_name ? `${km ? "តុ" : "Table"} ${menu.table_name}` : (km ? "ម៉ឺនុយ" : "Menu")}</small></div></div>
      <div className="pmLang"><button aria-pressed={!km} onClick={() => setLocale("en")}>EN</button><button aria-pressed={km} onClick={() => setLocale("km")}>ខ្មែរ</button></div>
    </header>
    <nav className="pmCategories" aria-label="Menu categories">
      <button aria-pressed={category === "all"} onClick={() => setCategory("all")}>{km ? "ទាំងអស់" : "All"}</button>
      {menu.categories.map(c => <button key={c.id} aria-pressed={category === c.id} onClick={() => setCategory(c.id)}>{km ? c.name_km || c.name : c.name}</button>)}
    </nav>
    {sent && <div className="pmSuccess" role="status">{km ? "បានផ្ញើការបញ្ជាទិញ" : "Order request sent to staff"} · {sent}
      <button onClick={() => setSent("")}>{km ? "បិទ" : "Close"}</button></div>}
    <section className="pmGrid">
      {menu.products.filter(p => category === "all" || p.category_id === category).map(p => <article className="pmCard" key={p.id}>
        {p.image_url ? <img src={p.image_url} alt="" loading="lazy"/> : <div className="pmPlaceholder">☕</div>}
        <div className="pmCardBody"><h2>{name(p)}</h2>{p.description && <p>{p.description}</p>}
          <footer><strong>{p.sizes.length ? (km ? "ចាប់ពី " : "From ") + money(Math.min(...p.sizes.map(s => price(p, s.code)))) : money(price(p, null))}</strong>
            {tableId && <button onClick={() => { if (p.sizes.length) { setChoosing(p); setSize(p.sizes[0].code); } else add(p, null); }} aria-label={`Add ${name(p)}`}>+</button>}</footer>
        </div>
      </article>)}
    </section>
    {!tableId && <p className="pmHint">{km ? "ស្កេន QR នៅលើតុដើម្បីបញ្ជាទិញ។" : "Scan the QR code on your table to order."}</p>}
    {choosing && <div className="pmOverlay" onClick={() => setChoosing(null)}><section className="pmSheet" onClick={e => e.stopPropagation()}>
      <h2>{name(choosing)}</h2><p>{km ? "ជ្រើសទំហំ" : "Choose size"}</p>
      <div className="pmSizes">{choosing.sizes.map(s => <button key={s.code} aria-pressed={size === s.code} onClick={() => setSize(s.code)}>{s.code} · {money(price(choosing, s.code))}</button>)}</div>
      <button className="pmPrimary" onClick={() => add(choosing, size)}>{km ? "បន្ថែម" : "Add to order"}</button>
    </section></div>}
    {count > 0 && <button className="pmCartBar" onClick={() => setCartOpen(true)}><span>{km ? "ការបញ្ជាទិញ" : "Your order"} · {count}</span><strong>{money(total)} →</strong></button>}
    {cartOpen && <div className="pmOverlay" onClick={() => !busy && setCartOpen(false)}><section className="pmSheet" onClick={e => e.stopPropagation()}>
      <div className="pmSheetHead"><h2>{km ? "ការបញ្ជាទិញរបស់អ្នក" : "Your order"}</h2><button disabled={busy} onClick={() => setCartOpen(false)}>×</button></div>
      <div className="pmLines">{cart.map((l, i) => <div key={l.product.id + (l.size ?? "")}>
        <div><strong>{name(l.product)} {l.size && `· ${l.size}`}</strong><small>{money(l.unit * l.quantity)}</small></div>
        <div className="pmStepper"><button onClick={() => changeQty(i, -1)}>−</button><span>{l.quantity}</span><button onClick={() => changeQty(i, 1)}>+</button></div>
      </div>)}</div>
      <label>{km ? "ចំណាំ" : "Note"}<textarea maxLength={300} value={note} onChange={e => { setNote(e.target.value); requestKey.current = null; }}/></label>
      <div className="pmSheetHead"><strong>Total</strong><strong>{money(total)}</strong></div>
      {error && <p role="alert">{error}</p>}
      <button className="pmPrimary" disabled={busy || !cart.length} onClick={() => void submit()}>{busy ? "Sending…" : km ? "ផ្ញើការបញ្ជាទិញ" : "Send order to staff"}</button>
    </section></div>}
  </main>;
}
