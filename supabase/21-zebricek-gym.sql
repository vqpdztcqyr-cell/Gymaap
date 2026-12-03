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
