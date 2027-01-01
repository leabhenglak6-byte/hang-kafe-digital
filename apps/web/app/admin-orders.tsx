"use client";

import { useEffect, useMemo, useState } from "react";
import { formatMoney, type Currency, type Locale } from "@pos/shared";
import { getSupabaseBrowserClient } from "../lib/supabase";
import { WorkspaceIcon } from "./workspace-icon";
import "./admin-orders.css";

type Order = {
  id: string;
  receipt_number: string;
  order_status: string;
  currency: Currency;
  total_amount: number;
  sold_at: string;
  stand_number: number | null;
  sale_items: Array<{ product_name: string; quantity: number }> | null;
};

export function AdminOrders({
  branchId,
  locale,
  revision,
}: {
  branchId: string;
  locale: Locale;
  revision: number;
}) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [view, setView] = useState<"list" | "cards">("cards");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const t = (en: string, km: string) => (locale === "km" ? km : en);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const client = getSupabaseBrowserClient();
      if (!client) return;
      const { data, error: loadErr } = await client
        .from("sales")
        .select("id,receipt_number,order_status,currency,total_amount,sold_at,stand_number,sale_items(product_name,quantity)")
        .eq("branch_id", branchId)
        .eq("status", "completed")
        .order("sold_at", { ascending: false })
        .limit(200);
      if (!active) return;
      if (loadErr) setError(loadErr.message);
      else {
        setError("");
        setOrders((data ?? []) as unknown as Order[]);
      }
    };
    setOrders([]);
    void load();
    const timer = window.setInterval(() => void load(), 30000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [branchId, revision]);

  const statuses: Record<string, string> =
    locale === "km"
      ? { all: "ទាំងអស់", waiting: "រង់ចាំ", preparing: "កំពុងរៀបចំ", ready: "រួចរាល់", served: "បានបម្រើ" }
      : { all: "All", waiting: "Waiting", preparing: "Preparing", ready: "Ready", served: "Served" };

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: orders.length, waiting: 0, preparing: 0, ready: 0, served: 0 };
    for (const o of orders) {
      map[o.order_status] = (map[o.order_status] ?? 0) + 1;
    }
    return map;
  }, [orders]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      if (filter !== "all" && o.order_status !== filter) return false;
      if (!q) return true;
      const receipt = o.receipt_number.toLowerCase();
      const stand = o.stand_number ? `stand ${o.stand_number}` : "";
      const items = (o.sale_items ?? []).map((i) => i.product_name.toLowerCase()).join(" ");
      return receipt.includes(q) || stand.includes(q) || items.includes(q);
    });
  }, [orders, filter, search]);

  return (
    <section className="aoPage">
      {/* 1. Interactive KPI Summary Cards */}
      <div className="aoKpiGrid" role="group" aria-label={t("Order status summary", "សង្ខេបស្ថានភាព")}>
        <button type="button" className="aoKpiCard total" aria-pressed={filter === "all"} onClick={() => setFilter("all")}>
          <span className="aoKpiIcon">
            <WorkspaceIcon name="orders" size={19} />
          </span>
          <span className="aoKpiText">
            <span>{t("Total orders", "ការបញ្ជាទិញសរុប")}</span>
            <strong>{counts.all}</strong>
          </span>
        </button>

        <button
          type="button"
          className="aoKpiCard waiting"
          aria-pressed={filter === "waiting"}
          onClick={() => setFilter(filter === "waiting" ? "all" : "waiting")}
        >
          <span className="aoKpiIcon">
            <WorkspaceIcon name="waiting" size={19} />
          </span>
          <span className="aoKpiText">
            <span>{statuses.waiting}</span>
            <strong>{counts.waiting}</strong>
          </span>
        </button>

        <button
          type="button"
          className="aoKpiCard preparing"
          aria-pressed={filter === "preparing"}
          onClick={() => setFilter(filter === "preparing" ? "all" : "preparing")}
        >
          <span className="aoKpiIcon">
            <WorkspaceIcon name="coffee" size={19} />
          </span>
          <span className="aoKpiText">
            <span>{statuses.preparing}</span>
            <strong>{counts.preparing}</strong>
          </span>
        </button>

        <button
          type="button"
          className="aoKpiCard ready"
          aria-pressed={filter === "ready"}
          onClick={() => setFilter(filter === "ready" ? "all" : "ready")}
        >
          <span className="aoKpiIcon">
            <WorkspaceIcon name="receipt" size={19} />
          </span>
          <span className="aoKpiText">
            <span>{statuses.ready}</span>
            <strong>{counts.ready}</strong>
          </span>
        </button>
      </div>

      {/* 2. Unified Search, View Switch & Filter Chips */}
      <div className="aoToolbar">
        <div className="aoToolbarTop">
          <input
            type="search"
            className="aoSearchInput"
            placeholder={t("Search receipt, stand or item…", "ស្វែងរកវិក្កយបត្រ ឬទំនិញ…")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="aoViewSwitch" role="group" aria-label={t("Order view", "របៀបបង្ហាញ")}>
            {(["cards", "list"] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => {
                  setView(v);
                  setExpanded(null);
                }}
              >
                <WorkspaceIcon name={v === "list" ? "orders" : "grid"} size={15} />
                {v === "list" ? t("List", "បញ្ជី") : t("Cards", "កាត")}
              </button>
            ))}
          </div>
        </div>

        <div className="aoFilters" role="group" aria-label={t("Filter orders", "ច្រោះការបញ្ជាទិញ")}>
          {Object.keys(statuses).map((s) => (
            <button key={s} type="button" className="aoFilterChip" aria-pressed={filter === s} onClick={() => setFilter(s)}>
              <span>{statuses[s]}</span>
              <small>{counts[s] ?? 0}</small>
            </button>
          ))}
        </div>
      </div>

      {error && (
        <p role="alert" className="aoError">
          {error}
        </p>
      )}

      {/* 3. Orders Content */}
      {!visible.length && !error ? (
        <div className="aoEmpty">
          <WorkspaceIcon name="orders" size={28} />
          <strong>{t("No orders found", "មិនមានការបញ្ជាទិញទេ")}</strong>
          <span>{search || filter !== "all" ? t("Try clearing your search or status filter.", "សាកសម្អាតការស្វែងរក ឬតម្រង។") : t("Completed orders will appear here automatically.", "ការបញ្ជាទិញថ្មីៗនឹងបង្ហាញនៅទីនេះ។")}</span>
        </div>
      ) : view === "cards" ? (
        <div className="aoGrid">
          {visible.map((o) => {
            const totalItems = (o.sale_items ?? []).reduce((sum, item) => sum + Number(item.quantity), 0);
            return (
              <article key={o.id} className={`aoCard ${o.order_status}`}>
                <div className="aoCardHead">
                  <div className="aoReceiptGroup">
                    <strong>#{o.receipt_number}</strong>
                    <small>{new Date(o.sold_at).toLocaleString(locale === "km" ? "km-KH" : "en")}</small>
                  </div>
                  <span className={`aoBadge ${o.order_status}`}>{statuses[o.order_status] ?? o.order_status}</span>
                </div>

                <div className="aoCardMeta">
                  <div>
                    {o.stand_number ? (
                      <span className="aoStandPill">
                        {t("Stand", "តុ/លេខ")} #{o.stand_number}
                      </span>
                    ) : (
                      <span className="aoStandPill">
                        {totalItems} {t(totalItems === 1 ? "item" : "items", "មុខ")}
                      </span>
                    )}
                  </div>
                  <strong className="aoTotal">{formatMoney(Number(o.total_amount), o.currency, locale)}</strong>
                </div>

                {!!o.sale_items?.length && (
                  <ul className="aoItemsList">
                    {o.sale_items.map((item, i) => (
                      <li key={i}>
                        <span className="aoItemQty">{item.quantity}×</span>
                        <span>{item.product_name}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <div className="aoList">
          {visible.map((o) => {
            const isOpen = expanded === o.id;
            return (
              <div key={o.id} className="aoListRow">
                <button type="button" className="aoListMain" aria-expanded={isOpen} onClick={() => setExpanded(isOpen ? null : o.id)}>
                  <div className="aoReceiptGroup">
                    <strong>#{o.receipt_number}</strong>
                    <small>
                      {new Date(o.sold_at).toLocaleString(locale === "km" ? "km-KH" : "en")}
                      {o.stand_number ? ` · ${t("Stand", "លេខ")} #${o.stand_number}` : ""}
                    </small>
                  </div>
                  <span className={`aoBadge ${o.order_status}`}>{statuses[o.order_status] ?? o.order_status}</span>
                  <strong className="aoTotal">{formatMoney(Number(o.total_amount), o.currency, locale)}</strong>
                  <span className={`aoListExpand ${isOpen ? "open" : ""}`} aria-hidden="true">
                    <WorkspaceIcon name="chevron" size={16} />
                  </span>
                </button>
                {isOpen && !!o.sale_items?.length && (
                  <div className="aoListDetails">
                    <ul className="aoItemsList">
                      {o.sale_items.map((item, i) => (
                        <li key={i}>
                          <span className="aoItemQty">{item.quantity}×</span>
                          <span>{item.product_name}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
