-- Publish POS data changes for the browser's Supabase Realtime connection.
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array[
    'sales','held_orders','dining_tables','ingredient_stock','inventory_levels',
    'products','categories','ingredients','product_recipes','product_sizes',
    'product_size_recipes','add_ons','payment_types','purchase_orders'
  ] loop
    if to_regclass('public.' || t) is not null and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
