// Gymapp – funkce "strava": propojení účtu Strava a import běhů do Run clubu.
// V Supabase: Edge Functions → nová funkce "strava" → vložit tento kód → Deploy,
// v jejím nastavení vypnout "Verify JWT" (Strava se sem vrací bez přihlášení; uživatele si funkce ověří sama).
// Tajné hodnoty (Edge Functions → Secrets): STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET.
// Tokeny Stravy se ukládají jen do tabulky strava_links, kam aplikace nevidí.

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CID = Deno.env.get("STRAVA_CLIENT_ID") || "";
const CSEC = Deno.env.get("STRAVA_CLIENT_SECRET") || "";
const APP = "https://vqpdztcqyr-cell.github.io/Gymaap/";
const SELF = `${SB_URL}/functions/v1/strava`;
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};
const RUN_TYPES = new Set(["Run", "TrailRun", "VirtualRun"]);

async function db(path: string, init: RequestInit = {}) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}
const json = (o: unknown, status = 200) => Response.json(o, { status, headers: CORS });
const rid = () => crypto.randomUUID();

async function userOf(req: Request): Promise<string | null> {
  const a = req.headers.get("authorization") || "";
  if (!a.startsWith("Bearer ")) return null;
  const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_KEY, Authorization: a } });
  if (!r.ok) return null;
  const u = await r.json();
  return u && u.id ? u.id : null;
}

async function token(body: Record<string, string>) {
  const r = await fetch("https://www.strava.com/oauth/token", {
    method: "POST",
    body: new URLSearchParams({ client_id: CID, client_secret: CSEC, ...body }),
  });
  const j = await r.json();
  if (!r.ok || !j.access_token) throw new Error("Strava token: " + (j.message || r.status));
  return j;
}

type Link = { user_id: string; access_token: string; refresh_token: string; expires_at: number; share: boolean; last_sync: string | null };
async function freshToken(l: Link) {
  if (l.expires_at && l.expires_at > Date.now() / 1000 + 120) return l.access_token;
  const j = await token({ grant_type: "refresh_token", refresh_token: l.refresh_token });
  await db(`strava_links?user_id=eq.${l.user_id}`, {
    method: "PATCH",
    body: JSON.stringify({ access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at }),
  });
  return j.access_token as string;
}

// Načte běhy ze Stravy (od posledního načtení, poprvé 60 dní zpět) a uloží nové do runs.
// Na zeď klubů jde karta jen u běhů z posledních 3 dnů (aby první import nezaplavil zeď).
async function sync(uid: string) {
  const [l] = (await db(`strava_links?user_id=eq.${uid}&select=*`)) as Link[];
  if (!l || !l.access_token) throw new Error("Strava není propojená");
  const at = await freshToken(l);
  const after = Math.floor((l.last_sync ? new Date(l.last_sync).getTime() - 3 * 864e5 : Date.now() - 60 * 864e5) / 1000);
  const acts: any[] = [];
  for (let page = 1; page <= 5; page++) {
    const r = await fetch(`https://www.strava.com/api/v3/athlete/activities?after=${after}&per_page=100&page=${page}`, { headers: { Authorization: `Bearer ${at}` } });
    if (!r.ok) throw new Error("Strava: " + r.status);
    const a = await r.json();
    acts.push(...a);
    if (a.length < 100) break;
  }
  const runs = acts.filter((a) => RUN_TYPES.has(a.sport_type || a.type) && a.distance > 0 && a.moving_time > 0);
  let added = 0;
  if (runs.length) {
    const have = new Set(((await db(`runs?select=strava_id&strava_id=in.(${runs.map((a) => a.id).join(",")})`)) as { strava_id: number }[]).map((x) => String(x.strava_id)));
    const fresh = runs.filter((a) => !have.has(String(a.id)));
    if (fresh.length) {
      const rows = fresh.map((a) => ({
        id: rid(), user_id: uid, date: String(a.start_date_local || a.start_date).slice(0, 10), started_at: a.start_date,
        name: String(a.name || "").slice(0, 80), dist_m: Math.round(a.distance), time_s: Math.round(a.moving_time),
        elev_m: a.total_elevation_gain ?? null, poly: (a.map && a.map.summary_polyline) || null,
        source: "strava", strava_id: a.id, url: `https://www.strava.com/activities/${a.id}`,
      }));
      await db("runs", { method: "POST", body: JSON.stringify(rows), headers: { Prefer: "return=minimal" } });
      added = rows.length;
      if (l.share) {
        const [p] = await db(`profiles?id=eq.${uid}&select=prefs`);
        const gids: string[] = p && p.prefs && Array.isArray(p.prefs.gyms) ? p.prefs.gyms : [];
        const clubs = gids.length ? ((await db(`gyms?select=id&kind=eq.run&id=in.(${gids.map((g) => `"${g.replace(/"/g, "")}"`).join(",")})`)) as { id: string }[]) : [];
        const recent = rows.filter((x) => Date.now() - new Date(x.started_at).getTime() < 3 * 864e5);
        const posts = clubs.flatMap((c) => recent.map((x) => ({
          id: rid(), user_id: uid, kind: "run", text: "", gym_id: c.id, created_at: x.started_at, updated_at: new Date().toISOString(),
          extra: { run: x.id, d: x.dist_m, t: x.time_s, date: x.date, name: x.name, url: x.url, poly: x.poly || "", src: "strava" },
        })));
        if (posts.length) await db("posts", { method: "POST", body: JSON.stringify(posts), headers: { Prefer: "return=minimal" } });
      }
    }
  }
  await db(`strava_links?user_id=eq.${uid}`, { method: "PATCH", body: JSON.stringify({ last_sync: new Date().toISOString() }) });
  return added;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const u = new URL(req.url);

  // návrat ze Stravy po povolení
  if (req.method === "GET") {
    const code = u.searchParams.get("code"), state = u.searchParams.get("state") || "";
    const back = (ok: boolean) => Response.redirect(APP + (ok ? "#strava-ok" : "#strava-err"), 302);
    if (!code || !/^[\w-]{20,}$/.test(state)) return back(false);
    try {
      const [l] = await db(`strava_links?state=eq.${state}&select=user_id`);
      if (!l) return back(false);
      const scope = u.searchParams.get("scope") || "";
      if (!/activity:read/.test(scope)) return back(false);
      const j = await token({ grant_type: "authorization_code", code });
      const a = j.athlete || {};
      await db(`strava_links?user_id=eq.${l.user_id}`, {
        method: "PATCH",
        body: JSON.stringify({
          state: null, athlete_id: a.id || null, athlete_name: [a.firstname, a.lastname].filter(Boolean).join(" "),
          access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at, last_sync: null,
        }),
      });
      try { await sync(l.user_id); } catch (_) { /* import se zkusí znovu při otevření aplikace */ }
      return back(true);
    } catch (_) { return back(false); }
  }

  try {
    if (!CID || !CSEC) return json({ error: "Chybí STRAVA_CLIENT_ID / STRAVA_CLIENT_SECRET v Secrets" }, 500);
    const uid = await userOf(req);
    if (!uid) return json({ error: "Nejsi přihlášený" }, 401);
    const { action } = await req.json().catch(() => ({}));
    if (action === "start") {
      const state = rid() + rid().slice(0, 8);
      await db("strava_links?on_conflict=user_id", {
        method: "POST", body: JSON.stringify({ user_id: uid, state }),
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      });
      const q = new URLSearchParams({ client_id: CID, response_type: "code", redirect_uri: SELF, approval_prompt: "auto", scope: "activity:read_all", state });
      return json({ url: "https://www.strava.com/oauth/mobile/authorize?" + q });
    }
    if (action === "sync") return json({ added: await sync(uid) });
    if (action === "unlink") {
      const [l] = await db(`strava_links?user_id=eq.${uid}&select=access_token`);
      if (l && l.access_token) await fetch("https://www.strava.com/oauth/deauthorize", { method: "POST", headers: { Authorization: `Bearer ${l.access_token}` } }).catch(() => {});
      await db(`strava_links?user_id=eq.${uid}`, { method: "DELETE" });
      return json({ ok: true });
    }
    return json({ error: "Neznámá akce" }, 400);
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
