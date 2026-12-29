-- Receive direct products as well as ingredients in purchase orders.
create or replace function public.receive_purchase_order(p_id uuid)
returns void language plpgsql set search_path = public as $$
declare
  po public.purchase_orders;
  line jsonb;
  ingredient uuid;
  product uuid;
  qty numeric;
begin
  select * into po from public.purchase_orders where id = p_id for update;
  if not found or po.status <> 'ordered' then raise exception 'Order is not available to receive'; end if;
  for line in select * from jsonb_array_elements(po.lines) loop
    qty := (line->>'quantity')::numeric;
    if qty is null or qty <= 0 then raise exception 'Invalid quantity'; end if;
    if line->>'product_id' is not null then
      product := (line->>'product_id')::uuid;
      if qty <> trunc(qty) or not exists (select 1 from public.products where id = product and business_id = po.business_id)
      then raise exception 'Invalid product quantity or product'; end if;
      insert into public.inventory_levels (business_id,branch_id,product_id,quantity_on_hand)
        values (po.business_id,po.branch_id,product,qty::integer)
        on conflict (branch_id,product_id) do update
        set quantity_on_hand = inventory_levels.quantity_on_hand + excluded.quantity_on_hand, updated_at = now();
    else
      ingredient := (line->>'ingredient_id')::uuid;
      if not exists (select 1 from public.ingredients where id = ingredient and business_id = po.business_id)
      then raise exception 'Invalid ingredient'; end if;
      insert into public.ingredient_stock (business_id,branch_id,ingredient_id,quantity_on_hand)
        values (po.business_id,po.branch_id,ingredient,qty)
        on conflict (branch_id,ingredient_id) do update
        set quantity_on_hand = ingredient_stock.quantity_on_hand + excluded.quantity_on_hand, updated_at = now();
      insert into public.ingredient_movements
        (business_id,branch_id,ingredient_id,movement_type,quantity_delta,note,created_by_user_id)
        values (po.business_id,po.branch_id,ingredient,'restock',qty,'Purchase order ' || po.id,auth.uid());
    end if;
  end loop;
  update public.purchase_orders set status = 'received', received_at = now() where id = p_id;
end;
$$;
grant execute on function public.receive_purchase_order(uuid) to authenticated;
notify pgrst, 'reload schema';
