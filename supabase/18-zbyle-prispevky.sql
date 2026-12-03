-- Gymapp: příspěvky, které pořád nemají posilovnu (autor nic nezapsal ani nemá vybranou posilovnu).
-- Dostanou posilovnu autora, jinak nejpoužívanější posilovnu v aplikaci. Je bezpečné ho pustit znovu.
update public.posts p set gym_id = coalesce(
  (select l.gym_id from public.logs l where l.user_id = p.user_id and l.gym_id is not null
   group by l.gym_id order by count(*) desc limit 1),
  (select pr.prefs->'gyms'->>0 from public.profiles pr where pr.id = p.user_id and jsonb_typeof(pr.prefs->'gyms') = 'array'),
  (select l.gym_id from public.logs l where l.gym_id is not null group by l.gym_id order by count(*) desc limit 1),
  (select g.id from public.gyms g order by g.created_at limit 1))
where p.gym_id is null and p.to_user is null;
