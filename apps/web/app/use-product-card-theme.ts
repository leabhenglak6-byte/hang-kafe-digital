"use client";

import { useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "../lib/supabase";
import { isProductCardTheme, type ProductCardTheme } from "./product-card-theme";

export function useProductCardTheme(businessId: string, enabled = true) {
  const [theme, setTheme] = useState<ProductCardTheme>("pastel");
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const client = getSupabaseBrowserClient();
    if (!client) return;
    const refresh = async () => {
      const { data, error } = await client.from("businesses")
        .select("product_card_theme").eq("id", businessId).single();
      if (active && !error && isProductCardTheme(data?.product_card_theme)) setTheme(data.product_card_theme);
    };
    setTheme("pastel");
    void refresh();
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(onVisible, 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [businessId, enabled]);
  return [theme, setTheme] as const;
}
