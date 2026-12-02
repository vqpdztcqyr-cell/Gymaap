-- Gymapp: komunita (příspěvky, pozvánky na trénink, reakce).
-- Spusť jednou v Supabase → SQL Editor. Dá se spustit i opakovaně.
create table if not exists public.posts (
  id text primary key default gen_random_uuid()::text,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null default 'photo' check (kind in ('invite','photo','meme','beforeafter','challenge','pr')),
  text text not null default '',
  gym_id text references public.gyms(id) on delete set null,
  machine_id text references public.machines(id) on delete set null,
  when_at timestamptz,                 -- kdy (u pozvánky)
  to_user uuid references auth.users(id) on delete cascade,  -- osobní pozvánka jen pro jednoho člena
  photo_path text, photo_url text,     -- fotka (u před/po je to "před")
  photo2_path text, photo2_url text,   -- fotka "po"
  extra jsonb,                         -- např. výkon u PR
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists posts_created on public.posts(created_at desc);
create table if not exists public.reactions (
  id text primary key,                 -- <post_id>:<user_id>:<kind>
  post_id text not null references public.posts(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('like','going','notgoing')),
  created_at timestamptz not null default now()
);
create index if not exists reactions_post on public.reactions(post_id);
alter table public.posts enable row level security;
alter table public.reactions enable row level security;
drop policy if exists "posts read" on public.posts;
drop policy if exists "posts insert" on public.posts;
drop policy if exists "posts update" on public.posts;
drop policy if exists "posts delete" on public.posts;
create policy "posts read" on public.posts for select using (to_user is null or to_user = auth.uid() or user_id = auth.uid());
create policy "posts insert" on public.posts for insert to authenticated with check (user_id = auth.uid());
create policy "posts update" on public.posts for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "posts delete" on public.posts for delete to authenticated using (user_id = auth.uid() or public.is_admin());
drop policy if exists "reactions read" on public.reactions;
drop policy if exists "reactions write" on public.reactions;
create policy "reactions read" on public.reactions for select using (true);
create policy "reactions write" on public.reactions for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select on public.posts, public.reactions to anon, authenticated;
grant insert, update, delete on public.posts, public.reactions to authenticated;
