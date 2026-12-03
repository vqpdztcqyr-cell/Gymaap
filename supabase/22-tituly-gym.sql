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
