create table if not exists public.purchase_order_payments (
  id uuid primary key,
  purchase_order_id uuid not null references public.purchase_orders(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  method text not null check (method in ('cash','khqr','bank','other')),
  amount numeric(16,2) not null check (amount > 0),
  currency text not null check (currency in ('KHR','USD')),
  reference text,
  created_at timestamptz not null default now()
);
alter table public.purchase_order_payments enable row level security;
drop policy if exists purchase_payments_read on public.purchase_order_payments;
create policy purchase_payments_read on public.purchase_order_payments for select
  using (public.is_business_member(business_id));
grant select on public.purchase_order_payments to authenticated;

-- Preserve the previously recorded single payment when upgrading.
insert into public.purchase_order_payments (id, purchase_order_id, business_id, method, amount, currency, created_at)
select id, id, business_id, coalesce(payment_method, 'other'), payment_amount,
       coalesce(payment_currency, cost_currency, 'KHR'), created_at
from public.purchase_orders po where coalesce(payment_amount, 0) > 0
  and not exists (select 1 from public.purchase_order_payments p where p.purchase_order_id = po.id)
on conflict (id) do nothing;

create or replace function public.record_purchase_payments(p_order_id uuid, p_payments jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  po public.purchase_orders;
  entry jsonb;
  payment_id uuid;
  payment_amount numeric;
  payment_method text;
  existing public.purchase_order_payments;
  paid_total numeric;
  order_total numeric;
begin
  select * into po from public.purchase_orders where id = p_order_id for update;
  if not found then raise exception 'Purchase order not found'; end if;
  if not public.has_business_role(po.business_id, array['owner','manager','cashier','staff']) then
    raise exception 'Permission denied';
  end if;
  if po.status not in ('ordered','received') then raise exception 'Order is not available for payment'; end if;
  if jsonb_typeof(p_payments) is distinct from 'array' or jsonb_array_length(p_payments) = 0 then
    raise exception 'Add at least one payment';
  end if;
  order_total := coalesce(po.total_cost, 0);
  select coalesce(sum(amount), 0) into paid_total from public.purchase_order_payments where purchase_order_id = po.id;
  for entry in select * from jsonb_array_elements(p_payments) loop
    payment_id := (entry->>'id')::uuid;
    payment_amount := (entry->>'amount')::numeric;
    payment_method := entry->>'method';
    if payment_id is null or payment_amount is null or payment_amount <= 0
       or payment_amount <> round(payment_amount, 2)
       or (coalesce(po.cost_currency, 'KHR') = 'KHR' and payment_amount <> trunc(payment_amount))
       or payment_method is null or payment_method not in ('cash','khqr','bank','other') then
      raise exception 'Invalid payment';
    end if;
    select * into existing from public.purchase_order_payments where id = payment_id;
    if found then
      if existing.purchase_order_id <> po.id or existing.amount <> payment_amount or existing.method <> payment_method then
        raise exception 'Payment reference already used';
      end if;
      continue;
    end if;
    if paid_total + payment_amount > order_total then raise exception 'Payment exceeds remaining balance'; end if;
    insert into public.purchase_order_payments (id, purchase_order_id, business_id, method, amount, currency, reference)
      values (payment_id, po.id, po.business_id, payment_method, payment_amount,
              coalesce(po.cost_currency, 'KHR'), nullif(trim(entry->>'reference'), ''));
    paid_total := paid_total + payment_amount;
  end loop;
  update public.purchase_orders set
    payment_amount = paid_total,
    payment_currency = coalesce(po.cost_currency, 'KHR'),
    payment_status = case when paid_total >= order_total then 'paid' when paid_total > 0 then 'partial' else 'unpaid' end,
    payment_method = null
  where id = po.id;
end;
$$;
revoke all on function public.record_purchase_payments(uuid, jsonb) from public;
grant execute on function public.record_purchase_payments(uuid, jsonb) to authenticated;
notify pgrst, 'reload schema';
