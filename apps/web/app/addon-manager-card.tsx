"use client";
import { useEffect, useState } from "react";
import type { Currency } from "@pos/shared";
import type { AddonGroupType, AddonRow } from "./product-editor";
import { PosCheck, PosSelect } from "./pos-controls";

const groups = [{ value: "extra_shot", label: "Extra shot" }, { value: "milk", label: "Milk" }, { value: "topping", label: "Topping" }];
type Patch = Partial<{ name: string; group_type: AddonGroupType; extra_amount: number; is_enabled: boolean }>;
const display = (n: number, currency: Currency) => currency === "USD" ? (n / 100).toFixed(2) : String(n);
const minor = (s: string, currency: Currency) => Math.round(Number(s) * (currency === "USD" ? 100 : 1));

function AddonTile({ row, currency, busy, update, remove }: {
  row: AddonRow; currency: Currency; busy: boolean; update: (id: string, patch: Patch) => Promise<void>; remove: (id: string) => Promise<void>;
}) {
  const [name, setName] = useState(row.name);
  const [group, setGroup] = useState(row.group_type);
  const [price, setPrice] = useState(display(row.extra_amount, currency));
  const [enabled, setEnabled] = useState(row.is_enabled);
  const valid = name.trim() && price.trim() !== "" && Number.isFinite(Number(price)) && Number(price) >= 0;
  const dirty = name.trim() !== row.name || group !== row.group_type || enabled !== row.is_enabled || minor(price, currency) !== row.extra_amount;
  useEffect(() => { setName(row.name); setGroup(row.group_type); setPrice(display(row.extra_amount, currency)); setEnabled(row.is_enabled); },
    [row.name, row.group_type, row.extra_amount, row.is_enabled, currency]);
  return <article className="addonTile">
    <div className="addonTileHead"><div><strong>{row.name}</strong><small>{groups.find(g => g.value === row.group_type)?.label}</small></div>
      <div className="addonShow"><span>{enabled ? "Shown" : "Hidden"}</span><PosCheck checked={enabled} onChange={setEnabled} label={"Show " + row.name}/></div></div>
    <div className="addonFields">
      <label className="fieldRow">Name<input value={name} onChange={e => setName(e.target.value)}/></label>
      <div className="fieldRow">Type<PosSelect label={"Type for " + row.name} placeholder="Type" value={group} options={groups}
        onChange={v => setGroup(v as AddonGroupType)}/></div>
      <label className="fieldRow">Extra price ({currency === "USD" ? "$" : "៛"})<input type="number" min="0" step={currency === "USD" ? ".01" : "1"}
        value={price} onChange={e => setPrice(e.target.value)}/></label>
    </div>
    <div className="addonTileActions"><button type="button" className="miniBtn danger" disabled={busy}
      onClick={() => { if (window.confirm("Delete " + row.name + "?")) void remove(row.id); }}>Delete</button>
      <button type="button" className="primaryBtn" disabled={busy || !dirty || !valid}
        onClick={() => void update(row.id, { name: name.trim(), group_type: group, extra_amount: minor(price, currency), is_enabled: enabled })}>Save changes</button></div>
    {dirty && <small className="addonPending">Unsaved changes</small>}
  </article>;
}

export function AddonManagerCard({ currency, rows, schemaReady, busy, onCreate, onUpdate, onDelete, onSeedDefaults }: {
  currency: Currency; rows: AddonRow[]; schemaReady: boolean; busy: boolean;
  onCreate: (input: { name: string; groupType: AddonGroupType; extraAmount: number; isEnabled: boolean }) => Promise<void>;
  onUpdate: (id: string, patch: Patch) => Promise<void>; onDelete: (id: string) => Promise<void>; onSeedDefaults: () => Promise<void>;
}) {
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [group, setGroup] = useState<AddonGroupType>("topping");
  const [price, setPrice] = useState("0");
  const [enabled, setEnabled] = useState(true);
  const [submittedName, setSubmittedName] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (submittedName && rows.some(r => r.name === submittedName)) {
      setAdding(false); setName(""); setPrice("0"); setEnabled(true); setSubmittedName("");
    }
  }, [rows, submittedName]);
  const valid = name.trim() && price.trim() !== "" && Number.isFinite(Number(price)) && Number(price) >= 0;
  return <section className="addonManager">
    <div className="addonManagerHead"><div><h2>Add-ons</h2><p>Change Show, then save each card to update the Sell popup.</p></div>
      {schemaReady && <button type="button" className="primaryBtn" onClick={() => setAdding(v => !v)}>{adding ? "Close" : "+ Add add-on"}</button>}</div>
    {!schemaReady ? <p role="alert">Run migration 0004_add_ons.sql to enable add-ons.</p> : <>
      {adding && <form className="addonTile" onSubmit={async e => {
        e.preventDefault(); if (!valid || busy) return;
        if (rows.some(r => r.name.toLowerCase() === name.trim().toLowerCase())) { setMessage("An add-on with this name already exists."); return; }
        setMessage("");
        setSubmittedName(name.trim());
        await onCreate({ name: name.trim(), groupType: group, extraAmount: minor(price, currency), isEnabled: enabled });
      }}>
        <div className="addonTileHead"><strong>New add-on</strong><div className="addonShow"><span>Show in Sell</span>
          <PosCheck checked={enabled} onChange={setEnabled} label="Show new add-on"/></div></div>
        <div className="addonFields"><label className="fieldRow">Name<input value={name} onChange={e => setName(e.target.value)} required/></label>
          <div className="fieldRow">Type<PosSelect label="Add-on type" placeholder="Type" value={group} options={groups} onChange={v => setGroup(v as AddonGroupType)}/></div>
          <label className="fieldRow">Extra price ({currency})<input type="number" min="0" step=".01" value={price} onChange={e => setPrice(e.target.value)}/></label></div>
        <button type="submit" className="primaryBtn" disabled={busy || !valid}>Add add-on</button>
        {message && <p role="alert">{message}</p>}
      </form>}
      <input className="addonSearch" type="search" placeholder="Search add-ons…" value={search} onChange={e => setSearch(e.target.value)}/>
      {!rows.length && <button type="button" className="secondaryBtn" disabled={busy} onClick={() => void onSeedDefaults()}>Load default add-ons</button>}
      <div className="addonGrid">{rows.filter(r => (r.name + " " + r.group_type).toLowerCase().includes(search.trim().toLowerCase())).map(row =>
        <AddonTile key={row.id} row={row} currency={currency} busy={busy} update={onUpdate} remove={onDelete}/>)}</div>
      {!!rows.length && !rows.some(r => (r.name + " " + r.group_type).toLowerCase().includes(search.trim().toLowerCase())) && <p>No matching add-ons.</p>}
    </>}
  </section>;
}
