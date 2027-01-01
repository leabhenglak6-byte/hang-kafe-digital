alter table public.businesses
  add column if not exists order_flow_settings jsonb not null
  default '{"waiting":true,"preparing":true,"ready":true,"served":true,"cancelled":true}'::jsonb;
notify pgrst, 'reload schema';
