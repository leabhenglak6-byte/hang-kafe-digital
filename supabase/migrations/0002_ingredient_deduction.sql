-- Phase 5 Extension: Raw Ingredients, Branch Stock, Product Recipes, and
-- Atomic Idempotent Ingredient Deduction on POS Sale.

create table if not exists public.ingredients (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 120),
  name_km text,
  unit text not null check (unit in ('g', 'kg', 'ml', 'l', 'pcs', 'shot')),
  cost_per_unit_amount bigint check (cost_per_unit_amount is null or cost_per_unit_amount >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger ingredients_set_updated_at
  before update on public.ingredients
  for each row execute function public.set_updated_at();

create table if not exists public.ingredient_stock (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  branch_id uuid not null references public.branches (id) on delete cascade,
  ingredient_id uuid not null references public.ingredients (id) on delete cascade,
  quantity_on_hand numeric(14, 3) not null default 0,
  low_stock_threshold numeric(14, 3) not null default 10,
  updated_at timestamptz not null default now(),
  unique (branch_id, ingredient_id)
);

create table if not exists public.product_recipes (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  ingredient_id uuid not null references public.ingredients (id) on delete cascade,
  quantity_required numeric(14, 3) not null check (quantity_required > 0),
  created_at timestamptz not null default now(),
  unique (product_id, ingredient_id)
);

create table if not exists public.ingredient_movements (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  branch_id uuid not null references public.branches (id) on delete cascade,
  ingredient_id uuid not null references public.ingredients (id) on delete cascade,
  movement_type text not null check (
    movement_type in ('sale_deduction', 'restock', 'adjustment', 'waste', 'refund')
  ),
  quantity_delta numeric(14, 3) not null,
  reference_sale_id uuid references public.sales (id) on delete set null,
  note text,
  created_by_user_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists ingredient_movements_branch_created_idx
  on public.ingredient_movements (branch_id, created_at desc);

create index if not exists ingredient_movements_sale_idx
  on public.ingredient_movements (reference_sale_id)
  where reference_sale_id is not null;

-- ---------------------------------------------------------------------------
-- Atomic, idempotent recipe-based ingredient deduction for a completed sale
-- ---------------------------------------------------------------------------
create or replace function public.deduct_ingredients_for_sale(p_sale_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sale public.sales;
  v_deducted_rows integer := 0;
  v_row record;
begin
  select * into v_sale from public.sales where id = p_sale_id;
  if not found then
    raise exception 'Sale not found';
  end if;

  if not public.has_business_role(v_sale.business_id, array['owner', 'manager', 'cashier', 'staff']) then
    raise exception 'Not authorized to deduct ingredients for this business';
  end if;

  -- Idempotency guard: never deduct twice for the same sale
  if exists (
    select 1
    from public.ingredient_movements
    where reference_sale_id = p_sale_id
      and movement_type = 'sale_deduction'
  ) then
    return 0;
  end if;

  for v_row in
    select
      pr.ingredient_id,
      sum(si.quantity::numeric * pr.quantity_required) as total_required
    from public.sale_items si
    join public.product_recipes pr
      on pr.product_id = si.product_id
     and pr.business_id = v_sale.business_id
    where si.sale_id = p_sale_id
      and si.product_id is not null
    group by pr.ingredient_id
  loop
    insert into public.ingredient_stock (
      business_id, branch_id, ingredient_id, quantity_on_hand
    )
    values (
      v_sale.business_id, v_sale.branch_id, v_row.ingredient_id, -v_row.total_required
    )
    on conflict (branch_id, ingredient_id) do update
      set quantity_on_hand = public.ingredient_stock.quantity_on_hand - v_row.total_required,
          updated_at = now();

    insert into public.ingredient_movements (
      business_id,
      branch_id,
      ingredient_id,
      movement_type,
      quantity_delta,
      reference_sale_id,
      note,
      created_by_user_id
    )
    values (
      v_sale.business_id,
      v_sale.branch_id,
      v_row.ingredient_id,
      'sale_deduction',
      -v_row.total_required,
      v_sale.id,
      'Auto-deducted for receipt ' || v_sale.receipt_number,
      auth.uid()
    );

    v_deducted_rows := v_deducted_rows + 1;
  end loop;

  return v_deducted_rows;
end;
$$;

grant execute on function public.deduct_ingredients_for_sale(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security & Privileges
-- ---------------------------------------------------------------------------
alter table public.ingredients enable row level security;
alter table public.ingredient_stock enable row level security;
alter table public.product_recipes enable row level security;
alter table public.ingredient_movements enable row level security;

create policy "ingredients_select_member" on public.ingredients
  for select using (public.is_business_member(business_id));
create policy "ingredients_write_staff" on public.ingredients
  for all using (public.has_business_role(business_id, array['owner', 'manager', 'staff']))
  with check (public.has_business_role(business_id, array['owner', 'manager', 'staff']));

create policy "ingredient_stock_select_member" on public.ingredient_stock
  for select using (public.is_business_member(business_id));
create policy "ingredient_stock_write_staff" on public.ingredient_stock
  for all using (public.has_business_role(business_id, array['owner', 'manager', 'staff']))
  with check (public.has_business_role(business_id, array['owner', 'manager', 'staff']));

create policy "product_recipes_select_member" on public.product_recipes
  for select using (public.is_business_member(business_id));
create policy "product_recipes_write_admin" on public.product_recipes
  for all using (public.has_business_role(business_id, array['owner', 'manager']))
  with check (public.has_business_role(business_id, array['owner', 'manager']));

create policy "ingredient_movements_select_member" on public.ingredient_movements
  for select using (public.is_business_member(business_id));
create policy "ingredient_movements_insert_staff" on public.ingredient_movements
  for insert with check (public.has_business_role(business_id, array['owner', 'manager', 'cashier', 'staff']));

grant select, insert, update, delete on public.ingredients to authenticated;
grant select, insert, update, delete on public.ingredient_stock to authenticated;
grant select, insert, update, delete on public.product_recipes to authenticated;
grant select, insert on public.ingredient_movements to authenticated;

notify pgrst, 'reload schema';
