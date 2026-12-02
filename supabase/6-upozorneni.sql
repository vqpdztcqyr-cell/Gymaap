-- Gymapp: push notifikace na telefon (pozvánky, příspěvky, reakce).
-- Spusť jednou v Supabase → SQL Editor. Je bezpečné ho pustit znovu.
-- Klíče se vkládají zvlášť (soubor s klíči není na GitHubu).

create extension if not exists pg_net with schema extensions;

-- Odběry: jeden řádek = jeden telefon/prohlížeč s povolenými upozorněními.
create table if not exists public.push_subs (
  id text primary key,                 -- sha256 z endpointu
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subs_user on public.push_subs(user_id);
alter table public.push_subs enable row level security;
drop policy if exists "push own" on public.push_subs;
create policy "push own" on public.push_subs for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.push_subs to authenticated;

-- Nastavení pro funkci "push". Bez policy = z webu nečitelné, čte ji jen funkce v Supabase.
create table if not exists public.push_config (
  id int primary key default 1 check (id = 1),
  vapid_public text not null,
  vapid_private text not null,
  hook_secret text not null,
  subject text not null default 'https://vqpdztcqyr-cell.github.io/Gymaap/'
);
alter table public.push_config enable row level security;
revoke all on public.push_config from anon, authenticated;
-- Funkce běží jako service_role: potřebuje práva na čtení (RLS ji neomezuje, granty ano).
grant usage on schema public to service_role;
grant select on public.push_config, public.profiles, public.gyms, public.machines, public.posts to service_role;
grant select, delete on public.push_subs to service_role;

-- Při novém příspěvku nebo reakci zavolá funkci "push".
create or replace function public.push_notify() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare s text;
begin
  select hook_secret into s from public.push_config where id = 1;
  if s is null then return new; end if;
  perform net.http_post(
    url := 'https://evndvyohcdnjctfnvrkn.supabase.co/functions/v1/push',
    body := jsonb_build_object('table', tg_table_name, 'record', to_jsonb(new)),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook', s)
  );
  return new;
exception when others then
  return new;  -- upozornění nikdy nesmí zablokovat uložení příspěvku
end $$;
revoke all on function public.push_notify() from public, anon, authenticated;

drop trigger if exists posts_push on public.posts;
create trigger posts_push after insert on public.posts for each row execute function public.push_notify();
drop trigger if exists reactions_push on public.reactions;
create trigger reactions_push after insert on public.reactions for each row execute function public.push_notify();
