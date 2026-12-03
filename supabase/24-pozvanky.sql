-- 24: "Přidám se" u Jsem v gymu: za kým člověk jde (prázdné = je v gymu sám)
alter table public.checkins add column if not exists join_to uuid references auth.users(id) on delete set null;
