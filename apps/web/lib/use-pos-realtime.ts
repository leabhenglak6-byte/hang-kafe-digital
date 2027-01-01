"use client";

import { useEffect, useRef, useState } from "react";
import { getSupabaseBrowserClient } from "./supabase";

export type RealtimeStatus = "connecting" | "live" | "offline";
const BUSINESS_TABLES = ["sales", "held_orders", "dining_tables", "ingredient_stock",
  "inventory_levels", "products", "categories", "ingredients", "product_recipes",
  "product_sizes", "product_size_recipes", "add_ons", "payment_types", "purchase_orders"] as const;

export function usePosRealtime(businessId: string | undefined, onChange: () => void): RealtimeStatus {
  const callback = useRef(onChange);
  const [status, setStatus] = useState<RealtimeStatus>("connecting");
  useEffect(() => { callback.current = onChange; }, [onChange]);
  useEffect(() => {
    const client = getSupabaseBrowserClient();
    if (!client || !businessId) { setStatus("offline"); return; }
    let active = true;
    let connected = false;
    let pending: number | undefined;
    const refresh = () => {
      if (!active) return;
      if (pending !== undefined) window.clearTimeout(pending);
      pending = window.setTimeout(() => { if (active) callback.current(); }, 350);
    };
    let channel = client.channel(`pos-${businessId}-${crypto.randomUUID()}`);
    for (const table of BUSINESS_TABLES) {
      channel = channel.on("postgres_changes", {
        event: "*", schema: "public", table, filter: `business_id=eq.${businessId}`,
      }, refresh);
    }
    setStatus("connecting");
    channel.subscribe(state => {
      if (!active) return;
      connected = state === "SUBSCRIBED";
      setStatus(connected ? "live" : state === "CHANNEL_ERROR" || state === "TIMED_OUT" || state === "CLOSED" ? "offline" : "connecting");
      if (connected) refresh();
    });
    const visible = () => { if (document.visibilityState === "visible") refresh(); };
    const timer = window.setInterval(() => { if (!connected && document.visibilityState === "visible") refresh(); }, 30000);
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("online", refresh);
    return () => {
      active = false;
      if (pending !== undefined) window.clearTimeout(pending);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("online", refresh);
      void client.removeChannel(channel);
    };
  }, [businessId]);
  return status;
}
