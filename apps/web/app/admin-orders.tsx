"use client";
import { useEffect, useState } from "react";
import { formatMoney, type Currency, type Locale } from "@pos/shared";
import { getSupabaseBrowserClient } from "../lib/supabase";
import { WorkspaceIcon } from "./workspace-icon";

type Order = {
  id: string; receipt_number: string; order_status: string; currency: Currency;
  total_amount: number; sold_at: string; stand_number: number | null;
  sale_items: Array<{ product_name: string; quantity: number }> | null;
};
export function AdminOrders({ branchId, locale }: { branchId: string; locale: Locale }) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [view, setView] = useState<"list" | "cards">("list");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("all");
  const t = (en: string, km: string) => locale === "km" ? km : en;
  useEffect(() => {
    let active = true;
    const load = async () => {
      const client = getSupabaseBrowserClient();
      if (!client) return;
      const { data, error } = await client.from("sales")
        .select("id,receipt_number,order_status,currency,total_amount,sold_at,stand_number,sale_items(product_name,quantity)")
        .eq("branch_id", branchId).eq("status", "completed").order("sold_at", { ascending: false }).limit(200);
      if (!active) return;
      if (error) setError(error.message);
      else { setError(""); setOrders((data ?? []) as unknown as Order[]); }
    };
    setOrders([]); void load();
    const timer = window.setInterval(() => void load(), 30000);
    return () => { active = false; window.clearInterval(timer); };
  }, [branchId]);
  const statuses: Record<string, string> = locale === "km"
    ? { all: "ទាំងអស់", waiting: "រង់ចាំ", preparing: "កំពុងរៀបចំ", ready: "រួចរាល់", served: "បានបម្រើ" }
    : { all: "All", waiting: "Waiting", preparing: "Preparing", ready: "Ready", served: "Served" };
  const visible = orders.filter(o => filter === "all" || o.order_status === filter);
  return <section className="adminOrders">
    <div className="orderViewToolbar">
      <h2>{t("Orders", "ការបញ្ជាទិញ")}</h2>
      <div className="orderViewSwitch" role="group" aria-label="Order view">
        {(["list", "cards"] as const).map(v => <button key={v} type="button" aria-pressed={view === v}
          onClick={() => { setView(v); setExpanded(null); }}>
          <WorkspaceIcon name={v === "list" ? "orders" : "grid"} size={17}/>
          {v === "list" ? t("List", "បញ្ជី") : t("Cards", "កាត")}
        </button>)}
      </div>
    </div>
    <div className="cashierOrderFilters">{Object.keys(statuses).map(s => <button key={s} type="button"
      aria-pressed={filter === s} onClick={() => setFilter(s)}>{statuses[s]}</button>)}</div>
    {error && <p role="alert">{error}</p>}
    {!visible.length && !error && <p>{t("No orders found.", "មិនមានការបញ្ជាទិញទេ។")}</p>}
    <div className={`cpOrdersGrid orderView-${view}`}>
      {visible.map(o => <article key={o.id} className="cpOrderCard">
        <div className="cpOrderCardTop"><strong>#{o.receipt_number}</strong></div>
        <div className="orderSummaryMeta">
          <span className={`cashierStatus ${o.order_status}`}>{statuses[o.order_status] ?? o.order_status}</span>
          <strong>{formatMoney(Number(o.total_amount), o.currency, locale)}</strong>
          {view === "list" && <button className="orderExpandButton" type="button" aria-expanded={expanded === o.id}
            onClick={() => setExpanded(expanded === o.id ? null : o.id)}>{t("Details", "ព័ត៌មាន")} <WorkspaceIcon name="chevron" size={15}/></button>}
        </div>
        {(view === "cards" || expanded === o.id) && <div className="orderDetailBody">
          <small>{new Date(o.sold_at).toLocaleString(locale === "km" ? "km-KH" : "en")}{o.stand_number ? ` · Stand #${o.stand_number}` : ""}</small>
          <ul className="cpOrderItems">{o.sale_items?.map((item, i) => <li key={i}>{item.quantity} × {item.product_name}</li>)}</ul>
        </div>}
      </article>)}
    </div>
  </section>;
}
