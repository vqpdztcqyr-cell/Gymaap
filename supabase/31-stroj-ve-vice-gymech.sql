-- 31: Jeden stroj ve víc posilovnách (zápisy sdílené, žebříček podle posilovny zápisu).
-- Spusť jednou v Supabase → SQL Editor. Je bezpečné ho pustit znovu.
alter table public.machines add column if not exists gyms text[] not null default '{}';
create index if not exists machines_gyms on public.machines using gin (gyms);
