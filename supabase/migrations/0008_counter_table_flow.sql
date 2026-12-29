-- Keep a pickup stand separate from the table where a guest sits.
alter table public.sales
  add column if not exists dining_table_id uuid references public.dining_tables(id) on delete set null,
  add column if not exists table_flow boolean not null default false;

alter table public.dining_tables
  add column if not exists current_sale_id uuid references public.sales(id) on delete set null;

create index if not exists sales_dining_table_idx on public.sales(dining_table_id);
create unique index if not exists sales_active_counter_stand_idx
  on public.sales(branch_id, stand_number)
  where table_flow and stand_number is not null and status = 'completed' and order_status <> 'served';

-- Assigning a sale occupies the table in the same transaction.
create or replace function public.occupy_assigned_dining_table()
returns trigger language plpgsql as $$
declare
  v_table public.dining_tables;
begin
  if new.dining_table_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.dining_table_id is not distinct from old.dining_table_id then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.dining_table_id is not null then
    raise exception 'Order already assigned to a table';
  end if;
  select * into v_table from public.dining_tables
    where id = new.dining_table_id for update;
  if not found or v_table.branch_id <> new.branch_id or v_table.business_id <> new.business_id
    or not v_table.is_active or v_table.status <> 'free' or v_table.current_sale_id is not null then
    raise exception 'Table is no longer available';
  end if;
  update public.dining_tables set status = 'occupied', current_sale_id = new.id
    where id = new.dining_table_id;
  return new;
end;
$$;

drop trigger if exists sales_occupy_dining_table on public.sales;
create trigger sales_occupy_dining_table
  after insert or update of dining_table_id on public.sales
  for each row execute function public.occupy_assigned_dining_table();

notify pgrst, 'reload schema';
