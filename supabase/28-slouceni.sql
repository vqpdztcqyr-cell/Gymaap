-- 28: Slučování duplicitních strojů a cviků (jen admin) a mazání strojů jen adminem.
-- Spusť jednou v Supabase → SQL Editor. Je bezpečné ho pustit znovu.

-- Sloučí stroj/cvik "dup" do "tgt": všechny zápisy všech lidí, šablony, příspěvky a další
-- se převedou na tgt, úchopy se spojí, chybějící fotka/video se doplní a dup se smaže.
create or replace function public.merge_machines(dup text, tgt text)
returns integer
language plpgsql security definer set search_path = public as $$
declare n integer; d public.machines; t public.machines;
begin
  if not public.is_admin() then raise exception 'Slučovat může jen admin'; end if;
  if dup = tgt then raise exception 'Vyber jiný stroj'; end if;
  select * into d from public.machines where id = dup;
  select * into t from public.machines where id = tgt;
  if d.id is null or t.id is null then raise exception 'Stroj nebo cvik nenalezen'; end if;

  update public.logs set machine_id = tgt where machine_id = dup;
  get diagnostics n = row_count;
  update public.trainings set machine_ids = (select coalesce(array_agg(x order by o), '{}') from (
      select distinct on (x) x, o from unnest(array_replace(machine_ids, dup, tgt)) with ordinality u(x, o) order by x, o) s)
    where dup = any(machine_ids);
  update public.plans set machine_ids = (select coalesce(array_agg(x order by o), '{}') from (
      select distinct on (x) x, o from unnest(array_replace(machine_ids, dup, tgt)) with ordinality u(x, o) order by x, o) s)
    where dup = any(machine_ids);
  update public.posts set machine_id = tgt where machine_id = dup;
  update public.pending_logs set machine_id = tgt where machine_id = dup;
  insert into public.hidden_records(user_id, machine_id, grip, at)
    select user_id, tgt, grip, at from public.hidden_records where machine_id = dup on conflict do nothing;
  delete from public.hidden_records where machine_id = dup;
  -- "moje cviky" v nastavení lidí
  update public.profiles p set prefs = p.prefs
      || jsonb_build_object('ex', coalesce((select jsonb_agg(distinct case when v = dup then tgt else v end) from jsonb_array_elements_text(coalesce(p.prefs->'ex', '[]')) v), '[]'::jsonb))
      || jsonb_build_object('hideEx', coalesce((select jsonb_agg(distinct v) from jsonb_array_elements_text(coalesce(p.prefs->'hideEx', '[]')) v where v <> dup), '[]'::jsonb))
    where p.prefs->'ex' ? dup or p.prefs->'hideEx' ? dup;

  update public.machines set
    grips = (select coalesce(array_agg(distinct g), '{}') from unnest(coalesce(t.grips, '{}') || coalesce(d.grips, '{}')) g),
    photo_path = coalesce(t.photo_path, d.photo_path), photo_url = coalesce(t.photo_url, d.photo_url),
    video_url = coalesce(nullif(t.video_url, ''), d.video_url),
    note = case when coalesce(t.note, '') = '' then d.note else t.note end,
    updated_at = now()
  where id = tgt;
  delete from public.machines where id = dup;
  return n;
end $$;
revoke all on function public.merge_machines(text, text) from public, anon;
grant execute on function public.merge_machines(text, text) to authenticated;

-- Stroje a cviky maže jen admin (smazáním by lidem zmizely zápisy)
drop policy if exists "machines delete" on public.machines;
create policy "machines delete" on public.machines for delete to authenticated using (public.is_admin());
