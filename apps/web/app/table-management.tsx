"use client";

import { useMemo, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from "react";
import { WorkspaceIcon } from "./workspace-icon";

export type TableShape = "round" | "square" | "rect";
export type TableStatus = "free" | "occupied" | "reserved" | "cleaning";

export interface DiningTableRow {
  occupied_since?: string | null;
  layout_width?: number | null;
  layout_height?: number | null;
  current_sale_id?: string | null;
  id: string;
  business_id: string;
  branch_id: string;
  group_name: string;
  name: string;
  shape: TableShape;
  seats: number;
  status: TableStatus;
  pos_x: number;
  pos_y: number;
  is_active: boolean;
}

const DEFAULT_GROUPS = ["Indoor", "Outdoor", "VIP"] as const;

const STATUS_META: Record<TableStatus, { label: string; color: string; bg: string }> = {
  free: { label: "Free", color: "#166534", bg: "#dcfce7" },
  occupied: { label: "Occupied", color: "#9a3412", bg: "#ffedd5" },
  reserved: { label: "Reserved", color: "#3730a3", bg: "#e0e7ff" },
  cleaning: { label: "Cleaning", color: "#475569", bg: "#f1f5f9" },
};

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(val)));
}

/**
 * Renders small chair dots around the table shape matching the seat count.
 */
function TableShapeVisual({
  table,
  selected,
}: {
  table: DiningTableRow;
  selected: boolean;
}) {
  const meta = STATUS_META[table.status];
  const seats = Math.max(1, Math.min(12, table.seats));
  const width = table.shape === "rect" ? 116 : 80;
  const height = 74;
  const cx = width / 2;
  const cy = height / 2;

  const chairCoords: Array<{ x: number; y: number }> = [];
  if (table.shape === "round") {
    const r = 33;
    for (let i = 0; i < seats; i++) {
      const angle = (i / seats) * Math.PI * 2 - Math.PI / 2;
      chairCoords.push({
        x: cx + Math.cos(angle) * r,
        y: cy + Math.sin(angle) * r,
      });
    }
  } else {
    const topCount = Math.ceil(seats / 2);
    const botCount = seats - topCount;
    const span = table.shape === "rect" ? 80 : 44;
    for (let i = 0; i < topCount; i++) {
      const t = topCount === 1 ? 0.5 : i / (topCount - 1);
      chairCoords.push({ x: cx - span / 2 + span * t, y: 11 });
    }
    for (let i = 0; i < botCount; i++) {
      const t = botCount === 1 ? 0.5 : i / (botCount - 1);
      chairCoords.push({ x: cx - span / 2 + span * t, y: height - 11 });
    }
  }

  return (
    <div
      className={`tmTableVisual ${selected ? "selected" : ""}`}
      style={{ width, height }}
    >
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
        {chairCoords.map((pt, idx) => (
          <circle
            key={idx}
            cx={pt.x}
            cy={pt.y}
            r={5.5}
            fill={meta.color}
            opacity={0.78}
          />
        ))}
        {table.shape === "round" ? (
          <circle
            cx={cx}
            cy={cy}
            r={23}
            fill={meta.bg}
            stroke={selected ? "#18201b" : meta.color}
            strokeWidth={selected ? 3 : 2}
          />
        ) : table.shape === "rect" ? (
          <rect
            x={10}
            y={19}
            width={width - 20}
            height={36}
            rx={10}
            fill={meta.bg}
            stroke={selected ? "#18201b" : meta.color}
            strokeWidth={selected ? 3 : 2}
          />
        ) : (
          <rect
            x={15}
            y={19}
            width={width - 30}
            height={36}
            rx={10}
            fill={meta.bg}
            stroke={selected ? "#18201b" : meta.color}
            strokeWidth={selected ? 3 : 2}
          />
        )}
      </svg>
      <div className="tmTableLabel" style={{ color: meta.color }}>
        <strong>{table.name}</strong>
        <span>{table.seats} seats</span>
      </div>
    </div>
  );
}

export function TableManagement({
  branchName,
  tables,
  schemaReady,
  busy,
  onCreateTable,
  onUpdateTable,
  onDeleteTable,
  onSeedSampleTables,
}: {
  branchName: string;
  tables: DiningTableRow[];
  schemaReady: boolean;
  busy: boolean;
  onCreateTable: (input: {
    name: string;
    groupName: string;
    shape: TableShape;
    seats: number;
    posX: number;
    posY: number;
  }) => Promise<void>;
  onUpdateTable: (
    id: string,
    patch: Partial<{
      name: string;
      group_name: string;
      shape: TableShape;
      seats: number;
      status: TableStatus;
      pos_x: number;
      pos_y: number;
    }>,
  ) => Promise<void>;
  onDeleteTable: (id: string) => Promise<void>;
  onSeedSampleTables: () => Promise<void>;
}) {
  const [selectedGroup, setSelectedGroup] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<TableStatus | null>(null);
  const [viewMode, setViewMode] = useState<"map" | "list">("map");
  const [editLayout, setEditLayout] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);

  // Add form state
  const [newName, setNewName] = useState("");
  const [newGroup, setNewGroup] = useState("Indoor");
  const [newShape, setNewShape] = useState<TableShape>("square");
  const [newSeats, setNewSeats] = useState("4");

  // Dragging state (mouse + touch via Pointer Events)
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState<{
    id: string;
    x: number;
    y: number;
  } | null>(null);

  const groups = useMemo(() => {
    const set = new Set<string>(DEFAULT_GROUPS);
    for (const t of tables) set.add(t.group_name);
    return Array.from(set);
  }, [tables]);

  const visibleTables = useMemo(
    () =>
      selectedGroup === "all"
        ? tables
        : tables.filter((t) => t.group_name === selectedGroup),
    [tables, selectedGroup],
  );

  const counts = useMemo(() => {
    const c: Record<TableStatus, number> = { free: 0, occupied: 0, reserved: 0, cleaning: 0 };
    for (const t of visibleTables) c[t.status] += 1;
    return c;
  }, [visibleTables]);
  const planTables = useMemo(
    () => !statusFilter || editLayout ? visibleTables : visibleTables.filter(t => t.status === statusFilter),
    [visibleTables, statusFilter, editLayout],
  );

  const selectedTable = tables.find((t) => t.id === selectedId) ?? null;

  const handleAddSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!newName.trim()) return;
    const count = visibleTables.length;
    const posX = clamp(8 + (count % 4) * 22, 4, 80);
    const posY = clamp(8 + Math.floor(count / 4) * 24, 4, 76);
    await onCreateTable({
      name: newName.trim(),
      groupName: newGroup.trim() || "Indoor",
      shape: newShape,
      seats: clamp(Number.parseInt(newSeats, 10) || 4, 1, 20),
      posX,
      posY,
    });
    setNewName("");
    setShowAddForm(false);
  };

  const handlePointerDown = (table: DiningTableRow, event: ReactPointerEvent<HTMLDivElement>) => {
    setSelectedId(table.id);
    if (!editLayout) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging({ id: table.id, x: table.pos_x, y: table.pos_y });
  };

  const handlePointerMove = (table: DiningTableRow, event: ReactPointerEvent<HTMLDivElement>) => {
    if (!editLayout || !dragging || dragging.id !== table.id || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const xPct = ((event.clientX - rect.left) / rect.width) * 100 - 7;
    const yPct = ((event.clientY - rect.top) / rect.height) * 100 - 7;
    setDragging({
      id: table.id,
      x: clamp(xPct, 2, 82),
      y: clamp(yPct, 2, 80),
    });
  };

  const handlePointerUp = async (table: DiningTableRow) => {
    if (!dragging || dragging.id !== table.id) return;
    const finalX = dragging.x;
    const finalY = dragging.y;
    setDragging(null);
    if (finalX !== table.pos_x || finalY !== table.pos_y) {
      await onUpdateTable(table.id, { pos_x: finalX, pos_y: finalY });
    }
  };

  const nudge = async (dx: number, dy: number) => {
    if (!selectedTable) return;
    await onUpdateTable(selectedTable.id, {
      pos_x: clamp(selectedTable.pos_x + dx, 2, 82),
      pos_y: clamp(selectedTable.pos_y + dy, 2, 80),
    });
  };

  if (!schemaReady) {
    return (
      <div className="tmScreen">
        <div className="apAlertError">
          Run <code>supabase/migrations/0005_tables.sql</code> in your Supabase SQL Editor to
          enable Table Management.
        </div>
      </div>
    );
  }

  return (
    <div className="tmScreen">
      {/* Top Status Summary */}
      <div className="tmSummaryRow">
        {(["free", "occupied", "reserved", "cleaning"] as const).map((status) => {
          const meta = STATUS_META[status];
          return (
            <button
              type="button"
              key={status}
              className={`overviewMetric tmMetric ${({ free: "mint", occupied: "peach", reserved: "lavender", cleaning: "butter" })[status]}`}
              aria-pressed={statusFilter === status}
              onClick={() => { setStatusFilter(current => current === status ? null : status); setSelectedId(null); }}
            >
              <span className="overviewIcon"><WorkspaceIcon name={({ free: "table", occupied: "chair", reserved: "receipt", cleaning: "stock" } as const)[status]} size={23}/></span>
              <span className="overviewMetricLabel">{meta.label}</span>
              <strong>{counts[status]}</strong>
            </button>
          );
        })}
      </div>

      {/* Toolbar: Groups, View Switch, Edit Layout, Add Table */}
      <div className="tmToolbar">
        <div className="apChipRow">
          <button
            type="button"
            className={selectedGroup === "all" ? "apChip active" : "apChip"}
            aria-pressed={selectedGroup === "all"}
            onClick={() => setSelectedGroup("all")}
          >
            All ({tables.length})
          </button>
          {groups.map((g) => (
            <button
              key={g}
              type="button"
              className={selectedGroup === g ? "apChip active" : "apChip"}
              aria-pressed={selectedGroup === g}
              onClick={() => setSelectedGroup(g)}
            >
              {g} ({tables.filter((t) => t.group_name === g).length})
            </button>
          ))}
        </div>

        <div className="tmToolbarActions">
          <div className="tmSegmented">
            <button
              type="button"
              aria-pressed={viewMode === "map"}
              onClick={() => setViewMode("map")}
            >
              Floor Plan
            </button>
            <button
              type="button"
              aria-pressed={viewMode === "list"}
              onClick={() => setViewMode("list")}
            >
              List
            </button>
          </div>
          {viewMode === "map" && (
            <button
              type="button"
              className={editLayout ? "apChip active" : "apBtnCancel"}
              style={{ minHeight: 42, padding: "0 14px" }}
              onClick={() => { setStatusFilter(null); setEditLayout((v) => !v); }}
            >
              {editLayout ? "Done Moving" : "Edit Layout"}
            </button>
          )}
          <button
            type="button"
            className="apBtnSave"
            style={{ minHeight: 42, padding: "0 18px" }}
            onClick={() => setShowAddForm((v) => !v)}
          >
            {showAddForm ? "Close" : "+ Add table"}
          </button>
        </div>
      </div>

      {/* Empty state sample loader */}
      {tables.length === 0 && (
        <div className="apCard" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <div>
            <h2 className="apCardTitle" style={{ marginBottom: 4 }}>No tables in {branchName} yet</h2>
            <p style={{ margin: 0, color: "#556159" }}>
              Add your first table or load sample Indoor, Outdoor, and VIP tables with shapes &amp; seat counts.
            </p>
          </div>
          <button
            type="button"
            className="apBtnSave"
            disabled={busy}
            onClick={() => void onSeedSampleTables()}
          >
            {busy ? "Loading…" : "Load Sample Tables"}
          </button>
        </div>
      )}

      {/* Add Table Form */}
      {showAddForm && (
        <form className="apCard" onSubmit={handleAddSubmit}>
          <h2 className="apCardTitle">Add new table</h2>
          <div className="tmFormGrid">
            <div className="apField">
              <label htmlFor="tmName">Table name / number</label>
              <input
                id="tmName"
                required
                placeholder="e.g. T1 or VIP-1"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </div>
            <div className="apField">
              <label htmlFor="tmGroup">Table group</label>
              <input
                id="tmGroup"
                list="tmGroupList"
                placeholder="Indoor"
                value={newGroup}
                onChange={(e) => setNewGroup(e.target.value)}
              />
              <datalist id="tmGroupList">
                {groups.map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
            </div>
            <div className="apField">
              <label htmlFor="tmShape">Shape</label>
              <select
                id="tmShape"
                value={newShape}
                onChange={(e) => setNewShape(e.target.value as TableShape)}
              >
                <option value="round">Round</option>
                <option value="square">Square</option>
                <option value="rect">Rectangle</option>
              </select>
            </div>
            <div className="apField">
              <label htmlFor="tmSeats">Seats</label>
              <input
                id="tmSeats"
                type="number"
                min="1"
                max="20"
                value={newSeats}
                onChange={(e) => setNewSeats(e.target.value)}
              />
            </div>
          </div>
          <button type="submit" className="apBtnSave" disabled={busy}>
            Save table
          </button>
        </form>
      )}

      {/* Main Layout: Floor Plan / List + Inspector */}
      <div className={selectedTable ? "tmBody withInspector" : "tmBody"}>
        {viewMode === "map" ? (
          <div
            ref={canvasRef}
            className={`tmCanvas ${editLayout ? "editing" : ""}`}
          >
            {editLayout && (
              <div className="tmCanvasHint">
                Drag tables with your finger or mouse, or use arrow buttons after tapping a table.
              </div>
            )}
            {planTables.map((table) => {
              const isDraggingThis = dragging?.id === table.id;
              const left = isDraggingThis ? dragging.x : table.pos_x;
              const top = isDraggingThis ? dragging.y : table.pos_y;
              return (
                <div
                  key={table.id}
                  className={`tmNode ${editLayout ? "draggable" : ""}`}
                  style={{ left: `${left}%`, top: `${top}%` }}
                  onPointerDown={(e) => handlePointerDown(table, e)}
                  onPointerMove={(e) => handlePointerMove(table, e)}
                  onPointerUp={() => void handlePointerUp(table)}
                  onPointerCancel={() => setDragging(null)}
                >
                  <TableShapeVisual
                    table={table}
                    selected={selectedId === table.id}
                  />
                </div>
              );
            })}
          </div>
        ) : (
          <div className="tmListGrid">
            {planTables.map((table) => {
              const meta = STATUS_META[table.status];
              return (
                <button
                  key={table.id}
                  type="button"
                  className={`tmListCard ${selectedId === table.id ? "selected" : ""}`}
                  onClick={() => setSelectedId(table.id)}
                >
                  <TableShapeVisual table={table} selected={selectedId === table.id} />
                  <div className="tmListInfo">
                    <strong>{table.name}</strong>
                    <span>{table.group_name} · {table.seats} seats · {table.shape}</span>
                    <span
                      className="tmStatusBadge"
                      style={{ background: meta.bg, color: meta.color }}
                    >
                      {meta.label}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Selected Table Inspector (status, shape, seats, phone position arrows) */}
        {selectedTable && (
          <aside className="apCard tmInspector">
            <div className="apCardHeaderRow">
              <h2 className="apCardTitle" style={{ marginBottom: 0 }}>
                Table {selectedTable.name}
              </h2>
              <button
                type="button"
                className="apBtnSmall"
                onClick={() => setSelectedId(null)}
              >
                Close
              </button>
            </div>
            <p className="apHelper" style={{ marginTop: 0, marginBottom: 12 }}>
              {selectedTable.group_name} · {selectedTable.seats} seats · {selectedTable.shape}
            </p>

            {/* Quick Status Buttons */}
            <label className="tmLabel">Status</label>
            <div className="tmStatusGrid">
              {(["free", "occupied", "reserved", "cleaning"] as const).map((st) => {
                const meta = STATUS_META[st];
                const active = selectedTable.status === st;
                return (
                  <button
                    key={st}
                    type="button"
                    className="tmStatusBtn"
                    style={{
                      background: active ? meta.color : meta.bg,
                      color: active ? "#ffffff" : meta.color,
                    }}
                    disabled={busy}
                    onClick={() => void onUpdateTable(selectedTable.id, { status: st })}
                  >
                    {meta.label}
                  </button>
                );
              })}
            </div>

            {/* Shape & Seats */}
            <div className="apGrid2" style={{ marginTop: 14 }}>
              <div className="apField" style={{ marginBottom: 0 }}>
                <label htmlFor="inspShape">Shape</label>
                <select
                  id="inspShape"
                  value={selectedTable.shape}
                  onChange={(e) =>
                    void onUpdateTable(selectedTable.id, { shape: e.target.value as TableShape })
                  }
                >
                  <option value="round">Round</option>
                  <option value="square">Square</option>
                  <option value="rect">Rectangle</option>
                </select>
              </div>
              <div className="apField" style={{ marginBottom: 0 }}>
                <label htmlFor="inspSeats">Seats</label>
                <input
                  id="inspSeats"
                  type="number"
                  min="1"
                  max="20"
                  value={selectedTable.seats}
                  onChange={(e) => {
                    const next = clamp(Number.parseInt(e.target.value, 10) || 1, 1, 20);
                    void onUpdateTable(selectedTable.id, { seats: next });
                  }}
                />
              </div>
            </div>

            {/* Phone-Friendly Position Controls */}
            <label className="tmLabel" style={{ marginTop: 16 }}>
              Position ({selectedTable.pos_x}%, {selectedTable.pos_y}%)
            </label>
            <div className="tmNudgePad">
              <div />
              <button type="button" className="apBtnSmall" aria-label="Move up" onClick={() => void nudge(0, -6)}>
                <WorkspaceIcon name="up" size={19}/>
              </button>
              <div />
              <button type="button" className="apBtnSmall" aria-label="Move left" onClick={() => void nudge(-6, 0)}>
                <WorkspaceIcon name="left" size={19}/>
              </button>
              <button type="button" className="apBtnSmall" aria-label="Move down" onClick={() => void nudge(0, 6)}>
                <WorkspaceIcon name="down" size={19}/>
              </button>
              <button type="button" className="apBtnSmall" aria-label="Move right" onClick={() => void nudge(6, 0)}>
                <WorkspaceIcon name="right" size={19}/>
              </button>
            </div>

            <button
              type="button"
              className="apBtnRemove"
              style={{ width: "100%", marginTop: 18 }}
              disabled={busy}
              onClick={async () => {
                if (!window.confirm(`Delete table ${selectedTable.name}?`)) return;
                await onDeleteTable(selectedTable.id);
                setSelectedId(null);
              }}
            >
              Delete table
            </button>
          </aside>
        )}
      </div>
    </div>
  );
}
