-- Phase 5 Extension 5: Coffee Cafe Selling Screen (POS)
-- Server-side hashed staff PINs, stand numbers, barista order queue,
-- held orders, end-of-shift cash count, and owner-approved cancellation.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Staff accounts & hashed 4-digit PINs (never store plaintext PINs)
-- ---------------------------------------------------------------------------
create table if not exists public.staff_pins (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 80),
  role text not null default 'cashier' check (role in ('owner', 'manager', 'cashier', 'barista')),
  pin_hash text not null,
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, name)
);

create trigger staff_pins_set_updated_at
  before update on public.staff_pins
  for each row execute function public.set_updated_at();

-- Expose only safe public metadata (never pin_hash) via a view or explicit select
alter table public.staff_pins enable row level security;

create policy "staff_pins_select_member" on public.staff_pins
  for select using (public.is_business_member(business_id));

-- Only owner/manager can insert/update/delete staff rows directly
create policy "staff_pins_manage_admin" on public.staff_pins
  for all using (public.has_business_role(business_id, array['owner', 'manager']))
  with check (public.has_business_role(business_id, array['owner', 'manager']));

grant select, insert, update, delete on public.staff_pins to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Extend sales for stand numbers, customer name, area, barista status, staff
-- ---------------------------------------------------------------------------
alter table public.sales
  add column if not exists stand_number integer check (stand_number is null or stand_number between 1 and 30),
  add column if not exists service_type text not null default 'takeaway' check (service_type in ('stand', 'takeaway')),
  add column if not exists customer_name text,
  add column if not exists area text check (area is null or area in ('Indoor', 'Outdoor', 'Upstairs')),
  add column if not exists order_status text not null default 'waiting' check (order_status in ('waiting', 'preparing', 'ready', 'served')),
  add column if not exists staff_id uuid references public.staff_pins (id) on delete set null,
  add column if not exists staff_name text,
  add column if not exists cancel_reason text,
  add column if not exists cancelled_by_staff text;

create index if not exists sales_order_status_idx
  on public.sales (branch_id, order_status, sold_at);

-- ---------------------------------------------------------------------------
-- 3. Held Orders (persisted so they survive refresh/lock)
-- ---------------------------------------------------------------------------
create table if not exists public.held_orders (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  branch_id uuid not null references public.branches (id) on delete cascade,
  label text not null default 'Held order',
  staff_name text,
  payload jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.held_orders enable row level security;

create policy "held_orders_member_all" on public.held_orders
  for all using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

grant select, insert, update, delete on public.held_orders to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Shifts (End of shift cash count vs expected)
-- ---------------------------------------------------------------------------
create table if not exists public.pos_shifts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  branch_id uuid not null references public.branches (id) on delete cascade,
  staff_id uuid references public.staff_pins (id) on delete set null,
  staff_name text,
  opening_cash_khr bigint not null default 0,
  expected_cash_khr bigint not null default 0,
  counted_cash_khr bigint not null default 0,
  diff_cash_khr bigint not null default 0,
  sales_count integer not null default 0,
  notes text,
  opened_at timestamptz not null default now(),
  closed_at timestamptz not null default now()
);

alter table public.pos_shifts enable row level security;

create policy "pos_shifts_member_all" on public.pos_shifts
  for all using (public.is_business_member(business_id))
  with check (public.is_business_member(business_id));

grant select, insert, update on public.pos_shifts to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Server-side PIN RPCs (bcrypt hashed via pgcrypto)
-- ---------------------------------------------------------------------------
create or replace function public.upsert_staff_pin(
  p_business_id uuid,
  p_name text,
  p_role text,
  p_pin text,
  p_staff_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_row public.staff_pins;
  v_pin text := trim(coalesce(p_pin, ''));
begin
  if not public.has_business_role(p_business_id, array['owner', 'manager']) then
    raise exception 'Only owner or manager can manage staff PINs';
  end if;

  if p_staff_id is null then
    if v_pin !~ '^\d{4}$' then
      raise exception 'PIN must be exactly 4 digits';
    end if;
    insert into public.staff_pins (business_id, name, role, pin_hash)
    values (p_business_id, trim(p_name), p_role, crypt(v_pin, gen_salt('bf')))
    returning * into v_row;
  else
    if v_pin <> '' and v_pin !~ '^\d{4}$' then
      raise exception 'PIN must be exactly 4 digits';
    end if;
    update public.staff_pins
       set name = trim(p_name),
           role = p_role,
           pin_hash = case when v_pin <> '' then crypt(v_pin, gen_salt('bf')) else pin_hash end,
           failed_attempts = 0,
           locked_until = null
     where id = p_staff_id
       and business_id = p_business_id
     returning * into v_row;
    if not found then
      raise exception 'Staff member not found';
    end if;
  end if;

  return jsonb_build_object(
    'id', v_row.id,
    'business_id', v_row.business_id,
    'name', v_row.name,
    'role', v_row.role,
    'is_active', v_row.is_active
  );
end;
$$;

grant execute on function public.upsert_staff_pin(uuid, text, text, text, uuid) to authenticated;

create or replace function public.verify_staff_pin(
  p_staff_id uuid,
  p_pin text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_staff public.staff_pins;
  v_attempts integer;
  v_lock timestamptz;
begin
  select * into v_staff from public.staff_pins where id = p_staff_id and is_active = true;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Staff member not found');
  end if;

  if not public.is_business_member(v_staff.business_id) then
    raise exception 'Not authorized';
  end if;

  if v_staff.locked_until is not null and v_staff.locked_until > now() then
    return jsonb_build_object(
      'ok', false,
      'locked', true,
      'locked_until', v_staff.locked_until,
      'error', 'Too many wrong tries. Locked for 1 minute.'
    );
  end if;

  if v_staff.pin_hash = crypt(trim(coalesce(p_pin, '')), v_staff.pin_hash) then
    update public.staff_pins
       set failed_attempts = 0,
           locked_until = null
     where id = v_staff.id;
    return jsonb_build_object(
      'ok', true,
      'staff', jsonb_build_object(
        'id', v_staff.id,
        'name', v_staff.name,
        'role', v_staff.role
      )
    );
  end if;

  v_attempts := coalesce(v_staff.failed_attempts, 0) + 1;
  if v_attempts >= 5 then
    v_lock := now() + interval '1 minute';
    update public.staff_pins
       set failed_attempts = 0,
           locked_until = v_lock
     where id = v_staff.id;
    return jsonb_build_object(
      'ok', false,
      'locked', true,
      'locked_until', v_lock,
      'error', '5 wrong tries. Locked for 1 minute.'
    );
  else
    update public.staff_pins
       set failed_attempts = v_attempts
     where id = v_staff.id;
    return jsonb_build_object(
      'ok', false,
      'locked', false,
      'remaining_attempts', 5 - v_attempts,
      'error', format('Wrong PIN. %s tries left.', 5 - v_attempts)
    );
  end if;
end;
$$;

grant execute on function public.verify_staff_pin(uuid, text) to authenticated;

create or replace function public.verify_owner_pin(
  p_business_id uuid,
  p_pin text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_owner public.staff_pins;
  v_pin text := trim(coalesce(p_pin, ''));
begin
  if not public.is_business_member(p_business_id) then
    raise exception 'Not authorized';
  end if;

  select * into v_owner
    from public.staff_pins
   where business_id = p_business_id
     and role = 'owner'
     and is_active = true
     and pin_hash = crypt(v_pin, pin_hash)
   limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Invalid Owner PIN');
  end if;

  return jsonb_build_object('ok', true, 'owner_name', v_owner.name);
end;
$$;

grant execute on function public.verify_owner_pin(uuid, text) to authenticated;

-- Cancel a paid sale with Owner PIN & reason; return stock if drink was NOT made,
-- or record waste audit note if drink WAS already made.
create or replace function public.cancel_paid_sale(
  p_sale_id uuid,
  p_owner_pin text,
  p_reason text,
  p_drink_made boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_sale public.sales;
  v_owner public.staff_pins;
  v_mov record;
begin
  select * into v_sale from public.sales where id = p_sale_id;
  if not found then
    raise exception 'Sale not found';
  end if;

  if not public.is_business_member(v_sale.business_id) then
    raise exception 'Not authorized';
  end if;

  if v_sale.status = 'voided' then
    return jsonb_build_object('ok', true, 'already_voided', true);
  end if;

  select * into v_owner
    from public.staff_pins
   where business_id = v_sale.business_id
     and role = 'owner'
     and is_active = true
     and pin_hash = crypt(trim(coalesce(p_owner_pin, '')), pin_hash)
   limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Invalid Owner PIN');
  end if;

  update public.sales
     set status = 'voided',
         order_status = 'served',
         cancel_reason = trim(coalesce(p_reason, '')),
         cancelled_by_staff = v_owner.name,
         updated_at = now()
   where id = p_sale_id;

  if not p_drink_made then
    -- Return deducted ingredients back to stock
    for v_mov in
      select ingredient_id, quantity_delta
        from public.ingredient_movements
       where reference_sale_id = p_sale_id
         and movement_type = 'sale_deduction'
    loop
      insert into public.ingredient_stock (
        business_id, branch_id, ingredient_id, quantity_on_hand
      )
      values (
        v_sale.business_id, v_sale.branch_id, v_mov.ingredient_id, abs(v_mov.quantity_delta)
      )
      on conflict (branch_id, ingredient_id) do update
        set quantity_on_hand = public.ingredient_stock.quantity_on_hand + abs(v_mov.quantity_delta),
            updated_at = now();

      insert into public.ingredient_movements (
        business_id, branch_id, ingredient_id, movement_type,
        quantity_delta, reference_sale_id, note, created_by_user_id
      )
      values (
        v_sale.business_id, v_sale.branch_id, v_mov.ingredient_id, 'refund',
        abs(v_mov.quantity_delta), v_sale.id,
        'Returned on cancel (not made): ' || trim(coalesce(p_reason, '')),
        auth.uid()
      );
    end loop;
  else
    -- Drink was already made: log as waste (stock stays deducted)
    for v_mov in
      select ingredient_id, quantity_delta
        from public.ingredient_movements
       where reference_sale_id = p_sale_id
         and movement_type = 'sale_deduction'
    loop
      insert into public.ingredient_movements (
        business_id, branch_id, ingredient_id, movement_type,
        quantity_delta, reference_sale_id, note, created_by_user_id
      )
      values (
        v_sale.business_id, v_sale.branch_id, v_mov.ingredient_id, 'waste',
        0, v_sale.id,
        'Cancelled after made (recorded as waste): ' || trim(coalesce(p_reason, '')),
        auth.uid()
      );
    end loop;
  end if;

  return jsonb_build_object(
    'ok', true,
    'returned_stock', (not p_drink_made),
    'cancelled_by', v_owner.name
  );
end;
$$;

grant execute on function public.cancel_paid_sale(uuid, text, text, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Reload PostgREST schema cache
-- ---------------------------------------------------------------------------
notify pgrst, 'reload schema';
