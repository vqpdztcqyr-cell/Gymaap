# Gymapp

Mobilní webová aplikace pro posilovnu: vybereš gym, uvidíš jeho stroje, zapisuješ výkony pod svým účtem a sleduješ progres a žebříček.

Powered by **nahodpotisk**.

## Co umí

- Posilovny a jejich stroje s fotkou, kategorií, úchopy a nastavením sedadla (sdílené pro všechny).
- Zápis výkonu u stroje: úchop, 2 série a drop set. Zápisy jsou soukromé.
- Graf progresu (odhad 1RM), návrh váhy na příště, upozornění na stagnaci.
- Tréninkové dny, režim tréninku stroj po stroji a odpočet pauzy.
- Žebříček rekordů podle odhadu 1RM (zvlášť pro každý úchop) a týdenní aktivita. Ostatní vidí jen nejlepší sérii a dny tréninku. Dá se skrýt.
- Profil s přezdívkou, fotkou a popiskem. NFC štítky a QR kódy, které otevřou konkrétní stroj.

## Jak to běží

- `index.html`: celá aplikace, bez build kroku.
- `backend.js`: napojení na [Supabase](https://supabase.com) (přihlášení, databáze, fotky).
- `config.js`: adresa Supabase projektu a veřejný `anon` klíč.
- `supabase/schema.sql`: tabulky a pravidla přístupu (Row Level Security).
- `supabase/seed.sql`: výchozí posilovny a stroje.
- Web hostuje GitHub Pages ze složky kořene větve `main`.

## Vlastní instalace

1. Založ projekt na supabase.com.
2. V SQL Editoru spusť `supabase/schema.sql`, potom `supabase/seed.sql`.
3. V *Authentication → Sign In / Providers → Email* vypni **Confirm email** (jinak bezplatný tarif pošle jen pár potvrzovacích e-mailů za hodinu).
4. Do `config.js` vlož Project URL a `anon public` klíč z *Project Settings → API*.
5. Zapni GitHub Pages pro větev `main`.

## Licence

MIT, viz [LICENSE](LICENSE). Kód je otevřený; změny do tohoto repozitáře schvaluje jen jeho autor.
