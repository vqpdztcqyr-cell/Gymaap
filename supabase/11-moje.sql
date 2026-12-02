-- Gymapp: "Moje posilovny" a "Moje cviky" – každý si drží svůj výběr, ostatní jsou schované.
-- Spusť jednou v Supabase → SQL Editor (až po 7-admin.sql). Je bezpečné ho pustit znovu.

alter table public.profiles add column if not exists prefs jsonb not null default '{}'::jsonb;

-- Změna vlastního výběru gymů a cviků se nezapisuje do historie (je to jen osobní nastavení).
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare o jsonb; n jsonb;
begin
  if tg_op <> 'INSERT' then o := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then n := to_jsonb(new); end if;
  -- soukromé věci (osobní pozvánky, soukromé tréninky) se do historie nezapisují
  if tg_table_name = 'posts' and coalesce(n->>'to_user', o->>'to_user') is not null then return coalesce(new, old); end if;
  if tg_table_name = 'trainings' and not (coalesce((n->>'public')::boolean, false) or coalesce((o->>'public')::boolean, false)) then return coalesce(new, old); end if;
  -- úprava, která nic nezměnila (jen čas nebo osobní výběr), se nezapisuje
  if tg_op = 'UPDATE' and (o - 'updated_at' - 'prefs') = (n - 'updated_at' - 'prefs') then return new; end if;
  insert into public.audit(user_id, tbl, row_id, action, old, new)
  values (auth.uid(), tg_table_name, coalesce(n->>'id', o->>'id'), lower(tg_op), o, n);
  return coalesce(new, old);
end $$;
revoke all on function public.audit_row() from public, anon, authenticated;
