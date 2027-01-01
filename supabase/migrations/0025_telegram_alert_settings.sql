alter table public.businesses
  add column if not exists telegram_chat_id text,
  add column if not exists telegram_alerts_enabled boolean not null default false;

notify pgrst, 'reload schema';
