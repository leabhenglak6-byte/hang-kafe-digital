-- Phase 5 Extension 4: Dining Table Management (groups, shapes, seats, positions, status)

create table if not exists public.dining_tables (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  branch_id uuid not null references public.branches (id) on delete cascade,
  group_name text not null default 'Indoor' check (char_length(trim(group_name)) between 1 and 60),
  name text not null check (char_length(trim(name)) between 1 and 40),
  shape text not null default 'square' check (shape in ('round', 'square', 'rect')),
  seats integer not null default 4 check (seats between 1 and 20),
  status text not null default 'free' check (status in ('free', 'occupied', 'reserved', 'cleaning')),
  pos_x integer not null default 12 check (pos_x between 0 and 92),
  pos_y integer not null default 12 check (pos_y between 0 and 88),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (branch_id, name)
);

create trigger dining_tables_set_updated_at
  before update on public.dining_tables
  for each row execute function public.set_updated_at();

create index if not exists dining_tables_branch_group_idx
  on public.dining_tables (branch_id, group_name);

-- Row Level Security & Privileges
alter table public.dining_tables enable row level security;

create policy "dining_tables_select_member" on public.dining_tables
  for select using (public.is_business_member(business_id));

create policy "dining_tables_write_staff" on public.dining_tables
  for all using (public.has_business_role(business_id, array['owner', 'manager', 'cashier', 'staff']))
  with check (public.has_business_role(business_id, array['owner', 'manager', 'cashier', 'staff']));

grant select, insert, update, delete on public.dining_tables to authenticated;

notify pgrst, 'reload schema';
