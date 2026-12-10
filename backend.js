/* Gymapp: napojení na Supabase.
   Aplikace (index.html) mluví s daty přes malé rozhraní db / assets / user.
   Tady se to rozhraní překládá na tabulky a úložiště v Supabase. */
(() => {
  const cfg = window.GYMAPP_CONFIG || {};
  if (!cfg.url || !cfg.anonKey || !window.supabase) return;
  const sb = window.supabase.createClient(cfg.url, cfg.anonKey, { auth: { persistSession: true, autoRefreshToken: true } });
  let me = null;
  const ready = sb.auth.getSession().then(({ data }) => { me = data.session ? data.session.user.id : null; }).catch(() => {});

  /* ---------- převod polí aplikace <-> sloupců v databázi ---------- */
  const TABLES = {
    gyms: { createdBy: 'created_by', kind: 'kind', name: 'name', city: 'city', unit: 'unit', note: 'note', logoId: 'logo_path', logoUrl: 'logo_url', createdAt: 'created_at', updatedAt: 'updated_at' },
    machines: { createdBy: 'created_by', kind: 'kind', gymId: 'gym_id', name: 'name', category: 'category', muscles: 'muscles', grips: 'grips', load: 'load', step: 'step', base: 'base', place: 'place', seat: 'seat', note: 'note', cats: 'cats', gyms: 'gyms', estimated: 'estimated', photoId: 'photo_path', photoUrl: 'photo_url', videoUrl: 'video_url', createdAt: 'created_at', updatedAt: 'updated_at' },
    logs: { machineId: 'machine_id', gymId: 'gym_id', date: 'date', grip: 'grip', sets: 'sets', drop: 'drop_set', note: 'note', createdAt: 'created_at', updatedAt: 'updated_at' },
    plans: { name: 'name', gymId: 'gym_id', machineIds: 'machine_ids', updatedAt: 'updated_at' },
    trainings: { userId: 'user_id', gymId: 'gym_id', name: 'name', cats: 'cats', days: 'days', machineIds: 'machine_ids', public: 'public', tags: 'tags', sourceId: 'source_id', createdAt: 'created_at', updatedAt: 'updated_at' },
    posts: { userId: 'user_id', kind: 'kind', text: 'text', gymId: 'gym_id', machineId: 'machine_id', whenAt: 'when_at', toUser: 'to_user', photoId: 'photo_path', photoUrl: 'photo_url', photo2Id: 'photo2_path', photo2Url: 'photo2_url', extra: 'extra', createdAt: 'created_at', updatedAt: 'updated_at' },
    reactions: { postId: 'post_id', userId: 'user_id', kind: 'kind', createdAt: 'created_at' },
    comments: { postId: 'post_id', userId: 'user_id', text: 'text', createdAt: 'created_at' },
    checkins: { userId: 'user_id', gymId: 'gym_id', at: 'at', joinTo: 'join_to' },
    profiles: { nick: 'nick', bio: 'bio', photoId: 'photo_path', photoUrl: 'photo_url', hidden: 'hidden', prefs: 'prefs', updatedAt: 'updated_at' },
  };
  const toRow = (t, d) => { const m = TABLES[t], r = {}; for (const k in m) if (d[k] !== undefined && k !== 'createdBy') r[m[k]] = d[k] === '' && (k === 'step' || k === 'base') ? null : d[k]; return r; };
  const fromRow = (t, r) => { const m = TABLES[t], d = {}; for (const k in m) if (r[m[k]] !== undefined && r[m[k]] !== null) d[k] = r[m[k]]; if (t === 'plans') d.type = 'plan'; for (const k of ['step', 'base']) if (d[k] != null) d[k] = Number(d[k]); return d; };

  /* ---------- napodobení "kolekcí" s živým odběrem ---------- */
  const listeners = {};            // klíč -> [fn]
  const keyOf = (path) => {
    if (path === 'gyms' || path === 'machines' || path === 'profiles' || path === 'prs' || path === 'trainings' || path === 'posts' || path === 'reactions' || path === 'comments' || path === 'checkins') return path;
    if (/^logs\/[^/]+\/entries$/.test(path)) return 'logs';
    if (/^data\/users\/[^/]+$/.test(path)) return 'plans';
    return null;
  };
  const snap = (docs) => ({ docs: docs.map(([id, data]) => ({ id, exists: true, data: () => data })), size: docs.length, empty: !docs.length, docChanges: () => [] });
  async function fetchKey(k) {
    if (k === 'posts') {
      const { data, error } = await sb.from('posts').select('*').order('created_at', { ascending: false }).limit(200); if (error) throw error;
      return data.map(r => [r.id, fromRow(k, r)]);
    }
    if (k === 'comments') {
      const { data, error } = await sb.from('comments').select('*').order('created_at', { ascending: true }).limit(1000); if (error) throw error;
      return data.map(r => [r.id, fromRow(k, r)]);
    }
    if (k === 'checkins') {
      const { data, error } = await sb.from('checkins').select('*').gte('at', new Date(Date.now() - 3 * 3600e3).toISOString()); if (error) throw error;
      return data.map(r => [r.id, fromRow(k, r)]);
    }
    if (k === 'gyms' || k === 'machines' || k === 'profiles' || k === 'trainings' || k === 'reactions') {
      const { data, error } = await sb.from(k).select('*'); if (error) throw error;
      return data.map(r => [r.id, fromRow(k, r)]);
    }
    if (k === 'logs' || k === 'plans') {
      if (!me) return [];
      const { data, error } = await sb.from(k).select('*').eq('user_id', me); if (error) throw error;
      return data.map(r => [r.id, fromRow(k, r)]);
    }
    if (k === 'prs') {
      const [rec, act, pro, rg] = await Promise.all([sb.from('records').select('*'), sb.from('activity').select('*'), sb.from('profiles').select('id,hidden'), sb.from('records_gym').select('*')]);
      if (rec.error) throw rec.error;
      const by = {};
      const get = id => (by[id] = by[id] || { best: {}, bg: rg.error ? null : {}, days: [], hidden: false });
      if (!rg.error) for (const r of rg.data || []) get(r.user_id).bg[r.machine_id + '|' + (r.grip || '') + '|' + r.gym_id] = { w: Number(r.w), r: r.r, e1: Number(r.e1), date: r.date, grip: r.grip || '' };
      for (const r of rec.data) get(r.user_id).best[r.machine_id + '|' + (r.grip || '')] = { w: Number(r.w), r: r.r, e1: Number(r.e1), date: r.date, grip: r.grip || '' };
      for (const a of (act.data || [])) get(a.user_id).days = a.days || [];
      for (const p of (pro.data || [])) if (by[p.id]) by[p.id].hidden = !!p.hidden;
      if (me && by[me] === undefined) { const mine = (pro.data || []).find(p => p.id === me); if (mine && mine.hidden) get(me).hidden = true; }
      return Object.entries(by);
    }
    return [];
  }
  async function refresh(k, err) {
    try { const docs = await fetchKey(k); (listeners[k] || []).forEach(l => l.next(snap(docs))); }
    catch (e) { (listeners[k] || []).forEach(l => l.error && l.error({ code: 'unavailable', message: String(e.message || e) })); }
  }
  const refreshAll = () => Object.keys(listeners).forEach(k => refresh(k));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshAll(); });
  setInterval(() => { if (!document.hidden) refreshAll(); }, 60000);

  function collection(path) {
    const k = keyOf(path);
    return {
      path,
      onSnapshot(next, error) { if (!k) return () => {}; (listeners[k] = listeners[k] || []).push({ next, error }); refresh(k); return () => { listeners[k] = (listeners[k] || []).filter(l => l.next !== next); }; },
    };
  }
  function doc(path) {
    const parts = path.split('/'), id = parts[parts.length - 1], k = keyOf(parts.slice(0, -1).join('/'));
    return {
      id, path,
      async get() { const docs = await fetchKey(k); const f = docs.find(d => d[0] === id); return { id, exists: !!f, data: () => f && f[1] }; },
      async set(data) {
        if (k === 'prs') { // z "rekordů" se ukládá jen přepínač Skrýt mě
          const { error } = await sb.from('profiles').upsert({ id: me, hidden: !!data.hidden, updated_at: new Date().toISOString() }); if (error) throw error; refresh('profiles');
          refresh('prs'); return;
        }
        const row = { id, ...toRow(k, data) };
        if (k === 'logs' || k === 'plans' || k === 'trainings' || k === 'posts' || k === 'reactions' || k === 'comments' || k === 'checkins') row.user_id = me;
        let { error } = await sb.from(k).upsert(row);
        // starší databáze bez sloupce cats (9-vice-partii.sql ještě nespuštěn): ulož bez něj
        if (error && k === 'machines' && 'cats' in row && /cats/.test(error.message || '')) { delete row.cats; ({ error } = await sb.from(k).upsert(row)); }
        if (error && k === 'machines' && 'gyms' in row && /gyms/.test(error.message || '')) { if ((row.gyms || []).length) throw new Error('V databázi chybí 31-stroj-ve-vice-gymech.sql'); delete row.gyms; ({ error } = await sb.from(k).upsert(row)); }
        if (error && k === 'machines' && 'video_url' in row && /video_url/.test(error.message || '')) { if (row.video_url) throw new Error('V databázi chybí 27-aktivita-videa-upozorneni.sql'); delete row.video_url; ({ error } = await sb.from(k).upsert(row)); }
        // starší databáze bez sloupce prefs (11-moje.sql ještě nespuštěn): výběr zůstane jen v telefonu
        if (error && k === 'trainings' && 'tags' in row && /tags/.test(error.message || '')) { delete row.tags; ({ error } = await sb.from(k).upsert(row)); }
        if (error && k === 'profiles' && 'prefs' in row && /prefs/.test(error.message || '')) { delete row.prefs; if (Object.keys(row).length > 1) ({ error } = await sb.from(k).upsert(row)); else error = null; }
        if (error) throw error;
        refresh(k); if (k === 'logs' || k === 'profiles') refresh('prs');
        // změna vybraných posiloven: znovu načíst komunitu (databáze ukazuje jen lidi z mých posiloven)
        if (k === 'profiles' && 'prefs' in row) ['posts', 'comments', 'checkins', 'reactions'].forEach(x => refresh(x));
      },
      async update(data) { return this.set(data); },
      async delete() { const { error } = await sb.from(k).delete().eq('id', id); if (error) throw error; refresh(k); if (k === 'logs') refresh('prs'); },
    };
  }
  const db = { collection, doc };

  /* ---------- fotky ---------- */
  const assets = {
    async upload(blob, opt) {
      const type = (opt && opt.type) || blob.type || 'image/jpeg';
      const ext = { 'image/png': 'png', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm' }[type] || (type.startsWith('video/') ? 'mp4' : 'jpg');
      const path = me + '/' + crypto.randomUUID() + '.' + ext;
      const { error } = await sb.storage.from('photos').upload(path, blob, { contentType: type, cacheControl: '31536000' });
      if (error) throw error;
      return { id: path, url: sb.storage.from('photos').getPublicUrl(path).data.publicUrl };
    },
    async delete(path) { if (!path || !me || !String(path).startsWith(me + '/')) return { deleted: false }; await sb.storage.from('photos').remove([path]); return { deleted: true }; },
  };

  /* ---------- přihlášený uživatel ---------- */
  const user = {
    async id() { return me; },
    async can() { return !!me; },
    async canEdit() { return !!me; },
    async isOwner() { return false; },
    async profiles() { return {}; },
  };

  /* ---------- souhrny pro komunitu (Big 3, odznaky, tituly, duely) ---------- */
  async function stats() {
    const q = async (t) => { const { data, error } = await sb.from(t).select('*'); if (error) throw error; return data || []; };
    const [big3, users, weeks, duels, weeksG, wt] = await Promise.all([q('big3'), q('user_stats'), q('week_stats'), q('duel_results'), q('week_stats_gym').catch(() => null), q('week_titles_gym').catch(() => null)]);
    return { big3, users, weeks, duels, weeksG, wt };
  }

  /* ---------- admin (práva hlídá databáze, tohle jen volá) ---------- */
  const admin = {
    async status() {
      await ready; if (!me) return {};
      const [a, b, l] = await Promise.all([sb.from('admins').select('user_id').eq('user_id', me), sb.from('banned').select('user_id').eq('user_id', me), sb.from('locked_users').select('gyms').eq('user_id', me)]);
      let owner = false; try { const o = await sb.rpc('is_owner'); owner = !o.error && !!o.data; } catch (e) {}
      /* locked = člen smí jen do vybraných posiloven (32-jen-skp-judo.sql); bez tabulky prostě null */
      return { admin: !!(a.data && a.data.length), banned: !!(b.data && b.data.length), owner, locked: !l.error && l.data && l.data.length ? (l.data[0].gyms || []) : null };
    },
    async load() {
      const [au, bn, ad, hr, lk] = await Promise.all([
        sb.from('audit').select('*').order('at', { ascending: false }).limit(150),
        sb.from('banned').select('*'), sb.from('admins').select('user_id'), sb.from('hidden_records').select('*').order('at', { ascending: false }),
        sb.from('locked_users').select('*'),
      ]);
      if (au.error) throw au.error;
      const locked = {}; for (const x of (lk.error ? [] : lk.data || [])) locked[x.user_id] = x.gyms || [];
      return { audit: au.data || [], banned: (bn.data || []).map(x => x.user_id), admins: (ad.data || []).map(x => x.user_id), hidden: hr.data || [], locked };
    },
    async undo(a) {
      const t = sb.from(a.tbl);
      const r = a.action === 'insert' ? await t.delete().eq('id', a.row_id) : a.action === 'update' ? await t.update(a.old).eq('id', a.row_id) : await t.insert(a.old);
      if (r.error) throw r.error;
      const k = a.tbl === 'profiles' ? 'profiles' : a.tbl; refresh(k); if (a.tbl === 'machines') refresh('prs');
    },
    async admins() { const { data, error } = await sb.from('admins').select('*'); if (error) throw error; return data || []; },
    async setAdmin(u, make) { const { error } = await sb.rpc('set_admin', { u, make }); if (error) throw error; },
    async merge(dup, tgt) {
      const { data, error } = await sb.rpc('merge_machines', { dup, tgt }); if (error) throw error;
      ['machines', 'logs', 'trainings', 'posts', 'profiles'].forEach(k => refresh(k)); refresh('prs'); return data;
    },
    async ban(uid, on) {
      const r = on ? await sb.from('banned').upsert({ user_id: uid }) : await sb.from('banned').delete().eq('user_id', uid);
      if (r.error) throw r.error;
    },
    /* posilovny, kam člen smí (prázdné = bez omezení) */
    async lock(uid, gyms) {
      const r = gyms && gyms.length ? await sb.from('locked_users').upsert({ user_id: uid, gyms }) : await sb.from('locked_users').delete().eq('user_id', uid);
      if (r.error) throw r.error; refresh('profiles');
    },
    async hideRecord(uid, mid, grip, on) {
      const r = on ? await sb.from('hidden_records').upsert({ user_id: uid, machine_id: mid, grip: grip || '' }) : await sb.from('hidden_records').delete().eq('user_id', uid).eq('machine_id', mid).eq('grip', grip || '');
      if (r.error) throw r.error; refresh('prs');
    },
  };

  /* ---------- Pedálové peklo: Airbike liga ---------- */
  /* společný trénink: výkony zapsané za kámoše čekají na jeho potvrzení */
  const P = { id: 'id', fromUser: 'from_user', toUser: 'to_user', machineId: 'machine_id', gymId: 'gym_id', date: 'date', grip: 'grip', sets: 'sets', note: 'note', createdAt: 'created_at' };
  const pend = {
    async list() {
      if (!me) return [];
      const { data, error } = await sb.from('pending_logs').select('*').or(`to_user.eq.${me},from_user.eq.${me}`).order('created_at'); if (error) throw error;
      return data.map(r => { const d = {}; for (const k in P) if (r[P[k]] != null) d[k] = r[P[k]]; return d; });
    },
    async add(d) {
      const row = { from_user: me }; for (const k in P) if (d[k] !== undefined && k !== 'fromUser') row[P[k]] = d[k];
      const { error } = await sb.from('pending_logs').insert(row); if (error) throw error;
    },
    async del(id) { const { error } = await sb.from('pending_logs').delete().eq('id', id); if (error) throw error; },
    async memberLogs(u, since) { const { data, error } = await sb.rpc('member_logs', { u, since }); if (error) throw error; return (data || []).map(r => ({ machineId: r.machine_id, gymId: r.gym_id, grip: r.grip || '', sets: r.sets || [], date: r.date, createdAt: r.created_at })); },
    async last(u, mid) { const { data, error } = await sb.rpc('partner_last', { u, mid }); if (error) throw error; return (data || []).map(r => ({ grip: r.grip || '', sets: r.sets || [], date: r.date })); },
  };
  const ab = {
    async load() {
      await ready;
      const q = (t, o) => { let x = sb.from(t).select('*'); if (o) x = x.order(o); return x; };
      const [ri, ro, re, se] = await Promise.all([q('ab_riders', 'name'), q('ab_rounds', 'date'), q('ab_results'), q('ab_settings')]);
      for (const r of [ri, ro, re]) if (r.error) throw r.error;
      return { riders: ri.data || [], rounds: ro.data || [], results: re.data || [], settings: (se.data && se.data[0]) || { points: [10, 8, 6, 5, 4, 3, 2, 1], pr_bonus: 5 } };
    },
    async changes() { const { data, error } = await sb.from('ab_changes').select('*').order('at', { ascending: false }).limit(200); if (error) throw error; return data || []; },
    async save(t, row) {
      const now = new Date().toISOString(), r = { ...row, updated_at: now };
      const { data, error } = row.id ? await sb.from(t).update(r).eq('id', row.id).select().single() : await sb.from(t).insert(r).select().single();
      if (error) throw error; return data;
    },
    async del(t, id) { const { error } = await sb.from(t).delete().eq('id', id); if (error) throw error; },
  };

  window.gymBackend = {
    sb, admin, stats, ab, pend, refresh,
    async use(name) {
      await ready;
      if (name === 'db') return db;
      if (name === 'assets') return me ? assets : null;
      if (name === 'user') return me ? user : null;
      return null;
    },
    async signIn(email, password, register, nick) {
      if (register) {
        const { data, error } = await sb.auth.signUp({ email, password });
        if (error) throw error;
        if (!data.session) throw { message: 'confirm' };
        me = data.session.user.id;
        await sb.from('profiles').upsert({ id: me, nick: nick || '', updated_at: new Date().toISOString() });
      } else {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
    },
    async signOut() { await sb.auth.signOut(); },
    errText(e) {
      const m = String((e && e.message) || e || '');
      if (m === 'confirm') return 'Účet je vytvořený, ale je potřeba ho potvrdit v e-mailu.';
      if (/Invalid login/i.test(m)) return 'Špatný e-mail nebo heslo.';
      if (/already registered/i.test(m)) return 'Tenhle e-mail už má účet. Přihlas se.';
      if (/Password should be/i.test(m)) return 'Heslo musí mít aspoň 6 znaků.';
      if (/rate limit/i.test(m)) return 'Moc pokusů najednou. Zkus to za chvíli.';
      return 'Nepovedlo se: ' + m;
    },
  };
})();
