"use client";

import { useCallback, useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "../lib/supabase";
import { WorkspaceIcon } from "./workspace-icon";

type RequestRow = { id: string; items: { name: string; size: string | null; quantity: number }[];
  total_khr: number; note: string | null; created_at: string; dining_tables: { name: string } | null };

export function MenuRequestQueue({ businessId, branchId, onReviewed }: {
  businessId: string; branchId: string; onReviewed: () => Promise<void>;
}) {
  const [rows, setRows] = useState<RequestRow[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    const client = getSupabaseBrowserClient();
    if (!client) return;
    const { data, error: loadError } = await client.from("menu_requests")
      .select("id,items,total_khr,note,created_at,dining_tables(name)")
      .eq("business_id", businessId).eq("branch_id", branchId).eq("status", "pending").order("created_at");
    if (!loadError) setRows((data ?? []) as unknown as RequestRow[]);
  }, [businessId, branchId]);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 15000);
    return () => window.clearInterval(timer);
  }, [load]);
  const review = async (id: string, accept: boolean) => {
    const client = getSupabaseBrowserClient();
    if (!client || busy) return;
    setBusy(id); setError("");
    try {
      const { error: reviewError } = await client.rpc("review_menu_request", { p_request_id: id, p_accept: accept });
      if (reviewError) throw reviewError;
      await load();
      if (accept) await onReviewed();
    } catch (e) { setError((e as { message?: string }).message || "Could not review the request."); }
    finally { setBusy(""); }
  };
  if (!rows.length && !error) return null;
  return <details className="menuRequestQueue" open>
    <summary><WorkspaceIcon name="orders" size={18}/> Customer menu requests <b>{rows.length}</b></summary>
    {error && <p role="alert">{error}</p>}
    <div className="menuRequestList">{rows.map(row => <article key={row.id}>
      <strong>Table {row.dining_tables?.name ?? "—"} · {Number(row.total_khr).toLocaleString("en-US")} ៛</strong>
      <p>{row.items.map(item => `${item.quantity} × ${item.name}${item.size ? " " + item.size : ""}`).join(" · ")}</p>
      {row.note && <p>Note: {row.note}</p>}
      <div><button disabled={Boolean(busy)} onClick={() => void review(row.id, false)}>Decline</button>
        <button disabled={Boolean(busy)} onClick={() => void review(row.id, true)}>Accept order</button></div>
    </article>)}</div>
  </details>;
}
