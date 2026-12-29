-- Phase 5 Extension 2: Drink Sizes (S, M, L) with per-size price & recipe,
-- plus sale item options (sweetness, milk type, extra shot, toppings).

create table if not exists public.product_sizes (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  size_code text not null check (size_code in ('S', 'M', 'L')),
  unit_amount bigint not null check (unit_amount >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (product_id, size_code)
);

create trigger product_sizes_set_updated_at
  before update on public.product_sizes
  for each row execute function public.set_updated_at();

create table if not exists public.product_size_recipes (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  product_size_id uuid not null references public.product_sizes (id) on delete cascade,
  ingredient_id uuid not null references public.ingredients (id) on delete cascade,
  quantity_required numeric(14, 3) not null check (quantity_required > 0),
  created_at timestamptz not null default now(),
  unique (product_size_id, ingredient_id)
);

-- Store chosen size and drink options (sweetness, milk, extra shot, toppings)
alter table public.sale_items
  add column if not exists size_code text check (size_code is null or size_code in ('S', 'M', 'L')),
  add column if not exists options_json jsonb;

-- Upgrade ingredient deduction to prefer per-size recipes when size_code is present,
-- and fall back to base product_recipes otherwise. Idempotent per sale.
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
    with item_needs as (
      -- Items with an explicit size that has a size recipe
      select
        psr.ingredient_id,
        si.quantity::numeric * psr.quantity_required as required_qty
      from public.sale_items si
      join public.product_sizes ps
        on ps.product_id = si.product_id
       and ps.size_code = si.size_code
       and ps.business_id = v_sale.business_id
      join public.product_size_recipes psr
        on psr.product_size_id = ps.id
       and psr.business_id = v_sale.business_id
      where si.sale_id = p_sale_id
        and si.product_id is not null
        and si.size_code is not null

      union all

      -- Fallback: items without a size recipe use base product_recipes
      select
        pr.ingredient_id,
        si.quantity::numeric * pr.quantity_required as required_qty
      from public.sale_items si
      join public.product_recipes pr
        on pr.product_id = si.product_id
       and pr.business_id = v_sale.business_id
      where si.sale_id = p_sale_id
        and si.product_id is not null
        and not exists (
          select 1
          from public.product_sizes ps
          join public.product_size_recipes psr
            on psr.product_size_id = ps.id
          where ps.product_id = si.product_id
            and ps.size_code = si.size_code
        )
    )
    select ingredient_id, sum(required_qty) as total_required
    from item_needs
    group by ingredient_id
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

-- RLS & Privileges
alter table public.product_sizes enable row level security;
alter table public.product_size_recipes enable row level security;

create policy "product_sizes_select_member" on public.product_sizes
  for select using (public.is_business_member(business_id));
create policy "product_sizes_write_admin" on public.product_sizes
  for all using (public.has_business_role(business_id, array['owner', 'manager']))
  with check (public.has_business_role(business_id, array['owner', 'manager']));

create policy "product_size_recipes_select_member" on public.product_size_recipes
  for select using (public.is_business_member(business_id));
create policy "product_size_recipes_write_admin" on public.product_size_recipes
  for all using (public.has_business_role(business_id, array['owner', 'manager']))
  with check (public.has_business_role(business_id, array['owner', 'manager']));

grant select, insert, update, delete on public.product_sizes to authenticated;
grant select, insert, update, delete on public.product_size_recipes to authenticated;

notify pgrst, 'reload schema';
