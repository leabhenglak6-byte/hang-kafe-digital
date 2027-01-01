"use client";
import { useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "../lib/supabase";
import { useSellLayout } from "./use-sell-layout";
import type { SellLayoutSettings } from "./sell-layout-settings";

export function SellLayoutSettingsCard({ businessId, onNotice, onError }: {
  businessId: string; onNotice: (message: string) => void; onError: (message: string) => void;
}) {
  const saved = useSellLayout(businessId);
  const key = JSON.stringify(saved);
  const [draft, setDraft] = useState<SellLayoutSettings>(saved);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setDraft(JSON.parse(key) as SellLayoutSettings); }, [key]);
  const save = async () => {
    const client = getSupabaseBrowserClient();
    if (!client) return;
    setBusy(true);
    try {
      const { error } = await client.from("businesses").update({ sell_layout_settings: draft })
        .eq("id", businessId).select("sell_layout_settings").single();
      if (error) throw error;
      window.dispatchEvent(new Event("sell-layout-updated"));
      onNotice("Sell layout saved."); onError("");
    } catch (error) {
      onError(error instanceof Error ? error.message : "Could not save sell layout. Apply migration 0011 first.");
    } finally { setBusy(false); }
  };
  return <section className="card">
    <h2>Sell layout</h2>
    <label className="sellSettingToggle"><input type="checkbox" checked={draft.showCategoryIcons}
      onChange={e => setDraft({ ...draft, showCategoryIcons: e.target.checked })}/> Show category icons</label>
    <div className="fieldRow"><label htmlFor="sell-category-mode">Category behavior</label>
      <select id="sell-category-mode" value={draft.categoryMode}
        onChange={e => setDraft({ ...draft, categoryMode: e.target.value as SellLayoutSettings["categoryMode"] })}>
        <option value="filter">Filter products when tapped</option>
        <option value="sections">Scroll to category section</option>
      </select>
    </div>
    <label className="sellSettingToggle"><input type="checkbox" checked={draft.enableDiscounts}
      onChange={e => setDraft({ ...draft, enableDiscounts: e.target.checked })}/> Allow discounts at checkout and on individual items</label>
    <button type="button" className="primaryBtn" disabled={busy} onClick={() => void save()}>Save sell layout</button>
  </section>;
}
