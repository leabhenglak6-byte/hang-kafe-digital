-- Phase 2: Multi-tenant SaaS POS core schema, RLS policies, and atomic onboarding RPC.
-- Money amounts use integer minor units: USD cents and whole KHR riel.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Timestamp helper trigger
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Profiles (1:1 with auth.users)
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text not null default '',
  preferred_locale text not null default 'en' check (preferred_locale in ('en', 'km')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Multi-tenant Businesses, Branches & Memberships
-- ---------------------------------------------------------------------------
create table if not exists public.businesses (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users (id) on delete restrict,
  name text not null check (char_length(trim(name)) between 1 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  default_currency text not null default 'USD' check (default_currency in ('USD', 'KHR')),
  default_locale text not null default 'en' check (default_locale in ('en', 'km')),
  exchange_rate_khr_per_usd integer not null default 4100 check (exchange_rate_khr_per_usd between 100 and 1000000),
  khr_rounding_step integer not null default 100 check (khr_rounding_step >= 1),
  tax_rate_bps integer not null default 0 check (tax_rate_bps between 0 and 10000),
  tax_label text,
  logo_url text,
  phone text,
  email text,
  address text,
  plan text not null default 'free' check (plan in ('free', 'starter', 'growth', 'enterprise')),
  subscription_status text not null default 'trialing' check (subscription_status in ('trialing', 'active', 'past_due', 'canceled')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger businesses_set_updated_at
  before update on public.businesses
  for each row execute function public.set_updated_at();

create table if not exists public.branches (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  code text not null check (code ~ '^[A-Z0-9]{2,6}$'),
  name text not null check (char_length(trim(name)) between 1 and 120),
  address text,
  phone text,
  timezone text not null default 'Asia/Phnom_Penh',
  receipt_footer_en text,
  receipt_footer_km text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, code)
);

create trigger branches_set_updated_at
  before update on public.branches
  for each row execute function public.set_updated_at();

create table if not exists public.memberships (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'manager', 'cashier', 'staff', 'viewer')),
  branch_ids uuid[] not null default '{}',
  display_name text not null default '',
  email text not null default '',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, user_id)
);

create trigger memberships_set_updated_at
  before update on public.memberships
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Catalog, Inventory, Customers & Sales
-- ---------------------------------------------------------------------------
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 120),
  name_km text,
  description text,
  image_url text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger categories_set_updated_at
  before update on public.categories
  for each row execute function public.set_updated_at();

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  category_id uuid references public.categories (id) on delete set null,
  name text not null check (char_length(trim(name)) between 1 and 160),
  name_km text,
  sku text,
  barcode text,
  description text,
  image_url text,
  currency text not null default 'USD' check (currency in ('USD', 'KHR')),
  unit_amount bigint not null check (unit_amount >= 0),
  cost_amount bigint check (cost_amount is null or cost_amount >= 0),
  track_inventory boolean not null default false,
  is_available boolean not null default true,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists products_business_sku_idx
  on public.products (business_id, sku)
  where sku is not null;

create index if not exists products_business_barcode_idx
  on public.products (business_id, barcode)
  where barcode is not null;

create trigger products_set_updated_at
  before update on public.products
  for each row execute function public.set_updated_at();

create table if not exists public.inventory_levels (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  branch_id uuid not null references public.branches (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  quantity_on_hand integer not null default 0,
  low_stock_threshold integer,
  updated_at timestamptz not null default now(),
  unique (branch_id, product_id)
);

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 120),
  phone text,
  email text,
  address text,
  notes text,
  loyalty_points integer not null default 0 check (loyalty_points >= 0),
  is_active boolean not null default true,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger customers_set_updated_at
  before update on public.customers
  for each row execute function public.set_updated_at();

create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  client_tx_id uuid not null unique,
  idempotency_key text not null unique,
  business_id uuid not null references public.businesses (id) on delete cascade,
  branch_id uuid not null references public.branches (id) on delete restrict,
  device_id text not null,
  cashier_user_id uuid not null references auth.users (id) on delete restrict,
  customer_id uuid references public.customers (id) on delete set null,
  receipt_number text not null,
  status text not null default 'completed' check (status in ('completed', 'voided', 'refunded')),
  currency text not null check (currency in ('USD', 'KHR')),
  exchange_rate_khr_per_usd integer not null check (exchange_rate_khr_per_usd >= 100),
  subtotal_amount bigint not null check (subtotal_amount >= 0),
  discount_amount bigint not null default 0 check (discount_amount >= 0),
  tax_rate_bps integer not null default 0 check (tax_rate_bps between 0 and 10000),
  tax_amount bigint not null default 0 check (tax_amount >= 0),
  total_amount bigint not null check (total_amount >= 0),
  paid_amount bigint not null check (paid_amount >= 0),
  change_amount bigint not null default 0 check (change_amount >= 0),
  notes text,
  sold_at timestamptz not null default now(),
  synced_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger sales_set_updated_at
  before update on public.sales
  for each row execute function public.set_updated_at();

create table if not exists public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales (id) on delete cascade,
  business_id uuid not null references public.businesses (id) on delete cascade,
  product_id uuid references public.products (id) on delete set null,
  product_name text not null,
  sku text,
  quantity integer not null check (quantity >= 1),
  unit_amount bigint not null check (unit_amount >= 0),
  discount_amount bigint not null default 0 check (discount_amount >= 0),
  line_total_amount bigint not null check (line_total_amount >= 0)
);

create table if not exists public.sale_payments (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales (id) on delete cascade,
  business_id uuid not null references public.businesses (id) on delete cascade,
  method text not null check (method in ('cash', 'khqr', 'card', 'bank_transfer', 'store_credit')),
  currency text not null check (currency in ('USD', 'KHR')),
  amount bigint not null check (amount >= 0),
  exchange_rate_khr_per_usd integer not null check (exchange_rate_khr_per_usd >= 100),
  reference text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Security helper functions for RLS
-- ---------------------------------------------------------------------------
create or replace function public.is_business_member(target_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.memberships m
    where m.business_id = target_business_id
      and m.user_id = auth.uid()
      and m.is_active = true
  );
$$;

create or replace function public.has_business_role(target_business_id uuid, allowed_roles text[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.memberships m
    where m.business_id = target_business_id
      and m.user_id = auth.uid()
      and m.is_active = true
      and m.role = any (allowed_roles)
  );
$$;

-- ---------------------------------------------------------------------------
-- Atomic business + owner membership + default branch creation RPC
-- ---------------------------------------------------------------------------
create or replace function public.create_business_with_branch(
  p_name text,
  p_slug text,
  p_default_currency text default 'USD',
  p_default_locale text default 'en',
  p_exchange_rate integer default 4100,
  p_tax_rate_bps integer default 0,
  p_branch_name text default 'Main Branch',
  p_branch_code text default 'MAIN'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_email text;
  v_name text;
  v_business public.businesses;
  v_branch public.branches;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  select email, coalesce(nullif(full_name, ''), email)
    into v_email, v_name
    from public.profiles
    where id = v_user_id;

  insert into public.businesses (
    owner_user_id, name, slug, default_currency, default_locale,
    exchange_rate_khr_per_usd, tax_rate_bps
  )
  values (
    v_user_id, trim(p_name), lower(trim(p_slug)), p_default_currency,
    p_default_locale, p_exchange_rate, p_tax_rate_bps
  )
  returning * into v_business;

  insert into public.memberships (
    business_id, user_id, role, display_name, email
  )
  values (
    v_business.id, v_user_id, 'owner', coalesce(v_name, ''), coalesce(v_email, '')
  );

  insert into public.branches (
    business_id, code, name
  )
  values (
    v_business.id, upper(trim(p_branch_code)), trim(p_branch_name)
  )
  returning * into v_branch;

  return jsonb_build_object(
    'business', to_jsonb(v_business),
    'branch', to_jsonb(v_branch)
  );
end;
$$;

grant execute on function public.create_business_with_branch(text, text, text, text, integer, integer, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Schema & Table Privileges (RLS policies enforce tenant isolation)
-- ---------------------------------------------------------------------------
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant usage, select on sequences to authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security (Multi-Tenant Isolation)
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.businesses enable row level security;
alter table public.branches enable row level security;
alter table public.memberships enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.inventory_levels enable row level security;
alter table public.customers enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.sale_payments enable row level security;

-- profiles
create policy "profiles_select_own" on public.profiles
  for select using (id = auth.uid());
create policy "profiles_update_own" on public.profiles
  for update using (id = auth.uid()) with check (id = auth.uid());

-- businesses
create policy "businesses_select_member" on public.businesses
  for select using (public.is_business_member(id));
create policy "businesses_update_owner" on public.businesses
  for update using (public.has_business_role(id, array['owner']))
  with check (public.has_business_role(id, array['owner']));

-- branches
create policy "branches_select_member" on public.branches
  for select using (public.is_business_member(business_id));
create policy "branches_manage_admin" on public.branches
  for all using (public.has_business_role(business_id, array['owner', 'manager']))
  with check (public.has_business_role(business_id, array['owner', 'manager']));

-- memberships
create policy "memberships_select_member" on public.memberships
  for select using (public.is_business_member(business_id) or user_id = auth.uid());
create policy "memberships_manage_admin" on public.memberships
  for all using (public.has_business_role(business_id, array['owner', 'manager']))
  with check (public.has_business_role(business_id, array['owner', 'manager']));

-- categories
create policy "categories_select_member" on public.categories
  for select using (public.is_business_member(business_id));
create policy "categories_write_admin" on public.categories
  for all using (public.has_business_role(business_id, array['owner', 'manager']))
  with check (public.has_business_role(business_id, array['owner', 'manager']));

-- products
create policy "products_select_member" on public.products
  for select using (public.is_business_member(business_id));
create policy "products_write_admin" on public.products
  for all using (public.has_business_role(business_id, array['owner', 'manager']))
  with check (public.has_business_role(business_id, array['owner', 'manager']));

-- inventory_levels
create policy "inventory_select_member" on public.inventory_levels
  for select using (public.is_business_member(business_id));
create policy "inventory_write_staff" on public.inventory_levels
  for all using (public.has_business_role(business_id, array['owner', 'manager', 'staff']))
  with check (public.has_business_role(business_id, array['owner', 'manager', 'staff']));

-- customers
create policy "customers_select_member" on public.customers
  for select using (public.is_business_member(business_id));
create policy "customers_write_pos" on public.customers
  for all using (public.has_business_role(business_id, array['owner', 'manager', 'cashier']))
  with check (public.has_business_role(business_id, array['owner', 'manager', 'cashier']));

-- sales / items / payments
create policy "sales_select_member" on public.sales
  for select using (public.is_business_member(business_id));
create policy "sales_insert_pos" on public.sales
  for insert with check (public.has_business_role(business_id, array['owner', 'manager', 'cashier']));
create policy "sales_update_admin" on public.sales
  for update using (public.has_business_role(business_id, array['owner', 'manager']))
  with check (public.has_business_role(business_id, array['owner', 'manager']));

create policy "sale_items_select_member" on public.sale_items
  for select using (public.is_business_member(business_id));
create policy "sale_items_insert_pos" on public.sale_items
  for insert with check (public.has_business_role(business_id, array['owner', 'manager', 'cashier']));

create policy "sale_payments_select_member" on public.sale_payments
  for select using (public.is_business_member(business_id));
create policy "sale_payments_insert_pos" on public.sale_payments
  for insert with check (public.has_business_role(business_id, array['owner', 'manager', 'cashier']));
