-- Gymapp: PEDÁLOVÉ PEKLO – Airbike liga (jen v posilovně SKP Judo).
-- Spusť jednou v Supabase → SQL Editor. Je bezpečné ho pustit znovu.
-- Čtou všichni, zapisuje jen admin aplikace. Body se nikde neukládají,
-- aplikace je vždy spočítá z uložených výsledků podle pravidel.

-- obecný cvik Airbike z dřívějška už není potřeba
delete from public.machines m where m.id = 'ex-airbike' and not exists (select 1 from public.logs l where l.machine_id = m.id);

create table if not exists public.ab_riders (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  user_id uuid references auth.users(id) on delete set null,   -- propojený účet v aplikaci
  active boolean not null default true,
  female boolean not null default false,                         -- kvůli titulu Král / Královna pekla
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.ab_rounds (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  closed boolean not null default false,          -- true = vyhodnocené kolo, počítá se do ligy
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.ab_results (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references public.ab_rounds(id) on delete cascade,
  rider_id uuid not null references public.ab_riders(id) on delete cascade,
  disc text not null check (disc in ('500','1000')),
  time_s numeric(7,2) not null check (time_s > 0),
  kmh numeric(6,2), watts numeric(7,1), rpm numeric(6,1), kcal numeric(7,1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (round_id, rider_id, disc)                 -- žádné dvojité uložení stejného výkonu
);
create table if not exists public.ab_settings (
  id int primary key default 1 check (id = 1),
  points int[] not null default array[10,8,6,5,4,3,2,1],  -- poslední číslo platí pro 8. a další místa
  pr_bonus int not null default 5,
  updated_at timestamptz not null default now()
);
insert into public.ab_settings (id) values (1) on conflict (id) do nothing;

-- evidence všech změn a oprav
create table if not exists public.ab_changes (
  id bigserial primary key,
  at timestamptz not null default now(),
  by uuid default auth.uid(),
  tbl text not null, row_id text, action text not null, old jsonb, new jsonb
);
create or replace function public.ab_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.ab_changes (tbl, row_id, action, old, new)
  values (tg_table_name,
          coalesce(case when tg_op = 'DELETE' then old.id::text else new.id::text end, ''),
          lower(tg_op),
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return null;
end $$;
revoke all on function public.ab_log() from public, anon, authenticated;
do $$ declare t text; begin
  foreach t in array array['ab_riders','ab_rounds','ab_results','ab_settings'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_log', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.ab_log()', t || '_log', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "ab read" on public.%I', t);
    execute format('create policy "ab read" on public.%I for select using (true)', t);
    execute format('drop policy if exists "ab admin" on public.%I', t);
    execute format('create policy "ab admin" on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
    execute format('grant select on public.%I to anon, authenticated', t);
    execute format('grant insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
alter table public.ab_changes enable row level security;
drop policy if exists "ab changes read" on public.ab_changes;
create policy "ab changes read" on public.ab_changes for select to authenticated using (public.is_admin());
grant select on public.ab_changes to authenticated;

-- závodníci ligy (účet v aplikaci jim propojí admin)
insert into public.ab_riders (name)
select n from unnest(array['Ivan','Filip','Sláva','Bagy','Barča','Tomáš','Nikča']) as n
where not exists (select 1 from public.ab_riders r where r.name = n);
update public.ab_riders set female = true where name in ('Barča','Nikča') and not female;
