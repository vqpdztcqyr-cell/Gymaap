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
