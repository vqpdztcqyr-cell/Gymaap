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
