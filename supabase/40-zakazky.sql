-- Nahoď potisk: evidence zakázek (aplikace /zakazky/).
-- Každý řádek patří jednomu účtu a vidí ho jen jeho majitel.
-- Spusť jednou v Supabase: SQL Editor → New query → vlož celý soubor → Run.
create table if not exists public.zakazky_docs (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  col text not null check (col in ('orders', 'moves')),
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create index if not exists zakazky_docs_user_col on public.zakazky_docs (user_id, col);
alter table public.zakazky_docs enable row level security;
drop policy if exists "zakazky: jen moje" on public.zakazky_docs;
create policy "zakazky: jen moje" on public.zakazky_docs
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
grant select, insert, update, delete on public.zakazky_docs to authenticated;
