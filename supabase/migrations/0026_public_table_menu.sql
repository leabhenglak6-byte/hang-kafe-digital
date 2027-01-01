alter table public.businesses add column if not exists public_menu_enabled boolean not null default false;
alter table public.dining_tables add column if not exists occupied_since timestamptz;
update public.dining_tables t set occupied_since = coalesce(
  (select s.sold_at from public.sales s where s.id = t.current_sale_id), now())
where t.status = 'occupied' and t.occupied_since is null;

-- A table can receive additional orders during the same visit.
create or replace function public.occupy_assigned_dining_table()
returns trigger language plpgsql as $$
declare v_table public.dining_tables;
begin
  if new.dining_table_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.dining_table_id is not distinct from old.dining_table_id then return new; end if;
  if tg_op = 'UPDATE' and old.dining_table_id is not null then raise exception 'Order already assigned to a table'; end if;
  select * into v_table from public.dining_tables where id = new.dining_table_id for update;
  if not found or v_table.branch_id <> new.branch_id or v_table.business_id <> new.business_id
    or not v_table.is_active or v_table.status not in ('free', 'occupied') then raise exception 'Table is unavailable'; end if;
  update public.dining_tables set status = 'occupied', current_sale_id = new.id,
    occupied_since = case when v_table.status = 'free' then now() else coalesce(v_table.occupied_since, now()) end
    where id = v_table.id;
  return new;
end; $$;

create table if not exists public.menu_requests (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  dining_table_id uuid not null references public.dining_tables(id) on delete restrict,
  request_key uuid not null unique,
  items jsonb not null,
  total_khr bigint not null check (total_khr >= 0),
  note text,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  sale_id uuid references public.sales(id) on delete set null,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create index if not exists menu_requests_queue_idx on public.menu_requests(business_id, branch_id, status, created_at);
alter table public.menu_requests enable row level security;
drop policy if exists menu_requests_staff_read on public.menu_requests;
create policy menu_requests_staff_read on public.menu_requests for select using
  (public.has_business_role(business_id, array['owner','manager','cashier','staff','barista']));
grant select on public.menu_requests to authenticated;

-- Only the public menu fields are returned to guests.
create or replace function public.get_public_menu(p_slug text, p_table_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare b public.businesses; t public.dining_tables; result jsonb;
begin
  select * into b from public.businesses where slug = lower(trim(p_slug)) and is_active and public_menu_enabled;
  if not found then raise exception 'Menu unavailable'; end if;
  if p_table_id is not null then
    select dt.* into t from public.dining_tables dt join public.branches br on br.id = dt.branch_id
      where dt.id = p_table_id and dt.business_id = b.id and dt.is_active and br.is_active;
    if not found then raise exception 'Table unavailable'; end if;
  end if;
  select jsonb_build_object(
    'name', b.name, 'slug', b.slug, 'logo_url', b.logo_url, 'locale', b.default_locale,
    'rate', b.exchange_rate_khr_per_usd, 'table_name', t.name,
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'name_km', c.name_km)
      order by c.sort_order, c.name) from public.categories c where c.business_id = b.id and c.is_active), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object(
      'id', p.id, 'category_id', p.category_id, 'name', p.name, 'name_km', p.name_km,
      'description', p.description, 'image_url', p.image_url, 'currency', p.currency, 'unit_amount', p.unit_amount,
      'sizes', coalesce((select jsonb_agg(jsonb_build_object('code', s.size_code, 'amount', s.unit_amount) order by s.size_code)
        from public.product_sizes s where s.product_id = p.id and s.is_active), '[]'::jsonb)
    ) order by p.name) from public.products p where p.business_id = b.id and p.is_available), '[]'::jsonb)
  ) into result;
  return result;
end; $$;

create or replace function public.submit_public_menu_order(p_slug text, p_table_id uuid, p_items jsonb, p_note text, p_request_key uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  b public.businesses; t public.dining_tables; p public.products; s public.product_sizes;
  item jsonb; lines jsonb := '[]'::jsonb; qty integer; amount bigint; total bigint := 0;
  v_size text; existing public.menu_requests; new_id uuid;
begin
  select * into b from public.businesses where slug = lower(trim(p_slug)) and is_active and public_menu_enabled;
  if not found then raise exception 'Menu unavailable'; end if;
  select dt.* into t from public.dining_tables dt join public.branches br on br.id = dt.branch_id
    where dt.id = p_table_id and dt.business_id = b.id and dt.is_active and br.is_active;
  if not found then raise exception 'Table unavailable. Scan the table QR code again'; end if;
  perform pg_advisory_xact_lock(hashtextextended(t.id::text, 0));
  select * into existing from public.menu_requests where request_key = p_request_key and business_id = b.id and dining_table_id = t.id;
  if found then return jsonb_build_object('id', existing.id, 'status', existing.status, 'total_khr', existing.total_khr); end if;
  if p_request_key is null or p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Choose between 1 and 40 items';
  end if;
  if jsonb_array_length(p_items) not between 1 and 40 then
    raise exception 'Choose between 1 and 40 items';
  end if;
  if (select count(*) from public.menu_requests where dining_table_id = t.id and created_at > now() - interval '1 minute') >= 10 then
    raise exception 'Too many requests. Please ask staff for help';
  end if;
  for item in select value from jsonb_array_elements(p_items) loop
    qty := (item->>'quantity')::integer;
    if qty is null or qty not between 1 and 20 then raise exception 'Invalid quantity'; end if;
    select * into p from public.products where id = (item->>'product_id')::uuid and business_id = b.id and is_available;
    if not found then raise exception 'An item is no longer available'; end if;
    v_size := nullif(item->>'size', '');
    if v_size is not null then
      select * into s from public.product_sizes where product_id = p.id and business_id = b.id and product_sizes.size_code = v_size and is_active;
      if not found then raise exception 'Size is no longer available'; end if;
      amount := s.unit_amount;
    else
      if exists(select 1 from public.product_sizes where product_id = p.id and is_active) then raise exception 'Choose a size'; end if;
      amount := p.unit_amount;
    end if;
    if p.currency = 'USD' then amount := round(amount::numeric * b.exchange_rate_khr_per_usd / 10000) * 100; end if;
    total := total + amount * qty;
    lines := lines || jsonb_build_array(jsonb_build_object('product_id', p.id, 'name', p.name, 'size', v_size, 'quantity', qty, 'unit_khr', amount));
  end loop;
  insert into public.menu_requests(business_id, branch_id, dining_table_id, request_key, items, total_khr, note)
    values (b.id, t.branch_id, t.id, p_request_key, lines, total, nullif(left(trim(coalesce(p_note, '')), 300), '')) returning id into new_id;
  return jsonb_build_object('id', new_id, 'status', 'pending', 'total_khr', total);
end; $$;

create or replace function public.review_menu_request(p_request_id uuid, p_accept boolean)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.menu_requests; sale uuid; line jsonb; receipt text;
begin
  select * into r from public.menu_requests where id = p_request_id for update;
  if not found or not public.has_business_role(r.business_id, array['owner','manager','cashier','staff']) then raise exception 'Not authorized'; end if;
  if r.status <> 'pending' then raise exception 'Request already reviewed'; end if;
  if not p_accept then
    update public.menu_requests set status = 'declined', reviewed_at = now() where id = r.id;
    return jsonb_build_object('ok', true);
  end if;
  receipt := 'QR-' || upper(substr(replace(r.id::text, '-', ''), 1, 12));
  insert into public.sales(client_tx_id, idempotency_key, business_id, branch_id, device_id, cashier_user_id,
    receipt_number, status, order_state, order_status, payment_status, paid_amount, dining_table_id, table_flow,
    service_type, currency, exchange_rate_khr_per_usd, subtotal_amount, total_amount, notes, customer_name)
    select r.id, 'menu:' || r.id, r.business_id, r.branch_id, 'public-menu', auth.uid(), receipt,
      'completed', 'open', 'waiting', 'unpaid', 0, r.dining_table_id, true, 'stand', 'KHR',
      b.exchange_rate_khr_per_usd, r.total_khr, r.total_khr, r.note, 'Menu guest'
    from public.businesses b where b.id = r.business_id returning id into sale;
  for line in select value from jsonb_array_elements(r.items) loop
    insert into public.sale_items(sale_id, business_id, product_id, product_name, quantity, unit_amount, line_total_amount, size_code)
      values (sale, r.business_id, (line->>'product_id')::uuid, line->>'name', (line->>'quantity')::integer,
        (line->>'unit_khr')::bigint, (line->>'unit_khr')::bigint * (line->>'quantity')::integer, line->>'size');
  end loop;
  update public.menu_requests set status = 'accepted', sale_id = sale, reviewed_at = now() where id = r.id;
  return jsonb_build_object('ok', true, 'sale_id', sale, 'receipt', receipt);
end; $$;

revoke all on function public.get_public_menu(text, uuid) from public;
revoke all on function public.submit_public_menu_order(text, uuid, jsonb, text, uuid) from public;
revoke all on function public.review_menu_request(uuid, boolean) from public;
grant execute on function public.get_public_menu(text, uuid), public.submit_public_menu_order(text, uuid, jsonb, text, uuid) to anon, authenticated;
grant execute on function public.review_menu_request(uuid, boolean) to authenticated;
notify pgrst, 'reload schema';
