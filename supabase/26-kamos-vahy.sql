-- 26: Společný trénink: předvyplnění kámošových vah z minula.
-- Vrací poslední zápis kámoše na daném stroji (pro každý úchop), jen když je ze stejné posilovny a není skrytý.
create or replace function public.partner_last(u uuid, mid text)
returns table(grip text, sets jsonb, date date)
language sql stable security definer set search_path = public as $$
  select distinct on (coalesce(l.grip, '')) coalesce(l.grip, ''), l.sets, l.date
  from public.logs l
  where l.user_id = u and l.machine_id = mid and u <> auth.uid()
    and public.shares_gym(u)
    and not exists (select 1 from public.profiles p where p.id = u and coalesce(p.hidden, false))
  order by coalesce(l.grip, ''), l.date desc, l.created_at desc
$$;
revoke all on function public.partner_last(uuid, text) from public, anon;
grant execute on function public.partner_last(uuid, text) to authenticated;
