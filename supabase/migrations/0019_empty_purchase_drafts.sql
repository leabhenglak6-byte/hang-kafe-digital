alter table public.purchase_orders drop constraint if exists purchase_orders_lines_check;
alter table public.purchase_orders drop constraint if exists purchase_orders_lines_for_status_check;
alter table public.purchase_orders add constraint purchase_orders_lines_for_status_check
  check (jsonb_typeof(lines) = 'array' and (status = 'draft' or jsonb_array_length(lines) > 0));
notify pgrst, 'reload schema';
