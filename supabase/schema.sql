-- Gymapp: databáze pro Supabase
-- Spusť celé v Supabase: SQL Editor → New query → vlož → Run.
-- Skript jde spustit opakovaně.

create extension if not exists pgcrypto;

-- Profily uživatelů ---------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nick text not null default '',
  bio text not null default '',
  photo_path text,
  photo_url text,
  hidden boolean not null default false,
  updated_at timestamptz not null default now()
);

-- Správci (můžou mazat cizí posilovny a stroje) -----------------------------
create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as
$$ select exists(select 1 from public.admins where user_id = auth.uid()) $$;

-- Posilovny a stroje (sdílené) ----------------------------------------------
create table if not exists public.gyms (
  id text primary key default gen_random_uuid()::text,
  name text not null,
  city text not null default '',
  unit text not null default 'kg',
  note text not null default '',
  logo_path text,
  logo_url text,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.machines (
  id text primary key default gen_random_uuid()::text,
  kind text not null default 'machine' check (kind in ('machine','exercise')),
  gym_id text references public.gyms(id) on delete cascade,  -- prázdné u cviků (kind = 'exercise')
  name text not null,
  category text not null default 'Jiné',
  muscles text not null default '',
  grips text[] not null default '{}',
  load text not null default 'plates',
  step numeric,
  base numeric,
  place text not null default '',
  seat text not null default '',
  note text not null default '',
  estimated boolean not null default false,
  photo_path text,
  photo_url text,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists machines_gym on public.machines(gym_id);

-- Zápisy výkonů (soukromé) ---------------------------------------------------
create table if not exists public.logs (
  id text primary key default gen_random_uuid()::text,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  machine_id text not null references public.machines(id) on delete cascade,
  gym_id text references public.gyms(id) on delete set null,
  date date not null default current_date,
  grip text not null default '',
  sets jsonb not null default '[]',
  drop_set jsonb,
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists logs_user on public.logs(user_id);

-- Tréninkové dny (soukromé) --------------------------------------------------
create table if not exists public.plans (
  id text primary key default gen_random_uuid()::text,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  gym_id text references public.gyms(id) on delete cascade,
  name text not null,
  machine_ids text[] not null default '{}',
  updated_at timestamptz not null default now()
);

-- Pravidla přístupu ----------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.admins   enable row level security;
alter table public.gyms     enable row level security;
alter table public.machines enable row level security;
alter table public.logs     enable row level security;
alter table public.plans    enable row level security;

drop policy if exists "profiles read" on public.profiles;
drop policy if exists "profiles own insert" on public.profiles;
drop policy if exists "profiles own update" on public.profiles;
create policy "profiles read" on public.profiles for select using (true);
create policy "profiles own insert" on public.profiles for insert to authenticated with check (id = auth.uid());
create policy "profiles own update" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "admins self" on public.admins;
create policy "admins self" on public.admins for select to authenticated using (user_id = auth.uid());

drop policy if exists "gyms read" on public.gyms;
drop policy if exists "gyms insert" on public.gyms;
drop policy if exists "gyms update" on public.gyms;
drop policy if exists "gyms delete" on public.gyms;
create policy "gyms read" on public.gyms for select using (true);
create policy "gyms insert" on public.gyms for insert to authenticated with check (true);
create policy "gyms update" on public.gyms for update to authenticated using (true) with check (true);
create policy "gyms delete" on public.gyms for delete to authenticated using (created_by = auth.uid() or public.is_admin());

drop policy if exists "machines read" on public.machines;
drop policy if exists "machines insert" on public.machines;
drop policy if exists "machines update" on public.machines;
drop policy if exists "machines delete" on public.machines;
create policy "machines read" on public.machines for select using (true);
create policy "machines insert" on public.machines for insert to authenticated with check (true);
create policy "machines update" on public.machines for update to authenticated using (true) with check (true);
create policy "machines delete" on public.machines for delete to authenticated using (created_by = auth.uid() or public.is_admin());

drop policy if exists "logs own" on public.logs;
create policy "logs own" on public.logs for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "plans own" on public.plans;
create policy "plans own" on public.plans for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Žebříčky: ven jdou jen nejlepší série a dny tréninku, ne celé zápisy --------
create or replace view public.records as
with s as (
  select l.user_id, l.machine_id, l.grip, l.date,
         (x->>'w')::numeric as w, (x->>'r')::int as r
  from public.logs l
  cross join lateral jsonb_array_elements(
    coalesce(l.sets, '[]'::jsonb) ||
    case when l.drop_set is null or jsonb_typeof(l.drop_set) <> 'object' then '[]'::jsonb else jsonb_build_array(l.drop_set) end
  ) x
), e as (
  select *, round((case when r = 1 then w else w * (1 + r / 30.0) end) * 2) / 2 as e1
  from s where w > 0 and r > 0
), rk as (
  select *, row_number() over (partition by user_id, machine_id, grip order by e1 desc, w desc, date asc) as rn from e
)
select rk.user_id, rk.machine_id, rk.grip, rk.w, rk.r, rk.e1, rk.date
from rk left join public.profiles p on p.id = rk.user_id
where rk.rn = 1 and (coalesce(p.hidden, false) = false or rk.user_id = auth.uid());

create or replace view public.activity as
select l.user_id, array_agg(distinct l.date order by l.date) as days
from public.logs l left join public.profiles p on p.id = l.user_id
where l.date > current_date - 200 and (coalesce(p.hidden, false) = false or l.user_id = auth.uid())
group by l.user_id;

-- Práva pro API (funguje i bez automatických grantů v nastavení projektu)
grant usage on schema public to anon, authenticated;
grant select on public.gyms, public.machines, public.profiles, public.records, public.activity to anon, authenticated;
grant select, insert, update, delete on public.gyms, public.machines, public.profiles, public.logs, public.plans to authenticated;
grant select on public.admins to authenticated;
grant execute on function public.is_admin() to anon, authenticated;

-- Fotky ----------------------------------------------------------------------
insert into storage.buckets (id, name, public) values ('photos', 'photos', true)
on conflict (id) do update set public = true;

drop policy if exists "photos upload own folder" on storage.objects;
drop policy if exists "photos delete own folder" on storage.objects;
create policy "photos upload own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "photos delete own folder" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);

-- Tréninky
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

-- Komunita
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
-- Gymapp: push notifikace na telefon (pozvánky, příspěvky, reakce).
-- Spusť jednou v Supabase → SQL Editor. Je bezpečné ho pustit znovu.
-- Klíče se vkládají zvlášť (soubor s klíči není na GitHubu).

create extension if not exists pg_net with schema extensions;

-- Odběry: jeden řádek = jeden telefon/prohlížeč s povolenými upozorněními.
create table if not exists public.push_subs (
  id text primary key,                 -- sha256 z endpointu
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subs_user on public.push_subs(user_id);
alter table public.push_subs enable row level security;
drop policy if exists "push own" on public.push_subs;
create policy "push own" on public.push_subs for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.push_subs to authenticated;

-- Nastavení pro funkci "push". Bez policy = z webu nečitelné, čte ji jen funkce v Supabase.
create table if not exists public.push_config (
  id int primary key default 1 check (id = 1),
  vapid_public text not null,
  vapid_private text not null,
  hook_secret text not null,
  subject text not null default 'https://vqpdztcqyr-cell.github.io/Gymaap/'
);
alter table public.push_config enable row level security;
revoke all on public.push_config from anon, authenticated;
-- Funkce běží jako service_role: potřebuje práva na čtení (RLS ji neomezuje, granty ano).
grant usage on schema public to service_role;
grant select on public.push_config, public.profiles, public.gyms, public.machines, public.posts to service_role;
grant select, delete on public.push_subs to service_role;

-- Při novém příspěvku nebo reakci zavolá funkci "push".
create or replace function public.push_notify() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare s text;
begin
  select hook_secret into s from public.push_config where id = 1;
  if s is null then return new; end if;
  perform net.http_post(
    url := 'https://evndvyohcdnjctfnvrkn.supabase.co/functions/v1/push',
    body := jsonb_build_object('table', tg_table_name, 'record', to_jsonb(new)),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook', s)
  );
  return new;
exception when others then
  return new;  -- upozornění nikdy nesmí zablokovat uložení příspěvku
end $$;
revoke all on function public.push_notify() from public, anon, authenticated;

drop trigger if exists posts_push on public.posts;
create trigger posts_push after insert on public.posts for each row execute function public.push_notify();
drop trigger if exists reactions_push on public.reactions;
create trigger reactions_push after insert on public.reactions for each row execute function public.push_notify();
-- Gymapp: admin sekce – historie změn, blokování členů, skrytí rekordů.
-- Spusť jednou v Supabase → SQL Editor. Je bezpečné ho pustit znovu.

-- Zablokovaní členové: můžou se přihlásit a zapisovat svoje cvičení, ale nic sdíleného neměnit.
create table if not exists public.banned (
  user_id uuid primary key references auth.users(id) on delete cascade,
  reason text not null default '',
  at timestamptz not null default now()
);
alter table public.banned enable row level security;
drop policy if exists "banned read" on public.banned;
drop policy if exists "banned admin" on public.banned;
create policy "banned read" on public.banned for select to authenticated using (user_id = auth.uid() or public.is_admin());
create policy "banned admin" on public.banned for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.banned to authenticated;

create or replace function public.is_banned() returns boolean
language sql stable security definer set search_path = public as
$$ select exists(select 1 from public.banned where user_id = auth.uid()) $$;
grant execute on function public.is_banned() to anon, authenticated;

-- Admin vidí všechny správce (kvůli seznamu členů).
drop policy if exists "admins self" on public.admins;
create policy "admins self" on public.admins for select to authenticated using (user_id = auth.uid() or public.is_admin());

-- Skryté rekordy (podvod / překlep) – zmizí ze žebříčku všem.
create table if not exists public.hidden_records (
  user_id uuid not null references auth.users(id) on delete cascade,
  machine_id text not null,
  grip text not null default '',
  at timestamptz not null default now(),
  primary key (user_id, machine_id, grip)
);
alter table public.hidden_records enable row level security;
drop policy if exists "hidden records admin" on public.hidden_records;
create policy "hidden records admin" on public.hidden_records for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.hidden_records to authenticated;

create or replace view public.records as
with s as (
  select l.user_id, l.machine_id, l.grip, l.date,
         (x->>'w')::numeric as w, (x->>'r')::int as r
  from public.logs l
  cross join lateral jsonb_array_elements(
    coalesce(l.sets, '[]'::jsonb) ||
    case when l.drop_set is null or jsonb_typeof(l.drop_set) <> 'object' then '[]'::jsonb else jsonb_build_array(l.drop_set) end
  ) x
), e as (
  select *, round((case when r = 1 then w else w * (1 + r / 30.0) end) * 2) / 2 as e1
  from s where w > 0 and r > 0
), rk as (
  select *, row_number() over (partition by user_id, machine_id, grip order by e1 desc, w desc, date asc) as rn from e
)
select rk.user_id, rk.machine_id, rk.grip, rk.w, rk.r, rk.e1, rk.date
from rk left join public.profiles p on p.id = rk.user_id
where rk.rn = 1 and (coalesce(p.hidden, false) = false or rk.user_id = auth.uid())
  and not exists (select 1 from public.hidden_records h where h.user_id = rk.user_id and h.machine_id = rk.machine_id and h.grip = rk.grip);
grant select on public.records to anon, authenticated;

-- Historie změn: zapisuje ji databáze sama, nejde obejít. Číst ji smí jen admin.
create table if not exists public.audit (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid,
  tbl text not null,
  row_id text,
  action text not null,           -- insert / update / delete
  old jsonb,
  new jsonb
);
create index if not exists audit_at on public.audit(at desc);
alter table public.audit enable row level security;
drop policy if exists "audit admin read" on public.audit;
create policy "audit admin read" on public.audit for select to authenticated using (public.is_admin());
grant select on public.audit to authenticated;

create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare o jsonb; n jsonb;
begin
  if tg_op <> 'INSERT' then o := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then n := to_jsonb(new); end if;
  -- soukromé věci (osobní pozvánky, soukromé tréninky) se do historie nezapisují
  if tg_table_name = 'posts' and coalesce(n->>'to_user', o->>'to_user') is not null then return coalesce(new, old); end if;
  if tg_table_name = 'trainings' and not (coalesce((n->>'public')::boolean, false) or coalesce((o->>'public')::boolean, false)) then return coalesce(new, old); end if;
  -- úprava, která nic nezměnila (jen čas), se nezapisuje
  if tg_op = 'UPDATE' and (o - 'updated_at') = (n - 'updated_at') then return new; end if;
  insert into public.audit(user_id, tbl, row_id, action, old, new)
  values (auth.uid(), tg_table_name, coalesce(n->>'id', o->>'id'), lower(tg_op), o, n);
  return coalesce(new, old);
end $$;
revoke all on function public.audit_row() from public, anon, authenticated;

drop trigger if exists gyms_audit on public.gyms;
create trigger gyms_audit after insert or update or delete on public.gyms for each row execute function public.audit_row();
drop trigger if exists machines_audit on public.machines;
create trigger machines_audit after insert or update or delete on public.machines for each row execute function public.audit_row();
drop trigger if exists posts_audit on public.posts;
create trigger posts_audit after insert or update or delete on public.posts for each row execute function public.audit_row();
drop trigger if exists profiles_audit on public.profiles;
create trigger profiles_audit after update on public.profiles for each row execute function public.audit_row();
drop trigger if exists trainings_audit on public.trainings;
create trigger trainings_audit after insert or update or delete on public.trainings for each row execute function public.audit_row();

-- Pravidla: upravovat sdílené věci smí každý, kdo není zablokovaný (vše se zapisuje do historie).
drop policy if exists "gyms insert" on public.gyms;
drop policy if exists "gyms update" on public.gyms;
create policy "gyms insert" on public.gyms for insert to authenticated with check (not public.is_banned());
create policy "gyms update" on public.gyms for update to authenticated using (not public.is_banned()) with check (not public.is_banned());
drop policy if exists "machines insert" on public.machines;
drop policy if exists "machines update" on public.machines;
create policy "machines insert" on public.machines for insert to authenticated with check (not public.is_banned());
create policy "machines update" on public.machines for update to authenticated using (not public.is_banned()) with check (not public.is_banned());
drop policy if exists "posts insert" on public.posts;
create policy "posts insert" on public.posts for insert to authenticated with check (user_id = auth.uid() and not public.is_banned());
drop policy if exists "reactions write" on public.reactions;
create policy "reactions write" on public.reactions for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid() and not public.is_banned());
-- Mazat cizí stroje a gymy smí jen autor nebo admin (beze změny), zablokovaný nic.
drop policy if exists "gyms delete" on public.gyms;
drop policy if exists "machines delete" on public.machines;
create policy "gyms delete" on public.gyms for delete to authenticated using ((created_by = auth.uid() and not public.is_banned()) or public.is_admin());
create policy "machines delete" on public.machines for delete to authenticated using ((created_by = auth.uid() and not public.is_banned()) or public.is_admin());
-- Veřejné tréninky nesmí zablokovaný zveřejnit.
drop policy if exists "trainings write" on public.trainings;
create policy "trainings write" on public.trainings for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid() and (public = false or not public.is_banned()));

-- Admin může vrátit jakoukoli změnu z historie (obnovit cizí profil, trénink, příspěvek).
drop policy if exists "profiles admin" on public.profiles;
create policy "profiles admin" on public.profiles for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "trainings admin" on public.trainings;
drop policy if exists "trainings admin upd" on public.trainings;
drop policy if exists "trainings admin del" on public.trainings;
create policy "trainings admin" on public.trainings for insert to authenticated with check (public.is_admin());
create policy "trainings admin upd" on public.trainings for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "trainings admin del" on public.trainings for delete to authenticated using (public.is_admin());
drop policy if exists "posts admin" on public.posts;
drop policy if exists "posts admin upd" on public.posts;
create policy "posts admin" on public.posts for insert to authenticated with check (public.is_admin());
create policy "posts admin upd" on public.posts for update to authenticated using (public.is_admin()) with check (public.is_admin());
-- Gymapp: víc reakcí (emoji a brainrot nálepky). Spusť jednou v SQL Editoru.
alter table public.reactions drop constraint if exists reactions_kind_check;
alter table public.reactions add constraint reactions_kind_check
  check (kind in ('like','going','notgoing') or (kind like 'e:%' and char_length(kind) between 3 and 40));
-- Gymapp: stroj nebo cvik může patřit do víc partií. Spusť jednou v SQL Editoru.
alter table public.machines add column if not exists cats text[] not null default '{}';
-- Gymapp: živější komunita – komentáře, "Jsem v gymu", ankety, duely, tituly, odznaky, Big 3.
-- Spusť jednou v Supabase → SQL Editor (až po 5-komunita.sql a 7-admin.sql). Je bezpečné ho pustit znovu.

alter table public.machines add column if not exists cats text[] not null default '{}';

-- Nové druhy příspěvků a hlasování v anketách ------------------------------
alter table public.posts drop constraint if exists posts_kind_check;
alter table public.posts add constraint posts_kind_check
  check (kind in ('invite','photo','meme','beforeafter','challenge','pr','poll','duel'));
alter table public.reactions drop constraint if exists reactions_kind_check;
alter table public.reactions add constraint reactions_kind_check
  check (kind in ('like','going','notgoing') or (kind like 'e:%' and char_length(kind) between 3 and 40) or kind ~ '^v:[0-9]$');

-- Komentáře --------------------------------------------------------------
create table if not exists public.comments (
  id text primary key default gen_random_uuid()::text,
  post_id text not null references public.posts(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  text text not null check (char_length(text) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists comments_post on public.comments(post_id);
alter table public.comments enable row level security;
drop policy if exists "comments read" on public.comments;
drop policy if exists "comments insert" on public.comments;
drop policy if exists "comments delete" on public.comments;
-- komentáře vidí jen ten, kdo vidí příspěvek (soukromé pozvánky zůstanou soukromé)
create policy "comments read" on public.comments for select using (exists (select 1 from public.posts p where p.id = post_id));
create policy "comments insert" on public.comments for insert to authenticated
  with check (user_id = auth.uid() and not public.is_banned() and exists (select 1 from public.posts p where p.id = post_id));
create policy "comments delete" on public.comments for delete to authenticated using (user_id = auth.uid() or public.is_admin());
grant select on public.comments to anon, authenticated;
grant insert, delete on public.comments to authenticated;
-- aplikace ukládá přes upsert, ten potřebuje i právo update
drop policy if exists "comments update" on public.comments;
create policy "comments update" on public.comments for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid() and not public.is_banned());
grant update on public.comments to authenticated;

-- Jsem v gymu (jeden řádek na člověka, platí 2 hodiny) ----------------------
create table if not exists public.checkins (
  id text primary key,                 -- = id uživatele
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  gym_id text references public.gyms(id) on delete cascade,
  at timestamptz not null default now()
);
alter table public.checkins enable row level security;
drop policy if exists "checkins read" on public.checkins;
drop policy if exists "checkins write" on public.checkins;
create policy "checkins read" on public.checkins for select to authenticated using (true);
create policy "checkins write" on public.checkins for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and id = auth.uid()::text and not public.is_banned());
grant select, insert, update, delete on public.checkins to authenticated;

-- Big 3: nejtěžší zvednutá váha (aspoň 1 opakování) na bench, dřep a mrtvý tah --------
create or replace view public.big3 as
with s as (
  select l.user_id, l.machine_id, l.date, (x->>'w')::numeric as w, (x->>'r')::int as r
  from public.logs l cross join lateral jsonb_array_elements(coalesce(l.sets, '[]'::jsonb)) x
  where l.machine_id in ('ex-bench-press', 'ex-drep', 'ex-mrtvy-tah')
), b as (
  select *, row_number() over (partition by user_id, machine_id order by w desc, date asc) as rn
  from s where w > 0 and r >= 1
)
select b.user_id, b.machine_id, b.w, b.r, b.date
from b left join public.profiles p on p.id = b.user_id
where b.rn = 1 and (coalesce(p.hidden, false) = false or b.user_id = auth.uid())
  and not exists (select 1 from public.hidden_records h where h.user_id = b.user_id and h.machine_id = b.machine_id);

-- Souhrnné statistiky pro odznaky (žádné detaily zápisů) ----------------------
create or replace view public.user_stats as
with s as (
  select l.user_id, l.date, l.created_at, (x->>'w')::numeric as w, (x->>'r')::int as r
  from public.logs l cross join lateral jsonb_array_elements(coalesce(l.sets, '[]'::jsonb)) x
)
select s.user_id,
  count(distinct s.date) as days_total,
  count(*) filter (where r > 0) as sets_total,
  coalesce(max(w) filter (where r > 0), 0) as max_w,
  count(distinct s.date) filter (where extract(hour from s.created_at at time zone 'Europe/Prague') < 7) as early_days,
  count(distinct s.date) filter (where extract(hour from s.created_at at time zone 'Europe/Prague') >= 22) as late_days,
  coalesce(sum(w * r) filter (where r > 0 and w > 0), 0) as volume
from s left join public.profiles p on p.id = s.user_id
where coalesce(p.hidden, false) = false or s.user_id = auth.uid()
group by s.user_id;

-- Týdenní souhrn pro tituly (posledních 9 týdnů) ------------------------------
create or replace view public.week_stats as
select l.user_id, date_trunc('week', l.date)::date as week,
  count(distinct l.date) as days,
  count(*) filter (where (x->>'r')::int > 0) as sets,
  count(*) filter (where (x->>'r')::int > 0 and (m.category in ('Nohy','Hýždě') or m.cats && array['Nohy','Hýždě'])) as leg_sets
from public.logs l
cross join lateral jsonb_array_elements(coalesce(l.sets, '[]'::jsonb)) x
join public.machines m on m.id = l.machine_id
left join public.profiles p on p.id = l.user_id
where l.date >= current_date - 63 and (coalesce(p.hidden, false) = false or l.user_id = auth.uid())
group by l.user_id, date_trunc('week', l.date);

-- Výsledky duelů: nejlepší série (odhad 1RM) obou soupeřů v době duelu ----------
create or replace view public.duel_results as
select p.id as post_id, u.uid as user_id,
  (select max(round((case when (x->>'r')::int = 1 then (x->>'w')::numeric else (x->>'w')::numeric * (1 + (x->>'r')::int / 30.0) end) * 2) / 2)
   from public.logs l cross join lateral jsonb_array_elements(coalesce(l.sets, '[]'::jsonb)) x
   where l.user_id = u.uid and l.machine_id = p.machine_id
     and l.date between (p.created_at at time zone 'Europe/Prague')::date and coalesce((p.extra->>'until')::date, current_date)
     and (x->>'w')::numeric > 0 and (x->>'r')::int > 0) as e1
from public.posts p
cross join lateral (values (p.user_id), ((p.extra->>'opponent')::uuid)) as u(uid)
where p.kind = 'duel' and p.to_user is null and u.uid is not null;

grant select on public.big3, public.user_stats, public.week_stats, public.duel_results to anon, authenticated;

-- Notifikace i pro komentáře a check-iny ------------------------
do $$ begin
  if exists (select 1 from pg_proc where proname = 'push_notify') then
    drop trigger if exists comments_push on public.comments;
    create trigger comments_push after insert on public.comments for each row execute function public.push_notify();
    drop trigger if exists checkins_push on public.checkins;
    create trigger checkins_push after insert or update on public.checkins for each row execute function public.push_notify();
  end if;
end $$;
grant select on public.comments, public.checkins to service_role;

-- Gymapp: "Moje posilovny" a "Moje cviky" – každý si drží svůj výběr, ostatní jsou schované.
-- Spusť jednou v Supabase → SQL Editor (až po 7-admin.sql). Je bezpečné ho pustit znovu.

alter table public.profiles add column if not exists prefs jsonb not null default '{}'::jsonb;

-- Změna vlastního výběru gymů a cviků se nezapisuje do historie (je to jen osobní nastavení).
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare o jsonb; n jsonb;
begin
  if tg_op <> 'INSERT' then o := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then n := to_jsonb(new); end if;
  -- soukromé věci (osobní pozvánky, soukromé tréninky) se do historie nezapisují
  if tg_table_name = 'posts' and coalesce(n->>'to_user', o->>'to_user') is not null then return coalesce(new, old); end if;
  if tg_table_name = 'trainings' and not (coalesce((n->>'public')::boolean, false) or coalesce((o->>'public')::boolean, false)) then return coalesce(new, old); end if;
  -- úprava, která nic nezměnila (jen čas nebo osobní výběr), se nezapisuje
  if tg_op = 'UPDATE' and (o - 'updated_at' - 'prefs') = (n - 'updated_at' - 'prefs') then return new; end if;
  insert into public.audit(user_id, tbl, row_id, action, old, new)
  values (auth.uid(), tg_table_name, coalesce(n->>'id', o->>'id'), lower(tg_op), o, n);
  return coalesce(new, old);
end $$;
revoke all on function public.audit_row() from public, anon, authenticated;

-- Gymapp: notifikace na telefon jen pro pozvánky na trénink (žádné reakce, komentáře, check-iny ani další příspěvky).
-- Spusť jednou v Supabase → SQL Editor. Je bezpečné ho pustit znovu.
drop trigger if exists reactions_push on public.reactions;
drop trigger if exists comments_push on public.comments;
drop trigger if exists checkins_push on public.checkins;
drop trigger if exists posts_push on public.posts;
create trigger posts_push after insert on public.posts for each row
  when (new.kind = 'invite') execute function public.push_notify();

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

-- Gymapp: nový vzhled – vybrané posilovny, týdenní cíl, šablony se štítky, komunita jen v rámci mých posiloven.
-- Spusť jednou v Supabase → SQL Editor. Je bezpečné ho pustit znovu.

-- Osobní nastavení (vybrané posilovny, týdenní cíl…) – pro případ, že 11-moje.sql ještě neběžel
alter table public.profiles add column if not exists prefs jsonb not null default '{}'::jsonb;
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare o jsonb; n jsonb;
begin
  if tg_op <> 'INSERT' then o := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then n := to_jsonb(new); end if;
  if tg_table_name = 'posts' and coalesce(n->>'to_user', o->>'to_user') is not null then return coalesce(new, old); end if;
  if tg_table_name = 'trainings' and not (coalesce((n->>'public')::boolean, false) or coalesce((o->>'public')::boolean, false)) then return coalesce(new, old); end if;
  if tg_op = 'UPDATE' and (o - 'updated_at' - 'prefs') = (n - 'updated_at' - 'prefs') then return new; end if;
  insert into public.audit(user_id, tbl, row_id, action, old, new)
  values (auth.uid(), tg_table_name, coalesce(n->>'id', o->>'id'), lower(tg_op), o, n);
  return coalesce(new, old);
end $$;
revoke all on function public.audit_row() from public, anon, authenticated;

-- Štítky šablon (Tahy, Tlaky, Nohy…)
alter table public.trainings add column if not exists tags text[] not null default '{}';

-- Moje vybrané posilovny a jestli s někým sdílím aspoň jednu
create or replace function public.my_gyms() returns text[]
language sql stable security definer set search_path = public as
$$ select coalesce((select array(select jsonb_array_elements_text(p.prefs->'gyms'))
                    from public.profiles p where p.id = auth.uid() and jsonb_typeof(p.prefs->'gyms') = 'array'), '{}') $$;
create or replace function public.shares_gym(u uuid) returns boolean
language sql stable security definer set search_path = public as
$$ select u = auth.uid() or exists (
     select 1 from public.profiles p
     where p.id = u and jsonb_typeof(p.prefs->'gyms') = 'array' and (p.prefs->'gyms') ?| public.my_gyms()) $$;
grant execute on function public.my_gyms(), public.shares_gym(uuid) to anon, authenticated;

-- Příspěvky vidí jen lidé ze stejných posiloven (soukromé pozvánky dál jen ti dva, admin vše)
drop policy if exists "posts read" on public.posts;
create policy "posts read" on public.posts for select using (
  user_id = auth.uid() or to_user = auth.uid() or public.is_admin()
  or (to_user is null and (public.shares_gym(user_id) or gym_id = any(public.my_gyms()))));

-- "Jsem v gymu" vidí jen lidé z té posilovny
drop policy if exists "checkins read" on public.checkins;
create policy "checkins read" on public.checkins for select to authenticated using (
  user_id = auth.uid() or gym_id = any(public.my_gyms()) or (gym_id is null and public.shares_gym(user_id)));

-- Gymapp: komunita podle posiloven – každý příspěvek patří k jedné posilovně a vidí ho jen lidi, kteří ji mají vybranou.
-- Spusť jednou v Supabase → SQL Editor (až po 14-redesign.sql). Je bezpečné ho pustit znovu.

-- Kdo si ještě nevybral posilovny, počítá se (u seznamu členů) podle toho, kde cvičí.
create or replace function public.shares_gym(u uuid) returns boolean
language sql stable security definer set search_path = public as
$$ select u = auth.uid()
     or exists (select 1 from public.profiles p
                where p.id = u and jsonb_typeof(p.prefs->'gyms') = 'array' and jsonb_array_length(p.prefs->'gyms') > 0
                  and (p.prefs->'gyms') ?| public.my_gyms())
     or (not exists (select 1 from public.profiles p
                     where p.id = u and jsonb_typeof(p.prefs->'gyms') = 'array' and jsonb_array_length(p.prefs->'gyms') > 0)
         and exists (select 1 from public.logs l where l.user_id = u and l.gym_id = any(public.my_gyms()))) $$;
grant execute on function public.shares_gym(uuid) to anon, authenticated;

-- Staré příspěvky bez posilovny dostanou gym, kde autor nejvíc cvičí (jinak jeho první vybraný).
update public.posts p set gym_id = coalesce(
  (select l.gym_id from public.logs l where l.user_id = p.user_id and l.gym_id is not null
   group by l.gym_id order by count(*) desc limit 1),
  (select pr.prefs->'gyms'->>0 from public.profiles pr where pr.id = p.user_id and jsonb_typeof(pr.prefs->'gyms') = 'array'))
where p.gym_id is null and p.to_user is null;

-- Příspěvek vidí autor, adresát soukromé pozvánky, admin a lidi, kteří mají jeho posilovnu vybranou.
drop policy if exists "posts read" on public.posts;
create policy "posts read" on public.posts for select using (
  user_id = auth.uid() or to_user = auth.uid() or public.is_admin()
  or (to_user is null and (gym_id = any(public.my_gyms()) or (gym_id is null and public.shares_gym(user_id)))));

-- Gymapp: příspěvky s TikTok videem.
-- Spusť jednou v Supabase → SQL Editor. Je bezpečné ho pustit znovu.
alter table public.posts drop constraint if exists posts_kind_check;
alter table public.posts add constraint posts_kind_check
  check (kind in ('invite','photo','meme','beforeafter','challenge','pr','poll','duel','tiktok'));

-- Gymapp: příspěvky s vlastním videem (nahraným z mobilu).
-- Spusť jednou v Supabase → SQL Editor. Je bezpečné ho pustit znovu.
alter table public.posts drop constraint if exists posts_kind_check;
alter table public.posts add constraint posts_kind_check
  check (kind in ('invite','photo','meme','beforeafter','challenge','pr','poll','duel','tiktok','video'));

-- Gymapp: příspěvky, které pořád nemají posilovnu (autor nic nezapsal ani nemá vybranou posilovnu).
-- Dostanou posilovnu autora, jinak nejpoužívanější posilovnu v aplikaci. Je bezpečné ho pustit znovu.
update public.posts p set gym_id = coalesce(
  (select l.gym_id from public.logs l where l.user_id = p.user_id and l.gym_id is not null
   group by l.gym_id order by count(*) desc limit 1),
  (select pr.prefs->'gyms'->>0 from public.profiles pr where pr.id = p.user_id and jsonb_typeof(pr.prefs->'gyms') = 'array'),
  (select l.gym_id from public.logs l where l.gym_id is not null group by l.gym_id order by count(*) desc limit 1),
  (select g.id from public.gyms g order by g.created_at limit 1))
where p.gym_id is null and p.to_user is null;

-- Gymapp: PEDÁLOVÉ PEKLO – Airbike liga (jen v posilovně SKP Judo).
-- Spusť jednou v Supabase → SQL Editor. Je bezpečné ho pustit znovu.
-- Čtou všichni, zapisuje jen admin aplikace. Body se nikde neukládají,
-- aplikace je vždy spočítá z uložených výsledků podle pravidel.

-- obecný cvik Airbike z dřívějška už není potřeba
delete from public.machines m where m.id = 'ex-airbike' and not exists (select 1 from public.logs l where l.machine_id = m.id);

create table if not exists public.ab_riders (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  user_id uuid references auth.users(id) on delete set null,   -- propojený účet v aplikaci
  active boolean not null default true,
  female boolean not null default false,                         -- kvůli titulu Král / Královna pekla
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.ab_rounds (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  closed boolean not null default false,          -- true = vyhodnocené kolo, počítá se do ligy
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.ab_results (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references public.ab_rounds(id) on delete cascade,
  rider_id uuid not null references public.ab_riders(id) on delete cascade,
  disc text not null check (disc in ('500','1000')),
  time_s numeric(7,2) not null check (time_s > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (round_id, rider_id, disc)                 -- žádné dvojité uložení stejného výkonu
);
create table if not exists public.ab_settings (
  id int primary key default 1 check (id = 1),
  points int[] not null default array[10,8,6,5,4,3,2,1],  -- poslední číslo platí pro 8. a další místa
  pr_bonus int not null default 5,
  updated_at timestamptz not null default now()
);
insert into public.ab_settings (id) values (1) on conflict (id) do nothing;

-- evidence všech změn a oprav
create table if not exists public.ab_changes (
  id bigserial primary key,
  at timestamptz not null default now(),
  by uuid default auth.uid(),
  tbl text not null, row_id text, action text not null, old jsonb, new jsonb
);
create or replace function public.ab_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.ab_changes (tbl, row_id, action, old, new)
  values (tg_table_name,
          coalesce(case when tg_op = 'DELETE' then old.id::text else new.id::text end, ''),
          lower(tg_op),
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return null;
end $$;
revoke all on function public.ab_log() from public, anon, authenticated;
do $$ declare t text; begin
  foreach t in array array['ab_riders','ab_rounds','ab_results','ab_settings'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_log', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.ab_log()', t || '_log', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "ab read" on public.%I', t);
    execute format('create policy "ab read" on public.%I for select using (true)', t);
    execute format('drop policy if exists "ab admin" on public.%I', t);
    execute format('create policy "ab admin" on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
    execute format('grant select on public.%I to anon, authenticated', t);
    execute format('grant insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
alter table public.ab_changes enable row level security;
drop policy if exists "ab changes read" on public.ab_changes;
create policy "ab changes read" on public.ab_changes for select to authenticated using (public.is_admin());
grant select on public.ab_changes to authenticated;

-- závodníci ligy (účet v aplikaci jim propojí admin)
insert into public.ab_riders (name)
select n from unnest(array['Ivan','Filip','Sláva','Bagy','Barča','Tomáš','Nikča']) as n
where not exists (select 1 from public.ab_riders r where r.name = n);
update public.ab_riders set female = true where name in ('Barča','Nikča') and not female;

-- Gymapp: žebříček posilovny jen z výkonů zapsaných v té posilovně.
-- Spusť jednou v Supabase → SQL Editor. Je bezpečné ho pustit znovu.
create or replace view public.records_gym as
with s as (
  select l.user_id, l.machine_id, l.grip, l.gym_id, l.date,
         (x->>'w')::numeric as w, (x->>'r')::int as r
  from public.logs l
  cross join lateral jsonb_array_elements(
    coalesce(l.sets, '[]'::jsonb) ||
    case when l.drop_set is null or jsonb_typeof(l.drop_set) <> 'object' then '[]'::jsonb else jsonb_build_array(l.drop_set) end
  ) x
  where l.gym_id is not null
), e as (
  select *, round((case when r = 1 then w else w * (1 + r / 30.0) end) * 2) / 2 as e1
  from s where w > 0 and r > 0
), rk as (
  select *, row_number() over (partition by user_id, machine_id, grip, gym_id order by e1 desc, w desc, date asc) as rn from e
)
select rk.user_id, rk.machine_id, rk.grip, rk.gym_id, rk.w, rk.r, rk.e1, rk.date
from rk left join public.profiles p on p.id = rk.user_id
where rk.rn = 1 and (coalesce(p.hidden, false) = false or rk.user_id = auth.uid())
  and not exists (select 1 from public.hidden_records h where h.user_id = rk.user_id and h.machine_id = rk.machine_id and h.grip = rk.grip);
grant select on public.records_gym to anon, authenticated;

-- Gymapp: tituly týdne zvlášť pro každou posilovnu (jen tréninky zapsané v ní).
-- Spusť jednou v Supabase → SQL Editor. Je bezpečné ho pustit znovu.
create or replace view public.week_stats_gym as
select l.user_id, l.gym_id, date_trunc('week', l.date)::date as week,
  count(distinct l.date) as days,
  count(*) filter (where (x->>'r')::int > 0) as sets,
  count(*) filter (where (x->>'r')::int > 0 and (m.category in ('Nohy','Hýždě') or m.cats && array['Nohy','Hýždě'])) as leg_sets
from public.logs l
cross join lateral jsonb_array_elements(coalesce(l.sets, '[]'::jsonb)) x
join public.machines m on m.id = l.machine_id
left join public.profiles p on p.id = l.user_id
where l.date >= current_date - 63 and l.gym_id is not null and (coalesce(p.hidden, false) = false or l.user_id = auth.uid())
group by l.user_id, l.gym_id, date_trunc('week', l.date);
grant select on public.week_stats_gym to anon, authenticated;


-- === 23-tituly-plus.sql ===
-- Gymapp: podklady pro všechny tituly týdne (každá posilovna zvlášť).
-- Spusť jednou v Supabase → SQL Editor. Je bezpečné ho pustit znovu.
-- Jeden řádek = jeden člověk, jedna posilovna, jeden týden (po–ne).
create or replace view public.week_titles_gym as
with s as (
  select l.id as log_id, l.user_id, l.gym_id, l.date, l.machine_id, l.grip, l.created_at,
         (l.created_at at time zone 'Europe/Prague') as local_at,
         (l.created_at at time zone 'Europe/Prague')::date = l.date as same_day,
         m.category, coalesce(m.cats, '{}') as cats, m.load,
         coalesce((x->>'w')::numeric, 0) as w, coalesce((x->>'r')::int, 0) as r,
         coalesce((x->>'d')::boolean, false) as d
  from public.logs l
  join public.machines m on m.id = l.machine_id
  cross join lateral jsonb_array_elements(coalesce(l.sets, '[]'::jsonb)) x
  left join public.profiles p on p.id = l.user_id
  where l.gym_id is not null and coalesce(m.load, '') <> 'cardio'
    and (coalesce(p.hidden, false) = false or l.user_id = auth.uid())
), e as (
  select *, date_trunc('week', date)::date as week,
         case when w > 0 and r > 0 then round((case when r = 1 then w else w * (1 + r / 30.0) end) * 2) / 2 else 0 end as e1,
         (category = any(array['Prsa']) or cats && array['Prsa']) as c_chest,
         (category = 'Záda' or cats && array['Záda']) as c_back,
         (category = 'Hýždě' or cats && array['Hýždě']) as c_glute,
         (category = 'Ramena' or cats && array['Ramena']) as c_shoulder,
         (category = 'Biceps' or cats && array['Biceps']) as c_bicep,
         (category in ('Nohy','Hýždě') or cats && array['Nohy','Hýždě']) as c_leg
  from s where r > 0
), days as (   -- délka tréninku: od prvního do posledního zápisu dne (+5 min), jen když se zapisovalo týž den
  select user_id, gym_id, date, date_trunc('week', date)::date as week, count(*) as sets,
         case when bool_and(same_day) then least(180, round(extract(epoch from max(created_at) - min(created_at)) / 60) + 5) end as mins,
         case when bool_and(same_day) then min(local_at::time) end as first_t,
         case when bool_and(same_day) then max(local_at::time) end as last_t
  from e group by user_id, gym_id, date
), best as (   -- rekordy: nejlepší série v týdnu proti nejlepší sérii před tím týdnem
  select user_id, gym_id, machine_id, grip, week, max(e1) as wb from e group by 1,2,3,4,5
), pr as (
  select b.user_id, b.gym_id, b.week, b.wb,
         (select max(e2.e1) from e e2 where e2.user_id = b.user_id and e2.gym_id = b.gym_id and e2.machine_id = b.machine_id and e2.grip = b.grip and e2.date < b.week) as prev
  from best b
)
select e.user_id, e.gym_id, e.week,
  count(distinct e.date) as days,
  count(*) as sets,
  round(sum(e.w * e.r)) as volume,
  count(*) filter (where c_chest) as chest_sets,
  count(*) filter (where c_back) as back_sets,
  count(*) filter (where c_glute) as glute_sets,
  count(*) filter (where c_shoulder) as shoulder_sets,
  count(*) filter (where c_bicep) as bicep_sets,
  count(*) filter (where c_leg) as leg_sets,
  count(*) filter (where e.load = 'cable') as cable_sets,
  count(*) filter (where e.load = 'free') as free_sets,
  max(e.r) as max_reps,
  round(avg(e.r), 1) as avg_reps,
  max(e.w) as max_w,
  count(*) filter (where e.d) as drops,
  count(distinct e.machine_id) as exercises,
  max(e.e1) as max_e1,
  max(e.e1) filter (where e.machine_id = 'ex-bench-press') as bench,
  max(e.e1) filter (where e.machine_id = 'ex-drep') as squat,
  max(e.e1) filter (where e.machine_id = 'ex-mrtvy-tah') as deadlift,
  (select max(d.mins) from days d where d.user_id = e.user_id and d.gym_id = e.gym_id and d.week = e.week) as longest_min,
  (select round(avg(d.sets), 1) from days d where d.user_id = e.user_id and d.gym_id = e.gym_id and d.week = e.week) as sets_per_day,
  (select min(d.first_t) from days d where d.user_id = e.user_id and d.gym_id = e.gym_id and d.week = e.week)::text as earliest,
  (select max(d.last_t) from days d where d.user_id = e.user_id and d.gym_id = e.gym_id and d.week = e.week)::text as latest,
  (select count(*) from pr where pr.user_id = e.user_id and pr.gym_id = e.gym_id and pr.week = e.week and pr.prev is not null and pr.wb > pr.prev) as prs,
  (select max(pr.wb - pr.prev) from pr where pr.user_id = e.user_id and pr.gym_id = e.gym_id and pr.week = e.week and pr.prev is not null and pr.wb > pr.prev) as pr_gain
from e
where e.date >= current_date - 63
group by e.user_id, e.gym_id, e.week;
grant select on public.week_titles_gym to anon, authenticated;


-- === 24-pozvanky.sql ===
-- 24: "Přidám se" u Jsem v gymu: za kým člověk jde (prázdné = je v gymu sám)
alter table public.checkins add column if not exists join_to uuid references auth.users(id) on delete set null;


-- === 25-spolecny-trenink.sql ===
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


-- === 26-kamos-vahy.sql ===
-- 26: Společný trénink: předvyplnění kámošových vah z minula.
-- Vrací poslední zápis kámoše na daném stroji (pro každý úchop), jen když je ze stejné posilovny a není skrytý.
create or replace function public.partner_last(u uuid, mid text)
returns table(grip text, sets jsonb, date date)
language sql stable security definer set search_path = public as $$
  select distinct on (coalesce(l.grip, '')) coalesce(l.grip, ''), l.sets, l.date
  from public.logs l
  where l.user_id = u and l.machine_id = mid and u <> auth.uid()
    and public.shares_gym(u)
    and not exists (select 1 from public.profiles p where p.id = u and coalesce(p.hidden, false))
  order by coalesce(l.grip, ''), l.date desc, l.created_at desc
$$;
revoke all on function public.partner_last(uuid, text) from public, anon;
grant execute on function public.partner_last(uuid, text) to authenticated;


-- === 27-aktivita-videa-upozorneni.sql ===
-- 27: Aktivita členů (i živě z gymu), videa u cviků a vlastní nastavení upozornění.
-- Spusť jednou v Supabase → SQL Editor. Je bezpečné ho pustit znovu.

-- Video u stroje nebo cviku (odkaz na YouTube, TikTok, Instagram nebo přímo na video)
alter table public.machines add column if not exists video_url text;

-- Co člen cvičil od zadaného dne. Vidí jen lidé ze stejné posilovny, skryté lidi nevidí nikdo.
create or replace function public.member_logs(u uuid, since date)
returns table(machine_id text, gym_id text, grip text, sets jsonb, date date, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select l.machine_id, l.gym_id, coalesce(l.grip, ''), l.sets, l.date, l.created_at
  from public.logs l
  where l.user_id = u and l.date >= since and l.date >= current_date - 31
    and (u = auth.uid() or (public.shares_gym(u)
      and not exists (select 1 from public.profiles p where p.id = u and coalesce(p.hidden, false))))
  order by l.date desc, l.created_at desc
  limit 300
$$;
revoke all on function public.member_logs(uuid, date) from public, anon;
grant execute on function public.member_logs(uuid, date) to authenticated;

-- Upozornění si teď každý nastaví sám v Profilu, proto se posílají všechny události
-- a funkce je pošle jen těm, kdo je mají zapnuté.
drop trigger if exists posts_push on public.posts;
create trigger posts_push after insert on public.posts for each row execute function public.push_notify();
drop trigger if exists reactions_push on public.reactions;
create trigger reactions_push after insert on public.reactions for each row execute function public.push_notify();
drop trigger if exists comments_push on public.comments;
create trigger comments_push after insert on public.comments for each row execute function public.push_notify();
grant select on public.reactions, public.comments to service_role;


-- === 28-slouceni.sql ===
-- 28: Slučování duplicitních strojů a cviků (jen admin) a mazání strojů jen adminem.
-- Spusť jednou v Supabase → SQL Editor. Je bezpečné ho pustit znovu.

-- Sloučí stroj/cvik "dup" do "tgt": všechny zápisy všech lidí, šablony, příspěvky a další
-- se převedou na tgt, úchopy se spojí, chybějící fotka/video se doplní a dup se smaže.
create or replace function public.merge_machines(dup text, tgt text)
returns integer
language plpgsql security definer set search_path = public as $$
declare n integer; d public.machines; t public.machines;
begin
  if not public.is_admin() then raise exception 'Slučovat může jen admin'; end if;
  if dup = tgt then raise exception 'Vyber jiný stroj'; end if;
  select * into d from public.machines where id = dup;
  select * into t from public.machines where id = tgt;
  if d.id is null or t.id is null then raise exception 'Stroj nebo cvik nenalezen'; end if;

  update public.logs set machine_id = tgt where machine_id = dup;
  get diagnostics n = row_count;
  update public.trainings set machine_ids = (select coalesce(array_agg(x order by o), '{}') from (
      select distinct on (x) x, o from unnest(array_replace(machine_ids, dup, tgt)) with ordinality u(x, o) order by x, o) s)
    where dup = any(machine_ids);
  update public.plans set machine_ids = (select coalesce(array_agg(x order by o), '{}') from (
      select distinct on (x) x, o from unnest(array_replace(machine_ids, dup, tgt)) with ordinality u(x, o) order by x, o) s)
    where dup = any(machine_ids);
  update public.posts set machine_id = tgt where machine_id = dup;
  update public.pending_logs set machine_id = tgt where machine_id = dup;
  insert into public.hidden_records(user_id, machine_id, grip, at)
    select user_id, tgt, grip, at from public.hidden_records where machine_id = dup on conflict do nothing;
  delete from public.hidden_records where machine_id = dup;
  -- "moje cviky" v nastavení lidí
  update public.profiles p set prefs = p.prefs
      || jsonb_build_object('ex', coalesce((select jsonb_agg(distinct case when v = dup then tgt else v end) from jsonb_array_elements_text(coalesce(p.prefs->'ex', '[]')) v), '[]'::jsonb))
      || jsonb_build_object('hideEx', coalesce((select jsonb_agg(distinct v) from jsonb_array_elements_text(coalesce(p.prefs->'hideEx', '[]')) v where v <> dup), '[]'::jsonb))
    where p.prefs->'ex' ? dup or p.prefs->'hideEx' ? dup;

  update public.machines set
    grips = (select coalesce(array_agg(distinct g), '{}') from unnest(coalesce(t.grips, '{}') || coalesce(d.grips, '{}')) g),
    photo_path = coalesce(t.photo_path, d.photo_path), photo_url = coalesce(t.photo_url, d.photo_url),
    video_url = coalesce(nullif(t.video_url, ''), d.video_url),
    note = case when coalesce(t.note, '') = '' then d.note else t.note end,
    updated_at = now()
  where id = tgt;
  delete from public.machines where id = dup;
  return n;
end $$;
revoke all on function public.merge_machines(text, text) from public, anon;
grant execute on function public.merge_machines(text, text) to authenticated;

-- Stroje a cviky maže jen admin (smazáním by lidem zmizely zápisy)
drop policy if exists "machines delete" on public.machines;
create policy "machines delete" on public.machines for delete to authenticated using (public.is_admin());


-- === 29-spravci.sql ===
-- 29: Správa adminů. Přidávat a odebírat adminy může jen majitel aplikace (první registrovaný účet = Matyáš).
-- Spusť jednou v Supabase → SQL Editor. Je bezpečné ho pustit znovu.
alter table public.admins add column if not exists owner boolean not null default false;
-- majitel = první registrovaný účet (stejně jako v 2-moje-data.sql)
insert into public.admins(user_id, owner)
  select id, true from auth.users order by created_at asc limit 1
  on conflict (user_id) do update set owner = true;

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as
$$ select exists(select 1 from public.admins where user_id = auth.uid() and owner) $$;
grant execute on function public.is_owner() to authenticated;

create or replace function public.set_admin(u uuid, make boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'Adminy může měnit jen majitel'; end if;
  if u = auth.uid() then raise exception 'Sám sebe odebrat nejde'; end if;
  if make then insert into public.admins(user_id) values (u) on conflict do nothing;
  else delete from public.admins where user_id = u and not owner; end if;
end $$;
revoke all on function public.set_admin(uuid, boolean) from public, anon;
grant execute on function public.set_admin(uuid, boolean) to authenticated;
