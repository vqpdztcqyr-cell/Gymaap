-- Gymapp: notifikace na telefon jen pro pozvánky na trénink (žádné reakce, komentáře, check-iny ani další příspěvky).
-- Spusť jednou v Supabase → SQL Editor. Je bezpečné ho pustit znovu.
drop trigger if exists reactions_push on public.reactions;
drop trigger if exists comments_push on public.comments;
drop trigger if exists checkins_push on public.checkins;
drop trigger if exists posts_push on public.posts;
create trigger posts_push after insert on public.posts for each row
  when (new.kind = 'invite') execute function public.push_notify();
