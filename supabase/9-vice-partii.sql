-- Gymapp: stroj nebo cvik může patřit do víc partií. Spusť jednou v SQL Editoru.
alter table public.machines add column if not exists cats text[] not null default '{}';
