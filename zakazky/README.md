# Nahoď potisk – zakázky

Evidence zakázek, plateb a nákladů. Běží na GitHub Pages na adrese `…/gymaap/zakazky/` a používá stejný Supabase projekt a stejné přihlášení jako Gymapp.

- `index.html`: celá aplikace (Dnes, Zakázky, Detail, Nová zakázka, Peníze), bez build kroku.
- `backend-zakazky.js`: napojení na Supabase, tabulka `zakazky_docs`.
- `../supabase/40-zakazky.sql`: tabulka a pravidla. Každý účet vidí jen svoje zakázky.

## Zprovoznění

1. V Supabase otevři SQL Editor, vlož `supabase/40-zakazky.sql` a dej Run.
2. Otevři `…/gymaap/zakazky/` a přihlas se účtem z Gymappu.
3. Na prázdné databázi klepni na „Nahrát prosincová data“.
4. Na iPhonu: Safari → Sdílet → Přidat na plochu.
