"use client";

import { useEffect, useState } from "react";
import { convertMoney, formatMoney, type Currency, type Locale } from "@pos/shared";
import { getSupabaseBrowserClient } from "../lib/supabase";
import { WorkspaceIcon } from "./workspace-icon";

type Destination = "sales" | "orders" | "inventory" | "catalog";
type Sale = {
  id: string;
  receipt_number: string;
  currency: Currency;
  total_amount: number;
  sold_at: string;
  order_status: string | null;
};

function dateKey(date: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(date);
}

async function fetchToday(branchId: string, timezone: string): Promise<Sale[]> {
  const client = getSupabaseBrowserClient();
  if (!client) throw new Error("Supabase is not configured.");
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 2));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 3));
  const rows: Sale[] = [];
  for (let offset = 0; ; offset += 1000) {
    const query = client.from("sales")
      .select("id,receipt_number,currency,total_amount,sold_at,order_status")
      .eq("branch_id", branchId).eq("status", "completed")
      .order("sold_at", { ascending: false }).order("id")
      .range(offset, offset + 999)
      .gte("sold_at", start.toISOString()).lt("sold_at", end.toISOString());
    const { data, error } = await query;
    if (error) throw error;
    const page = (data ?? []) as Sale[];
    rows.push(...page);
    if (page.length < 1000) break;
  }
  return rows.filter((row) => dateKey(new Date(row.sold_at), timezone) === dateKey(now, timezone));
}

export function OverviewDashboard({ branchId, timezone, currency, rate, locale, lowStock, refreshKey, navigate }: {
  branchId: string | undefined;
  timezone: string;
  currency: Currency;
  rate: number;
  locale: Locale;
  lowStock: number;
  refreshKey: unknown;
  navigate: (destination: Destination) => void;
}) {
  const [data, setData] = useState<{ today: Sale[]; waiting: number; recent: Sale[] } | null>(null);
  const [error, setError] = useState("");
  const t = (en: string, km: string) => locale === "km" ? km : en;

  useEffect(() => {
    let current = true;
    setData(null);
    setError("");
    if (!branchId) return;
    const load = async () => {
      try {
        const client = getSupabaseBrowserClient();
        if (!client) throw new Error("Supabase is not configured.");
        const [today, waiting, recent] = await Promise.all([
          fetchToday(branchId, timezone),
          client.from("sales").select("id", { count: "exact", head: true })
            .eq("branch_id", branchId).eq("status", "completed").eq("order_status", "waiting"),
          client.from("sales").select("id,receipt_number,currency,total_amount,sold_at,order_status")
            .eq("branch_id", branchId).eq("status", "completed")
            .order("sold_at", { ascending: false }).limit(6),
        ]);
        if (waiting.error) throw waiting.error;
        if (recent.error) throw recent.error;
        if (current) setData({ today, waiting: waiting.count ?? 0, recent: (recent.data ?? []) as Sale[] });
      } catch (err) {
        if (current) setError(err && typeof err === "object" && "message" in err ? String(err.message) : "Could not load dashboard data.");
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 60000);
    return () => { current = false; window.clearInterval(timer); };
  }, [branchId, timezone, refreshKey]);

  const total = data?.today.reduce((sum, sale) => sum + convertMoney(Number(sale.total_amount), sale.currency, currency, rate, 1), 0) ?? 0;
  const waiting = data?.waiting ?? 0;
  const show = (value: string | number) => data ? value : "—";
  const cards: Array<{ label: string; value: string | number; icon: "revenue" | "orders" | "waiting" | "stock"; target: Destination; tone: string }> = [
    { label: t("Today’s sales", "ការលក់ថ្ងៃនេះ"), value: show(formatMoney(total, currency, locale)), icon: "revenue", target: "sales", tone: "peach" },
    { label: t("Orders today", "ការបញ្ជាទិញថ្ងៃនេះ"), value: show(data?.today.length ?? 0), icon: "orders", target: "orders", tone: "lavender" },
    { label: t("Orders waiting", "ការបញ្ជាទិញកំពុងរង់ចាំ"), value: show(waiting), icon: "waiting", target: "orders", tone: "mint" },
    { label: t("Low stock", "ស្តុកទាប"), value: show(lowStock), icon: "stock", target: "inventory", tone: "butter" },
  ];

  return <div className="overviewDashboard">
    {error && <p className="alert error">{error}</p>}
    <>
      <div className="overviewIntro">
        <div><p className="overviewKicker">{t("DAILY SNAPSHOT", "ទិដ្ឋភាពប្រចាំថ្ងៃ")}</p>
          <h2>{t("Your daily overview", "ទិដ្ឋភាពប្រចាំថ្ងៃ")}</h2></div>
      </div>
      <div className="overviewMetrics">{cards.map((card) =>
        <button type="button" className={`overviewMetric ${card.tone}`} key={card.label} onClick={() => navigate(card.target)}>
          <span className="overviewIcon" aria-hidden="true"><WorkspaceIcon name={card.icon} size={23} /></span>
          <span className="overviewMetricLabel">{card.label}</span>
          <strong>{card.value}</strong><span className="overviewArrow" aria-hidden="true"><WorkspaceIcon name="arrow" size={17} /></span>
        </button>)}
      </div>
      <div className="overviewColumns">
        <section className="overviewPanel">
          <div className="overviewPanelHead"><h2>{t("Recent sales", "ការលក់ថ្មីៗ")}</h2>
            <button type="button" className="overviewViewAll" onClick={() => navigate("sales")}>
              {t("View all", "មើលទាំងអស់")} <span><WorkspaceIcon name="chevronRight" size={15}/></span>
            </button></div>
          <SaleList rows={data?.recent} locale={locale} empty={t("No recent sales.", "មិនទាន់មានការលក់ទេ។")} onOpen={() => navigate("sales")} />
        </section>
        <section className="overviewPanel overviewActions">
          <h2>{t("Quick actions", "សកម្មភាពរហ័ស")}</h2>
          <button type="button" onClick={() => navigate("inventory")}>{t("Check stock", "ពិនិត្យស្តុក")} <WorkspaceIcon name="right" size={18}/></button>
          <button type="button" onClick={() => navigate("catalog")}>{t("Manage products", "គ្រប់គ្រងផលិតផល")} <WorkspaceIcon name="right" size={18}/></button>
        </section>
      </div>
    </>
  </div>;
}

function SaleList({ rows, locale, empty, onOpen }: {
  rows: Sale[] | undefined; locale: Locale; empty: string; onOpen: () => void;
}) {
  if (!rows) return <p className="overviewEmpty">{locale === "km" ? "កំពុងផ្ទុក…" : "Loading…"}</p>;
  if (!rows.length) return <p className="overviewEmpty">{empty}</p>;
  return <div className="overviewList">{rows.map((sale) =>
    <button type="button" className="overviewSale" key={sale.id} onClick={onOpen}>
      <span className="overviewReceiptIcon" aria-hidden="true"><WorkspaceIcon name="receipt" size={21} /></span>
      <span className="overviewSaleName"><strong>{sale.receipt_number}</strong>
        <small>{new Date(sale.sold_at).toLocaleString(locale === "km" ? "km-KH" : "en", { dateStyle: "medium", timeStyle: "short" })}</small></span>
      <strong>{formatMoney(Number(sale.total_amount), sale.currency, locale)}</strong>
    </button>)}
  </div>;
}
