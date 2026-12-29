alter table public.businesses
  add column if not exists product_card_theme text not null default 'pastel'
  check (product_card_theme in ('pastel', 'classic', 'compact'));

notify pgrst, 'reload schema';
