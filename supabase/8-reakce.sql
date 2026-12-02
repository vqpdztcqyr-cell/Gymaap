-- Gymapp: víc reakcí (emoji a brainrot nálepky). Spusť jednou v SQL Editoru.
alter table public.reactions drop constraint if exists reactions_kind_check;
alter table public.reactions add constraint reactions_kind_check
  check (kind in ('like','going','notgoing') or (kind like 'e:%' and char_length(kind) between 3 and 40));
