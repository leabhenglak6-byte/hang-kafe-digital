-- Phase 5 Extension 6: Configurable Payment Types, Edit-Bill Permission,
-- and Audited Payment Method Change on Closed Bills.

-- 1. Payment Types table (control which payment methods are enabled per business)
create table if not exists public.payment_types (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  code text not null check (code in ('cash', 'khqr', 'card', 'bank_transfer', 'store_credit')),
  label text not null check (char_length(trim(label)) between 1 and 60),
  is_enabled boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, code)
);

create trigger payment_types_set_updated_at
  before update on public.payment_types
  for each row execute function public.set_updated_at();

alter table public.payment_types enable row level security;

create policy "payment_types_select_member" on public.payment_types
  for select using (public.is_business_member(business_id));

create policy "payment_types_write_admin" on public.payment_types
  for all using (public.has_business_role(business_id, array['owner', 'manager']))
  with check (public.has_business_role(business_id, array['owner', 'manager']));

grant select, insert, update, delete on public.payment_types to authenticated;

-- 2. Add can_edit_bill permission flag to staff_pins
alter table public.staff_pins
  add column if not exists can_edit_bill boolean not null default false;

-- 3. Update upsert_staff_pin to optionally support can_edit_bill
create or replace function public.set_staff_edit_bill_permission(
  p_staff_id uuid,
  p_can_edit_bill boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_row public.staff_pins;
begin
  select * into v_row from public.staff_pins where id = p_staff_id;
  if not found then
    raise exception 'Staff member not found';
  end if;

  if not public.has_business_role(v_row.business_id, array['owner', 'manager']) then
    raise exception 'Only owner or manager can change permissions';
  end if;

  update public.staff_pins
     set can_edit_bill = p_can_edit_bill
   where id = p_staff_id
   returning * into v_row;

  return jsonb_build_object(
    'ok', true,
    'id', v_row.id,
    'can_edit_bill', v_row.can_edit_bill
  );
end;
$$;

grant execute on function public.set_staff_edit_bill_permission(uuid, boolean) to authenticated;

-- 4. Audited payment method change on a closed/paid bill
-- Allowed if:
--   a) Caller is authenticated owner/manager in the business, OR
--   b) Acting staff has can_edit_bill = true, OR
--   c) A valid 4-digit Owner PIN is supplied.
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

-- Also allow admins to update sale_payments under RLS
create policy "sale_payments_update_admin" on public.sale_payments
  for update using (public.has_business_role(business_id, array['owner', 'manager']))
  with check (public.has_business_role(business_id, array['owner', 'manager']));

notify pgrst, 'reload schema';
