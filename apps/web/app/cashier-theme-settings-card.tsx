"use client";

import { useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "../lib/supabase";
import { useSetCashierTheme } from "./cashier-theme";

const COLORS = [
  { color: "#68459f", name: "Lavender" },
  { color: "#27845b", name: "Cafe green" },
  { color: "#3975c6", name: "Blue" },
  { color: "#d06b47", name: "Terracotta" },
  { color: "#bd4f79", name: "Rose" },
  { color: "#3b8189", name: "Teal" },
] as const;

export function CashierThemeSettingsCard({ businessId, onError, onNotice }: {
  businessId: string;
  onError: (message: string) => void;
  onNotice: (message: string) => void;
}) {
  const setCashierTheme = useSetCashierTheme();
  const [selected, setSelected] = useState<string>(COLORS[0].color);
  const [saved, setSaved] = useState<string>(COLORS[0].color);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const client = getSupabaseBrowserClient();
      if (!client) return;
      const { data, error } = await client.from("businesses").select("cashier_theme_color").eq("id", businessId).single();
      if (!active || error || !/^#[0-9a-fA-F]{6}$/.test(data?.cashier_theme_color ?? "")) return;
      setSelected(data.cashier_theme_color); setSaved(data.cashier_theme_color); setCashierTheme(data.cashier_theme_color);
    };
    void load();
    return () => { active = false; };
  }, [businessId, setCashierTheme]);

  const choose = (color: string) => { setSelected(color); setCashierTheme(color); };
  const save = async () => {
    const client = getSupabaseBrowserClient();
    if (!client) return;
    setSaving(true);
    const { data, error } = await client.from("businesses").update({ cashier_theme_color: selected })
      .eq("id", businessId).select("cashier_theme_color").single();
    setSaving(false);
    if (error || data?.cashier_theme_color !== selected) {
      onError(error?.message ?? "Could not verify saved theme. Run migration 0022 first."); return;
    }
    setSaved(selected); onNotice("Cashier theme saved.");
  };

  return <section className="card cashierThemeSettingsCard">
    <div className="paymentMethodsHeading"><div><h2>Cashier theme color</h2><p>Choose the accent color used on the cashier screens and buttons.</p></div></div>
    <div className="cashierThemeChoices" role="group" aria-label="Cashier theme color">
      {COLORS.map(option => <button type="button" key={option.color} className={selected === option.color ? "selected" : ""}
        aria-pressed={selected === option.color} onClick={() => choose(option.color)}>
        <span style={{ background: option.color }}>{selected === option.color ? "✓" : ""}</span>{option.name}
      </button>)}
    </div>
    <button type="button" className="primaryBtn" disabled={saving || selected === saved} onClick={() => void save()}>
      {saving ? "Saving…" : "Save cashier theme"}
    </button>
  </section>;
}
