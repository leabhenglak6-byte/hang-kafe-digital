create table if not exists public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  supplier text not null default '',
  status text not null default 'draft' check (status in ('draft','ordered','received','cancelled')),
  lines jsonb not null check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) > 0),
  created_at timestamptz not null default now(),
  received_at timestamptz
);
alter table public.purchase_orders enable row level security;
create policy purchase_orders_read on public.purchase_orders for select
  using (public.is_business_member(business_id));
create policy purchase_orders_write on public.purchase_orders for all
  using (public.has_business_role(business_id, array['owner','manager','cashier','staff']))
  with check (public.has_business_role(business_id, array['owner','manager','cashier','staff']));
grant select, insert, update on public.purchase_orders to authenticated;

create or replace function public.receive_purchase_order(p_id uuid)
returns void language plpgsql set search_path = public as $$
declare
  po public.purchase_orders;
  line jsonb;
  ingredient uuid;
  qty numeric;
begin
  select * into po from public.purchase_orders where id = p_id for update;
  if not found or po.status <> 'ordered' then raise exception 'Order is not available to receive'; end if;
  for line in select * from jsonb_array_elements(po.lines) loop
    ingredient := (line->>'ingredient_id')::uuid;
    qty := (line->>'quantity')::numeric;
    if qty is null or qty <= 0 or not exists (
      select 1 from public.ingredients where id = ingredient and business_id = po.business_id
    ) then raise exception 'Invalid purchase line'; end if;
    insert into public.ingredient_stock (business_id,branch_id,ingredient_id,quantity_on_hand)
      values (po.business_id,po.branch_id,ingredient,qty)
      on conflict (branch_id,ingredient_id) do update
      set quantity_on_hand = ingredient_stock.quantity_on_hand + excluded.quantity_on_hand, updated_at = now();
    insert into public.ingredient_movements
      (business_id,branch_id,ingredient_id,movement_type,quantity_delta,note,created_by_user_id)
      values (po.business_id,po.branch_id,ingredient,'restock',qty,'Purchase order ' || po.id,auth.uid());
  end loop;
  update public.purchase_orders set status = 'received', received_at = now() where id = p_id;
end;
$$;
grant execute on function public.receive_purchase_order(uuid) to authenticated;
notify pgrst, 'reload schema';
