alter table public.sales
  add column if not exists payment_status text not null default 'paid',
  add column if not exists refunded_amount bigint not null default 0,
  add column if not exists comp_reason text,
  add column if not exists promotion_label text;

alter table public.sales drop constraint if exists sales_payment_status_check;
alter table public.sales add constraint sales_payment_status_check
  check (payment_status in ('paid', 'partial', 'unpaid', 'comp'));
alter table public.sales drop constraint if exists sales_refunded_amount_check;
alter table public.sales add constraint sales_refunded_amount_check
  check (refunded_amount >= 0 and refunded_amount <= paid_amount);
update public.sales set payment_status = case
  when paid_amount >= total_amount then 'paid'
  when paid_amount > 0 then 'partial'
  else 'unpaid'
end where payment_status = 'paid' and paid_amount < total_amount;

alter table public.sale_items add column if not exists original_unit_amount bigint;
alter table public.sale_items add column if not exists price_override_by text;

create table if not exists public.sale_refunds (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id) on delete restrict,
  business_id uuid not null references public.businesses(id) on delete cascade,
  amount bigint not null check (amount > 0),
  method text not null check (method in ('cash', 'khqr', 'card', 'bank_transfer', 'store_credit')),
  reason text not null check (length(trim(reason)) > 0),
  authorized_by text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.customer_credit_ledger (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id) on delete restrict,
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_name text not null check (length(trim(customer_name)) > 0),
  entry_type text not null check (entry_type in ('charge', 'payment')),
  amount bigint not null check (amount > 0),
  reason text not null,
  authorized_by text,
  created_at timestamptz not null default now()
);
create index if not exists customer_credit_ledger_customer_idx
  on public.customer_credit_ledger(business_id, lower(customer_name), created_at);
alter table public.customer_credit_ledger enable row level security;
drop policy if exists customer_credit_ledger_select_member on public.customer_credit_ledger;
create policy customer_credit_ledger_select_member on public.customer_credit_ledger
  for select using (public.is_business_member(business_id));

alter table public.sale_refunds enable row level security;
drop policy if exists sale_refunds_select_member on public.sale_refunds;
create policy sale_refunds_select_member on public.sale_refunds
  for select using (public.is_business_member(business_id));

create or replace function public.record_sale_payment(
  p_sale_id uuid, p_method text, p_amount bigint, p_reference text default null
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_sale public.sales;
begin
  if p_method not in ('cash', 'khqr', 'card', 'bank_transfer', 'store_credit') or p_amount <= 0 then
    raise exception 'Invalid payment details';
  end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found or not public.is_business_member(v_sale.business_id) then raise exception 'Sale not found or not authorized'; end if;
  if v_sale.status <> 'completed' or v_sale.payment_status = 'comp' then raise exception 'This sale cannot accept a payment'; end if;
  if p_amount > v_sale.total_amount - v_sale.paid_amount then raise exception 'Payment is greater than the balance due'; end if;
  insert into public.sale_payments(sale_id, business_id, method, currency, amount, exchange_rate_khr_per_usd, reference)
  values (v_sale.id, v_sale.business_id, p_method, v_sale.currency, p_amount, v_sale.exchange_rate_khr_per_usd, nullif(trim(p_reference), ''));
  if exists (select 1 from public.customer_credit_ledger where sale_id = v_sale.id and entry_type = 'charge') then
    insert into public.customer_credit_ledger(sale_id, business_id, customer_name, entry_type, amount, reason)
    values (v_sale.id, v_sale.business_id, coalesce(v_sale.customer_name, 'Customer'), 'payment', p_amount, 'Balance payment received');
  end if;
  update public.sales set paid_amount = paid_amount + p_amount,
    payment_status = case when paid_amount + p_amount >= total_amount then 'paid' else 'partial' end,
    updated_at = now() where id = v_sale.id;
  return jsonb_build_object('ok', true, 'balance_due', greatest(0, v_sale.total_amount - v_sale.paid_amount - p_amount));
end;
$$;
grant execute on function public.record_sale_payment(uuid, text, bigint, text) to authenticated;

create or replace function public.approve_sale_credit(p_sale_id uuid, p_owner_pin text, p_reason text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_sale public.sales; v_owner public.staff_pins;
begin
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found or not public.is_business_member(v_sale.business_id) then raise exception 'Sale not found or not authorized'; end if;
  if trim(coalesce(v_sale.customer_name, '')) = '' or trim(coalesce(p_reason, '')) = '' then raise exception 'Customer name and credit reason are required'; end if;
  if v_sale.paid_amount <> 0 or v_sale.payment_status <> 'unpaid' or v_sale.total_amount = 0 then raise exception 'Sale is not eligible for customer credit'; end if;
  select * into v_owner from public.staff_pins where business_id = v_sale.business_id and role = 'owner'
    and is_active and pin_hash = crypt(trim(coalesce(p_owner_pin, '')), pin_hash) limit 1;
  if not found then return jsonb_build_object('ok', false, 'error', 'Invalid Owner PIN'); end if;
  if exists(select 1 from public.customer_credit_ledger where sale_id = v_sale.id and entry_type = 'charge') then
    raise exception 'Credit charge already recorded';
  end if;
  insert into public.customer_credit_ledger(sale_id, business_id, customer_name, entry_type, amount, reason, authorized_by)
  values (v_sale.id, v_sale.business_id, trim(v_sale.customer_name), 'charge', v_sale.total_amount, trim(p_reason), v_owner.name);
  update public.sales set notes = trim(both ' | ' from concat_ws(' | ', nullif(notes, ''),
    format('CUSTOMER CREDIT approved by %s: %s', v_owner.name, trim(p_reason)))), updated_at = now() where id = v_sale.id;
  return jsonb_build_object('ok', true, 'customer_name', v_sale.customer_name, 'amount', v_sale.total_amount);
end;
$$;
grant execute on function public.approve_sale_credit(uuid, text, text) to authenticated;

create or replace function public.refund_sale_payment(
  p_sale_id uuid, p_amount bigint, p_method text, p_reason text, p_owner_pin text
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_sale public.sales;
  v_owner public.staff_pins;
  v_refundable bigint;
begin
  if p_amount <= 0 or p_method not in ('cash', 'khqr', 'card', 'bank_transfer', 'store_credit') or length(trim(coalesce(p_reason, ''))) = 0 then
    raise exception 'Refund amount, method, and reason are required';
  end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found or not public.is_business_member(v_sale.business_id) then raise exception 'Sale not found or not authorized'; end if;
  select * into v_owner from public.staff_pins where business_id = v_sale.business_id and role = 'owner'
    and is_active and pin_hash = crypt(trim(coalesce(p_owner_pin, '')), pin_hash) limit 1;
  if not found then return jsonb_build_object('ok', false, 'error', 'Invalid Owner PIN'); end if;
  v_refundable := v_sale.paid_amount - v_sale.refunded_amount;
  if v_sale.status <> 'completed' or p_amount > v_refundable then raise exception 'Refund exceeds the amount paid'; end if;
  insert into public.sale_refunds(sale_id, business_id, amount, method, reason, authorized_by)
  values (v_sale.id, v_sale.business_id, p_amount, p_method, trim(p_reason), v_owner.name);
  update public.sales set refunded_amount = refunded_amount + p_amount,
    status = case when refunded_amount + p_amount >= paid_amount then 'refunded' else status end,
    updated_at = now() where id = v_sale.id;
  return jsonb_build_object('ok', true, 'refunded_amount', p_amount, 'remaining_refundable', v_refundable - p_amount);
end;
$$;
grant execute on function public.refund_sale_payment(uuid, bigint, text, text, text) to authenticated;

create or replace function public.transfer_sale_table(p_sale_id uuid, p_target_table_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_sale public.sales;
  v_target public.dining_tables;
  v_old_id uuid;
begin
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found or not public.is_business_member(v_sale.business_id) then raise exception 'Sale not found or not authorized'; end if;
  if v_sale.status <> 'completed' or v_sale.order_status = 'served' then raise exception 'Served or cancelled order cannot be transferred'; end if;
  select * into v_target from public.dining_tables where id = p_target_table_id and branch_id = v_sale.branch_id and is_active for update;
  if not found or v_target.status <> 'free' or v_target.current_sale_id is not null then raise exception 'Target table is not free'; end if;
  v_old_id := v_sale.dining_table_id;
  update public.sales set dining_table_id = v_target.id, service_type = 'stand', updated_at = now() where id = v_sale.id;
  if v_old_id is not null then update public.dining_tables set status = 'free', current_sale_id = null where id = v_old_id and current_sale_id = v_sale.id; end if;
  update public.dining_tables set status = 'occupied', current_sale_id = v_sale.id where id = v_target.id;
  return jsonb_build_object('ok', true, 'table_id', v_target.id);
end;
$$;
grant execute on function public.transfer_sale_table(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
