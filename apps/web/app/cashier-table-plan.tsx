"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { Locale } from "@pos/shared";
import type { DiningTableRow } from "./table-management";
import type { OrderCardRow } from "./cafe-pos-screen";
import { cashierText } from "./cashier-language";
import { WorkspaceIcon } from "./workspace-icon";

export function tableNumber(name: string): number | null {
  const match = /^(?:(?:table|stand|t)\s*#?\s*)?(\d+)$/i.exec(name.trim());
  return match ? Number(match[1]) : null;
}

export type TableLayoutUpdate = {
  id: string; pos_x: number; pos_y: number; group_name: string;
  seats: number; shape: DiningTableRow["shape"];
  layout_width: number | null; layout_height: number | null;
};

function tableSize(table: Pick<DiningTableRow, "seats" | "shape" | "layout_width" | "layout_height">) {
  const tier = table.seats > 8 ? 2 : table.seats > 4 ? 1 : 0;
  return {
    width: table.layout_width ?? (table.shape === "rect" ? [78, 90, 104][tier] : [52, 60, 70][tier]),
    height: table.layout_height ?? (table.shape === "rect" ? [40, 44, 50][tier] : [52, 60, 70][tier]),
  };
}

function TableChairs({ width, height, seats, shape }: {
  width: number; height: number; seats: number; shape: DiningTableRow["shape"];
}) {
  const count = Math.max(1, Math.min(20, seats));
  const gap = 5;
  const perimeter = 2 * (width + height);
  const chairs = Array.from({ length: count }, (_, i) => {
    if (shape === "round") {
      const angle = (i / count) * Math.PI * 2 - Math.PI / 2;
      return {
        x: width / 2 + (width / 2 + gap) * Math.cos(angle),
        y: height / 2 + (height / 2 + gap) * Math.sin(angle),
        rotation: angle * 180 / Math.PI + 90,
      };
    }
    const d = ((i + 0.5) / count) * perimeter;
    if (d < width) return { x: d, y: -gap, rotation: 0 };
    if (d < width + height) return { x: width + gap, y: d - width, rotation: 90 };
    if (d < 2 * width + height) return { x: 2 * width + height - d, y: height + gap, rotation: 0 };
    return { x: -gap, y: perimeter - d, rotation: 90 };
  });
  const chairWidth = count > 12 ? 6 : count > 8 ? 8 : 11;
  return <svg className="ctTableChairs" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
    {chairs.map((chair, i) => <rect key={i} x={-chairWidth / 2} y={-2.5} width={chairWidth} height={5}
      rx={2} transform={`translate(${chair.x} ${chair.y}) rotate(${chair.rotation})`}/>)}
  </svg>;
}

function money(amount: number, currency: "KHR" | "USD", rate: number) {
  const safeRate = rate > 0 ? rate : 4100;
  const khr = currency === "USD" ? amount * safeRate / 100 : amount;
  return `${Math.round(khr).toLocaleString("en-US")} ៛ · $${(khr / safeRate).toFixed(2)}`;
}

const KM: Record<string, string> = {
  Free: "ទំនេរ", Busy: "មានភ្ញៀវ", Table: "តុ", Bill: "វិក្កយបត្រ",
  Order: "ការបញ្ជាទិញ", Items: "មុខទំនិញ", Qty: "ចំនួន", Price: "តម្លៃ",
  Total: "សរុប", Paid: "បានទូទាត់", Unverified: "មិនទាន់ផ្ទៀងផ្ទាត់",
  Close: "បិទ", Print: "បោះពុម្ព", "Clear table": "សម្អាតតុ",
  "New order": "ការបញ្ជាទិញថ្មី", "Cancel": "បោះបង់",
  "Confirm clear": "បញ្ជាក់ការសម្អាត", "No linked bill": "មិនមានវិក្កយបត្រភ្ជាប់",
  "Assign order": "កំណត់ការបញ្ជាទិញ", "No unassigned orders": "មិនមានការបញ្ជាទិញមិនទាន់កំណត់",
  "Mark served": "សម្គាល់ថាបានបម្រើ", "Choose an order": "ជ្រើសការបញ្ជាទិញ",
  "Use this table": "ប្រើតុនេះ",
  "Edit layout": "កែប្លង់តុ", "Save layout": "រក្សាទុកប្លង់", "Move tables by dragging.": "អូសដើម្បីផ្លាស់ទីតុ។",
  "Table area": "តំបន់តុ",
  "Resize table": "ប្ដូរទំហំតុ", Width: "ទទឹង", Height: "កម្ពស់",
  Seats: "កៅអី", Shape: "រាង", Round: "មូល", Square: "ការ៉េ", Long: "វែង",
  "Clear this table?": "សម្អាតតុនេះមែនទេ?",
  "The sale stays in history.": "ការលក់នឹងនៅក្នុងប្រវត្តិ។",
};

export function CashierTablePlan({ tables, orders, rate, locale, onClear, onNewOrder, onAssign, onServe, onTransfer, onPay, selectingTable, onSaveLayout }: {
  tables: DiningTableRow[];
  orders: OrderCardRow[];
  rate: number;
  locale: Locale;
  selectingTable: boolean;
  onClear: (table: DiningTableRow, related: OrderCardRow[]) => Promise<void>;
  onNewOrder: (table: DiningTableRow) => void;
  onAssign: (table: DiningTableRow, order: OrderCardRow) => Promise<void>;
  onServe: (order: OrderCardRow) => Promise<void>;
  onTransfer: (order: OrderCardRow, target: DiningTableRow) => Promise<void>;
  onPay: (order: OrderCardRow) => void;
  onSaveLayout: (changes: TableLayoutUpdate[], newTables: DiningTableRow[]) => Promise<void>;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [billId, setBillId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [assigning, setAssigning] = useState(false);
  const [assignId, setAssignId] = useState("");
  const [transferring, setTransferring] = useState(false);
  const [transferId, setTransferId] = useState("");
  const [editing, setEditing] = useState(false);
  const [layout, setLayout] = useState<Record<string, TableLayoutUpdate>>({});
  const [layoutSelected, setLayoutSelected] = useState<string | null>(null);
  const [layoutError, setLayoutError] = useState("");
  const [savingLayout, setSavingLayout] = useState(false);
  const [activeGroup, setActiveGroup] = useState("");
  const [extraGroups, setExtraGroups] = useState<string[]>([]);
  const [draftTables, setDraftTables] = useState<DiningTableRow[]>([]);
  const draftSequence = useRef(0);
  const [addMode, setAddMode] = useState<"table" | "group" | null>(null);
  const [addName, setAddName] = useState("");
  const [addSeats, setAddSeats] = useState(4);
  const [addShape, setAddShape] = useState<DiningTableRow["shape"]>("square");
  const drag = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const resize = useRef<{ id: string; x: number; y: number; width: number; height: number; scale: number; shape: DiningTableRow["shape"] } | null>(null);
  const t = (s: string) => locale === "km" ? KM[s] ?? cashierText(s, locale) : s;
  const displayTables = editing ? [...tables, ...draftTables].map(table => ({ ...table, ...layout[table.id] })) : tables;
  const editingTable = displayTables.find(table => table.id === layoutSelected);
  const groups = Array.from(new Set([...tables.map(table => table.group_name), ...displayTables.map(table => table.group_name), ...(editing ? extraGroups : [])]));
  const shownGroup = groups.includes(activeGroup) ? activeGroup : groups[0] ?? "";
  const changeLayout = (id: string, patch: Partial<TableLayoutUpdate>) => {
    setLayout(current => current[id] ? { ...current, [id]: { ...current[id], ...patch } } : current);
  };
  const startEditing = () => {
    setDraftTables([]); setExtraGroups([]); setAddMode(null); setAddName("");
    setLayout(Object.fromEntries(tables.map(table => [table.id, {
      id: table.id, pos_x: table.pos_x, pos_y: table.pos_y, group_name: table.group_name,
      seats: table.seats, shape: table.shape,
      layout_width: table.layout_width ?? null, layout_height: table.layout_height ?? null,
    }])));
    setLayoutSelected(null); setLayoutError(""); setEditing(true);
  };
  const saveLayout = async () => {
    if (savingLayout) return;
    if (extraGroups.some(group => !displayTables.some(table => table.group_name === group))) {
      setLayoutError("Add a table to each new group before saving."); return;
    }
    const changes = Object.values(layout).filter(item => {
      const original = tables.find(table => table.id === item.id);
      return original && (original.pos_x !== item.pos_x || original.pos_y !== item.pos_y ||
        original.group_name !== item.group_name || original.seats !== item.seats || original.shape !== item.shape ||
        (original.layout_width ?? null) !== item.layout_width || (original.layout_height ?? null) !== item.layout_height);
    });
    setSavingLayout(true); setLayoutError("");
    const created = draftTables.map(table => ({ ...table, ...layout[table.id] }));
    try { await onSaveLayout(changes, created); setEditing(false); setLayoutSelected(null); setDraftTables([]); setExtraGroups([]); }
    catch (e) { setLayoutError(e instanceof Error ? e.message : "Could not save layout."); }
    finally { setSavingLayout(false); }
  };
  const openAdd = (mode: "table" | "group") => {
    setAddMode(mode); setAddName(""); setAddSeats(4); setAddShape("square"); setLayoutError("");
  };
  const addItem = () => {
    const name = addName.trim();
    if (!name) return;
    if (addMode === "group") {
      if (groups.some(group => group.toLowerCase() === name.toLowerCase())) {
        setLayoutError("This group already exists."); return;
      }
      setExtraGroups(current => [...current, name]); setActiveGroup(name);
    } else if (addMode === "table") {
      if ([...tables, ...draftTables].some(table => table.name.toLowerCase() === name.toLowerCase())) {
        setLayoutError("This table name already exists."); return;
      }
      const group = shownGroup || "Indoor";
      const id = `draft-table-${++draftSequence.current}`;
      const candidates = Array.from({ length: 20 }, (_, i) => ({ x: 8 + (i % 4) * 23, y: 8 + Math.floor(i / 4) * 19 }));
      const spot = candidates.find(p => !displayTables.some(table => table.group_name === group &&
        Math.abs(table.pos_x - p.x) < 18 && Math.abs(table.pos_y - p.y) < 18)) ?? candidates[0];
      const table: DiningTableRow = { id, business_id: "", branch_id: "", name, group_name: group,
        seats: addSeats, shape: addShape, status: "free", is_active: true,
        pos_x: spot.x, pos_y: spot.y };
      setDraftTables(current => [...current, table]);
      setLayout(current => ({ ...current, [id]: { id, pos_x: spot.x, pos_y: spot.y, group_name: group,
        seats: addSeats, shape: addShape, layout_width: null, layout_height: null } }));
      setActiveGroup(group); setLayoutSelected(id);
    }
    setAddMode(null); setAddName(""); setLayoutError("");
  };
  const beginDrag = (e: PointerEvent<HTMLButtonElement>, table: DiningTableRow) => {
    if (!editing || savingLayout) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    drag.current = { id: table.id, dx: e.clientX - rect.left, dy: e.clientY - rect.top };
    setLayoutSelected(table.id);
  };
  const moveDrag = (e: PointerEvent<HTMLButtonElement>, table: DiningTableRow) => {
    if (!editing || drag.current?.id !== table.id) return;
    const canvas = e.currentTarget.closest(".ctPlanCanvas")?.getBoundingClientRect();
    if (!canvas) return;
    const maxX = Math.min(92, 100 - e.currentTarget.offsetWidth / canvas.width * 100);
    const maxY = Math.min(88, 100 - e.currentTarget.offsetHeight / canvas.height * 100);
    changeLayout(table.id, {
      pos_x: Math.max(0, Math.min(Math.floor(maxX), Math.round((e.clientX - canvas.left - drag.current.dx) / canvas.width * 100))),
      pos_y: Math.max(0, Math.min(Math.floor(maxY), Math.round((e.clientY - canvas.top - drag.current.dy) / canvas.height * 100))),
    });
  };
  const beginResize = (e: PointerEvent<HTMLButtonElement>, table: DiningTableRow) => {
    e.stopPropagation();
    if (!editing || savingLayout) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const node = e.currentTarget.parentElement;
    const size = tableSize(table);
    resize.current = { id: table.id, x: e.clientX, y: e.clientY, ...size,
      scale: (node?.getBoundingClientRect().width ?? size.width) / size.width, shape: table.shape };
    setLayoutSelected(table.id);
  };
  const moveResize = (e: PointerEvent<HTMLButtonElement>) => {
    const r = resize.current;
    if (!r) return;
    const width = Math.max(36, Math.min(180, Math.round(r.width + (e.clientX - r.x) / r.scale)));
    const height = r.shape === "rect"
      ? Math.max(32, Math.min(140, Math.round(r.height + (e.clientY - r.y) / r.scale)))
      : Math.min(140, width);
    changeLayout(r.id, { layout_width: r.shape === "rect" ? width : height, layout_height: height });
  };
  const nudge = (dx: number, dy: number) => {
    if (!editingTable) return;
    changeLayout(editingTable.id, {
      pos_x: Math.max(0, Math.min(92, editingTable.pos_x + dx)),
      pos_y: Math.max(0, Math.min(88, editingTable.pos_y + dy)),
    });
  };
  const relatedTo = (table: DiningTableRow) => {
    if (table.status === "free") return [];
    if (table.occupied_since) {
      return orders.filter(o => o.dining_table_id === table.id && o.status !== "voided" && o.sold_at >= table.occupied_since!);
    }
    if (table.current_sale_id) return orders.filter(o => o.id === table.current_sale_id);
    const explicit = orders.filter(o => o.dining_table_id === table.id);
    if (explicit.length) return explicit.filter(o => o.order_status !== "served");
    const number = tableNumber(table.name);
    const sameNumber = number === null ? [] : tables.filter(t => tableNumber(t.name) === number);
    const sameArea = sameNumber.filter(t => t.group_name.trim().toLowerCase() === table.group_name.trim().toLowerCase());
    return number === null || (sameNumber.length > 1 && sameArea.length !== 1) ? [] :
      orders.filter(o => !o.table_flow && o.service_type === "stand" && o.stand_number === number &&
        (sameNumber.length === 1 || o.area?.trim().toLowerCase() === table.group_name.trim().toLowerCase()))
      .sort((a, b) => b.sold_at.localeCompare(a.sold_at));
  };
  const isBusy = (table: DiningTableRow) => table.status !== "free" || relatedTo(table).some(o => o.order_status !== "served");
  const selected = tables.find(table => table.id === selectedId);
  const related = selected ? relatedTo(selected) : [];
  const openBills = related.filter(o => o.order_status !== "served");
  const bills = openBills.length ? openBills : related;
  const bill = bills.find(o => o.id === billId) ?? bills[0];
  const close = () => {
    if (working) return;
    setSelectedId(null); setConfirm(false); setError(""); setBillId(null); setAssigning(false); setAssignId("");
  };
  useEffect(() => {
    if (!selectedId || working) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectedId(null); setConfirm(false); setError(""); setBillId(null); setAssigning(false); setAssignId("");
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [selectedId, working]);
  const clear = async () => {
    if (!selected || working) return;
    setWorking(true); setError("");
    try {
      await onClear(selected, related);
      setSelectedId(null); setConfirm(false); setBillId(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not clear table. Please try again.");
    } finally { setWorking(false); }
  };
  const unassigned = orders.filter(o => o.table_flow && !o.dining_table_id &&
    o.service_type === "stand" && o.stand_number !== null && o.order_status !== "served" && o.status === "completed");
  const assign = async () => {
    const order = unassigned.find(o => o.id === assignId);
    if (!selected || !order || working) return;
    setWorking(true); setError("");
    try { await onAssign(selected, order); setSelectedId(null); setAssigning(false); setAssignId(""); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not assign order."); }
    finally { setWorking(false); }
  };
  const assignSelectedOrderToTable = async (table: DiningTableRow, order: OrderCardRow) => {
    if (working || isBusy(table)) return;
    setWorking(true); setError("");
    try { await onAssign(table, order); setAssignId(""); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not assign order."); }
    finally { setWorking(false); }
  };

  const transfer = async () => {
    if (!bill) return;
    const target = tables.find(table => table.id === transferId);
    if (!target) return;
    setWorking(true); setError("");
    try { await onTransfer(bill, target); setTransferring(false); setTransferId(""); setSelectedId(null); setConfirm(false); setError(""); setBillId(null); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not transfer table."); }
    finally { setWorking(false); }
  };
  const serve = async () => {
    if (!bill || working) return;
    setWorking(true); setError("");
    try { await onServe(bill); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not mark served."); }
    finally { setWorking(false); }
  };
  return <div className={`ctPlan ${editing ? "isEditing" : ""}`}>
    <div className="ctLayoutToolbar">
      {editing ? <>
        <div className="ctEditorTitle"><strong>{t("Edit layout")}</strong><small>{t("Move tables by dragging.")}</small></div>
        <div className="ctEditorActions">
          <button type="button" disabled={savingLayout} onClick={() => { setEditing(false); setLayoutError(""); }}>{t("Cancel")}</button>
          <button type="button" className="ctSaveLayout" disabled={savingLayout} onClick={() => void saveLayout()}>{t("Save layout")}</button>
        </div>
      </> : <button type="button" className="ctLayoutIconButton" aria-label={t("Edit layout")}
        title={t("Edit layout")} onClick={startEditing}><WorkspaceIcon name="layout" size={20}/></button>}
    </div>
    {layoutError && <p role="alert">{layoutError}</p>}
    {editing && <div className="ctAddActions">
      <button type="button" onClick={() => openAdd("table")}>+ {locale === "km" ? "បន្ថែមតុ" : "Add table"}</button>
      <button type="button" onClick={() => openAdd("group")}>+ {locale === "km" ? "បន្ថែមក្រុម" : "Add group"}</button>
    </div>}
    {editing && addMode && <form className="ctEditorCard ctAddForm" onSubmit={e => { e.preventDefault(); addItem(); }}>
      <strong>{addMode === "table" ? (locale === "km" ? "បន្ថែមតុ" : "Add table") : (locale === "km" ? "បន្ថែមក្រុម" : "Add group")}</strong>
      <label className="ctEditorField"><span>{locale === "km" ? "ឈ្មោះ" : "Name"}</span>
        <input autoFocus required maxLength={addMode === "table" ? 40 : 60} value={addName} onChange={e => setAddName(e.target.value)}/>
      </label>
      {addMode === "table" && <div className="ctEditorFields">
        <label className="ctEditorField"><span className="ctFieldLabel"><WorkspaceIcon name="chair" size={16}/>{t("Seats")}</span><input type="number" min={1} max={20} value={addSeats}
          onChange={e => setAddSeats(Math.max(1, Math.min(20, Math.round(Number(e.target.value) || 1))))}/></label>
        <label className="ctEditorField"><span className="ctFieldLabel"><WorkspaceIcon name="shape" size={16}/>{t("Shape")}</span><select value={addShape}
          onChange={e => setAddShape(e.target.value as DiningTableRow["shape"])}>
          <option value="round">{t("Round")}</option><option value="square">{t("Square")}</option><option value="rect">{t("Long")}</option>
        </select></label>
      </div>}
      <div className="ctEditorActions">
        <button type="button" onClick={() => setAddMode(null)}>{t("Cancel")}</button>
        <button type="submit" disabled={!addName.trim()}>{locale === "km" ? "បន្ថែម" : "Add"}</button>
      </div>
    </form>}
    {groups.length > 0 && <nav className="ctGroupTabs" aria-label={t("Table area")}>
      {groups.map(group => <button type="button" key={group} aria-pressed={shownGroup === group}
        onClick={() => { setActiveGroup(group); setLayoutSelected(null); }}>
        <WorkspaceIcon name="table" size={17}/><span>{group}</span>
        <small>{displayTables.filter(table => table.group_name === group).length}</small>
      </button>)}
    </nav>}
    {!editing && unassigned.length > 0 && <section className="ctUnassignedOrders">
      <header><div><strong>{locale === "km" ? "ការបញ្ជាទិញមិនទាន់កំណត់តុ" : "Unassigned to table"}</strong>
        <small>{locale === "km" ? "ជ្រើសការបញ្ជាទិញ រួចចុចតុទំនេរ" : "Choose an order, then tap a free table"}</small></div>
        <b>{unassigned.length}</b></header>
      <div className="ctUnassignedOrderList">{unassigned.map(order => <button type="button" key={order.id}
        aria-pressed={assignId === order.id} onClick={() => setAssignId(current => current === order.id ? "" : order.id)}>
        <span>#{order.receipt_number}</span><small>Stand {order.stand_number}</small>
      </button>)}</div>
      {assignId && <p>{locale === "km" ? "ចុចតុពណ៌បៃតងក្នុងក្រុមដែលចង់កំណត់។" : `Tap a green table in ${shownGroup || "a table group"} to assign this order.`}</p>}
    </section>}
    {!editing && groups.length === 0 && <div className="ctEmptyGroup">
      <p>{locale === "km" ? "មិនទាន់មានតុ" : "No tables yet."}</p>
      <button type="button" onClick={() => { startEditing(); openAdd("table"); }}>+ {locale === "km" ? "បន្ថែមតុ" : "Add table"}</button>
    </div>}
    {editing && !editingTable && <p className="ctEditorHint">{locale === "km" ? "ជ្រើសតុដើម្បីកែប្រែ។" : "Select a table to edit its settings."}</p>}
    {editing && editingTable && <div className="ctEditorCard">
      <header className="ctEditorCardHead"><span className="ctGroupIcon"><WorkspaceIcon name="table" size={19}/></span>
        <strong>{t("Table")} {editingTable.name}</strong></header>
      <div className="ctEditorFields">
      <label className="ctEditorField"><span className="ctFieldLabel"><WorkspaceIcon name="area" size={16}/>{t("Table area")}</span><select value={editingTable.group_name}
        onChange={e => { changeLayout(editingTable.id, { group_name: e.target.value }); setActiveGroup(e.target.value); }}>
        {groups.map(group => <option key={group} value={group}>{group}</option>)}
      </select></label>
      <div className="ctEditorField"><span className="ctFieldLabel"><WorkspaceIcon name="chair" size={16}/>{t("Seats")}</span><div className="ctStepper">
        <button type="button" aria-label="Fewer seats" disabled={editingTable.seats <= 1}
          onClick={() => changeLayout(editingTable.id, { seats: Math.max(1, editingTable.seats - 1) })}>−</button>
        <strong>{editingTable.seats}</strong>
        <button type="button" aria-label="More seats" disabled={editingTable.seats >= 20}
          onClick={() => changeLayout(editingTable.id, { seats: Math.min(20, editingTable.seats + 1) })}>+</button>
      </div></div>
      <div className="ctEditorField ctFullField"><span className="ctFieldLabel"><WorkspaceIcon name="shape" size={16}/>{t("Shape")}</span><div className="ctShapeChoices">
        {([["round", "Round"], ["square", "Square"], ["rect", "Long"]] as const).map(([shape, label]) =>
          <button key={shape} type="button" aria-pressed={editingTable.shape === shape}
            onClick={() => { if (shape !== editingTable.shape) changeLayout(editingTable.id, { shape, layout_width: null, layout_height: null }); }}>
            <i className={shape}/>{t(label)}
          </button>)}
      </div></div>
      <label className="ctEditorField"><span className="ctFieldLabel"><WorkspaceIcon name="width" size={16}/>{t("Width")}</span><input type="number" min={36} max={editingTable.shape === "rect" ? 180 : 140} value={tableSize(editingTable).width}
        onChange={e => {
          const width = Math.max(36, Math.min(editingTable.shape === "rect" ? 180 : 140, Math.round(Number(e.target.value) || 36)));
          changeLayout(editingTable.id, editingTable.shape === "rect" ? { layout_width: width } : { layout_width: width, layout_height: width });
        }}/></label>
      {editingTable.shape === "rect" && <label className="ctEditorField"><span className="ctFieldLabel"><WorkspaceIcon name="height" size={16}/>{t("Height")}</span><input type="number" min={32} max={140}
        value={tableSize(editingTable).height} onChange={e => changeLayout(editingTable.id, {
          layout_height: Math.max(32, Math.min(140, Math.round(Number(e.target.value) || 32))),
        })}/></label>}
      <div className="ctEditorField"><span className="ctFieldLabel"><WorkspaceIcon name="move" size={16}/>{locale === "km" ? "ទីតាំង" : "Position"}</span><div className="ctNudge">
        {([["left", -2, 0], ["up", 0, -2], ["down", 0, 2], ["right", 2, 0]] as const).map(([direction, x, y]) =>
          <button type="button" key={direction} onClick={() => nudge(x, y)} aria-label={`Move ${direction}`}><WorkspaceIcon name={direction} size={18}/></button>)}
      </div></div>
      </div>
    </div>}
    {(shownGroup ? [shownGroup] : []).map(group => {
      const groupTables = displayTables.filter(table => table.group_name === group)
        .sort((a, b) => a.pos_y - b.pos_y || a.pos_x - b.pos_x);
      return <section className="ctPlanGroup" key={group}>
        <div className={`ctPlanCanvas ${editing ? "editing" : ""}`}>
          {!groupTables.length && <p className="ctEmptyGroup">{locale === "km" ? "មិនទាន់មានតុ" : "No tables in this group yet."}</p>}
          {groupTables.map(table => {
            const busy = isBusy(table);
            const size = tableSize(table);
            return <div key={table.id} className={`ctTableNode ${busy ? "busy" : "free"}`}
              style={{ "--table-x": `${table.pos_x}%`, "--table-y": `${table.pos_y}%`,
                "--node-width": size.width, "--node-height": size.height } as React.CSSProperties}>
              <TableChairs width={size.width} height={size.height} seats={table.seats} shape={table.shape}/>
              <button type="button"
              className={`ctPlanTable ${table.shape} ${busy ? "busy" : "free"} ${editing && layoutSelected === table.id ? "layoutSelected" : ""}`}
              aria-label={`${t("Table")} ${table.name}, ${table.seats} ${t("Seats")}, ${t(busy ? "Busy" : "Free")}`}
              onPointerDown={e => beginDrag(e, table)} onPointerMove={e => moveDrag(e, table)}
              onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
              onClick={() => {
                if (editing) { setLayoutSelected(table.id); return; }
                const pickedOrder = unassigned.find(order => order.id === assignId);
                if (pickedOrder && !busy) { void assignSelectedOrderToTable(table, pickedOrder); return; }
                setSelectedId(table.id); setConfirm(false); setError(""); setBillId(null); setAssigning(false); setAssignId("");
              }}>
                <strong>{tableNumber(table.name) ?? table.name}</strong>
                <small><WorkspaceIcon name="chair" size={11}/> {table.seats}</small>
              </button>
              {editing && layoutSelected === table.id && <button type="button" className="ctResizeHandle" aria-label={t("Resize table")} title={t("Resize table")}
                onPointerDown={e => beginResize(e, table)} onPointerMove={moveResize}
                onPointerUp={e => { e.stopPropagation(); resize.current = null; }}
                onPointerCancel={() => { resize.current = null; }}
                onClick={e => { e.stopPropagation(); setLayoutSelected(table.id); }}>↘</button>}
            </div>;
          })}
        </div>
      </section>;
    })}
    {selected && <div className="ctBillOverlay" onClick={e => { if (e.target === e.currentTarget) close(); }}>
      <section className="ctBillDialog" role="dialog" aria-modal="true" aria-label={`${t("Table")} ${selected.name}`}>
        <header className="ctBillHeader">
          <div><small>{t(isBusy(selected) ? "Bill" : "Free")}</small><h2>{t("Table")} {selected.name}</h2></div>
          <button type="button" className="ctBillClose" aria-label={t("Close")} onClick={close} disabled={working}>×</button>
        </header>
        {isBusy(selected) ? (() => {
          const billPaid = bill ? Math.max(
            Number(bill.paid_amount ?? 0),
            (bill.sale_payments ?? []).reduce((sum, p) => sum + Number(p.amount ?? 0), 0),
          ) : 0;
          const billPayState: "paid" | "partial" | "unpaid" | "refunded" = !bill
            ? "unpaid"
            : bill.status === "refunded"
              ? "refunded"
              : bill.payment_status === "paid" || bill.payment_status === "comp" || (bill.total_amount > 0 && billPaid >= bill.total_amount)
                ? "paid"
                : bill.payment_status === "partial" || billPaid > 0
                  ? "partial"
                  : "unpaid";
          const billPayText = locale === "km"
            ? { paid: "បានបង់", partial: "បង់មួយផ្នែក", unpaid: "មិនទាន់បង់", refunded: "បានសងប្រាក់" }[billPayState]
            : { paid: "Paid", partial: "Partially paid", unpaid: "Unpaid", refunded: "Refunded" }[billPayState];
          const billNeedsPayment = Boolean(bill && bill.status !== "voided" && bill.status !== "refunded" && bill.order_state !== "cancelled" && billPayState !== "paid" && billPayState !== "refunded");
          return <>
          <div className="ctBillBody">
            {bill ? <>
              <div className="ctBillMeta">
                <strong>{t("Order")} #{bill.receipt_number}</strong>
                <span className={billPayState}>{billPayText}</span>
              </div>
              {bills.length > 1 && <select aria-label={t("Order")} value={bill.id} onChange={e => setBillId(e.target.value)}>
                {bills.map(b => <option key={b.id} value={b.id}>#{b.receipt_number}</option>)}
              </select>}
              <div className="ctBillItemHead"><span>{t("Items")}</span><span>{t("Qty")}</span><span>{t("Price")}</span></div>
              {bill.items.map((item, i) => <div className="ctBillItem" key={i}>
                <span>{item.product_name}</span><span>{item.quantity}</span>
                <span>{money(Number(item.unit_amount ?? 0), bill.currency, bill.exchange_rate_khr_per_usd ?? rate)}</span>
              </div>)}
            </> : <p>{t("No linked bill")}</p>}
          </div>
          <footer className="ctBillFooter">
            {bill && <div className="ctBillTotal"><strong>{t("Total")}</strong>
              <strong>{money(bill.total_amount, bill.currency, bill.exchange_rate_khr_per_usd ?? rate)}</strong></div>}
            {error && <p role="alert">{error}</p>}
            {confirm ? <div className="ctClearConfirm">
              <strong>{t("Clear this table?")}</strong>
              <p>{t("The sale stays in history.")}</p>
              <div className="ctBillActions">
                <button type="button" onClick={() => setConfirm(false)} disabled={working}>{t("Cancel")}</button>
                <button type="button" className="ctClearButton" onClick={() => void clear()} disabled={working}>{t("Confirm clear")}</button>
              </div>
            </div> : transferring ? <div className="ctTransferPanel">
              <label>{locale === "km" ? "ផ្ទេរទៅតុ" : "Move order to table"}
                <select value={transferId} onChange={event => setTransferId(event.target.value)}>
                  <option value="">{locale === "km" ? "ជ្រើសតុទំនេរ" : "Choose a free table"}</option>
                  {tables.filter(table => table.id !== selected.id && table.status === "free" && !table.current_sale_id)
                    .map(table => <option key={table.id} value={table.id}>{table.name} · {table.group_name}</option>)}
                </select>
              </label>
              <div className="ctBillActions"><button type="button" onClick={() => setTransferring(false)}>{t("Cancel")}</button>
                <button type="button" className="ctNewButton" disabled={!transferId || working} onClick={() => void transfer()}>{locale === "km" ? "ផ្ទេរតុ" : "Transfer table"}</button></div>
            </div> : (
              <div className="ctBillActions">
                {bill && <button type="button" onClick={() => window.print()}>{t("Print")}</button>}
                {bill && bill.order_status !== "served" && (
                  <button type="button" onClick={() => { setTransferring(true); setTransferId(""); }}>
                    {locale === "km" ? "ផ្ទេរតុ" : "Move table"}
                  </button>
                )}
                {billNeedsPayment && bill ? (
                  <button
                    type="button"
                    className="ctNewButton ctPayButton"
                    onClick={() => { close(); onPay(bill); }}
                  >
                    {locale === "km" ? "បង់ប្រាក់" : "Payment"}
                  </button>
                ) : bill && bill.order_status !== "served" ? (
                  <button type="button" className="ctNewButton" disabled={working} onClick={() => void serve()}>
                    {t("Mark served")}
                  </button>
                ) : (
                  <button type="button" className="ctClearButton" onClick={() => setConfirm(true)}>
                    {t("Clear table")}
                  </button>
                )}
              </div>
            )}
          </footer>
        </>;
        })() : <footer className="ctBillFooter">
          {error && <p role="alert">{error}</p>}
          {assigning ? <>
            <p>{t("Choose an order")}</p>
            {unassigned.length ? <select value={assignId} onChange={e => setAssignId(e.target.value)}>
              <option value="">{t("Choose an order")}</option>
              {unassigned.map(o => <option key={o.id} value={o.id}>Stand #{o.stand_number} · {o.receipt_number}</option>)}
            </select> : <p>{t("No unassigned orders")}</p>}
            <div className="ctBillActions">
              <button type="button" onClick={() => setAssigning(false)}>{t("Cancel")}</button>
              <button type="button" className="ctNewButton" disabled={!assignId || working} onClick={() => void assign()}>{t("Assign order")}</button>
            </div>
          </> : <div className="ctBillActions">
            <button type="button" onClick={() => setAssigning(true)}>{t("Assign order")}</button>
            <button type="button" className="ctNewButton" onClick={() => { close(); onNewOrder(selected); }}>{t(selectingTable ? "Use this table" : "New order")}</button>
          </div>}
        </footer>}
      </section>
    </div>}
  </div>;
}
