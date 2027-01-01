"use client";
import { useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "../lib/supabase";
import { PosSelect } from "./pos-controls";
import type { Locale } from "@pos/shared";

type Payment = { id: string; method: string; amount: number; reference: string | null; created_at: string };
type Draft = { id: string; method: string; amount: string; reference: string };
const newDraft = (amount = ""): Draft => ({ id: crypto.randomUUID(), method: "cash", amount, reference: "" });

export function PurchasePaymentDialog({ order, onClose, onSaved, locale, exchangeRate }: {
  order: {
    id: string;
    supplier: string;
    status?: string;
    total_cost?: number | null;
    cost_currency?: "KHR" | "USD";
    payment_amount?: number | null;
    payment_status?: string | null;
    payment_method?: string | null;
  };
  onClose: () => void;
  onSaved: () => Promise<void>;
  locale: Locale;
  exchangeRate: number;
}) {
  const t = (en: string, km: string) => (locale === "km" ? km : en);
  const methods = [
    { value: "cash", label: t("Cash", "សាច់ប្រាក់") },
    { value: "khqr", label: "KHQR" },
    { value: "bank", label: t("Bank", "ធនាគារ") },
    { value: "other", label: t("Other", "ផ្សេងៗ") },
  ];
  const [history, setHistory] = useState<Payment[]>([]);
  const [drafts, setDrafts] = useState<Draft[]>(() => [newDraft()]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ledgerMode, setLedgerMode] = useState<"ledger" | "direct">("ledger");

  const currency = order.cost_currency ?? "KHR";
  const total = Number(order.total_cost ?? 0);
  const paidFromLedger = history.reduce((sum, p) => sum + Number(p.amount), 0);
  const paid = ledgerMode === "ledger" ? paidFromLedger : Number(order.payment_amount ?? 0);
  const remaining = Math.max(
    0,
    currency === "KHR" ? Math.round(total - paid) : Math.round((total - paid) * 100) / 100,
  );
  const draftTotal = drafts.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

  const money = (n: number, unit: "KHR" | "USD" = currency) =>
    unit === "KHR" ? `${Math.round(n).toLocaleString()} KHR` : `$${n.toFixed(2)} USD`;
  const dualMoney = (n: number, unit: "KHR" | "USD" = currency) =>
    unit === "KHR"
      ? `${money(n, "KHR")} · ${money(n / exchangeRate, "USD")}`
      : `${money(n * exchangeRate, "KHR")} · ${money(n, "USD")}`;

  useEffect(() => {
    let active = true;
    const client = getSupabaseBrowserClient();
    if (!client) {
      setError(t("Database unavailable.", "មិនអាចភ្ជាប់ទិន្នន័យបានទេ។"));
      setLoading(false);
      return;
    }
    void client
      .from("purchase_order_payments")
      .select("id,method,amount,reference,created_at")
      .eq("purchase_order_id", order.id)
      .order("created_at")
      .then(({ data, error: loadErr }) => {
        if (!active) return;
        if (loadErr) {
          // Graceful fallback when migration 0018_purchase_payment_ledger.sql isn't installed yet
          setLedgerMode("direct");
          setHistory([]);
        } else {
          setLedgerMode("ledger");
          setHistory((data ?? []) as Payment[]);
        }
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [order.id]);

  const update = (id: string, patch: Partial<Draft>) =>
    setDrafts((current) => current.map((p) => (p.id === id ? { ...p, ...patch } : p)));

  const fillRemaining = (id: string) => {
    const others = drafts.reduce((sum, p) => (p.id === id ? sum : sum + (Number(p.amount) || 0)), 0);
    const left = Math.max(
      0,
      currency === "KHR" ? Math.round(remaining - others) : Math.round((remaining - others) * 100) / 100,
    );
    update(id, { amount: String(left) });
    setError("");
  };

  const save = async () => {
    const client = getSupabaseBrowserClient();
    if (!client || busy || loading) return;

    if (total <= 0) {
      setError(t("This order has no total amount yet. Edit the order and add prices first.", "ការបញ្ជាទិញនេះមិនទាន់មានតម្លៃសរុបទេ។ សូមកែប្រែ និងបញ្ចូលតម្លៃជាមុន។"));
      return;
    }

    if (!drafts.length) {
      setError(t("Add at least one payment row.", "សូមបន្ថែមយ៉ាងហោចណាស់មួយជួរ។"));
      return;
    }

    for (const p of drafts) {
      const val = Number(p.amount);
      if (!p.amount.trim() || !Number.isFinite(val) || val <= 0) {
        setError(t("Enter a valid payment amount greater than 0.", "សូមបញ្ចូលចំនួនប្រាក់ធំជាង 0។"));
        return;
      }
      if (currency === "KHR" && !Number.isInteger(val)) {
        setError(t("KHR payment amounts must be whole numbers.", "ចំនួនប្រាក់ KHR ត្រូវតែជាចំនួនគត់។"));
        return;
      }
      if (currency === "USD" && Math.abs(val * 100 - Math.round(val * 100)) > 0.000001) {
        setError(t("USD amounts can have at most 2 decimal places.", "ចំនួនប្រាក់ USD អាចមានទសភាគអតិបរមា 2 ខ្ទង់។"));
        return;
      }
    }

    if (draftTotal > remaining + 0.000001) {
      setError(
        t(
          `Payment total exceeds remaining balance (${money(remaining)}).`,
          `ប្រាក់បង់សរុបលើសពីប្រាក់នៅសល់ (${money(remaining)})។`,
        ),
      );
      return;
    }

    setBusy(true);
    setError("");
    try {
      if (ledgerMode === "ledger") {
        const { error: rpcErr } = await client.rpc("record_purchase_payments", {
          p_order_id: order.id,
          p_payments: drafts.map((p) => ({
            id: p.id,
            method: p.method,
            amount: Number(p.amount),
            reference: p.reference.trim() || null,
          })),
        });
        if (rpcErr) throw rpcErr;
      } else {
        // Direct fallback on purchase_orders table
        const newPaidTotal = paid + draftTotal;
        const nextStatus = newPaidTotal >= total ? "paid" : newPaidTotal > 0 ? "partial" : "unpaid";
        const { error: updErr } = await client
          .from("purchase_orders")
          .update({
            payment_status: nextStatus,
            payment_method: drafts[drafts.length - 1]?.method ?? "cash",
            payment_amount: currency === "KHR" ? Math.round(newPaidTotal) : Math.round(newPaidTotal * 100) / 100,
            payment_currency: currency,
          })
          .eq("id", order.id);
        if (updErr) throw updErr;
      }
      await onSaved();
      onClose();
    } catch (e) {
      setError(
        e && typeof e === "object" && "message" in e
          ? String(e.message)
          : t("Could not save payments. Please try again.", "មិនអាចរក្សាទុកការទូទាត់បានទេ។ សូមព្យាយាមម្តងទៀត។"),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="poBackdrop" onClick={() => !busy && onClose()}>
      <div
        className="poPicker purchasePaymentDialog"
        role="dialog"
        aria-modal="true"
        aria-label={t("Purchase payments", "ការទូទាត់ការទិញ")}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape" && !busy) onClose();
        }}
      >
        <div className="poEditorHeading">
          <div>
            <h2>{t("Purchase payments", "ការទូទាត់ការទិញ")}</h2>
            <small>
              PO {order.id.slice(0, 8)} {order.supplier ? `· ${order.supplier}` : ""}
            </small>
          </div>
          <button
            type="button"
            className="poEditorClose"
            disabled={busy}
            aria-label={t("Close payment", "បិទការទូទាត់")}
            onClick={onClose}
          >
            <span aria-hidden="true">×</span>
            <span>{t("Close", "បិទ")}</span>
          </button>
        </div>

        <div className="purchasePaymentContent">
          <div className="poSummary">
            <span>
              {t("Total", "សរុប")} <b>{dualMoney(total)}</b>
            </span>
            <span>
              {t("Paid", "បានបង់")} <b>{dualMoney(paid)}</b>
            </span>
            <strong>
              {t("Balance", "នៅសល់")} <b>{dualMoney(remaining)}</b>
            </strong>
          </div>

          {ledgerMode === "direct" && !loading && (
            <p className="poHint" style={{ background: "#fff8df", borderRadius: 10, padding: "8px 10px", color: "#7c5812" }}>
              {t(
                "Using quick payment mode (apply migration 0018 to enable multi-payment ledger history).",
                "កំពុងប្រើរបៀបបង់ប្រាក់រហ័ស។",
              )}
            </p>
          )}

          {loading && <p>{t("Loading payments…", "កំពុងផ្ទុកការទូទាត់…")}</p>}

          {!!history.length && (
            <div>
              <h3>{t("Payment history", "ប្រវត្តិការទូទាត់")}</h3>
              {history.map((p) => (
                <div className="purchasePaymentHistory" key={p.id}>
                  <span>
                    {methods.find((m) => m.value === p.method)?.label ?? p.method} ·{" "}
                    {new Date(p.created_at).toLocaleString(locale === "km" ? "km-KH" : "en")}
                    {p.reference ? ` · ${p.reference}` : ""}
                  </span>
                  <strong>{dualMoney(Number(p.amount))}</strong>
                </div>
              ))}
            </div>
          )}

          {!loading && total <= 0 && (
            <p role="alert" className="alert warn">
              {t("This order has a 0 total. Edit the order and enter item prices before recording payment.", "ការបញ្ជាទិញនេះមានតម្លៃសរុប 0។ សូមបញ្ចូលតម្លៃទំនិញជាមុន។")}
            </p>
          )}

          {!loading && total > 0 && remaining === 0 && (
            <p style={{ margin: 0, padding: "10px 12px", borderRadius: 12, background: "#e9f9f1", color: "#156c48", fontWeight: 650 }}>
              {t("This order is fully paid.", "ការបញ្ជាទិញនេះបានបង់រួចរាល់ហើយ។")}
            </p>
          )}

          {!loading && remaining > 0 && (
            <>
              <h3>{t("Add payments", "បន្ថែមការទូទាត់")}</h3>
              {drafts.map((p, index) => (
                <div className="addonTile" key={p.id}>
                  <div className="poEditorHeading">
                    <strong>
                      {t("Payment", "ការទូទាត់")} {index + 1}
                    </strong>
                    <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      <button
                        type="button"
                        className="miniBtn"
                        disabled={busy}
                        onClick={() => fillRemaining(p.id)}
                      >
                        {t("Pay full", "បង់ទាំងអស់")}
                      </button>
                      {drafts.length > 1 && (
                        <button
                          type="button"
                          className="poRemove"
                          aria-label={t("Remove payment", "លុបការទូទាត់")}
                          disabled={busy}
                          onClick={() => setDrafts((current) => current.filter((x) => x.id !== p.id))}
                        >
                          ×
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="fieldRow">
                    {t("Payment type", "ប្រភេទការទូទាត់")}
                    <PosSelect
                      label={t("Payment type", "ប្រភេទការទូទាត់")}
                      value={p.method}
                      placeholder={t("Type", "ប្រភេទ")}
                      options={methods}
                      onChange={(method) => update(p.id, { method })}
                    />
                  </div>
                  <label className="fieldRow">
                    {t("Amount", "ចំនួន")} ({currency})
                    <input
                      type="number"
                      min={currency === "KHR" ? 1 : 0.01}
                      step={currency === "KHR" ? 1 : 0.01}
                      placeholder={String(remaining)}
                      value={p.amount}
                      onChange={(e) => {
                        update(p.id, { amount: e.target.value });
                        if (error) setError("");
                      }}
                    />
                  </label>
                  <label className="fieldRow">
                    {t("Reference (optional)", "លេខយោង (មិនចាំបាច់)")}
                    <input value={p.reference} onChange={(e) => update(p.id, { reference: e.target.value })} />
                  </label>
                </div>
              ))}
              {ledgerMode === "ledger" && (
                <button
                  type="button"
                  className="secondaryBtn"
                  disabled={busy}
                  onClick={() => setDrafts((current) => [...current, newDraft()])}
                >
                  {t("+ Add payment", "+ បន្ថែមការទូទាត់")}
                </button>
              )}
              <p style={{ margin: 0, fontSize: "0.86rem", color: "#5b4677" }}>
                {t("Remaining after payment", "ប្រាក់នៅសល់ក្រោយបង់")}:{" "}
                <strong>{dualMoney(Math.max(0, remaining - draftTotal))}</strong>
              </p>
            </>
          )}

          {error && (
            <p role="alert" className="alert warn" style={{ margin: 0 }}>
              {error}
            </p>
          )}
        </div>

        <div className="poActions">
          <button type="button" className="secondaryBtn" disabled={busy} onClick={onClose}>
            {t("Close", "បិទ")}
          </button>
          {!loading && remaining > 0 && (
            <button
              type="button"
              className="primaryBtn"
              disabled={busy || !drafts.length}
              onClick={() => void save()}
            >
              {busy ? t("Saving…", "កំពុងរក្សាទុក…") : t("Save payments", "រក្សាទុកការទូទាត់")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
