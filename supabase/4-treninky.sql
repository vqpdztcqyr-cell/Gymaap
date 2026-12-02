-- Gymapp: osobní tréninky (dny v týdnu + partie), volitelně veřejné.
-- Spusť jednou v Supabase → SQL Editor. Dá se spustit i opakovaně.
create table if not exists public.trainings (
  id text primary key default gen_random_uuid()::text,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  gym_id text references public.gyms(id) on delete cascade,  -- posilovna, kde se trénink cvičí
  name text not null default '',
  cats text[] not null default '{}',      -- partie, např. {Nohy,Hýždě}
  days int[] not null default '{}',       -- dny v týdnu 1 = pondělí … 7 = neděle
  machine_ids text[] not null default '{}', -- stroje a cviky v pořadí
  public boolean not null default false,  -- ostatní ho uvidí ve Veřejných trénincích
  source_id text,                         -- oblíbený veřejný trénink, ze kterého se propisuje název a partie
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.trainings add column if not exists gym_id text references public.gyms(id) on delete cascade;
alter table public.trainings add column if not exists machine_ids text[] not null default '{}';
create index if not exists trainings_user on public.trainings(user_id);
create index if not exists trainings_gym on public.trainings(gym_id);
alter table public.trainings enable row level security;
drop policy if exists "trainings read" on public.trainings;
drop policy if exists "trainings write" on public.trainings;
create policy "trainings read" on public.trainings for select using (public or user_id = auth.uid());
create policy "trainings write" on public.trainings for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select on public.trainings to anon, authenticated;
grant insert, update, delete on public.trainings to authenticated;
