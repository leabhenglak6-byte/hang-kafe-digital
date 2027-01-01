-- Printer destinations and per-product ticket routing.
create table if not exists public.business_printers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  location text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (business_id, name)
);

alter table public.products
  add column if not exists printer_id uuid references public.business_printers(id) on delete set null;

create index if not exists business_printers_business_idx on public.business_printers(business_id);
create index if not exists products_printer_idx on public.products(printer_id) where printer_id is not null;

alter table public.business_printers enable row level security;
drop policy if exists business_printers_select_member on public.business_printers;
create policy business_printers_select_member on public.business_printers
  for select using (public.is_business_member(business_id));
drop policy if exists business_printers_manage_admin on public.business_printers;
create policy business_printers_manage_admin on public.business_printers
  for all using (public.has_business_role(business_id, array['owner', 'manager']))
  with check (public.has_business_role(business_id, array['owner', 'manager']));

notify pgrst, 'reload schema';
