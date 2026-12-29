alter table public.businesses
  add column if not exists sell_layout_settings jsonb not null
  default '{"showCategoryIcons":true,"categoryMode":"filter"}'::jsonb;
notify pgrst, 'reload schema';
