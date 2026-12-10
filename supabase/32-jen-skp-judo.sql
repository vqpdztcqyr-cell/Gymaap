-- 32: Vybraní členové (Bagy, Bara2014, Fildaa, Niky, Slava, Váňa) vidí jen posilovnu SKP judo.
-- Nevidí jiné posilovny, běžecké kluby ani jejich komunity a nemůžou do nich nic psát.
-- Spusť jednou v Supabase → SQL Editor. Je bezpečné ho pustit znovu.

-- Seznam omezených členů a posiloven, kam smějí
create table if not exists public.locked_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  gyms text[] not null default '{}'
);
alter table public.locked_users enable row level security;
drop policy if exists "locked read" on public.locked_users;
drop policy if exists "locked admin" on public.locked_users;
create policy "locked read" on public.locked_users for select to authenticated using (user_id = auth.uid() or public.is_admin());
create policy "locked admin" on public.locked_users for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.locked_users to authenticated;
grant all on public.locked_users to service_role;

-- Je přihlášený člen omezený? Kam smí?
create or replace function public.is_locked() returns boolean
language sql stable security definer set search_path = public as
$$ select exists(select 1 from public.locked_users where user_id = auth.uid()) $$;
create or replace function public.locked_gyms() returns text[]
language sql stable security definer set search_path = public as
$$ select coalesce((select gyms from public.locked_users where user_id = auth.uid()), '{}') $$;
grant execute on function public.is_locked(), public.locked_gyms() to anon, authenticated;

-- "Moje posilovny" omezeného člena = jen povolené (podle toho se řídí zdi, členové, kluby, upozornění…)
create or replace function public.my_gyms() returns text[]
language sql stable security definer set search_path = public as
$$ select case when public.is_locked() then public.locked_gyms() else
     coalesce((select array(select jsonb_array_elements_text(p.prefs->'gyms'))
               from public.profiles p where p.id = auth.uid() and jsonb_typeof(p.prefs->'gyms') = 'array'), '{}') end $$;
grant execute on function public.my_gyms() to anon, authenticated;

-- Omezený člen si nemůže v nastavení vybrat jinou posilovnu: databáze mu ji vždy vrátí na povolené
create or replace function public.lock_prefs() returns trigger
language plpgsql security definer set search_path = public as $$
declare g text[];
begin
  select gyms into g from public.locked_users where user_id = new.id;
  if g is not null then
    new.prefs := jsonb_set(jsonb_set(coalesce(new.prefs, '{}'::jsonb), '{gyms}', to_jsonb(g)), '{sel}', 'true'::jsonb);
  end if;
  return new;
end $$;
revoke all on function public.lock_prefs() from public, anon, authenticated;
drop trigger if exists lock_prefs on public.profiles;
create trigger lock_prefs before insert or update on public.profiles for each row execute function public.lock_prefs();

-- Když admin v aplikaci (Admin → Členové → 🔒 Gym) změní posilovny člena, hned se mu přepíše výběr
create or replace function public.locked_sync() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.profiles set prefs = prefs where id = new.user_id;
  return new;
end $$;
revoke all on function public.locked_sync() from public, anon, authenticated;
drop trigger if exists locked_sync on public.locked_users;
create trigger locked_sync after insert or update on public.locked_users for each row execute function public.locked_sync();

-- Pojistky v databázi (platí jen pro omezené členy, ostatních se nic netýká)
-- (mimo jiné nemůžou přidat novou posilovnu ani run club – viz "locked gyms insert")
drop policy if exists "locked gyms read" on public.gyms;
create policy "locked gyms read" on public.gyms as restrictive for select
  using (not public.is_locked() or id = any(public.locked_gyms()));
drop policy if exists "locked gyms insert" on public.gyms;
create policy "locked gyms insert" on public.gyms as restrictive for insert to authenticated
  with check (not public.is_locked());

drop policy if exists "locked posts read" on public.posts;
create policy "locked posts read" on public.posts as restrictive for select
  using (not public.is_locked() or gym_id = any(public.locked_gyms()) or (gym_id is null and user_id = auth.uid()));
drop policy if exists "locked posts insert" on public.posts;
create policy "locked posts insert" on public.posts as restrictive for insert to authenticated
  with check (not public.is_locked() or gym_id = any(public.locked_gyms()));

drop policy if exists "locked checkins" on public.checkins;
create policy "locked checkins" on public.checkins as restrictive for all to authenticated
  using (not public.is_locked() or gym_id = any(public.locked_gyms()))
  with check (not public.is_locked() or gym_id = any(public.locked_gyms()));

drop policy if exists "locked logs" on public.logs;
create policy "locked logs" on public.logs as restrictive for insert to authenticated
  with check (not public.is_locked() or gym_id is null or gym_id = any(public.locked_gyms()));

-- Zapsat těch 6 členů a posilovnu SKP judo
do $$
declare g text[]; n int;
begin
  select array_agg(id) into g from public.gyms where name ilike '%skp%judo%';
  if g is null then raise exception 'Posilovna SKP judo nenalezena – napiš Claudovi, jak se v aplikaci přesně jmenuje.'; end if;
  insert into public.locked_users(user_id, gyms)
    select p.id, g from public.profiles p
    where lower(trim(p.nick)) in ('bagy','bara2014','fildaa','niky','slava','váňa','vana')
  on conflict (user_id) do nothing;  -- co admin později změní v aplikaci, opakované spuštění nepřepíše
  -- hned jim přepsat vybrané posilovny (spustí trigger výše)
  update public.profiles set prefs = prefs where id in (select user_id from public.locked_users);
end $$;

-- Kontrola: tady má být 6 řádků se jmény a SKP judo
select p.nick as clen, (select string_agg(name, ', ') from public.gyms where id = any(l.gyms)) as smi_jen_do
from public.locked_users l join public.profiles p on p.id = l.user_id order by p.nick;
