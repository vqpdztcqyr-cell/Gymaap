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
