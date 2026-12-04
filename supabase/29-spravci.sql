-- 29: Správa adminů. Přidávat a odebírat adminy může jen majitel aplikace (první registrovaný účet = Matyáš).
-- Spusť jednou v Supabase → SQL Editor. Je bezpečné ho pustit znovu.
alter table public.admins add column if not exists owner boolean not null default false;
-- majitel = první registrovaný účet (stejně jako v 2-moje-data.sql)
insert into public.admins(user_id, owner)
  select id, true from auth.users order by created_at asc limit 1
  on conflict (user_id) do update set owner = true;

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as
$$ select exists(select 1 from public.admins where user_id = auth.uid() and owner) $$;
grant execute on function public.is_owner() to authenticated;

create or replace function public.set_admin(u uuid, make boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'Adminy může měnit jen majitel'; end if;
  if u = auth.uid() then raise exception 'Sám sebe odebrat nejde'; end if;
  if make then insert into public.admins(user_id) values (u) on conflict do nothing;
  else delete from public.admins where user_id = u and not owner; end if;
end $$;
revoke all on function public.set_admin(uuid, boolean) from public, anon;
grant execute on function public.set_admin(uuid, boolean) to authenticated;
