"use client";

import { useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "../lib/supabase";
import { PosCheck } from "./pos-controls";

const METHODS = [
  { code: "cash", label: "Cash" },
  { code: "khqr", label: "KHQR" },
  { code: "card", label: "Card" },
  { code: "bank_transfer", label: "Bank Transfer" },
  { code: "store_credit", label: "Store Credit" },
] as const;

type MethodCode = (typeof METHODS)[number]["code"];
type MethodSetting = { code: MethodCode; label: string; is_enabled: boolean };

function mergeMethods(rows: MethodSetting[]): MethodSetting[] {
  return METHODS.map((method, index) => {
    const saved = rows.find((row) => row.code === method.code);
    return saved ?? { ...method, is_enabled: rows.length === 0 && index < 3 };
  });
}

export function PaymentTypesSettingsCard({ businessId, onNotice, onError }: {
  businessId: string;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}) {
  const [methods, setMethods] = useState<MethodSetting[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoaded(false);
      const client = getSupabaseBrowserClient();
      if (!client) {
        onError("Supabase is not configured.");
        return;
      }
      const { data, error } = await client.from("payment_types")
        .select("code,label,is_enabled")
        .eq("business_id", businessId);
      if (!active) return;
      if (error) {
        onError(error.message);
        return;
      }
      setMethods(mergeMethods((data ?? []) as MethodSetting[]));
      setLoaded(true);
    };
    void load();
    return () => { active = false; };
  }, [businessId, onError]);

  const save = async () => {
    const client = getSupabaseBrowserClient();
    if (!client) {
      onError("Supabase is not configured.");
      return;
    }
    if (methods.some((method) => !method.label.trim() || method.label.trim().length > 60)) {
      onError("Payment labels must contain 1 to 60 characters.");
      return;
    }
    if (!methods.some((method) => method.is_enabled)) {
      onError("Enable at least one payment method.");
      return;
    }
    setSaving(true);
    try {
      const { error } = await client.from("payment_types").upsert(
        methods.map((method, index) => ({
          business_id: businessId,
          code: method.code,
          label: method.label.trim(),
          is_enabled: method.is_enabled,
          sort_order: index,
        })),
        { onConflict: "business_id,code" },
      );
      if (error) {
        onError(error.message);
        return;
      }
      onNotice("Payment methods saved.");
    } catch (error) {
      onError(error instanceof Error ? error.message : "Could not save payment methods.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="card paymentMethodsCard">
      <div className="paymentMethodsHeading"><div><h2>Payment Methods</h2><p>Choose which options appear at checkout.</p></div>
        <span>{methods.filter(method => method.is_enabled).length} enabled</span></div>
      {!loaded ? <p>Payment methods are unavailable or loading.</p> : (
        <>
          {methods.map((method) => (
            <div className={`paymentMethodTile ${method.is_enabled ? "enabled" : ""}`} key={method.code}>
              <div className="paymentMethodTileTop">
                <PosCheck checked={method.is_enabled} label={`Enable ${method.label}`} onChange={enabled => setMethods(current => current.map(item =>
                  item.code === method.code ? { ...item, is_enabled: enabled } : item))}/>
                <div className="paymentMethodIdentity"><strong>{METHODS.find((item) => item.code === method.code)?.label}</strong><small>{method.code.replaceAll("_", " ")}</small></div>
                <span className={`paymentMethodState ${method.is_enabled ? "on" : "off"}`}>{method.is_enabled ? "Enabled" : "Off"}</span>
              </div>
              <label className="paymentMethodLabel">Checkout label
                <input aria-label={`${method.code} checkout label`} value={method.label} maxLength={60} disabled={saving}
                  onChange={(event) => setMethods((current) => current.map((item) =>
                    item.code === method.code ? { ...item, label: event.target.value } : item))} />
              </label>
            </div>
          ))}
          <button type="button" className="primaryBtn paymentMethodsSave" disabled={saving} onClick={() => void save()}>
            {saving ? "Saving..." : "Save Payment Methods"}
          </button>
        </>
      )}
    </section>
  );
}
