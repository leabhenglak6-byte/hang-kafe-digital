-- Restore the existing bill payment edit function.

alter table public.staff_pins add column if not exists can_edit_bill boolean not null default false;

create or replace function public.change_sale_payment_method(
  p_sale_id uuid,
  p_new_method text,
  p_reason text default '',
  p_owner_pin text default '',
  p_staff_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_sale public.sales;
  v_old_method text;
  v_authorized boolean := false;
  v_actor text := 'Admin';
  v_staff public.staff_pins;
  v_owner public.staff_pins;
begin
  if p_new_method not in ('cash', 'khqr', 'card', 'bank_transfer', 'store_credit') then
    raise exception 'Invalid payment method';
  end if;

  select * into v_sale from public.sales where id = p_sale_id;
  if not found then
    raise exception 'Sale not found';
  end if;

  if not public.is_business_member(v_sale.business_id) then
    raise exception 'Not authorized';
  end if;

  -- Check 1: acting staff permission
  if p_staff_id is not null then
    select * into v_staff from public.staff_pins
     where id = p_staff_id and business_id = v_sale.business_id and is_active = true;
    if found and (v_staff.can_edit_bill or v_staff.role in ('owner', 'manager')) then
      v_authorized := true;
      v_actor := v_staff.name;
    end if;
  end if;

  -- Check 2: valid Owner PIN override
  if not v_authorized and trim(coalesce(p_owner_pin, '')) <> '' then
    select * into v_owner from public.staff_pins
     where business_id = v_sale.business_id
       and role = 'owner'
       and is_active = true
       and pin_hash = crypt(trim(p_owner_pin), pin_hash)
     limit 1;
    if found then
      v_authorized := true;
      v_actor := v_owner.name;
    end if;
  end if;

  -- Check 3: logged-in Supabase account is owner/manager
  if not v_authorized and public.has_business_role(v_sale.business_id, array['owner', 'manager']) then
    v_authorized := true;
    v_actor := 'Owner/Manager';
  end if;

  if not v_authorized then
    return jsonb_build_object('ok', false, 'error', 'Permission denied. Enable "Can edit bill" or enter Owner PIN.');
  end if;

  select method into v_old_method
    from public.sale_payments
   where sale_id = p_sale_id
   limit 1;

  if v_old_method is null then
    insert into public.sale_payments (
      sale_id, business_id, method, currency, amount, exchange_rate_khr_per_usd
    )
    values (
      v_sale.id, v_sale.business_id, p_new_method, v_sale.currency, v_sale.total_amount, v_sale.exchange_rate_khr_per_usd
    );
    v_old_method := 'none';
  else
    update public.sale_payments
       set method = p_new_method
     where sale_id = p_sale_id;
  end if;

  update public.sales
     set notes = trim(both ' | ' from concat_ws(
           ' | ',
           nullif(notes, ''),
           format('Payment changed %s -> %s by %s%s',
             upper(v_old_method),
             upper(p_new_method),
             v_actor,
             case when trim(coalesce(p_reason, '')) <> '' then ' (' || trim(p_reason) || ')' else '' end
           )
         )),
         updated_at = now()
   where id = p_sale_id;

  return jsonb_build_object(
    'ok', true,
    'old_method', v_old_method,
    'new_method', p_new_method,
    'changed_by', v_actor
  );
end;
$$;

grant execute on function public.change_sale_payment_method(uuid, text, text, text, uuid) to authenticated;

notify pgrst, 'reload schema';
