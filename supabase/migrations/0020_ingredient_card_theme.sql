alter table public.businesses
  add column if not exists ingredient_card_theme text not null default 'pastel'
  check (ingredient_card_theme in ('pastel', 'classic', 'compact'));

notify pgrst, 'reload schema';
