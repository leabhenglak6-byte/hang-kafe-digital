import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Platform, Pressable, SafeAreaView, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { authBaseURL, authClient } from "../lib/auth-client";
import { Text } from "../i18n/LocaleProvider";

type Category = { id: string; name: string; description: string | null; image_url: string | null; is_active: number };
type Product = { id: string; name: string; sku: string | null; category_id: string; category_name: string; revenue_group_id: string | null; description: string | null; image_url: string | null; is_available: number };
type VariantDraft = { name: string; selling_price: string };
type RevenueGroup = { id: string; name: string; is_active: number };
type ModifierGroup = { id: string; name: string; selection_type: "single" | "multiple"; is_active: number; options: Array<{ id: string; name: string; additional_price: number; is_available: number }> };

const palette = { ink: "#352014", brown: "#482719", tan: "#B7875B", cream: "#F6F0E7", white: "#FFFDF9", muted: "#81746A", line: "#E6DCCF", red: "#A23B32", green: "#38734D" };
const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: palette.cream }, scroll: { flexGrow: 1, padding: 18, alignItems: "center" }, page: { width: "100%", maxWidth: 760 },
  top: { flexDirection: "row", alignItems: "center", marginBottom: 18 }, back: { paddingVertical: 10, paddingRight: 18 }, backText: { color: palette.brown, fontSize: 14, fontWeight: "800" }, title: { color: palette.ink, fontSize: 26, fontWeight: "800" }, subtitle: { color: palette.muted, fontSize: 13, marginTop: 4 },
  panel: { padding: 18, backgroundColor: palette.white, borderRadius: 20, borderWidth: 1, borderColor: palette.line, marginBottom: 14 }, panelTitle: { color: palette.ink, fontSize: 17, fontWeight: "800", marginBottom: 12 }, field: { minHeight: 48, borderWidth: 1, borderColor: palette.line, borderRadius: 12, paddingHorizontal: 13, color: palette.ink, marginBottom: 10, backgroundColor: "#FFFEFC" },
  button: { minHeight: 46, borderRadius: 13, backgroundColor: palette.brown, alignItems: "center", justifyContent: "center", paddingHorizontal: 15 }, buttonText: { color: palette.white, fontSize: 14, fontWeight: "800" }, secondary: { borderWidth: 1, borderColor: palette.line, backgroundColor: palette.cream }, secondaryText: { color: palette.brown },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 12, borderTopWidth: 1, borderTopColor: palette.line }, info: { flex: 1 }, itemTitle: { color: palette.ink, fontSize: 15, fontWeight: "700" }, meta: { color: palette.muted, fontSize: 12, marginTop: 3 }, badge: { fontSize: 11, fontWeight: "700", color: palette.green }, inactive: { color: palette.red }, action: { paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10, backgroundColor: palette.cream }, actionText: { color: palette.brown, fontSize: 12, fontWeight: "700" }, error: { color: palette.red, fontSize: 13, marginBottom: 12 }, empty: { color: palette.muted, fontSize: 13, paddingVertical: 8 },
});

async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const cookie = await authClient.getCookie();
  if (!cookie) throw new Error("No saved sign-in session was found. Sign out and sign in again.");
  const response = await fetch(`${authBaseURL}${path}`, {
    method: init.method ?? "GET",
    headers: { "Content-Type": "application/json", ...(Platform.OS === "web" && cookie ? { "X-Auth-Cookie": cookie } : Platform.OS !== "web" && cookie ? { Cookie: cookie } : {}) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    credentials: Platform.OS === "web" ? "include" : "omit",
  });
  const payload = await response.json() as T & { error?: string };
  if (!response.ok) throw new Error(payload.error || `Request failed (${response.status}).`);
  return payload;
}

export function CatalogScreen({ onBack }: { onBack: () => void }) {
  const [categories, setCategories] = useState<Category[]>([]);
  const [revenueGroups, setRevenueGroups] = useState<RevenueGroup[]>([]);
  const [modifierGroups, setModifierGroups] = useState<ModifierGroup[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [categoryName, setCategoryName] = useState("");
  const [revenueGroupName, setRevenueGroupName] = useState("");
  const [revenueGroupId, setRevenueGroupId] = useState("");
  const [modifierGroupName, setModifierGroupName] = useState("");
  const [modifierOptionNames, setModifierOptionNames] = useState("");
  const [selectedModifierGroups, setSelectedModifierGroups] = useState<string[]>([]);
  const [productName, setProductName] = useState("");
  const [sku, setSku] = useState("");
  const [variants, setVariants] = useState<VariantDraft[]>([{ name: "Regular", selling_price: "" }]);
  const [categoryId, setCategoryId] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const [categoryData, revenueData, productData, modifierData] = await Promise.all([
        api<{ categories: Category[] }>("/api/categories"),
        api<{ revenue_groups: RevenueGroup[] }>("/api/revenue-groups"),
        api<{ products: Product[] }>("/api/products"),
        api<{ modifier_groups: ModifierGroup[] }>("/api/modifier-groups"),
      ]);
      setCategories(categoryData.categories);
      setRevenueGroups(revenueData.revenue_groups);
      setProducts(productData.products);
      setModifierGroups(modifierData.modifier_groups);
      setCategoryId((current) => categoryData.categories.some((category) => category.id === current && category.is_active) ? current : categoryData.categories.find((category) => category.is_active)?.id || "");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load the catalog.");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const perform = async (action: () => Promise<unknown>) => {
    setBusy(true); setError("");
    try { await action(); await load(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "The change could not be saved."); }
    finally { setBusy(false); }
  };

  const addCategory = () => {
    const name = categoryName.trim();
    if (!name) return setError("Enter a category name.");
    void perform(async () => { await api("/api/categories", { method: "POST", body: { name } }); setCategoryName(""); });
  };

  const addRevenueGroup = () => {
    const name = revenueGroupName.trim();
    if (!name) return setError("Enter a revenue group name.");
    void perform(async () => { await api("/api/revenue-groups", { method: "POST", body: { name } }); setRevenueGroupName(""); });
  };

  const addModifierGroup = () => {
    const name = modifierGroupName.trim();
    const options = modifierOptionNames.split(",").map((option) => option.trim()).filter(Boolean);
    if (!name || options.length === 0) return setError("Enter a modifier group name and at least one comma-separated option.");
    void perform(async () => {
      await api("/api/modifier-groups", { method: "POST", body: { name, selection_type: "single", is_required: false, options: options.map((option) => ({ name: option, additional_price: 0 })) } });
      setModifierGroupName(""); setModifierOptionNames("");
    });
  };

  const addProduct = () => {
    const name = productName.trim();
    const pricedVariants = variants.map((variant) => ({ name: variant.name.trim(), price: Number(variant.selling_price) }));
    if (!name || !categoryId || variants.some((variant) => !variant.name.trim() || variant.selling_price.trim() === "") || pricedVariants.some((variant) => !Number.isFinite(variant.price) || variant.price < 0)) return setError("Enter a product name, select a category, and give every size a name and non-negative price.");
    void perform(async () => {
      await api("/api/products", { method: "POST", body: { name, category_id: categoryId, revenue_group_id: revenueGroupId || null, sku: sku.trim() || null, modifier_groups: selectedModifierGroups, variants: pricedVariants.map((variant) => ({ name: variant.name, selling_price: variant.price, cost_price: null })) } });
      setProductName(""); setSku(""); setVariants([{ name: "Regular", selling_price: "" }]); setSelectedModifierGroups([]);
    });
  };

  const toggleProduct = (product: Product) => void perform(() => api(`/api/products/${encodeURIComponent(product.id)}`, { method: "PUT", body: {
    category_id: product.category_id, revenue_group_id: product.revenue_group_id, name: product.name, sku: product.sku,
    description: product.description, image_url: product.image_url, is_available: product.is_available ? 0 : 1,
  } }));

  const archiveCategory = (category: Category) => void perform(() => api(`/api/categories/${encodeURIComponent(category.id)}`, { method: "DELETE" }));

  return <SafeAreaView style={s.safe}>
    <StatusBar style="dark" />
    <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
      <View style={s.page}>
        <View style={s.top}>
          <Pressable accessibilityRole="button" onPress={onBack} style={s.back}><Text style={s.backText}>‹ Back</Text></Pressable>
          <View><Text style={s.title}>Catalog</Text><Text style={s.subtitle}>Manage categories and menu items</Text></View>
        </View>
        {error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text> : null}
        {loading ? <ActivityIndicator color={palette.brown} /> : <>
          <View style={s.panel}>
            <Text style={s.panelTitle}>Categories</Text>
            <View style={s.row}>
              <TextInput accessibilityLabel="Category name" value={categoryName} onChangeText={setCategoryName} placeholder="New category name" placeholderTextColor={palette.muted} style={[s.field, { flex: 1, marginBottom: 0 }]} />
              <Pressable accessibilityRole="button" disabled={busy} onPress={addCategory} style={s.button}><Text style={s.buttonText}>Add</Text></Pressable>
            </View>
            {categories.length ? categories.map((category) => <View key={category.id} style={s.row}>
              <View style={s.info}><Text style={s.itemTitle}>{category.name}</Text><Text style={[s.badge, !category.is_active && s.inactive]}>{category.is_active ? "Active" : "Inactive"}</Text></View>
              {category.is_active ? <Pressable accessibilityRole="button" disabled={busy} onPress={() => archiveCategory(category)} style={s.action}><Text style={s.actionText}>Deactivate</Text></Pressable> : null}
            </View>) : <Text style={s.empty}>Add a category before creating products.</Text>}
          </View>

          <View style={s.panel}>
            <Text style={s.panelTitle}>Revenue groups</Text>
            <View style={s.row}>
              <TextInput accessibilityLabel="Revenue group name" value={revenueGroupName} onChangeText={setRevenueGroupName} placeholder="New revenue group" placeholderTextColor={palette.muted} style={[s.field, { flex: 1, marginBottom: 0 }]} />
              <Pressable accessibilityRole="button" disabled={busy} onPress={addRevenueGroup} style={s.button}><Text style={s.buttonText}>Add</Text></Pressable>
            </View>
            <View style={[s.row, { flexWrap: "wrap" }]}>
              <Pressable accessibilityRole="button" accessibilityState={{ selected: !revenueGroupId }} onPress={() => setRevenueGroupId("")} style={[s.action, !revenueGroupId && { backgroundColor: "#EFD5B8" }]}><Text style={s.actionText}>No group</Text></Pressable>
              {revenueGroups.filter((group) => group.is_active).map((group) => <Pressable key={group.id} accessibilityRole="button" accessibilityState={{ selected: revenueGroupId === group.id }} onPress={() => setRevenueGroupId(group.id)} style={[s.action, revenueGroupId === group.id && { backgroundColor: "#EFD5B8" }]}><Text style={s.actionText}>{group.name}</Text></Pressable>)}
            </View>
          </View>

          <View style={s.panel}>
            <Text style={s.panelTitle}>New product</Text>
            <TextInput accessibilityLabel="Product name" value={productName} onChangeText={setProductName} placeholder="Product name" placeholderTextColor={palette.muted} style={s.field} />
            <TextInput accessibilityLabel="SKU" value={sku} onChangeText={setSku} placeholder="SKU (optional)" placeholderTextColor={palette.muted} style={s.field} autoCapitalize="characters" />
            <Text style={s.meta}>Category</Text>
            <View style={[s.row, { flexWrap: "wrap" }]}>{categories.filter((category) => category.is_active).map((category) => <Pressable key={category.id} accessibilityRole="button" accessibilityState={{ selected: categoryId === category.id }} onPress={() => setCategoryId(category.id)} style={[s.action, categoryId === category.id && { backgroundColor: "#EFD5B8" }]}><Text style={s.actionText}>{category.name}</Text></Pressable>)}</View>
            <Text style={s.meta}>Modifier groups (optional)</Text>
            <View style={[s.row, { flexWrap: "wrap" }]}>{modifierGroups.filter((group) => group.is_active).map((group) => {
              const selected = selectedModifierGroups.includes(group.id);
              return <Pressable key={group.id} accessibilityRole="checkbox" accessibilityState={{ checked: selected }} onPress={() => setSelectedModifierGroups((current) => selected ? current.filter((id) => id !== group.id) : [...current, group.id])} style={[s.action, selected && { backgroundColor: "#EFD5B8" }]}><Text style={s.actionText}>{group.name}</Text></Pressable>;
            })}</View>
            <Text style={s.meta}>Sizes and prices</Text>
            {variants.map((variant, index) => <View key={index} style={s.row}>
              <TextInput accessibilityLabel={`Size ${index + 1} name`} value={variant.name} onChangeText={(value) => setVariants((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, name: value } : item))} placeholder="e.g. Small, Medium" placeholderTextColor={palette.muted} style={[s.field, { flex: 1, marginBottom: 0 }]} />
              <TextInput accessibilityLabel={`Size ${index + 1} selling price`} value={variant.selling_price} onChangeText={(value) => setVariants((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, selling_price: value } : item))} placeholder="Price" placeholderTextColor={palette.muted} style={[s.field, { width: 95, marginBottom: 0 }]} keyboardType="decimal-pad" />
              {variants.length > 1 ? <Pressable accessibilityRole="button" accessibilityLabel={`Remove size ${index + 1}`} onPress={() => setVariants((current) => current.filter((_, itemIndex) => itemIndex !== index))} style={s.action}><Text style={s.actionText}>×</Text></Pressable> : null}
            </View>)}
            <Pressable accessibilityRole="button" onPress={() => setVariants((current) => [...current, { name: "", selling_price: "" }])} style={[s.action, { alignSelf: "flex-start", marginTop: 8, marginBottom: 12 }]}><Text style={s.actionText}>+ Add another size</Text></Pressable>
            <Pressable accessibilityRole="button" disabled={busy || categories.every((category) => !category.is_active)} onPress={addProduct} style={[s.button, { marginTop: 2, opacity: busy ? 0.6 : 1 }]}><Text style={s.buttonText}>{busy ? "Saving…" : "Add product"}</Text></Pressable>
          </View>

          <View style={s.panel}>
            <Text style={s.panelTitle}>Modifier groups and options</Text>
            <TextInput accessibilityLabel="Modifier group name" value={modifierGroupName} onChangeText={setModifierGroupName} placeholder="e.g. Milk choice" placeholderTextColor={palette.muted} style={s.field} />
            <TextInput accessibilityLabel="Modifier option names" value={modifierOptionNames} onChangeText={setModifierOptionNames} placeholder="Options separated by commas" placeholderTextColor={palette.muted} style={s.field} />
            <Pressable accessibilityRole="button" disabled={busy} onPress={addModifierGroup} style={s.button}><Text style={s.buttonText}>Add modifier group</Text></Pressable>
            {modifierGroups.map((group) => <View key={group.id} style={s.row}><View style={s.info}><Text style={s.itemTitle}>{group.name}</Text><Text style={s.meta}>{group.options.map((option) => option.name).join(" · ")}</Text></View><Text style={[s.badge, !group.is_active && s.inactive]}>{group.is_active ? "Active" : "Inactive"}</Text></View>)}
          </View>

          <View style={s.panel}>
            <Text style={s.panelTitle}>Products · {products.length}</Text>
            {products.length ? products.map((product) => <View key={product.id} style={s.row}>
              <View style={s.info}><Text style={s.itemTitle}>{product.name}</Text><Text style={s.meta}>{product.category_name}{product.sku ? ` · ${product.sku}` : ""}</Text><Text style={[s.badge, !product.is_available && s.inactive]}>{product.is_available ? "Available" : "Unavailable"}</Text></View>
              <Pressable accessibilityRole="button" disabled={busy} onPress={() => toggleProduct(product)} style={s.action}><Text style={s.actionText}>{product.is_available ? "Mark unavailable" : "Make available"}</Text></Pressable>
            </View>) : <Text style={s.empty}>Products you add will appear here.</Text>}
          </View>
        </>}
      </View>
    </ScrollView>
  </SafeAreaView>;
}
