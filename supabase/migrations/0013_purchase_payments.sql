alter table public.purchase_orders
  add column if not exists payment_status text not null default 'unpaid' check (payment_status in ('unpaid','paid')),
  add column if not exists payment_method text check (payment_method in ('cash','khqr','bank','other')),
  add column if not exists payment_amount numeric(14,2) check (payment_amount >= 0),
  add column if not exists payment_currency text not null default 'KHR' check (payment_currency in ('KHR','USD'));
notify pgrst, 'reload schema';
