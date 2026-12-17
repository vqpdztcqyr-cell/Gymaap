// Gymapp – funkce "widget": pro widget na plochu iPhonu vrátí dnešní trénink a kolik tréninků zbývá v týdnu.
// V Supabase: Edge Functions → Deploy a new function → Via Editor → název "widget" → vložit tento kód → Deploy,
// pak v jejím nastavení (Details) vypnout "Verify JWT with legacy secret" a uložit.
// Volání: GET /functions/v1/widget?nick=Matyáš  (jen čte, nic nemění)

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CORS = { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };

async function db(path: string) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` } });
  if (!r.ok) throw new Error(`${path.split("?")[0]}: ${r.status} ${await r.text()}`);
  return await r.json();
}

// Dnešní datum a den v týdnu v Praze (1 = pondělí … 7 = neděle)
function prague() {
  const p: Record<string, string> = {};
  for (const x of new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Prague", year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" }).formatToParts(new Date())) p[x.type] = x.value;
  const today = `${p.year}-${p.month}-${p.day}`, dow = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(p.weekday) + 1;
  const d = new Date(today + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() - (dow - 1));
  return { today, dow, monday: d.toISOString().slice(0, 10) };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const nick = new URL(req.url).searchParams.get("nick") || "";
    // Přezdívka bez ohledu na velká písmena, mezery a háčky; když nesedí, vezme se první správce (autor aplikace)
    const norm = (x: string) => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
    const all = await db(`profiles?select=id,nick,prefs`);
    let prof = all.find((p: any) => norm(p.nick) === norm(nick)) || all.find((p: any) => norm(nick) && norm(p.nick).includes(norm(nick)));
    if (!prof) { try { const a = (await db(`admins?select=user_id&limit=1`))[0]; prof = a && all.find((p: any) => p.id === a.user_id); } catch (_) { /* bez práv na admins */ } }
    if (!prof) return new Response(JSON.stringify({ error: "Profil nenalezen" }), { status: 200, headers: CORS });
    const { today, dow, monday } = prague(), uid = prof.id;
    const mine = await db(`trainings?select=id,name,cats,days,source_id&user_id=eq.${uid}`);
    const srcIds = mine.map((t: any) => t.source_id).filter(Boolean);
    const src = srcIds.length ? await db(`trainings?select=id,name,cats&id=in.(${srcIds.map((x: string) => `"${x}"`).join(",")})`) : [];
    const name = (t: any) => { const o = src.find((s: any) => s.id === t.source_id) || t; return o.name || (o.cats || []).join(" + ") || "Trénink"; };
    const cats = (t: any) => (src.find((s: any) => s.id === t.source_id) || t).cats || [];
    const plan = mine.flatMap((t: any) => (t.days || []).map((d: number) => ({ dow: d, name: name(t), cats: cats(t) }))).sort((a: any, b: any) => a.dow - b.dow);
    const logs = await db(`logs?select=date&user_id=eq.${uid}&date=gte.${monday}`);
    let runs: any[] = [];
    try { runs = await db(`runs?select=date&user_id=eq.${uid}&date=gte.${monday}`); } catch (_) { /* bez Run clubu */ }
    const doneDays = [...new Set([...logs, ...runs].map((x: any) => x.date))].filter((d) => d <= today).sort();
    const goal = +(prof.prefs && prof.prefs.goal) || 3, done = doneDays.length;
    // Kdo je teď v gymu (check-in za poslední 2 h, v mých posilovnách) a pozvánky na trénink pro mě
    const myGyms: string[] = (prof.prefs && Array.isArray(prof.prefs.gyms)) ? prof.prefs.gyms : [];
    const nickOf = (id: string) => (all.find((p: any) => p.id === id) || {}).nick || "Někdo";
    let gyms: any[] = [], inGym: any[] = [], invites: any[] = [];
    try { gyms = await db(`gyms?select=id,name`); } catch (_) { /* bez práv */ }
    const gymName = (id: string) => (gyms.find((g: any) => g.id === id) || {}).name || "";
    try {
      const since = new Date(Date.now() - 2 * 3600e3).toISOString();
      const ch = await db(`checkins?select=user_id,gym_id,at,join_to&at=gte.${since}&order=at.desc`);
      inGym = ch.filter((c: any) => c.user_id !== uid && !c.join_to && (!myGyms.length || myGyms.includes(c.gym_id)))
        .slice(0, 12).map((c: any) => ({ nick: nickOf(c.user_id), gym: gymName(c.gym_id), at: c.at }));
    } catch (_) { /* bez Komunity+ */ }
    try {
      const old = new Date(Date.now() - 2 * 864e5).toISOString(), now = Date.now();
      const ps = await db(`posts?select=id,user_id,text,gym_id,when_at,to_user,created_at&kind=eq.invite&user_id=neq.${uid}&and=(or(to_user.eq.${uid},to_user.is.null),or(when_at.gte.${new Date(now - 6 * 3600e3).toISOString()},and(when_at.is.null,created_at.gte.${old})))&order=created_at.desc&limit=30`);
      const vis = ps.filter((p: any) => p.to_user === uid || !myGyms.length || myGyms.includes(p.gym_id));
      let answered = new Set<string>();
      if (vis.length) {
        const rs = await db(`reactions?select=post_id,kind&user_id=eq.${uid}&post_id=in.(${vis.map((p: any) => `"${p.id}"`).join(",")})`);
        answered = new Set(rs.filter((r: any) => r.kind === "going" || r.kind === "notgoing").map((r: any) => r.post_id));
      }
      invites = vis.filter((p: any) => !answered.has(p.id)).slice(0, 10).map((p: any) => ({ from: nickOf(p.user_id), gym: gymName(p.gym_id), when: p.when_at, text: String(p.text || "").slice(0, 80), private: !!p.to_user }));
    } catch (_) { /* bez Komunity */ }
    const out = { inGym, invites, nick: prof.nick, today, dow, goal, done, left: Math.max(0, goal - done), trainedToday: doneDays.includes(today), doneDays, plan, todayTraining: plan.filter((p: any) => p.dow === dow) };
    return new Response(JSON.stringify(out), { headers: CORS });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), { status: 500, headers: CORS });
  }
});
