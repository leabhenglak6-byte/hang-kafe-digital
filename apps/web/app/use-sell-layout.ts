"use client";
import { useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "../lib/supabase";
import { DEFAULT_SELL_LAYOUT, parseSellLayout } from "./sell-layout-settings";

export function useSellLayout(businessId: string) {
  const [settings, setSettings] = useState(DEFAULT_SELL_LAYOUT);
  useEffect(() => {
    let active = true;
    const client = getSupabaseBrowserClient();
    if (!client) return;
    const load = async () => {
      const { data, error } = await client.from("businesses").select("sell_layout_settings").eq("id", businessId).single();
      if (active && !error) setSettings(parseSellLayout(data?.sell_layout_settings));
    };
    setSettings(DEFAULT_SELL_LAYOUT);
    void load();
    const timer = window.setInterval(() => void load(), 15000);
    const focus = () => void load();
    window.addEventListener("focus", focus);
    window.addEventListener("sell-layout-updated", focus);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("focus", focus);
      window.removeEventListener("sell-layout-updated", focus); };
  }, [businessId]);
  return settings;
}
