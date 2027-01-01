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
import { PosCheck, PosSelect } from "./pos-controls";
import { WorkspaceIcon } from "./workspace-icon";
import type { Locale } from "@pos/shared";
import "./add-product.css";

export interface SimpleCategory {
  id: string;
  name: string;
  name_km: string | null;
}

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
  locale = "en",
  isEditing,
  isAvailable,
  onToggleAvailable,
  onDelete,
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
  locale?: Locale;
  isEditing: boolean;
  isAvailable?: boolean;
  onToggleAvailable?: () => void;
  onDelete?: () => void;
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
  const t = (en: string, km: string) => (locale === "km" ? km : en);
  const [selectedSize, setSelectedSize] = useState<SizeCode>(() => SIZE_CODES.find((code) => sizes[code].enabled) ?? "S");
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
        `Uploaded · ${formatBytes(optimized.optimizedBytes)} (${optimized.width}×${optimized.height})`,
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

  const currentRecipeCost = useMemo(() => {
    return currentSize.recipe.reduce((sum, row) => {
      const ing = ingredientById.get(row.ingredientId);
      const qty = Number.parseFloat(row.quantity) || 0;
      return sum + Math.round(qty * Number(ing?.cost_per_unit_amount ?? 0));
    }, 0);
  }, [currentSize.recipe, ingredientById]);

  const currentPrice = parseRiel(currentSize.price);
  const currentProfit = currentPrice - currentRecipeCost;
  const currentMargin = currentPrice > 0 ? Math.round((currentProfit / currentPrice) * 100) : 0;

  const updateSize = (code: SizeCode, patch: Partial<DraftSizesMap[SizeCode]>) => {
    setSizes({
      ...sizes,
      [code]: { ...sizes[code], ...patch },
    });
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

  return (
    <form className="apScreen" onSubmit={handleValidateAndSubmit} noValidate>
      {/* Sticky Top Bar */}
      <div className="apTopbar">
        <div className="apTitleWrap">
          <button
            type="button"
            className="apBackBtn"
            aria-label="Back to products"
            disabled={busy}
            onClick={onCancel}
          >
            <WorkspaceIcon name="left" size={18} />
          </button>
          <div className="apTitleText">
            <h1>{isEditing ? t("Edit product", "កែប្រែផលិតផល") : t("Add product", "បន្ថែមផលិតផល")}</h1>
            {prodName.trim() && <span className="apTitleSub">{locale === "km" && prodNameKm.trim() ? prodNameKm : prodName}</span>}
          </div>
        </div>
        <div className="apTopActions">
          <button type="button" className="apBtnCancel" disabled={busy} onClick={onCancel}>
            {t("Cancel", "បោះបង់")}
          </button>
          <button type="submit" className="apBtnSave" disabled={busy}>
            {busy ? t("Saving…", "កំពុងរក្សាទុក…") : t("Save", "រក្សាទុក")}
          </button>
        </div>
      </div>

      {validationError && (
        <div className="apAlertError" role="alert">
          {validationError}
        </div>
      )}

      {/* Two-Column Business Layout */}
      <div className="apLayout">
        {/* LEFT SIDE */}
        <div className="apColLeft">
          {/* 1. Basic info + integrated product photo */}
          <section className="apCard">
            <h2 className="apCardTitle">{t("Basic info", "ព័ត៌មានមូលដ្ឋាន")}</h2>

            <div className="apBasicTop">
              <div className="apPhotoBlock">
                <label
                  htmlFor="apPhotoFile"
                  className={`apPhotoFrame ${prodPhotoUrl ? "hasImage" : ""}`}
                  title={uploadingPhoto ? t("Uploading…", "កំពុងផ្ទុកឡើង…") : t("Upload product photo", "បញ្ចូលរូបផលិតផល")}
                >
                  {prodPhotoUrl ? (
                    <img src={prodPhotoUrl} alt={prodName || "Product preview"} />
                  ) : (
                    <>
                      <WorkspaceIcon name="coffee" size={24} />
                      <span>{uploadingPhoto ? t("Uploading…", "កំពុងផ្ទុក…") : t("Add photo", "បន្ថែមរូប")}</span>
                    </>
                  )}
                </label>
                <input
                  id="apPhotoFile"
                  type="file"
                  accept="image/*"
                  disabled={uploadingPhoto || busy}
                  onChange={(e) => void handlePhotoFileChange(e)}
                  style={{ display: "none" }}
                />
                <div className="apPhotoBtns">
                  <label htmlFor="apPhotoFile" className="apBtnSmall" style={{ cursor: uploadingPhoto || busy ? "not-allowed" : "pointer" }}>
                    {uploadingPhoto ? t("Uploading…", "កំពុងផ្ទុក…") : prodPhotoUrl ? t("Change", "ប្តូរ") : t("Upload", "ផ្ទុកឡើង")}
                  </label>
                  {prodPhotoUrl && (
                    <button
                      type="button"
                      className="apBtnRemove"
                      onClick={() => {
                        setProdPhotoUrl("");
                        setPhotoStatus("");
                        setPhotoError("");
                      }}
                    >
                      {t("Remove", "លុប")}
                    </button>
                  )}
                </div>
              </div>

              <div className="apBasicFields">
                <div className="apGrid2">
                  <div className="apField">
                    <label htmlFor="apNameEn">{t("Name (English)", "ឈ្មោះ (អង់គ្លេស)")}</label>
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
                    <label htmlFor="apNameKm">{t("Name (Khmer)", "ឈ្មោះ (ខ្មែរ)")}</label>
                    <input
                      id="apNameKm"
                      type="text"
                      placeholder="ឧ. កាហ្វេឡាតេទឹកកក"
                      value={prodNameKm}
                      onChange={(e) => setProdNameKm(e.target.value)}
                    />
                  </div>
                </div>

                <div className="apField">
                  <label>{t("Category", "ប្រភេទ")}</label>
                  <div className="apCategoryControls">
                    <PosSelect
                      value={prodCategoryId}
                      onChange={setProdCategoryId}
                      label={t("Category", "ប្រភេទ")}
                      placeholder={t("Choose category", "ជ្រើសរើសប្រភេទ")}
                      options={categories.map((c) => ({ value: c.id, label: locale === "km" && c.name_km ? c.name_km : c.name }))}
                    />
                    <button type="button" className="apBtnSecondary" onClick={() => setShowNewCat((v) => !v)}>
                      {t("+ Category", "+ ប្រភេទ")}
                    </button>
                  </div>
                  {showNewCat && (
                    <div className="apInlineBar">
                      <input
                        type="text"
                        placeholder={t("Category name", "ឈ្មោះប្រភេទ")}
                        value={newCatName}
                        onChange={(e) => setNewCatName(e.target.value)}
                      />
                      <button
                        type="button"
                        className="apBtnSecondary"
                        disabled={busy || !newCatName.trim()}
                        onClick={() => void handleSaveNewCategory()}
                      >
                        {t("Add", "បន្ថែម")}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {photoStatus && <p className="apPhotoNote">{photoStatus}</p>}
            {photoError && <p className="apPhotoErr">{photoError}</p>}
          </section>

          {/* 2. Size, price and recipe */}
          <section className="apCard">
            <h2 className="apCardTitle">{t("Sizes, pricing & recipe", "ទំហំ តម្លៃ និងរូបមន្ត")}</h2>

            <div className="apSizeCards">
              {SIZE_CODES.map((code) => {
                const s = sizes[code];
                const isSelected = selectedSize === code;
                const priceVal = parseRiel(s.price);
                const toggleSize = (enabled: boolean) => {
                  updateSize(code, { enabled });
                  if (enabled) setSelectedSize(code);
                  else if (selectedSize === code) {
                    setSelectedSize(SIZE_CODES.find((c) => c !== code && sizes[c].enabled) ?? code);
                  }
                };
                return (
                  <div
                    key={code}
                    className={`apSizeCard ${isSelected ? "selected" : ""} ${s.enabled ? "on" : "off"}`}
                    onClick={() => setSelectedSize(code)}
                  >
                    <div className="apSizeCardTop">
                      <span className="apSizeCardBadge">{code}</span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={s.enabled}
                        aria-label={`Enable size ${code}`}
                        className={`apSizeSwitch ${s.enabled ? "checked" : ""}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSize(!s.enabled);
                        }}
                      >
                        <span className="apSizeSwitchThumb" />
                      </button>
                    </div>
                    <div className="apSizeCardPrice">
                      {s.enabled ? (priceVal > 0 ? formatRiel(priceVal) : t("Set price", "ដាក់តម្លៃ")) : t("Off", "បិទ")}
                    </div>
                  </div>
                );
              })}
            </div>

            {!currentSize.enabled ? (
              <div className="apSizeDisabledBox">
                <span>{t(`Size ${selectedSize} is turned off.`, `ទំហំ ${selectedSize} ត្រូវបានបិទ។`)}</span>
                <button
                  type="button"
                  className="apBtnSmall"
                  onClick={() => updateSize(selectedSize, { enabled: true })}
                >
                  {t(`Enable size ${selectedSize}`, `បើកទំហំ ${selectedSize}`)}
                </button>
              </div>
            ) : (
              <div className="apSizeDetail">
                <div className="apSizeDetailTop">
                  <div className="apField apPriceField">
                    <label htmlFor={`apPrice-${selectedSize}`}>{t(`Size ${selectedSize} price`, `តម្លៃទំហំ ${selectedSize}`)}</label>
                    <div className="apPriceInputWrap">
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
                      <span className="apInputSuffix">៛</span>
                    </div>
                  </div>

                  <div className="apCopyWrap">
                    <span>{t("Copy to", "ចម្លងទៅ")}</span>
                    <div className="apCopyBtns">
                      {SIZE_CODES.filter((code) => code !== selectedSize).map((to) => (
                        <button
                          key={to}
                          type="button"
                          className="apBtnSmall"
                          disabled={!currentSize.enabled}
                          onClick={() => {
                            if ((sizes[to].price || sizes[to].recipe.length) && !window.confirm(t(`Replace size ${to} price and recipe?`, `ជំនួសតម្លៃ និងរូបមន្តទំហំ ${to}?`))) return;
                            setSizes({
                              ...sizes,
                              [to]: {
                                enabled: true,
                                price: currentSize.price,
                                recipe: currentSize.recipe.map((row) => ({ ...row })),
                              },
                            });
                            setSelectedSize(to);
                          }}
                        >
                          {t(`Size ${to}`, `ទំហំ ${to}`)}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="apRecipeHeader">
                  <strong>
                    {t(`Size ${selectedSize} recipe`, `រូបមន្តទំហំ ${selectedSize}`)}
                    {currentSize.recipe.length > 0 && <span className="apRecipeCount">{currentSize.recipe.length}</span>}
                  </strong>
                  <div className="apRecipeBtns">
                    <button
                      type="button"
                      className="apBtnSmall"
                      disabled={ingredients.length === 0 || !currentSize.enabled}
                      onClick={() =>
                        updateSize(selectedSize, {
                          recipe: [...currentSize.recipe, { ingredientId: ingredients[0]?.id ?? "", quantity: "1" }],
                        })
                      }
                    >
                      {t("+ Ingredient", "+ គ្រឿងផ្សំ")}
                    </button>
                    <button type="button" className="apBtnSmall" disabled={!currentSize.enabled} onClick={() => setShowNewIng((v) => !v)}>
                      {t("+ New", "+ ថ្មី")}
                    </button>
                  </div>
                </div>

                {showNewIng && (
                  <div className="apNewIngBox">
                    <div className="apNewIngGrid">
                      <input type="text" placeholder={t("Ingredient name", "ឈ្មោះគ្រឿងផ្សំ")} value={newIngName} onChange={(e) => setNewIngName(e.target.value)} />
                      <PosSelect
                        label={t("Ingredient unit", "ឯកតា")}
                        placeholder={t("Unit", "ឯកតា")}
                        value={newIngUnit}
                        options={["g", "ml", "pcs", "shot"].map((v) => ({ value: v, label: v }))}
                        onChange={(v) => setNewIngUnit(v as IngredientUnit)}
                      />
                      <input type="number" min="0" placeholder={t("Cost / unit (៛)", "ថ្លៃ/ឯកតា (៛)")} value={newIngCost} onChange={(e) => setNewIngCost(e.target.value)} />
                      <input type="number" min="0" placeholder={t("Stock qty", "ចំនួនស្តុក")} value={newIngQty} onChange={(e) => setNewIngQty(e.target.value)} />
                      <button type="button" className="apBtnSecondary" disabled={busy || !newIngName.trim()} onClick={() => void handleCreateIngredient()}>
                        {t("Save", "រក្សាទុក")}
                      </button>
                    </div>
                  </div>
                )}

                {currentSize.recipe.length === 0 ? (
                  <p className="apEmptyText">
                    {t(
                      `No ingredients added for size ${selectedSize} yet. Linking a recipe deducts stock automatically on every sale.`,
                      `មិនទាន់មានគ្រឿងផ្សំសម្រាប់ទំហំ ${selectedSize}។ ការភ្ជាប់រូបមន្តនឹងកាត់ស្តុកស្វ័យប្រវត្តិពេលលក់។`,
                    )}
                  </p>
                ) : (
                  <>
                    <div className="apRecipeList">
                      {currentSize.recipe.map((row, idx) => {
                        const ing = ingredientById.get(row.ingredientId);
                        const qty = Number.parseFloat(row.quantity) || 0;
                        const rowCost = Math.round(qty * Number(ing?.cost_per_unit_amount ?? 0));
                        return (
                          <div key={idx} className="apRecipeItem">
                            <div className="apRecipeItemSelect">
                              <PosSelect
                                label={t("Ingredient", "គ្រឿងផ្សំ")}
                                placeholder={t("Choose ingredient", "ជ្រើសរើសគ្រឿងផ្សំ")}
                                value={row.ingredientId}
                                options={ingredients.map((i) => ({ value: i.id, label: locale === "km" && i.name_km ? i.name_km : i.name }))}
                                onChange={(ingredientId) =>
                                  updateSize(selectedSize, {
                                    recipe: currentSize.recipe.map((item, i) => (i === idx ? { ...item, ingredientId } : item)),
                                  })
                                }
                              />
                            </div>
                            <div className="apQtyUnitBox">
                              <input
                                aria-label="Amount"
                                type="number"
                                min="0.001"
                                step="0.001"
                                value={row.quantity}
                                onChange={(e) =>
                                  updateSize(selectedSize, {
                                    recipe: currentSize.recipe.map((item, i) => (i === idx ? { ...item, quantity: e.target.value } : item)),
                                  })
                                }
                              />
                              <span className="apQtyUnitTag">{ing?.unit ?? "—"}</span>
                            </div>
                            <span className="apRecipeItemCost">{formatRiel(rowCost)}</span>
                            <button
                              type="button"
                              className="apRecipeTrashBtn"
                              aria-label={t("Remove ingredient", "លុបគ្រឿងផ្សំ")}
                              title={t("Remove ingredient", "លុបគ្រឿងផ្សំ")}
                              onClick={() =>
                                updateSize(selectedSize, {
                                  recipe: currentSize.recipe.filter((_, i) => i !== idx),
                                })
                              }
                            >
                              <WorkspaceIcon name="trash" size={16} />
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    {currentPrice > 0 && (
                      <div className="apMarginBar">
                        <div className="apMarginStat">
                          <span>{t("Recipe cost", "ថ្លៃរូបមន្ត")}</span>
                          <strong>{formatRiel(currentRecipeCost)}</strong>
                        </div>
                        <div className={`apMarginStat ${currentProfit >= 0 ? "profit" : "loss"}`}>
                          <span>{t("Est. profit", "ចំណេញប៉ាន់ស្មាន")}</span>
                          <strong>{formatRiel(currentProfit)}</strong>
                        </div>
                        <div className={`apMarginStat ${currentProfit >= 0 ? "profit" : "loss"}`}>
                          <span>{t("Margin", "ភាគរយចំណេញ")}</span>
                          <strong>{currentMargin}%</strong>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </section>
        </div>

        {/* RIGHT SIDE */}
        <div className="apColRight">
          {/* Add-ons */}
          <section className="apCard">
            <div className="apCardHeaderRow">
              <h2 className="apCardTitle">{t("Add-ons", "គ្រឿងបន្ថែម")}</h2>
              {addonsSchemaReady && (
                <button type="button" className="apBtnSmall" onClick={() => setShowNewAddon((v) => !v)}>
                  {t("+ New add-on", "+ បន្ថែមថ្មី")}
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
                      {t("No add-ons yet. Click “+ New add-on” to add Extra shot, Oat milk, or Boba.", "មិនទាន់មានគ្រឿងបន្ថែម។ ចុច “+ បន្ថែមថ្មី”។")}
                    </p>
                  )}
                  {addonRows.map((row) => (
                    <div key={row.id} className="apAddonRow">
                      <strong>{row.name}</strong>
                      <PosCheck checked={row.is_enabled} label={`${t("Enable", "បើក")} ${row.name}`} onChange={(v) => void onToggleAddon(row.id, v)} />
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
                      placeholder={t("Name (e.g. Boba, Oat milk)", "ឈ្មោះ (ឧ. គុជ, ទឹកដោះគោស្រូវ)")}
                      value={newAddonName}
                      onChange={(e) => setNewAddonName(e.target.value)}
                    />
                    <div className="apGrid2" style={{ marginTop: 8 }}>
                      <PosSelect
                        label={t("Add-on group", "ក្រុមបន្ថែម")}
                        placeholder={t("Choose group", "ជ្រើសរើសក្រុម")}
                        value={newAddonGroup}
                        options={[
                          { value: "extra_shot", label: t("Extra shot", "ថែមកាហ្វេ") },
                          { value: "milk", label: t("Milk", "ទឹកដោះគោ") },
                          { value: "topping", label: t("Topping", "គ្រឿងដាក់លើ") },
                        ]}
                        onChange={(v) => setNewAddonGroup(v as AddonGroupType)}
                      />
                      <input type="number" min="0" step="100" placeholder={t("Price (៛)", "តម្លៃ (៛)")} value={newAddonPrice} onChange={(e) => setNewAddonPrice(e.target.value)} />
                    </div>
                    <button
                      type="button"
                      className="apBtnSecondary"
                      style={{ marginTop: 8, width: "100%" }}
                      disabled={busy || !newAddonName.trim()}
                      onClick={() => void handleCreateAddon()}
                    >
                      {t("Save add-on", "រក្សាទុក")}
                    </button>
                  </div>
                )}
              </>
            )}
          </section>

          {/* More details (collapsed by default) */}
          <details className="apCard apMoreCard">
            <summary className="apMoreSummary">{t("More details (SKU, barcode, photo URL)", "ព័ត៌មានបន្ថែម (SKU, បាកូដ, តំណរូប)")}</summary>
            <div className="apMoreBody">
              <div className="apField">
                <label htmlFor="apPhotoUrl">{t("Photo URL", "តំណរូបភាព")}</label>
                <input id="apPhotoUrl" type="url" placeholder="https://..." value={prodPhotoUrl} onChange={(e) => setProdPhotoUrl(e.target.value)} />
              </div>
              <div className="apField">
                <label htmlFor="apSku">SKU</label>
                <input id="apSku" type="text" placeholder={t("Optional", "ស្រេចចិត្ត")} value={prodSku} onChange={(e) => setProdSku(e.target.value)} />
              </div>
              <div className="apField">
                <label htmlFor="apBarcode">{t("Barcode", "បាកូដ")}</label>
                <input id="apBarcode" type="text" placeholder={t("Optional", "ស្រេចចិត្ត")} value={prodBarcode} onChange={(e) => setProdBarcode(e.target.value)} />
              </div>
            </div>
          </details>

          {/* Product visibility & delete (Edit mode only) */}
          {isEditing && (onToggleAvailable || onDelete) && (
            <section className="apCard apDangerCard">
              <div className="apDangerRow">
                <div className="apDangerInfo">
                  <strong>{t("Product status", "ស្ថានភាពផលិតផល")}</strong>
                  <small>
                    {isAvailable === false
                      ? t("Currently hidden from cashier & menu.", "កំពុងលាក់ពីម៉ាស៊ីនគិតលុយ និងម៉ឺនុយ។")
                      : t("Visible and ready to sell.", "បង្ហាញ និងរួចរាល់សម្រាប់លក់។")}
                  </small>
                </div>
                <div className="apDangerActions">
                  {onToggleAvailable && (
                    <button type="button" className="apBtnSecondary" disabled={busy} onClick={onToggleAvailable}>
                      {isAvailable === false ? t("Make available", "ដាក់លក់វិញ") : t("Hide product", "លាក់ផលិតផល")}
                    </button>
                  )}
                  {onDelete && (
                    <button type="button" className="apBtnRemove" disabled={busy} onClick={onDelete}>
                      {t("Delete product", "លុបផលិតផល")}
                    </button>
                  )}
                </div>
              </div>
            </section>
          )}
        </div>
      </div>
    </form>
  );
}
