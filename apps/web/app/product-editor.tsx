"use client";

import { useState, type FormEvent } from "react";
import { formatMoney, type Currency, type Locale } from "@pos/shared";
import type { DashIngredient, DashStock, IngredientUnit } from "./inventory-dashboard";

export type SizeCode = "S" | "M" | "L";
export const SIZE_CODES: readonly SizeCode[] = ["S", "M", "L"];

export const SWEETNESS_LEVELS = [0, 10, 20, 30, 50, 70, 100] as const;
export const MILK_TYPES = [
  "Regular",
  "Fresh Milk",
  "Oat Milk",
  "Soy Milk",
  "Almond Milk",
  "No Milk",
] as const;
export const TOPPING_OPTIONS = [
  "Boba",
  "Grass Jelly",
  "Whipped Cream",
  "Caramel Drizzle",
  "Cold Foam",
] as const;

export interface DraftRecipeLine {
  ingredientId: string;
  quantity: string;
}

export interface DraftSizeConfig {
  enabled: boolean;
  price: string;
  recipe: DraftRecipeLine[];
}

export type DraftSizesMap = Record<SizeCode, DraftSizeConfig>;

export interface DrinkOptionsSelection {
  sizeCode: SizeCode | null;
  sweetness: number;
  milkType: string;
  extraShot: boolean;
  toppings: string[];
}

export function createEmptyDraftSizes(): DraftSizesMap {
  return {
    S: { enabled: true, price: "", recipe: [] },
    M: { enabled: true, price: "", recipe: [] },
    L: { enabled: true, price: "", recipe: [] },
  };
}

export function SizeRecipeEditor({
  currency,
  sizes,
  setSizes,
  ingredients,
  existingProducts,
  onCopyFromProduct,
  onQuickCreateIngredient,
  busy,
}: {
  currency: Currency;
  sizes: DraftSizesMap;
  setSizes: (next: DraftSizesMap) => void;
  ingredients: DashIngredient[];
  existingProducts: Array<{ id: string; name: string }>;
  onCopyFromProduct: (productId: string, targetSize: SizeCode) => void;
  onQuickCreateIngredient: (input: {
    name: string;
    unit: IngredientUnit;
    initialQty: number;
    threshold: number;
  }) => Promise<string | null>;
  busy: boolean;
}) {
  const [activeSize, setActiveSize] = useState<SizeCode>("S");
  const [showNewIng, setShowNewIng] = useState(false);
  const [newIngName, setNewIngName] = useState("");
  const [newIngUnit, setNewIngUnit] = useState<IngredientUnit>("g");
  const [newIngQty, setNewIngQty] = useState("1000");
  const [copySourceProd, setCopySourceProd] = useState("");

  const current = sizes[activeSize];

  const updateSize = (code: SizeCode, patch: Partial<DraftSizeConfig>) => {
    setSizes({
      ...sizes,
      [code]: { ...sizes[code], ...patch },
    });
  };

  const handleCopyFromSize = (fromSize: SizeCode) => {
    const cloned = sizes[fromSize].recipe.map((r) => ({ ...r }));
    updateSize(activeSize, { recipe: cloned });
  };

  const handleInlineCreateIng = async (event: FormEvent) => {
    event.preventDefault();
    if (!newIngName.trim()) return;
    const createdId = await onQuickCreateIngredient({
      name: newIngName.trim(),
      unit: newIngUnit,
      initialQty: Number.parseFloat(newIngQty) || 0,
      threshold: 100,
    });
    if (createdId) {
      updateSize(activeSize, {
        recipe: [...current.recipe, { ingredientId: createdId, quantity: "1" }],
      });
      setNewIngName("");
      setShowNewIng(false);
    }
  };

  return (
    <div className="sizeEditorBox">
      <div className="sizeEditorHeader">
        <div>
          <strong>Sizes (S / M / L) — Price &amp; Recipe</strong>
          <div className="productMeta">
            Set a separate price and ingredient recipe for each size on this same page.
          </div>
        </div>
        <button
          type="button"
          className="miniBtn"
          onClick={() => setShowNewIng((v) => !v)}
        >
          {showNewIng ? "Close" : "+ Create new ingredient"}
        </button>
      </div>

      {/* Inline Create New Ingredient */}
      {showNewIng && (
        <div className="inlineNewIngBox">
          <div className="inlineNewIngGrid">
            <input
              type="text"
              placeholder="Ingredient name (e.g. Oat Milk)"
              value={newIngName}
              onChange={(e) => setNewIngName(e.target.value)}
            />
            <select
              value={newIngUnit}
              onChange={(e) => setNewIngUnit(e.target.value as IngredientUnit)}
            >
              <option value="g">g</option>
              <option value="ml">ml</option>
              <option value="pcs">pcs</option>
              <option value="shot">shot</option>
            </select>
            <input
              type="number"
              min="0"
              placeholder="Opening qty"
              value={newIngQty}
              onChange={(e) => setNewIngQty(e.target.value)}
            />
            <button
              type="button"
              className="miniBtn sell"
              disabled={busy || !newIngName.trim()}
              onClick={handleInlineCreateIng}
            >
              Save &amp; Add
            </button>
          </div>
        </div>
      )}

      {/* S / M / L Tabs */}
      <div className="sizeTabsRow">
        {SIZE_CODES.map((code) => {
          const s = sizes[code];
          return (
            <button
              key={code}
              type="button"
              className={`sizeTabBtn ${activeSize === code ? "active" : ""} ${
                s.enabled ? "" : "off"
              }`}
              onClick={() => setActiveSize(code)}
            >
              <span>Size {code}</span>
              <small>
                {s.enabled
                  ? `${s.price ? `${currency === "USD" ? "$" : "៛"}${s.price}` : "No price"} · ${s.recipe.length} ing`
                  : "Disabled"}
              </small>
            </button>
          );
        })}
      </div>

      {/* Active Size Price + Enable + Copy Recipe */}
      <div className="activeSizeBody">
        <div className="twoCol" style={{ alignItems: "end" }}>
          <div className="fieldRow" style={{ marginBottom: 0 }}>
            <label htmlFor={`sizePrice-${activeSize}`}>
              Size {activeSize} Price ({currency === "USD" ? "USD $" : "KHR ៛"})
            </label>
            <input
              id={`sizePrice-${activeSize}`}
              type="number"
              min="0"
              step={currency === "USD" ? "0.01" : "100"}
              placeholder={currency === "USD" ? "2.50" : "10000"}
              value={current.price}
              onChange={(e) => updateSize(activeSize, { price: e.target.value })}
            />
          </div>
          <label className="checkboxRow" style={{ marginTop: 0, paddingBottom: 10 }}>
            <input
              type="checkbox"
              checked={current.enabled}
              onChange={(e) => updateSize(activeSize, { enabled: e.target.checked })}
            />
            Enable Size {activeSize}
          </label>
        </div>

        {/* Copy Recipe Toolbar */}
        <div className="copyRecipeBar">
          <span className="productMeta">Copy recipe:</span>
          {SIZE_CODES.filter((c) => c !== activeSize).map((fromSize) => (
            <button
              key={fromSize}
              type="button"
              className="miniBtn"
              disabled={sizes[fromSize].recipe.length === 0}
              onClick={() => handleCopyFromSize(fromSize)}
            >
              From {fromSize}
            </button>
          ))}
          {existingProducts.length > 0 && (
            <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
              <select
                aria-label="Copy recipe from product"
                value={copySourceProd}
                onChange={(e) => setCopySourceProd(e.target.value)}
                style={{ minHeight: 32, padding: "0 8px", borderRadius: 10, fontSize: "0.78rem" }}
              >
                <option value="">Copy from product…</option>
                {existingProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="miniBtn"
                disabled={!copySourceProd}
                onClick={() => {
                  if (copySourceProd) onCopyFromProduct(copySourceProd, activeSize);
                }}
              >
                Copy
              </button>
            </div>
          )}
        </div>

        {/* Size Recipe Rows */}
        <div style={{ marginTop: 10 }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 8,
            }}
          >
            <strong style={{ fontSize: "0.84rem" }}>
              Size {activeSize} Recipe ({current.recipe.length})
            </strong>
            <button
              type="button"
              className="miniBtn"
              disabled={ingredients.length === 0}
              onClick={() =>
                updateSize(activeSize, {
                  recipe: [
                    ...current.recipe,
                    { ingredientId: ingredients[0]?.id ?? "", quantity: "1" },
                  ],
                })
              }
            >
              + Add ingredient row
            </button>
          </div>

          {current.recipe.length === 0 ? (
            <p className="productMeta">
              No recipe ingredients for Size {activeSize} yet.
            </p>
          ) : (
            current.recipe.map((row, idx) => (
              <div
                key={idx}
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 110px auto",
                  gap: 8,
                  alignItems: "center",
                  marginTop: 6,
                }}
              >
                <select
                  value={row.ingredientId}
                  onChange={(e) =>
                    updateSize(activeSize, {
                      recipe: current.recipe.map((item, i) =>
                        i === idx ? { ...item, ingredientId: e.target.value } : item,
                      ),
                    })
                  }
                >
                  {ingredients.map((ing) => (
                    <option key={ing.id} value={ing.id}>
                      {ing.name} ({ing.unit})
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min="0.001"
                  step="0.001"
                  value={row.quantity}
                  onChange={(e) =>
                    updateSize(activeSize, {
                      recipe: current.recipe.map((item, i) =>
                        i === idx ? { ...item, quantity: e.target.value } : item,
                      ),
                    })
                  }
                />
                <button
                  type="button"
                  className="linkBtn"
                  onClick={() =>
                    updateSize(activeSize, {
                      recipe: current.recipe.filter((_, i) => i !== idx),
                    })
                  }
                >
                  Remove
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export interface AddonItem {
  id: string;
  name: string;
  extraAmount: number;
  enabled: boolean;
}

export interface AddonConfig {
  extraShotEnabled: boolean;
  extraShotAmount: number;
  milks: AddonItem[];
  toppings: AddonItem[];
}

export function createDefaultAddonConfig(currency: Currency): AddonConfig {
  const fee = currency === "USD" ? 50 : 2000;
  return {
    extraShotEnabled: true,
    extraShotAmount: fee,
    milks: [
      { id: "regular", name: "Regular", extraAmount: 0, enabled: true },
      { id: "fresh", name: "Fresh Milk", extraAmount: 0, enabled: true },
      { id: "oat", name: "Oat Milk", extraAmount: fee, enabled: true },
      { id: "soy", name: "Soy Milk", extraAmount: fee, enabled: true },
      { id: "almond", name: "Almond Milk", extraAmount: fee, enabled: true },
      { id: "none", name: "No Milk", extraAmount: 0, enabled: true },
    ],
    toppings: [
      { id: "boba", name: "Boba", extraAmount: fee, enabled: true },
      { id: "grass-jelly", name: "Grass Jelly", extraAmount: fee, enabled: true },
      { id: "whipped", name: "Whipped Cream", extraAmount: fee, enabled: true },
      { id: "caramel", name: "Caramel Drizzle", extraAmount: fee, enabled: true },
      { id: "cold-foam", name: "Cold Foam", extraAmount: fee, enabled: true },
    ],
  };
}

export type AddonGroupType = "extra_shot" | "milk" | "topping";

export interface AddonRow {
  id: string;
  business_id: string;
  name: string;
  group_type: AddonGroupType;
  extra_amount: number;
  is_enabled: boolean;
}

export function AddonManagerCard({
  currency,
  rows,
  schemaReady,
  busy,
  onCreate,
  onUpdate,
  onDelete,
  onSeedDefaults,
}: {
  currency: Currency;
  rows: AddonRow[];
  schemaReady: boolean;
  busy: boolean;
  onCreate: (input: {
    name: string;
    groupType: AddonGroupType;
    extraAmount: number;
    isEnabled: boolean;
  }) => Promise<void>;
  onUpdate: (
    id: string,
    patch: Partial<{
      name: string;
      group_type: AddonGroupType;
      extra_amount: number;
      is_enabled: boolean;
    }>,
  ) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onSeedDefaults: () => Promise<void>;
}) {
  const [search, setSearch] = useState("");
  const [newName, setNewName] = useState("");
  const [newGroup, setNewGroup] = useState<AddonGroupType>("topping");
  const [newPrice, setNewPrice] = useState(currency === "USD" ? "0.50" : "2000");
  const [newEnabled, setNewEnabled] = useState(true);

  const trimmedSearch = search.trim();
  const filteredRows = trimmedSearch
    ? rows.filter(
        (r) =>
          r.name.toLowerCase().includes(trimmedSearch.toLowerCase()) ||
          r.group_type.toLowerCase().includes(trimmedSearch.toLowerCase()),
      )
    : rows;
  const hasExactMatch = trimmedSearch
    ? rows.some((r) => r.name.toLowerCase() === trimmedSearch.toLowerCase())
    : true;

  const toDisplay = (minor: number) =>
    currency === "USD" ? (minor / 100).toFixed(2) : String(minor);
  const toMinor = (raw: string) => {
    const val = Number.parseFloat(raw);
    if (!Number.isFinite(val) || val < 0) return 0;
    return currency === "USD" ? Math.round(val * 100) : Math.round(val);
  };

  const handleAddRow = async (event: FormEvent) => {
    event.preventDefault();
    if (!newName.trim()) return;
    await onCreate({
      name: newName.trim(),
      groupType: newGroup,
      extraAmount: toMinor(newPrice),
      isEnabled: newEnabled,
    });
    setNewName("");
  };

  return (
    <div className="card" style={{ gridColumn: "1 / -1" }}>
      <div className="invPanelHeader">
        <div>
          <h2>Add-ons Table (<code>add_ons</code>)</h2>
          <p className="subtitle">
            Check the box to show an add-on in the Sell popup. Edit name, type, and extra price
            right in each row.
          </p>
        </div>
        {schemaReady && rows.length === 0 && (
          <button
            type="button"
            className="secondaryBtn"
            disabled={busy}
            onClick={() => void onSeedDefaults()}
          >
            Load Default Add-ons
          </button>
        )}
      </div>

      {!schemaReady ? (
        <div className="alert warn" style={{ marginTop: 12 }}>
          Run <code>supabase/migrations/0004_add_ons.sql</code> in your Supabase SQL Editor to
          create the <code>add_ons</code> table.
        </div>
      ) : (
        <>
          <div className="invTopbar" style={{ marginTop: 12 }}>
            <div className="invSearchWrap">
              <input
                type="search"
                placeholder="Search existing add-on (or type a new name to create)…"
                value={search}
                onChange={(e) => {
                  const val = e.target.value;
                  setSearch(val);
                  if (!newName || newName === search) setNewName(val);
                }}
              />
            </div>
            {trimmedSearch && !hasExactMatch && (
              <button
                type="button"
                className="primaryBtn"
                style={{ width: "auto", padding: "0 18px", minHeight: 42 }}
                disabled={busy}
                onClick={async () => {
                  await onCreate({
                    name: trimmedSearch,
                    groupType: newGroup,
                    extraAmount: toMinor(newPrice),
                    isEnabled: newEnabled,
                  });
                  setSearch("");
                  setNewName("");
                }}
              >
                + Create &ldquo;{trimmedSearch}&rdquo;
              </button>
            )}
          </div>

          <div className="tableWrap" style={{ marginTop: 12 }}>
            <table>
              <thead>
                <tr>
                  <th style={{ width: 70 }}>Show</th>
                  <th>Add-on Name</th>
                  <th style={{ width: 150 }}>Type</th>
                  <th style={{ width: 130 }}>Extra Price ({currency === "USD" ? "$" : "៛"})</th>
                  <th style={{ width: 90 }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.length === 0 && trimmedSearch ? (
                  <tr>
                    <td colSpan={5} style={{ color: "var(--muted)" }}>
                      No add-on matching &ldquo;{trimmedSearch}&rdquo;. Set type &amp; price below
                      or click <strong>+ Create &ldquo;{trimmedSearch}&rdquo;</strong>.
                    </td>
                  </tr>
                ) : null}
                {filteredRows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <input
                        type="checkbox"
                        checked={row.is_enabled}
                        aria-label={`Show ${row.name}`}
                        onChange={(e) => void onUpdate(row.id, { is_enabled: e.target.checked })}
                      />
                    </td>
                    <td>
                      <input
                        type="text"
                        defaultValue={row.name}
                        aria-label={`Name for ${row.name}`}
                        onBlur={(e) => {
                          const next = e.target.value.trim();
                          if (next && next !== row.name) {
                            void onUpdate(row.id, { name: next });
                          }
                        }}
                        style={{ width: "100%", minHeight: 36, padding: "0 10px", borderRadius: 10 }}
                      />
                    </td>
                    <td>
                      <select
                        value={row.group_type}
                        aria-label={`Type for ${row.name}`}
                        onChange={(e) =>
                          void onUpdate(row.id, {
                            group_type: e.target.value as AddonGroupType,
                          })
                        }
                        style={{ width: "100%", minHeight: 36, padding: "0 8px", borderRadius: 10 }}
                      >
                        <option value="extra_shot">Extra Shot</option>
                        <option value="milk">Milk</option>
                        <option value="topping">Topping</option>
                      </select>
                    </td>
                    <td>
                      <input
                        type="number"
                        min="0"
                        step={currency === "USD" ? "0.01" : "100"}
                        defaultValue={toDisplay(row.extra_amount)}
                        aria-label={`Price for ${row.name}`}
                        onBlur={(e) => {
                          const next = toMinor(e.target.value);
                          if (next !== row.extra_amount) {
                            void onUpdate(row.id, { extra_amount: next });
                          }
                        }}
                        style={{ width: "100%", minHeight: 36, padding: "0 10px", borderRadius: 10 }}
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="miniBtn danger"
                        disabled={busy}
                        onClick={() => void onDelete(row.id)}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}

                {/* New Add-on Input Row */}
                <tr>
                  <td>
                    <input
                      type="checkbox"
                      checked={newEnabled}
                      aria-label="Show new add-on"
                      onChange={(e) => setNewEnabled(e.target.checked)}
                    />
                  </td>
                  <td>
                    <input
                      type="text"
                      placeholder="New add-on name (e.g. Boba, Oat Milk, Extra Shot)"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      style={{ width: "100%", minHeight: 36, padding: "0 10px", borderRadius: 10 }}
                    />
                  </td>
                  <td>
                    <select
                      value={newGroup}
                      onChange={(e) => setNewGroup(e.target.value as AddonGroupType)}
                      style={{ width: "100%", minHeight: 36, padding: "0 8px", borderRadius: 10 }}
                    >
                      <option value="extra_shot">Extra Shot</option>
                      <option value="milk">Milk</option>
                      <option value="topping">Topping</option>
                    </select>
                  </td>
                  <td>
                    <input
                      type="number"
                      min="0"
                      step={currency === "USD" ? "0.01" : "100"}
                      value={newPrice}
                      onChange={(e) => setNewPrice(e.target.value)}
                      style={{ width: "100%", minHeight: 36, padding: "0 10px", borderRadius: 10 }}
                    />
                  </td>
                  <td>
                    <button
                      type="button"
                      className="miniBtn sell"
                      disabled={busy || !newName.trim()}
                      onClick={handleAddRow}
                    >
                      + Add
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

export function DrinkOptionsModal({
  productName,
  currency,
  locale,
  baseAmount,
  availableSizes,
  addonConfig,
  getShortagesForSize,
  busy,
  onCancel,
  onConfirm,
}: {
  productName: string;
  currency: Currency;
  locale: Locale;
  baseAmount: number;
  availableSizes: Array<{ size_code: SizeCode; unit_amount: number }>;
  addonConfig: AddonConfig;
  getShortagesForSize: (sizeCode: SizeCode | null) => string[];
  busy: boolean;
  onCancel: () => void;
  onConfirm: (selection: DrinkOptionsSelection, effectiveAmount: number) => void;
}) {
  const activeMilks = addonConfig.milks.filter((m) => m.enabled);
  const activeToppings = addonConfig.toppings.filter((t) => t.enabled);

  const [sizeCode, setSizeCode] = useState<SizeCode | null>(
    availableSizes[0]?.size_code ?? null,
  );
  const [sweetness, setSweetness] = useState<number>(50);
  const [milkType, setMilkType] = useState<string>(activeMilks[0]?.name ?? "Regular");
  const [extraShot, setExtraShot] = useState(false);
  const [toppings, setToppings] = useState<string[]>([]);

  const selectedSizeObj = availableSizes.find((s) => s.size_code === sizeCode);
  const milkFee = activeMilks.find((m) => m.name === milkType)?.extraAmount ?? 0;
  const extraShotFee = extraShot && addonConfig.extraShotEnabled ? addonConfig.extraShotAmount : 0;
  const toppingFee = toppings.reduce((sum, name) => {
    const match = activeToppings.find((t) => t.name === name);
    return sum + (match?.extraAmount ?? 0);
  }, 0);
  const effectiveAmount =
    (selectedSizeObj?.unit_amount ?? baseAmount) + milkFee + extraShotFee + toppingFee;
  const shortages = getShortagesForSize(sizeCode);

  const toggleTopping = (name: string) => {
    setToppings((prev) =>
      prev.includes(name) ? prev.filter((t) => t !== name) : [...prev, name],
    );
  };

  return (
    <div className="modalBackdrop" role="dialog" aria-modal="true">
      <div className="card modalCard invPanelAnim">
        <div className="invPanelHeader">
          <div>
            <h2>{productName}</h2>
            <p className="subtitle">Choose size &amp; drink options</p>
          </div>
          <button type="button" className="linkBtn" onClick={onCancel}>
            Close
          </button>
        </div>

        {/* Size */}
        {availableSizes.length > 0 && (
          <div style={{ marginTop: 14 }}>
            <strong className="optLabel">Size</strong>
            <div className="pillRow" style={{ marginTop: 6 }}>
              {availableSizes.map((s) => (
                <button
                  key={s.size_code}
                  type="button"
                  className={sizeCode === s.size_code ? "pill active" : "pill"}
                  onClick={() => setSizeCode(s.size_code)}
                >
                  {s.size_code} · {formatMoney(s.unit_amount, currency, locale)}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Sweetness */}
        <div style={{ marginTop: 12 }}>
          <strong className="optLabel">Sweetness</strong>
          <div className="pillRow" style={{ marginTop: 6 }}>
            {SWEETNESS_LEVELS.map((pct) => (
              <button
                key={pct}
                type="button"
                className={sweetness === pct ? "pill active" : "pill"}
                onClick={() => setSweetness(pct)}
              >
                {pct}%
              </button>
            ))}
          </div>
        </div>

        {/* Milk Type */}
        {activeMilks.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <strong className="optLabel">Milk Type</strong>
            <div className="pillRow" style={{ marginTop: 6 }}>
              {activeMilks.map((milk) => (
                <button
                  key={milk.id}
                  type="button"
                  className={milkType === milk.name ? "pill active" : "pill"}
                  onClick={() => setMilkType(milk.name)}
                >
                  {milk.name}
                  {milk.extraAmount > 0
                    ? ` (+${formatMoney(milk.extraAmount, currency, locale)})`
                    : ""}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Extra Shot */}
        {addonConfig.extraShotEnabled && (
          <div style={{ marginTop: 12 }}>
            <label className="checkboxRow" style={{ marginTop: 4 }}>
              <input
                type="checkbox"
                checked={extraShot}
                onChange={(e) => setExtraShot(e.target.checked)}
              />
              Extra Shot (+{formatMoney(addonConfig.extraShotAmount, currency, locale)})
            </label>
          </div>
        )}

        {/* Toppings */}
        {activeToppings.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <strong className="optLabel">Toppings / Extras</strong>
            <div className="pillRow" style={{ marginTop: 6 }}>
              {activeToppings.map((topping) => (
                <button
                  key={topping.id}
                  type="button"
                  className={toppings.includes(topping.name) ? "pill active" : "pill"}
                  onClick={() => toggleTopping(topping.name)}
                >
                  {topping.name}
                  {topping.extraAmount > 0
                    ? ` (+${formatMoney(topping.extraAmount, currency, locale)})`
                    : ""}
                </button>
              ))}
            </div>
          </div>
        )}

        {shortages.length > 0 && (
          <div className="alert warn" style={{ marginTop: 10 }}>
            <strong>Not enough stock:</strong> {shortages.join(" · ")}
          </div>
        )}

        <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
          <button type="button" className="secondaryBtn" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="primaryBtn"
            disabled={busy}
            onClick={() =>
              onConfirm(
                { sizeCode, sweetness, milkType, extraShot, toppings },
                effectiveAmount,
              )
            }
          >
            {busy
              ? "Selling…"
              : `Sell · ${formatMoney(effectiveAmount, currency, locale)}`}
          </button>
        </div>
      </div>
    </div>
  );
}
