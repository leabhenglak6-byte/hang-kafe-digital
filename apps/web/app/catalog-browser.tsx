"use client";

import { useState, type ReactNode } from "react";
import { formatMoney, type Locale } from "@pos/shared";
import type { DashIngredient, DashStock } from "./inventory-dashboard";
import type { IngredientUnit } from "./inventory-dashboard";
import { getSupabaseBrowserClient } from "../lib/supabase";
import { WorkspaceIcon } from "./workspace-icon";
import "./catalog.css";

type Product = { id: string; category_id: string | null; name: string; name_km: string | null;
  image_url?: string | null; currency: "KHR" | "USD"; unit_amount: number; is_available: boolean };
type Category = { id: string; name: string; name_km?: string | null; is_active?: boolean };

function CategoryManager({ categories, businessId, canEdit, locale, onChanged }: {
  categories: Category[]; businessId: string; canEdit: boolean; locale: Locale; onChanged: () => Promise<void>;
}) {
  const t = (en: string, km: string) => locale === "km" ? km : en;
  const [draft, setDraft] = useState<{ id?: string; name: string; km: string; active: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async () => {
    const client = getSupabaseBrowserClient();
    if (!client || !draft?.name.trim() || busy) return;
    setBusy(true); setError("");
    try {
      const values = { name: draft.name.trim(), name_km: draft.km.trim() || null, is_active: draft.active };
      const result = draft.id
        ? await client.from("categories").update(values).eq("id", draft.id).eq("business_id", businessId)
        : await client.from("categories").insert({ ...values, business_id: businessId });
      if (result.error) throw result.error;
      await onChanged(); setDraft(null);
    } catch (e) { setError(e && typeof e === "object" && "message" in e ? String(e.message) : "Could not save category."); }
    finally { setBusy(false); }
  };
  return <section className="categoryManager">
    <div className="addonManagerHead"><h2>{t("Categories", "ប្រភេទ")}</h2>
      {canEdit && <button type="button" className="primaryBtn" onClick={() => { setError(""); setDraft({ name: "", km: "", active: true }); }}>
        {t("+ Add category", "+ បន្ថែមប្រភេទ")}</button>}</div>
    {draft && <form className="addonTile" onSubmit={e => { e.preventDefault(); void save(); }}>
      <label className="fieldRow">{t("Name", "ឈ្មោះ")}<input required value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })}/></label>
      <label className="fieldRow">{t("Khmer name", "ឈ្មោះខ្មែរ")}<input value={draft.km} onChange={e => setDraft({ ...draft, km: e.target.value })}/></label>
      <label><input type="checkbox" checked={draft.active} onChange={e => setDraft({ ...draft, active: e.target.checked })}/> {t("Active", "សកម្ម")}</label>
      <div className="addonTileActions"><button type="button" className="secondaryBtn" onClick={() => setDraft(null)}>{t("Cancel", "បោះបង់")}</button>
        <button type="submit" className="primaryBtn" disabled={busy || !draft.name.trim()}>{t("Save", "រក្សាទុក")}</button></div>
      {error && <p role="alert">{error}</p>}
    </form>}
    <div className="catalogItems list">{categories.map(c => <button type="button" className="catalogItem" key={c.id} disabled={!canEdit}
      onClick={() => { setError(""); setDraft({ id: c.id, name: c.name, km: c.name_km ?? "", active: c.is_active !== false }); }}>
      <span className="catalogItemInfo"><strong>{locale === "km" ? c.name_km || c.name : c.name}</strong></span>
      <span className="catalogStatus">{c.is_active === false ? t("Hidden", "លាក់") : t("Active", "សកម្ម")}</span>
    </button>)}</div>
    {!categories.length && <p>{t("No categories yet.", "មិនទាន់មានប្រភេទ។")}</p>}
  </section>;
}

export function CatalogBrowser({ products, categories, ingredients, stock, locale, canEdit, onAdd, onEdit, onInventory, onChanged, businessId, branchId, addonsPanel, addonCount }: {
  products: Product[]; categories: Category[]; ingredients: DashIngredient[]; stock: Map<string, DashStock>;
  locale: Locale; canEdit: boolean; onAdd: () => void; onEdit: (product: Product) => void; onInventory: () => void;
  onChanged: () => Promise<void>; businessId: string; branchId: string; addonsPanel: ReactNode; addonCount: number;
}) {
  const [tab, setTab] = useState<"products" | "ingredients" | "addons" | "categories">("products");
  const [category, setCategory] = useState("all");
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"cards" | "list">("cards");
  const [selectedIngredient, setSelectedIngredient] = useState<DashIngredient | null>(null);
  const [ingredientDraft, setIngredientDraft] = useState<{ name: string; name_km: string; unit: IngredientUnit; cost: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [multiSelect, setMultiSelect] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkAction, setBulkAction] = useState("show");
  const [threshold, setThreshold] = useState("");
  const [bulkMessage, setBulkMessage] = useState("");
  const toggleSelected = (id: string) => setSelectedIds(current =>
    current.includes(id) ? current.filter(value => value !== id) : [...current, id]);
  const applyBulk = async () => {
    const client = getSupabaseBrowserClient();
    if (!client || !selectedIds.length || saving) return;
    if (bulkAction === "threshold" && (!branchId || threshold.trim() === "" || !Number.isFinite(Number(threshold)) || Number(threshold) < 0)) {
      setBulkMessage(t("Enter a valid low-stock level.", "បញ្ចូលកម្រិតស្តុកទាបត្រឹមត្រូវ។")); return;
    }
    setSaving(true); setBulkMessage("");
    try {
      if (bulkAction === "threshold") {
        const { data, error } = await client.from("ingredient_stock").update({ low_stock_threshold: Number(threshold) })
          .eq("business_id", businessId).eq("branch_id", branchId).in("ingredient_id", selectedIds).select("ingredient_id");
        if (error) throw error;
        setBulkMessage(data?.length === selectedIds.length ? t("Low-stock levels updated.", "បានកែប្រែកម្រិតស្តុក។")
          : t("Updated existing stock records only. Some selected ingredients have no stock record.", "កែប្រែតែទិន្នន័យស្តុកដែលមានស្រាប់។"));
      } else {
        const { error } = await client.from("ingredients").update({ is_active: bulkAction === "show" })
          .eq("business_id", businessId).in("id", selectedIds);
        if (error) throw error;
        setBulkMessage(t("Ingredients updated.", "បានកែប្រែគ្រឿងផ្សំ។"));
      }
      await onChanged(); setSelectedIds([]);
    } catch (e) { setBulkMessage(e && typeof e === "object" && "message" in e ? String(e.message) : "Could not update ingredients."); }
    finally { setSaving(false); }
  };
  const openIngredient = (i: DashIngredient) => {
    setSelectedIngredient(i); setIngredientDraft({ name: i.name, name_km: i.name_km ?? "", unit: i.unit,
      cost: i.cost_per_unit_amount == null ? "" : String(i.cost_per_unit_amount) }); setError("");
  };
  const saveIngredient = async () => {
    const client = getSupabaseBrowserClient();
    if (!client || !selectedIngredient || !ingredientDraft || saving) return;
    if (!ingredientDraft.name.trim() || (ingredientDraft.cost && (!Number.isFinite(Number(ingredientDraft.cost)) || Number(ingredientDraft.cost) < 0))) {
      setError("Enter a name and valid cost."); return;
    }
    setSaving(true); setError("");
    try {
      const { error } = await client.from("ingredients").update({ name: ingredientDraft.name.trim(),
        name_km: ingredientDraft.name_km.trim() || null, unit: ingredientDraft.unit,
        cost_per_unit_amount: ingredientDraft.cost === "" ? null : Math.round(Number(ingredientDraft.cost)) })
        .eq("id", selectedIngredient.id).eq("business_id", businessId);
      if (error) throw error;
      await onChanged(); setSelectedIngredient(null);
    } catch (e) { setError(e && typeof e === "object" && "message" in e ? String(e.message) : "Could not save ingredient."); }
    finally { setSaving(false); }
  };
  const t = (en: string, km: string) => locale === "km" ? km : en;
  const matches = (name: string, km?: string | null) => `${name} ${km ?? ""}`.toLowerCase().includes(query.trim().toLowerCase());
  const shown = products.filter(p => (category === "all" || p.category_id === category) && matches(p.name, p.name_km));
  const shownIngredients = ingredients.filter(i => matches(i.name, i.name_km));
  return <section className="catalogBrowser">
    <div className="catalogTabs" role="group" aria-label="Catalog type">
      <button type="button" aria-pressed={tab === "products"} onClick={() => { setTab("products"); setQuery(""); }}>
        <span className="catalogTabIcon"><WorkspaceIcon name="grid" size={18}/></span>
        <span className="catalogTabText">
          <span className="catalogTabLabel">{t("Products", "ផលិតផល")}</span>
          <small>{products.length}</small>
        </span>
      </button>
      <button type="button" aria-pressed={tab === "categories"} onClick={() => { setTab("categories"); setQuery(""); }}>
        <span className="catalogTabIcon"><WorkspaceIcon name="layout" size={18}/></span>
        <span className="catalogTabText">
          <span className="catalogTabLabel">{t("Categories", "ប្រភេទ")}</span>
          <small>{categories.length}</small>
        </span>
      </button>
      <button type="button" aria-pressed={tab === "ingredients"} onClick={() => { setTab("ingredients"); setQuery(""); }}>
        <span className="catalogTabIcon"><WorkspaceIcon name="stock" size={18}/></span>
        <span className="catalogTabText">
          <span className="catalogTabLabel">{t("Ingredients", "គ្រឿងផ្សំ")}</span>
          <small>{ingredients.length}</small>
        </span>
      </button>
      <button type="button" aria-pressed={tab === "addons"} onClick={() => { setTab("addons"); setQuery(""); }}>
        <span className="catalogTabIcon"><WorkspaceIcon name="shape" size={18}/></span>
        <span className="catalogTabText">
          <span className="catalogTabLabel">{t("Add-ons", "បន្ថែម")}</span>
          <small>{addonCount}</small>
        </span>
      </button>
    </div>
    {tab === "addons" && addonsPanel}
    {tab === "categories" && <CategoryManager categories={categories} businessId={businessId} canEdit={canEdit} locale={locale} onChanged={onChanged}/>}
    {(tab === "products" || tab === "ingredients") && <>
    <div className="addonManagerHead">
      <h2>{tab === "products" ? t("Products", "ផលិតផល") : t("Ingredients", "គ្រឿងផ្សំ")}</h2>
      {canEdit && <button type="button" className="primaryBtn" onClick={tab === "products" ? onAdd : onInventory}>
        {tab === "products" ? t("+ Add product", "+ បន្ថែមផលិតផល") : t("Manage ingredients", "គ្រប់គ្រងគ្រឿងផ្សំ")}</button>}
    </div>
    <div className="catalogTools"><input type="search" value={query} onChange={e => setQuery(e.target.value)}
      placeholder={tab === "ingredients" ? t("Search ingredients…", "ស្វែងរកគ្រឿងផ្សំ…") : t("Search products…", "ស្វែងរកផលិតផល…")}
      aria-label={tab === "ingredients" ? "Search ingredients" : "Search products"}/>
      <div className="catalogViews">{(["cards", "list"] as const).map(v => <button type="button" key={v}
        aria-pressed={view === v} onClick={() => setView(v)}>{v === "cards" ? t("Cards", "កាត") : t("List", "បញ្ជី")}</button>)}</div>
    </div>
    {tab === "ingredients" && canEdit && <div className="ingredientBulkTools">
      <button type="button" className="secondaryBtn" aria-pressed={multiSelect} onClick={() => {
        setMultiSelect(v => !v); setSelectedIds([]); setBulkMessage("");
      }}>{multiSelect ? t("Done selecting", "រួចរាល់") : t("Select multiple", "ជ្រើសរើសច្រើន")}</button>
      {multiSelect && <>
        <button type="button" className="miniBtn" onClick={() => {
          const visibleIds = shownIngredients.map(i => i.id);
          const allSelected = visibleIds.every(id => selectedIds.includes(id));
          setSelectedIds(current => allSelected ? current.filter(id => !visibleIds.includes(id)) : [...new Set([...current, ...visibleIds])]);
        }}>{shownIngredients.length > 0 && shownIngredients.every(i => selectedIds.includes(i.id))
          ? t("Deselect visible", "ឈប់ជ្រើសរើស") : t("Select visible", "ជ្រើសរើសទាំងអស់")}</button>
        <strong>{selectedIds.length} {t("selected", "បានជ្រើសរើស")}</strong>
        <select aria-label="Bulk action" value={bulkAction} onChange={e => setBulkAction(e.target.value)}>
          <option value="show">{t("Enable ingredients", "បើកគ្រឿងផ្សំ")}</option>
          <option value="hide">{t("Hide ingredients", "លាក់គ្រឿងផ្សំ")}</option>
          <option value="threshold">{t("Set low-stock level", "កំណត់កម្រិតស្តុកទាប")}</option>
        </select>
        {bulkAction === "threshold" && <input type="number" min="0" step="any" value={threshold}
          placeholder={t("Low-stock level", "កម្រិតស្តុកទាប")} onChange={e => setThreshold(e.target.value)}/>}
        <button type="button" className="primaryBtn" disabled={!selectedIds.length || saving}
          onClick={() => void applyBulk()}>{t("Apply changes", "អនុវត្តការកែប្រែ")}</button>
      </>}
      {bulkMessage && <p role="status">{bulkMessage}</p>}
    </div>}
    {tab === "products" && <div className="catalogCategories">
      <button type="button" aria-pressed={category === "all"} onClick={() => setCategory("all")}>{t("All", "ទាំងអស់")}</button>
      {categories.map(c => <button type="button" key={c.id} aria-pressed={category === c.id} onClick={() => setCategory(c.id)}>{c.name}</button>)}
    </div>}
    <div className={`catalogItems ${view}`}>
      {tab === "products" ? shown.map(p => <button type="button" className="catalogItem" key={p.id}
        disabled={!canEdit} onClick={() => onEdit(p)}>
        <span className="catalogThumb">{p.image_url ? <img src={p.image_url} alt=""/> : <WorkspaceIcon name="coffee" size={32}/>}</span>
        <span className="catalogItemInfo"><small>{categories.find(c => c.id === p.category_id)?.name ?? t("Uncategorized", "គ្មានប្រភេទ")}</small>
          <strong>{p.name}</strong><span>{formatMoney(Number(p.unit_amount), p.currency, locale)}</span></span>
        <span className={`catalogStatus ${p.is_available ? "available" : ""}`}>{p.is_available ? t("Available", "មានលក់") : t("Hidden", "លាក់")}</span>
        <span className="catalogArrow">›</span>
      </button>) : shownIngredients.map(i => <div className="ingredientEntry" key={i.id}>
        {multiSelect && canEdit && <label className="ingredientCheck"><input type="checkbox" checked={selectedIds.includes(i.id)}
          onChange={() => toggleSelected(i.id)} aria-label={`Select ${i.name}`}/></label>}
        <button type="button" className="catalogItem" onClick={() => multiSelect && canEdit ? toggleSelected(i.id) : openIngredient(i)}>
        <span className="catalogThumb"><WorkspaceIcon name="stock" size={30}/></span>
        <span className="catalogItemInfo"><small>{t("Ingredient", "គ្រឿងផ្សំ")}</small><strong>{i.name}</strong>
          <span>{Number(stock.get(i.id)?.quantity_on_hand ?? 0)} {i.unit}</span></span><span className="catalogArrow">›</span>
      </button></div>)}
    </div>
    {(tab === "products" ? shown : shownIngredients).length === 0 && <p>{t("No matching items.", "មិនមានទិន្នន័យ។")}</p>}
    </>}
    {selectedIngredient && <div className="poBackdrop" onClick={() => setSelectedIngredient(null)}>
      <div className="catalogDetail" role="dialog" aria-modal="true" aria-label="Ingredient details" onClick={e => e.stopPropagation()}>
        <div className="poEditorHeading"><h2>{selectedIngredient.name}</h2><button type="button" className="poClose" onClick={() => setSelectedIngredient(null)}>×</button></div>
        {canEdit && ingredientDraft && <div className="poDetails">
          <label className="fieldRow">{t("Name", "ឈ្មោះ")}<input value={ingredientDraft.name} onChange={e => setIngredientDraft({ ...ingredientDraft, name: e.target.value })}/></label>
          <label className="fieldRow">{t("Khmer name", "ឈ្មោះខ្មែរ")}<input value={ingredientDraft.name_km} onChange={e => setIngredientDraft({ ...ingredientDraft, name_km: e.target.value })}/></label>
          <label className="fieldRow">{t("Unit", "ឯកតា")}<input value={ingredientDraft.unit} readOnly/></label>
          <label className="fieldRow">{t("Cost per unit", "ថ្លៃក្នុងមួយឯកតា")}<input type="number" min="0" value={ingredientDraft.cost} onChange={e => setIngredientDraft({ ...ingredientDraft, cost: e.target.value })}/></label>
        </div>}
        <p>{t("On hand", "ស្តុកបច្ចុប្បន្ន")} <strong>{stock.get(selectedIngredient.id)?.quantity_on_hand ?? 0} {selectedIngredient.unit}</strong></p>
        <p>{t("Low stock level", "កម្រិតស្តុកទាប")} <strong>{stock.get(selectedIngredient.id)?.low_stock_threshold ?? "—"}</strong></p>
        <button type="button" className="primaryBtn" onClick={onInventory}>{t("Open inventory", "បើកស្តុក")}</button>
        {error && <p role="alert">{error}</p>}
        {canEdit && <button type="button" className="primaryBtn" disabled={saving} onClick={() => void saveIngredient()}>{t("Save changes", "រក្សាទុក")}</button>}
      </div>
    </div>}
  </section>;
}
