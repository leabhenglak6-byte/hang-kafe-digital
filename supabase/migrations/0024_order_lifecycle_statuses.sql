-- Separate order lifecycle and delivery state from the legacy financial sale status.
-- Existing sales stay completed; new submitted orders start open.
alter table public.sales
  add column if not exists order_state text not null default 'completed',
  add column if not exists delivery_status text not null default 'waiting';

alter table public.sales drop constraint if exists sales_order_state_check;
alter table public.sales add constraint sales_order_state_check
  check (order_state in ('open', 'completed', 'cancelled'));

alter table public.sales drop constraint if exists sales_delivery_status_check;
alter table public.sales add constraint sales_delivery_status_check
  check (delivery_status in ('waiting', 'accepted', 'delivering', 'delivered'));

create index if not exists sales_order_lifecycle_idx
  on public.sales (branch_id, order_state, order_status, sold_at desc);

notify pgrst, 'reload schema';
