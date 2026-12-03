-- 25: Společný trénink. Výkony zapsané za kámoše čekají tady, dokud je kámoš nepotvrdí
-- (pak se mu přesunou do logs). Spusť jednou v Supabase → SQL Editor. Je bezpečné ho pustit znovu.
create table if not exists public.pending_logs (
  id text primary key,
  from_user uuid not null default auth.uid() references auth.users(id) on delete cascade,
  to_user uuid not null references auth.users(id) on delete cascade,
  machine_id text not null,
  gym_id text references public.gyms(id) on delete set null,
  date date not null default current_date,
  grip text not null default '',
  sets jsonb not null default '[]'::jsonb,
  note text not null default '',
  created_at timestamptz not null default now()
);
alter table public.pending_logs enable row level security;
drop policy if exists "pending read" on public.pending_logs;
drop policy if exists "pending insert" on public.pending_logs;
drop policy if exists "pending delete" on public.pending_logs;
-- vidí jen ten, kdo zapsal, a ten, komu to patří
create policy "pending read" on public.pending_logs for select to authenticated
  using (from_user = auth.uid() or to_user = auth.uid());
-- zapsat jde jen za člověka ze stejné posilovny, ne za sebe, ne za skrytého a ne z blokovaného účtu
create policy "pending insert" on public.pending_logs for insert to authenticated
  with check (from_user = auth.uid() and to_user <> auth.uid() and not public.is_banned()
    and public.shares_gym(to_user)
    and not exists (select 1 from public.profiles p where p.id = to_user and coalesce(p.hidden, false)));
-- smazat (zamítnout / potvrdit / zrušit) můžou oba
create policy "pending delete" on public.pending_logs for delete to authenticated
  using (from_user = auth.uid() or to_user = auth.uid());
grant select, insert, delete on public.pending_logs to authenticated;
grant select on public.pending_logs to service_role;

-- upozornění kámošovi
drop trigger if exists pending_push on public.pending_logs;
create trigger pending_push after insert on public.pending_logs for each row execute function public.push_notify();
