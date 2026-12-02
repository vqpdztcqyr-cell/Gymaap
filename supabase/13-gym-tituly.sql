-- Gymapp: notifikace i když se někdo hlásí "Jsem v gymu" a každé pondělí ráno tituly minulého týdne.
-- Spusť jednou v Supabase → SQL Editor (až po 12-jen-pozvanky.sql). Je bezpečné ho pustit znovu.

-- "Jsem v gymu"
drop trigger if exists checkins_push on public.checkins;
create trigger checkins_push after insert or update on public.checkins for each row execute function public.push_notify();

-- Tituly týdne: každé pondělí v 8:00 se sem vloží řádek a ten pošle notifikaci všem.
create table if not exists public.titles_runs (
  id bigint generated always as identity primary key,
  at timestamptz not null default now()
);
alter table public.titles_runs enable row level security;
drop trigger if exists titles_push on public.titles_runs;
create trigger titles_push after insert on public.titles_runs for each row execute function public.push_notify();
grant select on public.week_stats, public.records, public.checkins to service_role;

create extension if not exists pg_cron with schema pg_catalog;
select cron.unschedule(jobid) from cron.job where jobname = 'gymapp-tituly';
select cron.schedule('gymapp-tituly', '0 7 * * 1', 'insert into public.titles_runs default values');
