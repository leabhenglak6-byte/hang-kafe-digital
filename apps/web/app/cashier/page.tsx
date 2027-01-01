"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { Session } from "@supabase/supabase-js";
import { getSupabaseBrowserClient } from "../../lib/supabase";
import { primaryBranchFirst } from "../../lib/primary-branch";
import {
  CafePosScreen,
  type PosCategory,
  type PosProduct,
  type PosSizeRecipeRow,
  type PosSizeRow,
} from "../cafe-pos-screen";
import type { DashIngredient, DashRecipe, DashStock } from "../inventory-dashboard";
import type { AddonRow } from "../product-editor";
import { WorkspaceIcon } from "../workspace-icon";

interface MembershipRow {
  business_id: string;
  role: string;
  businesses: {
    id: string;
    name: string;
    exchange_rate_khr_per_usd: number;
  } | null;
}

interface BranchRow {
  id: string;
  code: string;
  name: string;
  is_active?: boolean;
}

export default function CashierPage() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [membership, setMembership] = useState<MembershipRow | null>(null);
  const [branches, setBranches] = useState<BranchRow[]>([]);
  const [activeBranchId, setActiveBranchId] = useState("");

  const [categories, setCategories] = useState<PosCategory[]>([]);
  const [products, setProducts] = useState<PosProduct[]>([]);
  const [productSizes, setProductSizes] = useState<PosSizeRow[]>([]);
  const [productSizeRecipes, setProductSizeRecipes] = useState<PosSizeRecipeRow[]>([]);
  const [recipes, setRecipes] = useState<DashRecipe[]>([]);
  const [ingredients, setIngredients] = useState<DashIngredient[]>([]);
  const [ingredientStock, setIngredientStock] = useState<DashStock[]>([]);
  const [addonRows, setAddonRows] = useState<AddonRow[]>([]);
  const [ingredientSchemaReady, setIngredientSchemaReady] = useState(true);

  const loadData = useCallback(async (userId: string) => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError("Supabase is not configured.");
      setLoading(false);
      return;
    }

    try {
      const { data: memData, error: memErr } = await supabase
        .from("memberships")
        .select("business_id, role, businesses (id, name, exchange_rate_khr_per_usd)")
        .eq("user_id", userId)
        .eq("is_active", true)
        .limit(1);
      if (memErr) throw memErr;
      const mem = (memData?.[0] as unknown as MembershipRow | undefined) ?? null;
      if (!mem) {
        setMembership(null);
        setLoading(false);
        return;
      }
      setMembership(mem);

      const { data: branchData, error: brErr } = await supabase
        .from("branches")
        .select("id, code, name, is_active")
        .eq("business_id", mem.business_id)
        .order("created_at");
      if (brErr) throw brErr;
      const branchRows = primaryBranchFirst((branchData ?? []) as BranchRow[]);
      setBranches(branchRows);
      setActiveBranchId((prev) => prev || branchRows[0]?.id || "");

      const [catRes, initialProdRes, sizeRes, sizeRecRes, recRes, ingRes, stockRes, addonRes] =
        await Promise.all([
          supabase.from("categories").select("id, name, name_km").eq("business_id", mem.business_id).order("name"),
          supabase
            .from("products")
            .select("id, category_id, name, name_km, sku, barcode, image_url, currency, unit_amount, is_available, track_inventory, printer_id")
            .eq("business_id", mem.business_id)
            .order("name"),
          supabase.from("product_sizes").select("id, product_id, size_code, unit_amount, is_active").eq("business_id", mem.business_id),
          supabase.from("product_size_recipes").select("id, product_size_id, ingredient_id, quantity_required").eq("business_id", mem.business_id),
          supabase.from("product_recipes").select("id, product_id, ingredient_id, quantity_required").eq("business_id", mem.business_id),
          supabase.from("ingredients").select("id, name, name_km, unit, cost_per_unit_amount, is_active").eq("business_id", mem.business_id).order("name"),
          supabase.from("ingredient_stock").select("id, branch_id, ingredient_id, quantity_on_hand, low_stock_threshold").eq("business_id", mem.business_id),
          supabase.from("add_ons").select("id, business_id, name, group_type, extra_amount, is_enabled").eq("business_id", mem.business_id).order("sort_order"),
        ]);

      const prodRes = initialProdRes.error
        ? await supabase.from("products")
          .select("id, category_id, name, name_km, sku, barcode, image_url, currency, unit_amount, is_available, track_inventory")
          .eq("business_id", mem.business_id).order("name")
        : initialProdRes;

      setCategories((catRes.data ?? []) as PosCategory[]);
      setProducts((prodRes.data ?? []) as PosProduct[]);
      setProductSizes((sizeRes.data ?? []) as PosSizeRow[]);
      setProductSizeRecipes((sizeRecRes.data ?? []) as PosSizeRecipeRow[]);
      setAddonRows((addonRes.data ?? []) as AddonRow[]);

      if (recRes.error || ingRes.error || stockRes.error) {
        setIngredientSchemaReady(false);
      } else {
        setIngredientSchemaReady(true);
        setRecipes((recRes.data ?? []) as DashRecipe[]);
        setIngredients((ingRes.data ?? []) as DashIngredient[]);
        setIngredientStock((stockRes.data ?? []) as DashStock[]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load cashier POS.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setLoading(false);
      return;
    }
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      if (data.session?.user.id) {
        void loadData(data.session.user.id);
      } else {
        setLoading(false);
      }
    });
  }, [loadData]);

  const activeBranch = branches.find((b) => b.id === activeBranchId) ?? branches[0] ?? null;

  const stockMap = useMemo(() => {
    const map = new Map<string, DashStock>();
    for (const row of ingredientStock) {
      if (!activeBranch || row.branch_id === activeBranch.id) {
        map.set(row.ingredient_id, row);
      }
    }
    return map;
  }, [ingredientStock, activeBranch]);

  if (loading) {
    return (
      <div style={{ minHeight: "100vh", background: "#f4f5f4", display: "grid", placeItems: "center", color: "#18201b", fontWeight: 700 }}>
        Loading Cashier POS…
      </div>
    );
  }

  if (!session || !membership || !activeBranch) {
    return (
      <div style={{ minHeight: "100vh", background: "#f4f5f4", display: "grid", placeItems: "center", padding: 24 }}>
        <div style={{ background: "#fff", borderRadius: 20, padding: 28, maxWidth: 420, textAlign: "center", color: "#18201b", border: "1px solid #dfe4e0" }}>
          <h1 style={{ margin: "0 0 8px", color: "#18201b" }}>Cashier POS</h1>
          <p style={{ color: "#556159", marginBottom: 18 }}>
            {error || "Please sign in with your cafe account first to open the Cashier screen."}
          </p>
          <Link href="/login" className="apBtnSave" style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }}>
            Go to Sign In
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="cashierPage">
      <CafePosScreen
        key={activeBranch.id}
        headerIdentity={<div className="cashierBrand">
          <span className="cashierBrandMark"><WorkspaceIcon name="coffee" size={23}/></span>
          <div className="cashierBrandText">
            <strong>{membership.businesses?.name ?? "Hang Kafe"}</strong>
          </div>
        </div>}
        adminHref="/"
        businessId={membership.business_id}
        branchId={activeBranch.id}
        branchCode={activeBranch.code}
        branchName={membership.businesses?.name ?? "Hang Kafe"}
        userId={session.user.id}
        defaultExchangeRate={membership.businesses?.exchange_rate_khr_per_usd ?? 4100}
        isAdminAccount={membership.role === "owner" || membership.role === "manager"}
        categories={categories}
        products={products}
        productSizes={productSizes}
        productSizeRecipes={productSizeRecipes}
        baseRecipes={recipes}
        ingredients={ingredients}
        stockMap={stockMap}
        addonRows={addonRows}
        ingredientSchemaReady={ingredientSchemaReady}
        onAfterSale={() => loadData(session.user.id)}
      />
    </div>
  );
}
