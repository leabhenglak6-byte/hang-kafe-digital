"use client";

import { useEffect, useState } from "react";
import * as QRCode from "qrcode";
import { getSupabaseBrowserClient } from "../lib/supabase";

type Table = { id: string; name: string; group_name: string; branch_id: string };
type Branch = { id: string; name: string };

export function PublicMenuSettingsCard({ businessId, slug, branches, branchId, onNotice, onError, onSaved }: {
  businessId: string; slug: string; branches: Branch[]; branchId: string;
  onNotice: (message: string) => void; onError: (message: string) => void; onSaved: () => Promise<void>;
}) {
  const [enabled, setEnabled] = useState(false);
  const [draftSlug, setDraftSlug] = useState(slug);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tables, setTables] = useState<Table[]>([]);
  const [selectedBranch, setSelectedBranch] = useState(branchId);
  const [tableId, setTableId] = useState("");
  const [origin, setOrigin] = useState("");
  const [qr, setQr] = useState("");
  const base = (process.env.NEXT_PUBLIC_MENU_BASE_DOMAIN ?? "").trim().toLowerCase().replace(/^\.+|\.+$/g, "");
  const subdomain = Boolean(base && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(slug) && !["www", "app", "pos", "api", "admin"].includes(slug));
  const menuUrl = subdomain ? `https://${slug}.${base}` : origin ? `${origin}/menu/${encodeURIComponent(slug)}` : "";
  const tableUrl = menuUrl && tableId ? (subdomain ? `${menuUrl}/t/${tableId}` : `${menuUrl}?table=${tableId}`) : "";
  useEffect(() => { setOrigin(window.location.origin); }, []);
  useEffect(() => { setDraftSlug(slug); }, [slug]);
  useEffect(() => {
    let active = true;
    const client = getSupabaseBrowserClient();
    if (!client) return;
    void Promise.all([
      client.from("businesses").select("public_menu_enabled").eq("id", businessId).single(),
      client.from("dining_tables").select("id,name,group_name,branch_id").eq("business_id", businessId).eq("is_active", true).order("group_name").order("name"),
    ]).then(([business, tableRows]) => {
      if (!active) return;
      if (business.error || tableRows.error) { onError("Apply migration 0026_public_table_menu.sql to enable the menu."); return; }
      setEnabled(Boolean(business.data?.public_menu_enabled)); setTables((tableRows.data ?? []) as Table[]); setReady(true);
    });
    return () => { active = false; };
  }, [businessId, onError]);
  useEffect(() => {
    let active = true;
    setQr("");
    if (tableUrl) void QRCode.toDataURL(tableUrl, { width: 360, margin: 2, errorCorrectionLevel: "M" })
      .then(data => { if (active) setQr(data); }).catch(() => { if (active) onError("Could not generate QR code."); });
    return () => { active = false; };
  }, [tableUrl, onError]);
  const save = async () => {
    const client = getSupabaseBrowserClient();
    if (!client) return;
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(draftSlug) || ["www", "app", "pos", "api", "admin"].includes(draftSlug)) {
      onError("Use a unique address of up to 63 lowercase letters, numbers or hyphens. Reserved addresses cannot be used."); return;
    }
    setBusy(true);
    const { error } = await client.from("businesses").update({ public_menu_enabled: enabled, slug: draftSlug }).eq("id", businessId);
    setBusy(false);
    if (error) onError(error.message); else { onNotice("E-menu settings saved."); await onSaved(); }
  };
  return <section className="card menuSettings">
    <h2>Customer e-menu</h2>
    <p className="subtitle">Share your menu and print a QR code for each table. Staff review incoming orders in Cashier POS.</p>
    {!ready ? <p>Loading menu settings…</p> : <>
      <label className="telegramEnabledToggle"><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)}/> Enable public menu</label>
      <label className="fieldRow">Business address name
        <input value={draftSlug} onChange={e => setDraftSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))} maxLength={63}/>
      </label>
      {draftSlug !== slug && <p className="telegramSecretHint">Changing the address makes existing menu links and printed QR codes stop working. Download new codes after saving.</p>}
      <button type="button" className="primaryBtn" disabled={busy} onClick={() => void save()}>Save menu settings</button>
      <p><strong>Business address</strong><br/>{menuUrl && <a href={menuUrl} target="_blank" rel="noreferrer">{menuUrl}</a>}</p>
      {!subdomain && <p className="telegramSecretHint">Set NEXT_PUBLIC_MENU_BASE_DOMAIN to your domain during the web build to use business subdomains. Localhost links only work on the same computer.</p>}
      <label className="fieldRow">Branch<select value={selectedBranch} onChange={e => { setSelectedBranch(e.target.value); setTableId(""); }}>
        <option value="">Choose branch</option>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select></label>
      <label className="fieldRow">Table<select value={tableId} onChange={e => setTableId(e.target.value)}>
        <option value="">Choose table</option>{tables.filter(t => t.branch_id === selectedBranch).map(t =>
          <option key={t.id} value={t.id}>{t.group_name} · {t.name}</option>)}
      </select></label>
      {qr && <div className="menuQr"><img src={qr} alt="Table menu QR code"/>
        <a className="primaryBtn" href={qr} download={`menu-${slug}-${tableId}.png`}>Download QR</a>
        <a href={tableUrl} target="_blank" rel="noreferrer">Open table menu</a></div>}
    </>}
  </section>;
}
