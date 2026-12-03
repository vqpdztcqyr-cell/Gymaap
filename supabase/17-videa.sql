-- Gymapp: příspěvky s vlastním videem (nahraným z mobilu).
-- Spusť jednou v Supabase → SQL Editor. Je bezpečné ho pustit znovu.
alter table public.posts drop constraint if exists posts_kind_check;
alter table public.posts add constraint posts_kind_check
  check (kind in ('invite','photo','meme','beforeafter','challenge','pr','poll','duel','tiktok','video'));
