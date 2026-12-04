// Gymapp – funkce "push": rozešle notifikaci na telefony (pozvánky, "Jsem v gymu", tituly týdne)
// a převádí krátké odkazy na TikTok na číslo videa (?tt=odkaz).
// Volá ji databáze (trigger v 6-upozorneni.sql). Bez knihoven, jen Web Crypto.
// V Supabase: Edge Functions → nová funkce "push" → vložit tento kód → Deploy,
// a v jejím nastavení vypnout "Verify JWT" (ochranu dělá tajný x-hook).

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const APP = "https://vqpdztcqyr-cell.github.io/Gymaap/";

const enc = new TextEncoder();
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(s + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
};
const cat = (...a: Uint8Array[]) => {
  const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0));
  let i = 0;
  for (const x of a) { o.set(x, i); i += x.length; }
  return o;
};
async function hmac(key: Uint8Array, data: Uint8Array) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, data));
}

async function db(path: string, init: RequestInit = {}) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  return r.status === 204 ? null : r.json();
}

// --- VAPID podpis (JWT ES256) ---
async function vapidAuth(endpoint: string, pub: string, priv: string, subject: string) {
  const p = unb64u(pub);
  const key = await crypto.subtle.importKey(
    "jwk",
    { kty: "EC", crv: "P-256", d: priv, x: b64u(p.slice(1, 33)), y: b64u(p.slice(33, 65)), ext: true },
    { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"],
  );
  const head = b64u(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const body = b64u(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(`${head}.${body}`)));
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${pub}`;
}

// --- šifrování zprávy (RFC 8291, aes128gcm) ---
export async function encrypt(payload: Uint8Array, p256dh: string, authSecret: string) {
  const ua = unb64u(p256dh), auth = unb64u(authSecret);
  const eph = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const as = new Uint8Array(await crypto.subtle.exportKey("raw", eph.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", ua, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, eph.privateKey, 256));
  const prkKey = await hmac(auth, shared);
  const ikm = await hmac(prkKey, cat(enc.encode("WebPush: info\0"), ua, as, new Uint8Array([1])));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, cat(enc.encode("Content-Encoding: aes128gcm\0"), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, cat(enc.encode("Content-Encoding: nonce\0"), new Uint8Array([1])))).slice(0, 12);
  const k = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, k, cat(payload, new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 16, 0]); // 4096
  return cat(salt, rs, new Uint8Array([as.length]), as, ct);
}

type Cfg = { vapid_public: string; vapid_private: string; hook_secret: string; subject: string };
type Sub = { id: string; user_id: string; endpoint: string; p256dh: string; auth: string };

async function send(cfg: Cfg, s: Sub, msg: Record<string, string>) {
  const body = await encrypt(enc.encode(JSON.stringify(msg)), s.p256dh, s.auth);
  const r = await fetch(s.endpoint, {
    method: "POST",
    headers: {
      Authorization: await vapidAuth(s.endpoint, cfg.vapid_public, cfg.vapid_private, cfg.subject),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: "86400",
      Urgency: "high",
    },
    body,
  });
  if (r.status === 404 || r.status === 410) await db(`push_subs?id=eq.${s.id}`, { method: "DELETE" });
  return r.status;
}

const when = (t: string) =>
  new Intl.DateTimeFormat("cs-CZ", { timeZone: "Europe/Prague", weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(t));
// vtipné přezdívky: GOOD pro ty, co chodí, BAD pro ty, co vynechávají
const GOOD = ["gym king", "sigma", "skibidi sigma", "real king", "ministr sýpání", "grznár junior"];
const BAD = ["maštizmrd", "plešatý zmrd", "skipman"];
const any = (a: string[]) => a[Math.floor(Math.random() * a.length)];
const cut = (t: string, n = 120) => (t && t.length > n ? t.slice(0, n - 1) + "…" : t || "");

// převod krátkého odkazu na TikTok (vm.tiktok.com/…) na číslo videa, aby šlo přehrát přímo v aplikaci
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET, OPTIONS" };
async function tiktokId(link: string) {
  const src = new URL(link);
  if (!/(^|\.)tiktok\.com$/.test(src.hostname)) return null;
  const pick = (t: string) => (t.match(/\/video\/(\d{8,})/) || [])[1] || null;
  let id = pick(src.pathname);
  if (id) return id;
  const r = await fetch(src.href, { redirect: "follow", headers: { "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)" } });
  id = pick(r.url);
  if (!id) id = pick(await r.text());
  return id;
}

// výchozí nastavení upozornění (každý si ho může změnit v Profilu → Upozornění na telefon)
const NOTIF_DEF: Record<string, boolean> = { invite: true, checkin: true, join: true, pending: true, titles: true, duel: false, post: false, reaction: false, comment: false };
// deno-lint-ignore no-explicit-any
const wants = (p: any, k: string) => { const n = p && p.prefs && p.prefs.notif; const v = n ? n[k] : undefined; return v === undefined ? NOTIF_DEF[k] !== false : !!v; };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  const tt = new URL(req.url).searchParams.get("tt");
  if (tt !== null) {
    try { return Response.json({ id: await tiktokId(tt) }, { headers: CORS }); }
    catch { return Response.json({ id: null }, { headers: CORS }); }
  }
  try {
    const [cfg] = (await db("push_config?id=eq.1&select=*")) as Cfg[];
    if (!cfg || req.headers.get("x-hook") !== cfg.hook_secret) return new Response("no", { status: 401 });
    const { table, record: r } = await req.json();

    const nick = async (id: string) => {
      const [p] = await db(`profiles?id=eq.${id}&select=nick`);
      return (p && p.nick) || "Někdo";
    };
    let to: string[] | "all" = [], author = "", kind = "", msg: Record<string, string> = {};
    // komunita jen v rámci vybraných posiloven
    type P = { id: string; nick: string; prefs: { gyms?: string[] } | null };
    let PR: P[] | null = null;
    const profsAll = async () => (PR = PR || ((await db("profiles?select=id,nick,prefs")) as P[]));
    const gymsOf = (p?: P) => (p && p.prefs && Array.isArray(p.prefs.gyms) ? p.prefs.gyms : []);
    const inGym = async (gid: string) => (await profsAll()).filter((p) => gymsOf(p).includes(gid)).map((p) => p.id);
    const sharing = async (uid: string) => { const ps = await profsAll(), mine = gymsOf(ps.find((p) => p.id === uid)); return ps.filter((p) => gymsOf(p).some((g) => mine.includes(g))).map((p) => p.id); };

    if (table === "posts") {
      author = r.user_id;
      const n = await nick(r.user_id);
      const url = APP + "#p-" + r.id; // klik otevře přímo tenhle příspěvek
      if (r.kind === "invite") {
        let gym = "", run = false;
        if (r.gym_id) { const [g] = await db(`gyms?id=eq.${encodeURIComponent(r.gym_id)}&select=*`); gym = g ? g.name : ""; run = !!g && g.kind === "run"; }
        const where = [gym, r.when_at ? when(r.when_at) : ""].filter(Boolean).join(" · ");
        kind = "invite";
        msg = { title: run ? (r.to_user ? `🏃 ${n} tě zve na společný běh` : `🏃 ${n} zve na společný běh`) : r.to_user ? `🏋️ ${n} tě zve na trénink` : `🏋️ ${n} zve na trénink`, body: [where, cut(r.text)].filter(Boolean).join("\n"), url, tag: "p-" + r.id };
        to = r.to_user ? [r.to_user] : (r.gym_id ? await inGym(r.gym_id) : await sharing(r.user_id)).filter((id) => id !== r.user_id);
      } else if (r.kind === "duel") {
        const x = r.extra || {};
        let mach = "";
        if (r.machine_id) { const [m] = await db(`machines?id=eq.${encodeURIComponent(r.machine_id)}&select=name`); mach = m ? m.name : ""; }
        kind = "duel";
        msg = { title: `⚔️ ${n} tě vyzval(a) na duel`, body: [mach, cut(r.text)].filter(Boolean).join("\n"), url, tag: "p-" + r.id };
        to = x.opponent ? [x.opponent] : [];
      } else {
        const x = r.extra || {};
        if (r.kind === "pr" && x.auto) return new Response("skip"); // automatické rekordy bez notifikace
        let mach = "";
        if (r.kind === "pr" && r.machine_id) { const [m] = await db(`machines?id=eq.${encodeURIComponent(r.machine_id)}&select=name`); mach = m ? m.name : ""; }
        const t: Record<string, string> = {
          photo: `📸 Nová fotka od ${n}`, meme: `😂 ${n} sdílí meme`, beforeafter: `⏳ ${n}: před a po`,
          challenge: `🔥 Výzva týdne od ${n}`, pr: `🏆 ${n} má nový rekord`, poll: `📊 ${n} se ptá`,
          run: `🏃 ${n} si dal(a) běh`,
        };
        const b = r.kind === "pr" && x.w != null ? `${mach} ${x.w} kg × ${x.r}${r.text ? "\n" + cut(r.text) : ""}`
          : r.kind === "run" && x.d ? `${(x.d / 1000).toFixed(2).replace(".", ",")} km${x.name ? " · " + cut(x.name, 60) : ""}` : cut(r.text);
        kind = "post";
        msg = { title: t[r.kind] || `Nový příspěvek od ${n}`, body: b, url, tag: "p-" + r.id };
        to = (r.kind === "run" && r.gym_id ? await inGym(r.gym_id) : await sharing(r.user_id)).filter((id) => id !== r.user_id);
      }
    } else if (table === "reactions") {
      const [p] = await db(`posts?id=eq.${encodeURIComponent(r.post_id)}&select=user_id,kind,text`);
      if (!p || p.user_id === r.user_id || String(r.kind).startsWith("v:")) return new Response("skip");
      author = r.user_id;
      const n = await nick(r.user_id);
      const t: Record<string, string> = {
        going: p.kind === "challenge" ? `🔥 ${n} bere tvou výzvu` : p.kind === "duel" ? `⚔️ ${n} přijal(a) tvůj duel` : `✅ ${n} jde na tvůj trénink`, notgoing: `❌ ${n} na trénink nejde`,
        like: p.kind === "challenge" ? `🔥 ${n} bere tvou výzvu` : `💪 ${n} dal(a) 💪 tvému příspěvku`,
      };
      const emo = String(r.kind || "").startsWith("e:") ? r.kind.slice(2) : "";
      kind = (r.kind === "going" || r.kind === "notgoing") && p.kind === "invite" ? "invite" : p.kind === "duel" && r.kind === "going" ? "duel" : "reaction";
      msg = { title: t[r.kind] || (emo ? `${n} reaguje ${emo}` : `${n} reagoval(a)`), body: cut(p.text, 80), url: APP + "#p-" + r.post_id, tag: "r-" + r.post_id };
      to = [p.user_id];
    } else if (table === "comments") {
      const [p] = await db(`posts?id=eq.${encodeURIComponent(r.post_id)}&select=user_id,to_user`);
      if (!p) return new Response("skip");
      author = r.user_id;
      const n = await nick(r.user_id);
      const others = (await db(`comments?post_id=eq.${encodeURIComponent(r.post_id)}&select=user_id`)).map((c: { user_id: string }) => c.user_id);
      const ids = new Set([p.user_id, ...others]);
      ids.delete(r.user_id);
      // u soukromé pozvánky jen ti dva
      to = [...ids].filter((id) => !p.to_user || id === p.user_id || id === p.to_user);
      kind = "comment";
      msg = { title: `💬 ${n} komentuje`, body: cut(r.text, 140), url: APP + "#p-" + r.post_id, tag: "c-" + r.post_id };
    } else if (table === "checkins") {
      author = r.user_id;
      const [hp] = await db(`profiles?id=eq.${r.user_id}&select=hidden`);
      if (hp && hp.hidden) return new Response("skip"); // Skrýt mě = neviditelný pro komunitu
      const n = await nick(r.user_id);
      let gym = "";
      if (r.gym_id) { const [g] = await db(`gyms?id=eq.${encodeURIComponent(r.gym_id)}&select=name`); gym = g ? g.name : ""; }
      if (r.join_to) { // "Přidám se": dostane to jen ten, za kým jde
        kind = "join";
        msg = { title: `🏃 ${n} se k tobě přidá`, body: gym ? `${gym} · už je na cestě 💪` : "Už je na cestě 💪", url: APP + "#komunita", tag: "chj-" + r.user_id };
        to = [r.join_to];
      } else {
      kind = "checkin";
      msg = { title: `📍 ${n} je teď v gymu, ${any(GOOD)} 💪`, body: gym ? `${gym} · přidáš se?` : "Přidáš se?", url: APP + "#komunita", tag: "ch-" + r.user_id };
      to = (r.gym_id ? await inGym(r.gym_id) : await sharing(r.user_id)).filter((id) => id !== r.user_id);
      }
    } else if (table === "pending_logs") {
      // společný trénink: kámoš mi zapsal výkon, čeká na potvrzení
      author = r.from_user;
      const n = await nick(r.from_user);
      let mach = "";
      if (r.machine_id) { const [m] = await db(`machines?id=eq.${encodeURIComponent(r.machine_id)}&select=name`); mach = m ? m.name : ""; }
      kind = "pending";
      msg = { title: `📝 ${n} ti zapsal(a) výkon ze společného tréninku`, body: `${mach ? mach + " · " : ""}Potvrď ho v aplikaci, jinak se ti nepočítá.`, url: APP + "#schvalit", tag: "pl-" + r.from_user };
      to = [r.to_user];
    } else if (table === "titles_runs") {
      // tituly minulého týdne (stejná pravidla jako v aplikaci v Komunitě)
      const iso = (d: Date) => d.toISOString().slice(0, 10);
      const today = new Date(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Prague" }).format(new Date()) + "T12:00:00Z");
      const mon = new Date(today); mon.setUTCDate(mon.getUTCDate() - ((mon.getUTCDay() + 6) % 7));
      const lwD = new Date(mon); lwD.setUTCDate(lwD.getUTCDate() - 7);
      const endD = new Date(lwD); endD.setUTCDate(endD.getUTCDate() + 6);
      const fromD = new Date(lwD); fromD.setUTCDate(fromD.getUTCDate() - 28);
      const lw = iso(lwD), end = iso(endD), from = iso(fromD);
      type W = { user_id: string; week: string; days: number; sets: number; leg_sets: number };
      const weeks = ((await db(`week_stats?select=*&week=gte.${from}`)) as W[]).map((x) => ({ ...x, week: String(x.week).slice(0, 10), days: +x.days, sets: +x.sets, leg_sets: +x.leg_sets }));
      const profs = await profsAll();
      const recs = (await db(`records?select=user_id&date=gte.${lw}&date=lte.${end}`)) as { user_id: string }[];
      const subsAll = (await db("push_subs?select=*")) as Sub[];
      const users = [...new Set(subsAll.map((x) => x.user_id))];
      const sent: unknown[] = [];
      for (const u of users) {
        if (!wants(profs.find((p) => p.id === u), "titles")) continue;
        const mem = new Set(await sharing(u));
        const nm = (id: string) => (mem.has(id) && (profs.find((p) => p.id === id) || { nick: "" }).nick) || "";
        const last = weeks.filter((x) => x.week === lw && nm(x.user_id));
        const lines: string[] = [];
        const rat = [...last].sort((a, b) => b.days - a.days || b.sets - a.sets)[0];
        if (rat && rat.days) lines.push(`🐀 Gym krysa: ${nm(rat.user_id)} (${rat.days}× v gymu) – ${any(GOOD)}`);
        const rc: Record<string, number> = {};
        for (const r of recs) if (nm(r.user_id)) rc[r.user_id] = (rc[r.user_id] || 0) + 1;
        const king = Object.entries(rc).sort((a, b) => b[1] - a[1])[0];
        if (king) lines.push(`👑 Král rekordů: ${nm(king[0])} (${king[1]}) – ${any(GOOD)}`);
        const skip = last.filter((x) => x.days >= 2 && x.leg_sets === 0).map((x) => nm(x.user_id));
        if (skip.length) lines.push(`🍗 Skipnul nohy: ${skip.join(", ")} – ${any(BAD)}`);
        const before = new Set(weeks.filter((x) => x.week < lw && x.week >= from).map((x) => x.user_id));
        const lazy = [...before].filter((id) => nm(id) && !last.some((x) => x.user_id === id)).map(nm);
        if (lazy.length) lines.push(`🛌 Gaučák: ${lazy.join(", ")} – ${any(BAD)}`);
        if (!lines.length) continue;
        const m = { title: "🏅 Tituly minulého týdne", body: lines.join("\n"), url: APP + "#komunita", tag: "titles-" + lw };
        for (const sb of subsAll.filter((x) => x.user_id === u)) sent.push(await send(cfg, sb, m).catch((e) => String(e)));
      }
      return Response.json({ sent });
    } else return new Response("skip");
    if (Array.isArray(to) && !to.length) return new Response("skip");
    // každý si v Profilu nastaví, co chce dostávat
    if (kind && Array.isArray(to)) { const ps = await profsAll(); to = to.filter((id) => wants(ps.find((p) => p.id === id), kind)); }
    if (Array.isArray(to) && !to.length) return new Response("skip");

    const q = to === "all" ? (author ? `push_subs?user_id=neq.${author}&select=*` : "push_subs?select=*") : `push_subs?user_id=in.(${to.join(",")})&select=*`;
    const subs = (await db(q)) as Sub[];
    const res = await Promise.allSettled(subs.map((s) => send(cfg, s, msg)));
    return Response.json({ sent: res.map((x) => (x.status === "fulfilled" ? x.value : String(x.reason))) });
  } catch (e) {
    console.error(e);
    return new Response(String(e), { status: 500 });
  }
});
