"use client";

import { useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import {
  formatBytes,
  optimizeProductImage,
  uploadImageToCloudflare,
} from "../lib/image-upload";
import type { DashIngredient, IngredientUnit } from "./inventory-dashboard";
import type {
  AddonGroupType,
  AddonRow,
  DraftSizesMap,
  SizeCode,
} from "./product-editor";
import { SIZE_CODES } from "./product-editor";

export interface SimpleCategory {
  id: string;
  name: string;
  name_km: string | null;
}

const DEFAULT_CATEGORIES = ["Coffee", "Tea", "Bakery"] as const;

function formatRiel(amount: number): string {
  const rounded = Math.round(Number.isFinite(amount) ? amount : 0);
  return `${rounded.toLocaleString("en-US")} ៛`;
}

function parseRiel(raw: string): number {
  const cleaned = raw.replace(/[^\d.]/g, "");
  if (!cleaned) return 0;
  const val = Number.parseFloat(cleaned);
  return Number.isFinite(val) && val >= 0 ? Math.round(val) : 0;
}

export function AddProductScreen({
  isEditing,
  prodName,
  setProdName,
  prodNameKm,
  setProdNameKm,
  prodCategoryId,
  setProdCategoryId,
  categories,
  onCreateCategory,
  sizes,
  setSizes,
  ingredients,
  onQuickCreateIngredient,
  addonRows,
  addonsSchemaReady,
  onToggleAddon,
  onUpdateAddonPrice,
  onCreateAddon,
  prodSku,
  setProdSku,
  prodBarcode,
  setProdBarcode,
  prodPhotoUrl,
  setProdPhotoUrl,
  busy,
  onCancel,
  onSubmit,
}: {
  isEditing: boolean;
  prodName: string;
  setProdName: (v: string) => void;
  prodNameKm: string;
  setProdNameKm: (v: string) => void;
  prodCategoryId: string;
  setProdCategoryId: (v: string) => void;
  categories: SimpleCategory[];
  onCreateCategory: (name: string) => Promise<string | null>;
  sizes: DraftSizesMap;
  setSizes: (next: DraftSizesMap) => void;
  ingredients: DashIngredient[];
  onQuickCreateIngredient: (input: {
    name: string;
    unit: IngredientUnit;
    initialQty: number;
    threshold: number;
    costPerUnitAmount: number | null;
  }) => Promise<string | null>;
  addonRows: AddonRow[];
  addonsSchemaReady: boolean;
  onToggleAddon: (id: string, enabled: boolean) => Promise<void>;
  onUpdateAddonPrice: (id: string, extraAmount: number) => Promise<void>;
  onCreateAddon: (input: {
    name: string;
    groupType: AddonGroupType;
    extraAmount: number;
    isEnabled: boolean;
  }) => Promise<void>;
  prodSku: string;
  setProdSku: (v: string) => void;
  prodBarcode: string;
  setProdBarcode: (v: string) => void;
  prodPhotoUrl: string;
  setProdPhotoUrl: (v: string) => void;
  busy: boolean;
  onCancel: () => void;
  onSubmit: (event: FormEvent) => Promise<void>;
}) {
  const [selectedSize, setSelectedSize] = useState<SizeCode>("M");
  const [validationError, setValidationError] = useState("");

  // New category inline input
  const [showNewCat, setShowNewCat] = useState(false);
  const [newCatName, setNewCatName] = useState("");

  // Inline create ingredient form
  const [showNewIng, setShowNewIng] = useState(false);
  const [newIngName, setNewIngName] = useState("");
  const [newIngUnit, setNewIngUnit] = useState<IngredientUnit>("g");
  const [newIngCost, setNewIngCost] = useState("");
  const [newIngQty, setNewIngQty] = useState("1000");

  // Inline new add-on form
  const [showNewAddon, setShowNewAddon] = useState(false);
  const [newAddonName, setNewAddonName] = useState("");
  const [newAddonGroup, setNewAddonGroup] = useState<AddonGroupType>("topping");
  const [newAddonPrice, setNewAddonPrice] = useState("2000");

  // Photo optimization & Cloudflare R2 upload state
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoStatus, setPhotoStatus] = useState("");
  const [photoError, setPhotoError] = useState("");

  const handlePhotoFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setPhotoError("");
    setPhotoStatus("Optimizing image…");
    setUploadingPhoto(true);
    try {
      const optimized = await optimizeProductImage(file, 800, 0.82);
      setPhotoStatus(
        `Uploading (${formatBytes(optimized.originalBytes)} → ${formatBytes(optimized.optimizedBytes)})…`,
      );
      const uploaded = await uploadImageToCloudflare(optimized);
      setProdPhotoUrl(uploaded.url);
      setPhotoStatus(
        `Uploaded to Cloudflare R2 · ${formatBytes(optimized.originalBytes)} → ${formatBytes(optimized.optimizedBytes)} (${optimized.width}×${optimized.height})`,
      );
    } catch (err) {
      setPhotoStatus("");
      setPhotoError(
        err instanceof Error ? err.message : "Could not upload image to Cloudflare.",
      );
    } finally {
      setUploadingPhoto(false);
    }
  };

  const ingredientById = useMemo(() => {
    const map = new Map<string, DashIngredient>();
    for (const ing of ingredients) map.set(ing.id, ing);
    return map;
  }, [ingredients]);

  const currentSize = sizes[selectedSize];

  const updateSize = (code: SizeCode, patch: Partial<DraftSizesMap[SizeCode]>) => {
    setSizes({
      ...sizes,
      [code]: { ...sizes[code], ...patch },
    });
  };

  // Live cost calculation from recipe ingredients for the selected size
  const selectedPriceRiel = parseRiel(currentSize.price);
  const selectedCostRiel = useMemo(() => {
    let total = 0;
    for (const row of currentSize.recipe) {
      const ing = ingredientById.get(row.ingredientId);
      const qty = Number.parseFloat(row.quantity) || 0;
      const unitCost = Number(ing?.cost_per_unit_amount ?? 0);
      total += qty * unitCost;
    }
    return Math.round(total);
  }, [currentSize.recipe, ingredientById]);
  const selectedProfitRiel = selectedPriceRiel - selectedCostRiel;
  const marginPercent =
    selectedPriceRiel > 0 ? Math.round((selectedProfitRiel / selectedPriceRiel) * 100) : 0;

  // Category buttons: Coffee, Tea, Bakery + any custom DB categories (no Uncategorized)
  const categoryButtons = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ label: string; id: string | null }> = [];
    for (const name of DEFAULT_CATEGORIES) {
      const match = categories.find((c) => c.name.toLowerCase() === name.toLowerCase());
      list.push({ label: name, id: match?.id ?? null });
      seen.add(name.toLowerCase());
    }
    for (const c of categories) {
      if (!seen.has(c.name.toLowerCase())) {
        list.push({ label: c.name, id: c.id });
        seen.add(c.name.toLowerCase());
      }
    }
    return list;
  }, [categories]);

  const handleCategoryClick = async (btn: { label: string; id: string | null }) => {
    if (btn.id) {
      setProdCategoryId(btn.id);
      return;
    }
    const createdId = await onCreateCategory(btn.label);
    if (createdId) setProdCategoryId(createdId);
  };

  const handleSaveNewCategory = async () => {
    const trimmed = newCatName.trim();
    if (!trimmed) return;
    const createdId = await onCreateCategory(trimmed);
    if (createdId) {
      setProdCategoryId(createdId);
      setNewCatName("");
      setShowNewCat(false);
    }
  };

  const handleCreateIngredient = async () => {
    if (!newIngName.trim()) return;
    const costVal = newIngCost.trim() ? Number.parseFloat(newIngCost) : null;
    const createdId = await onQuickCreateIngredient({
      name: newIngName.trim(),
      unit: newIngUnit,
      initialQty: Number.parseFloat(newIngQty) || 0,
      threshold: 100,
      costPerUnitAmount: costVal !== null && Number.isFinite(costVal) ? Math.round(costVal) : null,
    });
    if (createdId) {
      updateSize(selectedSize, {
        recipe: [...currentSize.recipe, { ingredientId: createdId, quantity: "1" }],
      });
      setNewIngName("");
      setNewIngCost("");
      setShowNewIng(false);
    }
  };

  const handleCreateAddon = async () => {
    if (!newAddonName.trim()) return;
    await onCreateAddon({
      name: newAddonName.trim(),
      groupType: newAddonGroup,
      extraAmount: parseRiel(newAddonPrice),
      isEnabled: true,
    });
    setNewAddonName("");
    setNewAddonPrice("2000");
    setShowNewAddon(false);
  };

  const handleValidateAndSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setValidationError("");

    if (!prodName.trim()) {
      setValidationError("Please enter a product name in English before saving.");
      return;
    }
    const enabledSizes = SIZE_CODES.filter((code) => sizes[code].enabled);
    if (enabledSizes.length === 0) {
      setValidationError("Please turn on at least one size (S, M, or L).");
      return;
    }
    const missingPrice = enabledSizes.find((code) => parseRiel(sizes[code].price) <= 0);
    if (missingPrice) {
      setSelectedSize(missingPrice);
      setValidationError(`Please enter a price in Khmer riel (៛) for size ${missingPrice}.`);
      return;
    }

    await onSubmit(event);
  };

  const otherSizesWithRecipe = SIZE_CODES.filter(
    (code) => code !== selectedSize && sizes[code].recipe.length > 0,
  );

  return (
    <form className="apScreen" onSubmit={handleValidateAndSubmit} noValidate>
      {/* TOP BAR */}
      <div className="apTopbar">
        <h1>{isEditing ? "Edit product" : "Add product"}</h1>
        <div className="apTopActions">
          <button type="button" className="apBtnCancel" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="apBtnSave" disabled={busy}>
            {busy ? "Saving…" : "Save product"}
          </button>
        </div>
      </div>

      {validationError && (
        <div className="apAlertError" role="alert">
          {validationError}
        </div>
      )}

      {/* TWO-COLUMN BUSINESS LAYOUT */}
      <div className="apLayout">
        {/* LEFT SIDE */}
        <div className="apColLeft">
          {/* 1. Basic info */}
          <section className="apCard">
            <h2 className="apCardTitle">1. Basic info</h2>

            <div className="apGrid2">
              <div className="apField">
                <label htmlFor="apNameEn">Name (English)</label>
                <input
                  id="apNameEn"
                  type="text"
                  placeholder="e.g. Iced Latte"
                  value={prodName}
                  onChange={(e) => {
                    setProdName(e.target.value);
                    if (validationError) setValidationError("");
                  }}
                />
              </div>
              <div className="apField">
                <label htmlFor="apNameKm">Name (Khmer)</label>
                <input
                  id="apNameKm"
                  type="text"
                  placeholder="ឧ. កាហ្វេឡាតេទឹកកក"
                  value={prodNameKm}
                  onChange={(e) => setProdNameKm(e.target.value)}
                />
              </div>
            </div>

            <div className="apField" style={{ marginTop: 18, marginBottom: 0 }}>
              <label>Category</label>
              <div className="apChipRow">
                {categoryButtons.map((btn) => {
                  const isActive = Boolean(btn.id && btn.id === prodCategoryId);
                  return (
                    <button
                      key={btn.label}
                      type="button"
                      disabled={busy}
                      className={isActive ? "apChip active" : "apChip"}
                      onClick={() => void handleCategoryClick(btn)}
                    >
                      {btn.label}
                    </button>
                  );
                })}
                <button
                  type="button"
                  className="apChip dashed"
                  onClick={() => setShowNewCat((v) => !v)}
                >
                  + New category
                </button>
              </div>

              {showNewCat && (
                <div className="apInlineBar">
                  <input
                    type="text"
                    placeholder="Category name"
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                  />
                  <button
                    type="button"
                    className="apBtnSecondary"
                    disabled={busy || !newCatName.trim()}
                    onClick={() => void handleSaveNewCategory()}
                  >
                    Add
                  </button>
                </div>
              )}
            </div>
          </section>

          {/* 2. Size, price and recipe */}
          <section className="apCard">
            <h2 className="apCardTitle">2. Size, price and recipe</h2>

            {/* S, M, L buttons showing each price with on/off toggle */}
            <div className="apSizeGrid">
              {SIZE_CODES.map((code) => {
                const s = sizes[code];
                const isSelected = selectedSize === code;
                const priceVal = parseRiel(s.price);
                return (
                  <div
                    key={code}
                    className={`apSizeTile ${isSelected ? "selected" : ""} ${s.enabled ? "" : "off"}`}
                  >
                    <button
                      type="button"
                      className="apSizeTileMain"
                      onClick={() => setSelectedSize(code)}
                    >
                      <span className="apSizeCode">{code}</span>
                      <span className="apSizePrice">
                        {s.enabled
                          ? priceVal > 0
                            ? formatRiel(priceVal)
                            : "Set price"
                          : "Off"}
                      </span>
                    </button>
                    <label className="apSizeToggle">
                      <input
                        type="checkbox"
                        checked={s.enabled}
                        onChange={(e) => updateSize(code, { enabled: e.target.checked })}
                      />
                      <span>{s.enabled ? "On" : "Off"}</span>
                    </label>
                  </div>
                );
              })}
            </div>

            {/* Selected size price & recipe ONLY */}
            <div className="apSizeDetail">
              <div className="apSizeDetailTop">
                <div className="apField" style={{ marginBottom: 0, maxWidth: 260 }}>
                  <label htmlFor={`apPrice-${selectedSize}`}>
                    Size {selectedSize} price (៛)
                  </label>
                  <input
                    id={`apPrice-${selectedSize}`}
                    type="number"
                    min="0"
                    step="100"
                    disabled={!currentSize.enabled}
                    placeholder="10000"
                    value={currentSize.price}
                    onChange={(e) => {
                      updateSize(selectedSize, { price: e.target.value });
                      if (validationError) setValidationError("");
                    }}
                  />
                </div>

                {otherSizesWithRecipe.length > 0 && (
                  <div className="apCopyWrap">
                    <span>Copy recipe from:</span>
                    {otherSizesWithRecipe.map((from) => (
                      <button
                        key={from}
                        type="button"
                        className="apBtnSmall"
                        onClick={() =>
                          updateSize(selectedSize, {
                            recipe: sizes[from].recipe.map((r) => ({ ...r })),
                          })
                        }
                      >
                        Size {from}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="apRecipeHeader">
                <strong>Size {selectedSize} recipe</strong>
                <div className="apRecipeBtns">
                  <button
                    type="button"
                    className="apBtnSmall"
                    disabled={ingredients.length === 0 || !currentSize.enabled}
                    onClick={() =>
                      updateSize(selectedSize, {
                        recipe: [
                          ...currentSize.recipe,
                          { ingredientId: ingredients[0]?.id ?? "", quantity: "1" },
                        ],
                      })
                    }
                  >
                    + Add ingredient
                  </button>
                  <button
                    type="button"
                    className="apBtnSmall"
                    disabled={!currentSize.enabled}
                    onClick={() => setShowNewIng((v) => !v)}
                  >
                    Create new ingredient
                  </button>
                </div>
              </div>

              {showNewIng && (
                <div className="apNewIngBox">
                  <div className="apNewIngGrid">
                    <input
                      type="text"
                      placeholder="Ingredient name"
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
                      placeholder="Cost / unit (៛)"
                      value={newIngCost}
                      onChange={(e) => setNewIngCost(e.target.value)}
                    />
                    <input
                      type="number"
                      min="0"
                      placeholder="Stock qty"
                      value={newIngQty}
                      onChange={(e) => setNewIngQty(e.target.value)}
                    />
                    <button
                      type="button"
                      className="apBtnSecondary"
                      disabled={busy || !newIngName.trim()}
                      onClick={() => void handleCreateIngredient()}
                    >
                      Save
                    </button>
                  </div>
                </div>
              )}

              {currentSize.recipe.length === 0 ? (
                <p className="apEmptyText">
                  No ingredients added for size {selectedSize} yet. Products with a recipe track
                  stock automatically on every sale.
                </p>
              ) : (
                <div className="apRecipeTable">
                  <div className="apRecipeColsHead">
                    <span>Ingredient</span>
                    <span>Amount</span>
                    <span>Unit</span>
                    <span>Cost</span>
                    <span />
                  </div>
                  {currentSize.recipe.map((row, idx) => {
                    const ing = ingredientById.get(row.ingredientId);
                    const qty = Number.parseFloat(row.quantity) || 0;
                    const rowCost = Math.round(qty * Number(ing?.cost_per_unit_amount ?? 0));
                    return (
                      <div key={idx} className="apRecipeRow">
                        <select
                          aria-label="Ingredient"
                          value={row.ingredientId}
                          onChange={(e) =>
                            updateSize(selectedSize, {
                              recipe: currentSize.recipe.map((item, i) =>
                                i === idx ? { ...item, ingredientId: e.target.value } : item,
                              ),
                            })
                          }
                        >
                          {ingredients.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {opt.name}
                            </option>
                          ))}
                        </select>
                        <input
                          aria-label="Amount"
                          type="number"
                          min="0.001"
                          step="0.001"
                          value={row.quantity}
                          onChange={(e) =>
                            updateSize(selectedSize, {
                              recipe: currentSize.recipe.map((item, i) =>
                                i === idx ? { ...item, quantity: e.target.value } : item,
                              ),
                            })
                          }
                        />
                        <span className="apUnitTag">{ing?.unit ?? "—"}</span>
                        <span className="apRowCost">{formatRiel(rowCost)}</span>
                        <button
                          type="button"
                          className="apBtnRemove"
                          aria-label="Remove ingredient"
                          onClick={() =>
                            updateSize(selectedSize, {
                              recipe: currentSize.recipe.filter((_, i) => i !== idx),
                            })
                          }
                        >
                          Remove
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </div>

        {/* RIGHT SIDE */}
        <div className="apColRight">
          {/* Profit Box */}
          <section className="apCard apProfitCard">
            <h2 className="apCardTitle">Profit (Size {selectedSize})</h2>
            <div className="apProfitRow">
              <span>Price</span>
              <strong>{formatRiel(selectedPriceRiel)}</strong>
            </div>
            <div className="apProfitRow">
              <span>Ingredient cost</span>
              <strong>{formatRiel(selectedCostRiel)}</strong>
            </div>
            <div className="apProfitDivider" />
            <div className="apProfitRow total">
              <span>Profit</span>
              <strong className={selectedProfitRiel < 0 ? "loss" : "gain"}>
                {formatRiel(selectedProfitRiel)}
                {selectedPriceRiel > 0 ? ` (${marginPercent}%)` : ""}
              </strong>
            </div>
            <p className="apHelper">
              Calculated automatically from the recipe. Stock is tracked automatically for products
              with a recipe.
            </p>
          </section>

          {/* Add-ons */}
          <section className="apCard">
            <div className="apCardHeaderRow">
              <h2 className="apCardTitle" style={{ marginBottom: 0 }}>
                Add-ons
              </h2>
              {addonsSchemaReady && (
                <button
                  type="button"
                  className="apBtnSmall"
                  onClick={() => setShowNewAddon((v) => !v)}
                >
                  + New add-on
                </button>
              )}
            </div>

            {!addonsSchemaReady ? (
              <p className="apEmptyText">
                Run <code>0004_add_ons.sql</code> in Supabase to enable add-ons.
              </p>
            ) : (
              <>
                <div className="apAddonList">
                  {addonRows.length === 0 && (
                    <p className="apEmptyText">
                      No add-ons yet. Click &ldquo;+ New add-on&rdquo; to add Extra shot, Oat milk,
                      or Boba.
                    </p>
                  )}
                  {addonRows.map((row) => (
                    <div key={row.id} className="apAddonRow">
                      <label className="apAddonCheck">
                        <input
                          type="checkbox"
                          checked={row.is_enabled}
                          onChange={(e) => void onToggleAddon(row.id, e.target.checked)}
                        />
                        <span>{row.name}</span>
                      </label>
                      <div className="apAddonPriceWrap">
                        <input
                          type="number"
                          min="0"
                          step="100"
                          aria-label={`${row.name} extra price`}
                          defaultValue={String(row.extra_amount)}
                          onBlur={(e) => {
                            const next = parseRiel(e.target.value);
                            if (next !== Number(row.extra_amount)) {
                              void onUpdateAddonPrice(row.id, next);
                            }
                          }}
                        />
                        <span>៛</span>
                      </div>
                    </div>
                  ))}
                </div>

                {showNewAddon && (
                  <div className="apNewAddonBox">
                    <input
                      type="text"
                      placeholder="Name (e.g. Boba, Oat milk)"
                      value={newAddonName}
                      onChange={(e) => setNewAddonName(e.target.value)}
                    />
                    <div className="apGrid2" style={{ marginTop: 8 }}>
                      <select
                        value={newAddonGroup}
                        onChange={(e) => setNewAddonGroup(e.target.value as AddonGroupType)}
                      >
                        <option value="extra_shot">Extra shot</option>
                        <option value="milk">Milk</option>
                        <option value="topping">Topping</option>
                      </select>
                      <input
                        type="number"
                        min="0"
                        step="100"
                        placeholder="Price (៛)"
                        value={newAddonPrice}
                        onChange={(e) => setNewAddonPrice(e.target.value)}
                      />
                    </div>
                    <button
                      type="button"
                      className="apBtnSecondary"
                      style={{ marginTop: 8, width: "100%" }}
                      disabled={busy || !newAddonName.trim()}
                      onClick={() => void handleCreateAddon()}
                    >
                      Save add-on
                    </button>
                  </div>
                )}
              </>
            )}
          </section>

          {/* Always-visible Product Photo Upload card (WebP optimized -> Cloudflare R2) */}
          <section className="apCard">
            <div className="apCardHeaderRow">
              <h2 className="apCardTitle" style={{ marginBottom: 0 }}>
                Product photo
              </h2>
              <span className="apHelper" style={{ marginTop: 0 }}>
                WebP · Cloudflare R2
              </span>
            </div>

            <div style={{ display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
              {prodPhotoUrl ? (
                <img
                  src={prodPhotoUrl}
                  alt={prodName || "Product preview"}
                  style={{
                    width: 84,
                    height: 84,
                    objectFit: "cover",
                    borderRadius: 14,
                    border: "1px solid #d5dcd7",
                    flexShrink: 0,
                  }}
                />
              ) : (
                <div
                  aria-hidden="true"
                  style={{
                    width: 84,
                    height: 84,
                    borderRadius: 14,
                    border: "2px dashed #c6d0c9",
                    background: "#f6f8f6",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: "0.78rem",
                    fontWeight: 600,
                    color: "#6b776f",
                    flexShrink: 0,
                  }}
                >
                  No photo
                </div>
              )}

              <div style={{ display: "flex", flexDirection: "column", gap: 8, flex: 1, minWidth: 160 }}>
                <label
                  htmlFor="apPhotoFile"
                  className="apBtnSecondary"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: "fit-content",
                    cursor: uploadingPhoto || busy ? "not-allowed" : "pointer",
                  }}
                >
                  {uploadingPhoto ? "Uploading…" : prodPhotoUrl ? "Change photo" : "Upload photo"}
                </label>
                <input
                  id="apPhotoFile"
                  type="file"
                  accept="image/*"
                  disabled={uploadingPhoto || busy}
                  onChange={(e) => void handlePhotoFileChange(e)}
                  style={{ display: "none" }}
                />
                {prodPhotoUrl && (
                  <button
                    type="button"
                    className="apBtnRemove"
                    style={{ width: "fit-content" }}
                    onClick={() => {
                      setProdPhotoUrl("");
                      setPhotoStatus("");
                      setPhotoError("");
                    }}
                  >
                    Remove photo
                  </button>
                )}
              </div>
            </div>

            {photoStatus && (
              <p style={{ margin: "10px 0 0", fontSize: "0.85rem", color: "#166534", fontWeight: 600 }}>
                {photoStatus}
              </p>
            )}
            {photoError && (
              <p style={{ margin: "10px 0 0", fontSize: "0.85rem", color: "#b91c1c", fontWeight: 600 }}>
                {photoError}
              </p>
            )}
          </section>

          {/* More section, closed by default */}
          <details className="apCard apMoreCard">
            <summary className="apMoreSummary">More (photo URL, SKU, barcode)</summary>
            <div className="apMoreBody">
              <div className="apField">
                <label htmlFor="apPhotoUrl">Photo URL (saved automatically on upload)</label>
                <input
                  id="apPhotoUrl"
                  type="url"
                  placeholder="https://..."
                  value={prodPhotoUrl}
                  onChange={(e) => setProdPhotoUrl(e.target.value)}
                />
              </div>
              <div className="apField">
                <label htmlFor="apSku">SKU</label>
                <input
                  id="apSku"
                  type="text"
                  placeholder="Optional"
                  value={prodSku}
                  onChange={(e) => setProdSku(e.target.value)}
                />
              </div>
              <div className="apField" style={{ marginBottom: 0 }}>
                <label htmlFor="apBarcode">Barcode</label>
                <input
                  id="apBarcode"
                  type="text"
                  placeholder="Optional"
                  value={prodBarcode}
                  onChange={(e) => setProdBarcode(e.target.value)}
                />
              </div>
            </div>
          </details>
        </div>
      </div>
    </form>
  );
}
