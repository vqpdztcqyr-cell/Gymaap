-- Gymapp: kontrola, že je v databázi všechno nastavené. Nic nemění, jen vypíše seznam.
-- Výsledek: každý řádek má "OK" nebo "CHYBÍ – spusť <soubor>".
select co, case when ok then 'OK' else 'CHYBÍ – spusť ' || soubor end as stav from (values
  ('Tréninky',              to_regclass('public.trainings') is not null,                                            '4-treninky.sql'),
  ('Komunita',              to_regclass('public.posts') is not null,                                                '5-komunita.sql'),
  ('Notifikace',            to_regclass('public.push_subs') is not null,                                            '6-upozorneni.sql'),
  ('Admin a historie',      to_regclass('public.audit') is not null,                                                '7-admin.sql'),
  ('Emoji reakce',          exists(select 1 from pg_constraint where conname='reactions_kind_check' and pg_get_constraintdef(oid) like '%e:%'), '8-reakce.sql'),
  ('Více partií u cviku',   exists(select 1 from information_schema.columns where table_name='machines' and column_name='cats'), '9-vice-partii.sql'),
  ('Komentáře a Jsem v gymu', to_regclass('public.comments') is not null and to_regclass('public.checkins') is not null, '10-komunita-plus.sql'),
  ('Moje posilovny',        exists(select 1 from information_schema.columns where table_name='profiles' and column_name='prefs'), '11-moje.sql'),
  ('Notifikace na příspěvky',  exists(select 1 from pg_trigger where tgname='posts_push'),                              '12-jen-pozvanky.sql (od 27 ho už znovu nespouštěj)'),
  ('Tituly každé pondělí',  to_regclass('public.titles_runs') is not null,                                          '13-gym-tituly.sql'),
  ('Šablony se štítky',     exists(select 1 from information_schema.columns where table_name='trainings' and column_name='tags'), '14-redesign.sql'),
  ('Zdi posiloven',         exists(select 1 from pg_policies where tablename='posts' and policyname='posts read' and qual like '%my_gyms%'), '14-redesign.sql a 15-komunita-gymy.sql'),
  ('Staré příspěvky mají gym', not exists(select 1 from public.posts where gym_id is null and to_user is null), '18-zbyle-prispevky.sql'),
  ('TikTok videa',          exists(select 1 from pg_constraint where conname='posts_kind_check' and pg_get_constraintdef(oid) like '%tiktok%'), '16-tiktok.sql'),
  ('Vlastní videa',         exists(select 1 from pg_constraint where conname='posts_kind_check' and pg_get_constraintdef(oid) like '%''video''%'), '17-videa.sql'),
  ('Airbike liga',          to_regclass('public.ab_results') is not null,                                            '20-airbike-liga.sql'),
  ('Žebříček podle posilovny', to_regclass('public.records_gym') is not null,                                     '21-zebricek-gym.sql'),
  ('Tituly podle posilovny',  to_regclass('public.week_stats_gym') is not null,                                  '22-tituly-gym.sql'),
  ('Všechny tituly',          to_regclass('public.week_titles_gym') is not null,                                 '23-tituly-plus.sql'),
  ('Přidám se (v gymu)',      exists(select 1 from information_schema.columns where table_schema='public' and table_name='checkins' and column_name='join_to'), '24-pozvanky.sql'),
  ('Společný trénink',        to_regclass('public.pending_logs') is not null,                                    '25-spolecny-trenink.sql'),
  ('Kámošovy minulé váhy',    to_regprocedure('public.partner_last(uuid,text)') is not null,                     '26-kamos-vahy.sql'),
  ('Aktivita, videa, upozornění', to_regprocedure('public.member_logs(uuid,date)') is not null and exists(select 1 from information_schema.columns where table_schema='public' and table_name='machines' and column_name='video_url'), '27-aktivita-videa-upozorneni.sql'),
  ('Slučování duplikátů',     to_regprocedure('public.merge_machines(text,text)') is not null,                   '28-slouceni.sql'),
  ('Správa adminů',           to_regprocedure('public.set_admin(uuid,boolean)') is not null,                     '29-spravci.sql')
) t(co, ok, soubor);
