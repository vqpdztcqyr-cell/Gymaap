-- 27: Aktivita členů (i živě z gymu), videa u cviků a vlastní nastavení upozornění.
-- Spusť jednou v Supabase → SQL Editor. Je bezpečné ho pustit znovu.

-- Video u stroje nebo cviku (odkaz na YouTube, TikTok, Instagram nebo přímo na video)
alter table public.machines add column if not exists video_url text;

-- Co člen cvičil od zadaného dne. Vidí jen lidé ze stejné posilovny, skryté lidi nevidí nikdo.
create or replace function public.member_logs(u uuid, since date)
returns table(machine_id text, gym_id text, grip text, sets jsonb, date date, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select l.machine_id, l.gym_id, coalesce(l.grip, ''), l.sets, l.date, l.created_at
  from public.logs l
  where l.user_id = u and l.date >= since and l.date >= current_date - 31
    and (u = auth.uid() or (public.shares_gym(u)
      and not exists (select 1 from public.profiles p where p.id = u and coalesce(p.hidden, false))))
  order by l.date desc, l.created_at desc
  limit 300
$$;
revoke all on function public.member_logs(uuid, date) from public, anon;
grant execute on function public.member_logs(uuid, date) to authenticated;

-- Upozornění si teď každý nastaví sám v Profilu, proto se posílají všechny události
-- a funkce je pošle jen těm, kdo je mají zapnuté.
drop trigger if exists posts_push on public.posts;
create trigger posts_push after insert on public.posts for each row execute function public.push_notify();
drop trigger if exists reactions_push on public.reactions;
create trigger reactions_push after insert on public.reactions for each row execute function public.push_notify();
drop trigger if exists comments_push on public.comments;
create trigger comments_push after insert on public.comments for each row execute function public.push_notify();
grant select on public.reactions, public.comments to service_role;
