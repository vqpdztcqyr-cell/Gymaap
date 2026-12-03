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
