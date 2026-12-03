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
