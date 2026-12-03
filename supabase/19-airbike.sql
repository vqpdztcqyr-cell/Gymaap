-- Gymapp: Airbike (kardio pro judo). Zapisuje se kcal a sekundy na úsek.
-- Spusť jednou v Supabase → SQL Editor. Je bezpečné ho pustit znovu.
insert into public.machines (id,kind,gym_id,name,category,muscles,grips,load,note) values
 ('ex-airbike','exercise',null,'Airbike','Kardio','celé tělo, nohy, ramena',array['Madla']::text[],'cardio',
  'Kolo s větrníkem, odpor roste s rychlostí. Pro judo intervaly: např. 8–10× 20 s naplno / 40 s volně, nebo 5× 1 min naplno / 1 min pauza. Do řádku zapiš kalorie (kcal) a délku úseku v sekundách.')
on conflict (id) do update set load = 'cardio', category = 'Kardio';
