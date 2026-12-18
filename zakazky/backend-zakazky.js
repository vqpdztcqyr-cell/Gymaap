/* Nahoď potisk – zakázky: napojení na Supabase (stejný projekt jako Gymapp).
   Aplikace mluví s daty přes window.zakBackend: db (collection / doc), přihlášení a odhlášení.
   Data jsou v tabulce zakazky_docs (viz supabase/40-zakazky.sql) a vidí je jen přihlášený majitel. */
(() => {
  const cfg = window.GYMAPP_CONFIG || {};
  if (!cfg.url || !cfg.anonKey || !window.supabase) { window.zakBackend = null; return; }
  const sb = window.supabase.createClient(cfg.url, cfg.anonKey, { auth: { persistSession: true, autoRefreshToken: true } });
  let me = null;
  const ready = sb.auth.getSession().then(({ data }) => { me = data.session ? data.session.user.id : null; }).catch(() => {});
  sb.auth.onAuthStateChange((_e, s) => { me = s ? s.user.id : null; });

  const listeners = {};
  const snap = rows => ({ docs: rows.map(r => ({ id: r.id, exists: true, data: () => r.data })) });
  async function refresh(col) {
    const ls = listeners[col] || [];
    if (!ls.length) return;
    try {
      await ready;
      if (!me) throw new Error('nepřihlášen');
      const { data, error } = await sb.from('zakazky_docs').select('id,data').eq('col', col);
      if (error) throw error;
      ls.forEach(l => l.next(snap(data)));
    } catch (e) { ls.forEach(l => l.error && l.error(e)); }
  }
  const refreshAll = () => Object.keys(listeners).forEach(refresh);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshAll(); });
  setInterval(() => { if (!document.hidden) refreshAll(); }, 60000);

  const db = {
    collection(col) {
      return { onSnapshot(next, error) { (listeners[col] = listeners[col] || []).push({ next, error }); refresh(col); return () => { listeners[col] = listeners[col].filter(l => l.next !== next); }; } };
    },
    doc(path) {
      const [col, id] = path.split('/');
      return {
        async set(data) {
          const { error } = await sb.from('zakazky_docs').upsert({ id, col, user_id: me, data, updated_at: new Date().toISOString() });
          if (error) throw error; refresh(col);
        },
        async update(part) {
          const { data: cur, error: e1 } = await sb.from('zakazky_docs').select('data').eq('id', id).maybeSingle();
          if (e1) throw e1;
          await this.set({ ...((cur && cur.data) || {}), ...part });
        },
        async delete() { const { error } = await sb.from('zakazky_docs').delete().eq('id', id); if (error) throw error; refresh(col); },
      };
    },
  };

  window.zakBackend = {
    db,
    async me() { await ready; return me; },
    async email() { const { data } = await sb.auth.getUser(); return data && data.user ? data.user.email : ''; },
    async signIn(email, password) { const { error } = await sb.auth.signInWithPassword({ email, password }); if (error) throw error; await ready; const { data } = await sb.auth.getSession(); me = data.session ? data.session.user.id : null; },
    async signOut() { await sb.auth.signOut(); me = null; },
  };
})();
