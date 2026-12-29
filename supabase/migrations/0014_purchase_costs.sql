alter table public.purchase_orders
  add column if not exists cost_currency text not null default 'KHR' check (cost_currency in ('KHR','USD')),
  add column if not exists discount_amount numeric(16,4) not null default 0 check (discount_amount >= 0),
  add column if not exists shipping_amount numeric(16,4) not null default 0 check (shipping_amount >= 0),
  add column if not exists other_amount numeric(16,4) not null default 0 check (other_amount >= 0),
  add column if not exists tax_amount numeric(16,4) not null default 0 check (tax_amount >= 0),
  add column if not exists total_cost numeric(16,4) check (total_cost >= 0),
  add column if not exists invoice_ref text,
  add column if not exists due_date date;
alter table public.purchase_orders drop constraint if exists purchase_orders_payment_status_check;
alter table public.purchase_orders add constraint purchase_orders_payment_status_check
  check (payment_status in ('unpaid','partial','paid'));
alter table public.purchase_orders drop constraint if exists purchase_orders_payment_status_check;
alter table public.purchase_orders add constraint purchase_orders_payment_status_check
  check (payment_status in ('unpaid','partial','paid'));
notify pgrst, 'reload schema';
