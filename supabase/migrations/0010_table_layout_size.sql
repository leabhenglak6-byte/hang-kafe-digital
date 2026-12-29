alter table public.dining_tables
  add column if not exists layout_width integer check (layout_width between 36 and 180),
  add column if not exists layout_height integer check (layout_height between 32 and 140);

notify pgrst, 'reload schema';
