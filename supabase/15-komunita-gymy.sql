-- Gymapp: komunita podle posiloven – kdo si ještě nevybral posilovny, počítá se podle toho, kde cvičí.
-- Spusť jednou v Supabase → SQL Editor (až po 14-redesign.sql). Je bezpečné ho pustit znovu.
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
