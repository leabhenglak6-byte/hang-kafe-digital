-- Phase 5 Extension 3: Simple multi-tenant add_ons table
-- Stores extra shots, milk upgrades, toppings, and custom add-on lines.

create table if not exists public.add_ons (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 120),
  group_type text not null default 'topping' check (group_type in ('extra_shot', 'milk', 'topping')),
  extra_amount bigint not null default 0 check (extra_amount >= 0),
  is_enabled boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger add_ons_set_updated_at
  before update on public.add_ons
  for each row execute function public.set_updated_at();

create index if not exists add_ons_business_group_idx
  on public.add_ons (business_id, group_type);

-- Row Level Security & Privileges
alter table public.add_ons enable row level security;

create policy "add_ons_select_member" on public.add_ons
  for select using (public.is_business_member(business_id));

create policy "add_ons_write_admin" on public.add_ons
  for all using (public.has_business_role(business_id, array['owner', 'manager']))
  with check (public.has_business_role(business_id, array['owner', 'manager']));

grant select, insert, update, delete on public.add_ons to authenticated;

notify pgrst, 'reload schema';
