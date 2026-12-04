-- 30: Run club. Běžecké kluby fungují jako posilovny (vlastní zeď, členové, pozvánky na společný běh),
-- jen místo strojů mají běhy, trasy, žebříčky a výzvy. Volitelně import běhů ze Stravy.
-- Spusť jednou v Supabase → SQL Editor. Je bezpečné ho pustit znovu.

-- Klub je řádek v tabulce gyms s kind = 'run' (díky tomu funguje zeď, pozvánky a upozornění stejně jako u posiloven).
-- Členství = id klubu v profiles.prefs.gyms (stejně jako vybrané posilovny).
alter table public.gyms add column if not exists kind text not null default 'gym';
alter table public.gyms drop constraint if exists gyms_kind_check;
alter table public.gyms add constraint gyms_kind_check check (kind in ('gym','run'));

-- Příspěvek typu "run" = karta běhu na zdi klubu
alter table public.posts drop constraint if exists posts_kind_check;
alter table public.posts add constraint posts_kind_check
  check (kind in ('invite','photo','meme','beforeafter','challenge','pr','poll','duel','tiktok','video','run'));

-- Trasy klubu
create table if not exists public.run_routes (
  id text primary key default gen_random_uuid()::text,
  club_id text not null references public.gyms(id) on delete cascade,
  name text not null,
  note text not null default '',
  dist_m numeric not null check (dist_m > 0 and dist_m < 400000),
  poly text,                      -- tvar trasy (zakódovaný polyline ze Stravy)
  url text,                       -- odkaz na mapu (Mapy.cz, Strava…)
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists run_routes_club on public.run_routes(club_id);

-- Běhy
create table if not exists public.runs (
  id text primary key default gen_random_uuid()::text,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  date date not null default current_date,
  started_at timestamptz,
  name text not null default '',
  dist_m numeric not null check (dist_m > 0 and dist_m < 400000),
  time_s integer not null check (time_s > 0 and time_s < 200000),
  elev_m numeric,
  poly text,
  source text not null default 'manual' check (source in ('manual','link','strava')),
  strava_id bigint unique,
  url text,
  route_id text references public.run_routes(id) on delete set null,
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists runs_user_date on public.runs(user_id, date desc);

-- Výzvy klubu (např. 100 km v prosinci)
create table if not exists public.run_challenges (
  id text primary key default gen_random_uuid()::text,
  club_id text not null references public.gyms(id) on delete cascade,
  title text not null,
  goal_km numeric not null check (goal_km > 0),
  start_d date not null,
  end_d date not null,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists run_challenges_club on public.run_challenges(club_id);

-- Propojení se Stravou (tokeny vidí jen serverová funkce "strava", nikdy aplikace)
create table if not exists public.strava_links (
  user_id uuid primary key references auth.users(id) on delete cascade,
  athlete_id bigint,
  athlete_name text not null default '',
  access_token text,
  refresh_token text,
  expires_at bigint,
  state text,
  share boolean not null default true,   -- sdílet importované běhy na zeď mých klubů
  last_sync timestamptz,
  created_at timestamptz not null default now()
);

alter table public.run_routes enable row level security;
alter table public.runs enable row level security;
alter table public.run_challenges enable row level security;
alter table public.strava_links enable row level security;

-- Běhy vidí autor, admin a lidé se společnou posilovnou nebo klubem
drop policy if exists "runs read" on public.runs;
drop policy if exists "runs write" on public.runs;
create policy "runs read" on public.runs for select to authenticated using (
  user_id = auth.uid() or public.is_admin() or public.shares_gym(user_id));
create policy "runs write" on public.runs for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Trasy a výzvy vidí členové klubu; přidat může člen, upravit autor nebo admin
drop policy if exists "routes read" on public.run_routes;
drop policy if exists "routes insert" on public.run_routes;
drop policy if exists "routes update" on public.run_routes;
drop policy if exists "routes delete" on public.run_routes;
create policy "routes read" on public.run_routes for select to authenticated using (club_id = any(public.my_gyms()) or public.is_admin());
create policy "routes insert" on public.run_routes for insert to authenticated
  with check (created_by = auth.uid() and not public.is_banned() and club_id = any(public.my_gyms()));
create policy "routes update" on public.run_routes for update to authenticated
  using (created_by = auth.uid() or public.is_admin()) with check (created_by = auth.uid() or public.is_admin());
create policy "routes delete" on public.run_routes for delete to authenticated using (created_by = auth.uid() or public.is_admin());

drop policy if exists "chal read" on public.run_challenges;
drop policy if exists "chal insert" on public.run_challenges;
drop policy if exists "chal delete" on public.run_challenges;
create policy "chal read" on public.run_challenges for select to authenticated using (club_id = any(public.my_gyms()) or public.is_admin());
create policy "chal insert" on public.run_challenges for insert to authenticated
  with check (created_by = auth.uid() and not public.is_banned() and club_id = any(public.my_gyms()));
create policy "chal delete" on public.run_challenges for delete to authenticated using (created_by = auth.uid() or public.is_admin());

-- Stav propojení se Stravou pro přihlášeného (bez tokenů)
create or replace function public.strava_status() returns table(athlete_name text, share boolean, last_sync timestamptz)
language sql stable security definer set search_path = public as
$$ select s.athlete_name, s.share, s.last_sync from public.strava_links s where s.user_id = auth.uid() and s.access_token is not null $$;
create or replace function public.strava_share(on_ boolean) returns void
language sql security definer set search_path = public as
$$ update public.strava_links set share = on_ where user_id = auth.uid() $$;
revoke all on function public.strava_status(), public.strava_share(boolean) from public, anon;
grant execute on function public.strava_status(), public.strava_share(boolean) to authenticated;

-- práva (nové tabulky v tomhle projektu nedostávají práva samy)
grant select, insert, update, delete on public.runs, public.run_routes, public.run_challenges to authenticated;
grant all on public.runs, public.run_routes, public.run_challenges, public.strava_links to service_role;
grant select, insert on public.posts to service_role;
grant select on public.profiles, public.gyms to service_role;
