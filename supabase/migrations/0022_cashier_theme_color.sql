alter table public.businesses
  add column if not exists cashier_theme_color text not null default '#68459f';

alter table public.businesses
  drop constraint if exists businesses_cashier_theme_color_check;
alter table public.businesses
  add constraint businesses_cashier_theme_color_check
  check (cashier_theme_color ~ '^#[0-9A-Fa-f]{6}$');

notify pgrst, 'reload schema';
