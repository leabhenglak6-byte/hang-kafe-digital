"use client";

import { useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "../lib/supabase";

export type OrderFlowStep = "waiting" | "preparing" | "ready" | "served";

export interface OrderFlowSettings {
  waiting: boolean;
  preparing: boolean;
  ready: boolean;
  served: boolean;
  cancelled: boolean;
}

export const ALL_FLOW_STEPS: readonly OrderFlowStep[] = ["waiting", "preparing", "ready", "served"];

export const DEFAULT_ORDER_FLOW_SETTINGS: OrderFlowSettings = {
  waiting: true,
  preparing: true,
  ready: true,
  served: true,
  cancelled: true,
};

function storageKey(businessId: string): string {
  return `hangkafe:order-flow:${businessId}`;
}

export function parseOrderFlowSettings(value: unknown): OrderFlowSettings {
  const parsed = value && typeof value === "object" ? (value as Partial<OrderFlowSettings>) : {};
  const merged: OrderFlowSettings = {
    waiting: parsed.waiting !== false,
    preparing: parsed.preparing !== false,
    ready: parsed.ready !== false,
    served: parsed.served !== false,
    cancelled: parsed.cancelled !== false,
  };
  // Ensure at least one step stays active
  if (!ALL_FLOW_STEPS.some((s) => merged[s])) {
    merged.waiting = true;
    merged.served = true;
  }
  return merged;
}

export function loadOrderFlowSettings(businessId: string): OrderFlowSettings {
  if (typeof window === "undefined" || !businessId) return DEFAULT_ORDER_FLOW_SETTINGS;
  try {
    const raw = window.localStorage.getItem(storageKey(businessId));
    if (!raw) return DEFAULT_ORDER_FLOW_SETTINGS;
    return parseOrderFlowSettings(JSON.parse(raw));
  } catch {
    return DEFAULT_ORDER_FLOW_SETTINGS;
  }
}

export function cacheOrderFlowSettings(businessId: string, settings: OrderFlowSettings): void {
  if (typeof window === "undefined" || !businessId) return;
  try {
    window.localStorage.setItem(storageKey(businessId), JSON.stringify(settings));
    window.dispatchEvent(new CustomEvent("hangkafe:order-flow-updated", { detail: { businessId, settings } }));
  } catch {
    // ignore storage quota errors
  }
}

export async function saveOrderFlowSettings(
  businessId: string,
  settings: OrderFlowSettings,
): Promise<{ ok: true; synced: true } | { ok: true; synced: false; error: string }> {
  const normalized = parseOrderFlowSettings(settings);
  cacheOrderFlowSettings(businessId, normalized);
  const client = getSupabaseBrowserClient();
  if (!client || !businessId) {
    return { ok: true, synced: false, error: "Supabase client unavailable. Saved locally on this device." };
  }
  const { error } = await client
    .from("businesses")
    .update({ order_flow_settings: normalized })
    .eq("id", businessId)
    .select("order_flow_settings")
    .single();
  if (error) {
    return {
      ok: true,
      synced: false,
      error: `${error.message} — Apply supabase/migrations/0027_order_flow_settings.sql to sync across all devices.`,
    };
  }
  return { ok: true, synced: true };
}

export function getEnabledFlowSteps(settings: OrderFlowSettings): OrderFlowStep[] {
  const list = ALL_FLOW_STEPS.filter((step) => settings[step]);
  return list.length > 0 ? list : ["waiting", "served"];
}

export function useOrderFlowSettings(businessId: string): OrderFlowSettings {
  const [settings, setSettings] = useState<OrderFlowSettings>(() =>
    typeof window !== "undefined" ? loadOrderFlowSettings(businessId) : DEFAULT_ORDER_FLOW_SETTINGS,
  );

  useEffect(() => {
    let active = true;
    setSettings(loadOrderFlowSettings(businessId));

    const client = getSupabaseBrowserClient();
    const loadRemote = async () => {
      if (!client || !businessId) return;
      const { data, error } = await client
        .from("businesses")
        .select("order_flow_settings")
        .eq("id", businessId)
        .single();
      if (!active || error || !data?.order_flow_settings) return;
      const remote = parseOrderFlowSettings(data.order_flow_settings);
      setSettings(remote);
      try {
        window.localStorage.setItem(storageKey(businessId), JSON.stringify(remote));
      } catch {
        // ignore storage quota errors
      }
    };

    void loadRemote();
    const timer = window.setInterval(() => void loadRemote(), 15000);
    const onFocus = () => void loadRemote();
    const onUpdate = (e: Event) => {
      const detail = (e as CustomEvent<{ businessId: string; settings: OrderFlowSettings }>).detail;
      if (detail?.businessId === businessId) setSettings(detail.settings);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === storageKey(businessId)) setSettings(loadOrderFlowSettings(businessId));
    };

    window.addEventListener("focus", onFocus);
    window.addEventListener("hangkafe:order-flow-updated", onUpdate);
    window.addEventListener("storage", onStorage);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("hangkafe:order-flow-updated", onUpdate);
      window.removeEventListener("storage", onStorage);
    };
  }, [businessId]);

  return settings;
}
