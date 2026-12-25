// The real thing: Supabase's sign-in, the database functions and the admin server. No keys but the public one.
(function () {
  'use strict';
  const KEY = 'circles-admin';
  const fail = (code) => Object.assign(new Error(code), { code });

  window.AdminLive = function (config) {
    const base = config.url.replace(/\/+$/, '');
    // Kept for this tab only, so closing it signs you out.
    let session = null;
    try { session = JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch { session = null; }
    const keep = (s) => {
      session = s && s.access_token ? { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: Date.now() + (s.expires_in || 3600) * 1000 } : null;
      if (session) sessionStorage.setItem(KEY, JSON.stringify(session)); else sessionStorage.removeItem(KEY);
    };

    async function send(path, options = {}) {
      let res;
      try {
        res = await fetch(base + path, {
          method: options.method || 'POST',
          headers: { apikey: config.key, 'Content-Type': 'application/json', ...(options.open ? {} : { Authorization: `Bearer ${session ? session.access_token : ''}` }) },
          body: options.body === undefined ? undefined : JSON.stringify(options.body),
          signal: AbortSignal.timeout(20000),
        });
      } catch {
        throw fail('offline');
      }
      const data = await res.json().catch(() => null);
      return { status: res.status, ok: res.ok, data };
    }

    // One refresh at a time: the refresh key works once.
    let refreshing = null;
    async function fresh() {
      if (!session) throw fail('signed_out');
      if (session.expires_at - Date.now() > 60000) return;
      refreshing = refreshing || (async () => {
        const r = await send('/auth/v1/token?grant_type=refresh_token', { open: true, body: { refresh_token: session.refresh_token } });
        if (!r.ok) { keep(null); throw fail('signed_out'); }
        keep(r.data);
      })().finally(() => { refreshing = null; });
      await refreshing;
    }
    const known = (text) => Object.keys(window.AdminWords.errors).find((c) => new RegExp(`(^|[^a-z_])${c}($|[^a-z_])`).test(text));
    const check = (r) => {
      if (r.ok) return r.data;
      if (r.status === 401 && !known(JSON.stringify(r.data || ''))) { keep(null); throw fail('signed_out'); }
      throw fail(known(String((r.data && (r.data.message || r.data.error)) || '')) || 'failed');
    };

    const auth = async (path, options) => {
      const r = await send(path, options);
      if (r.status === 429) throw fail('too_many');
      return r;
    };
    return {
      sample: false,
      signedIn: () => !!session,
      async rpc(fn, args = {}) { await fresh(); return check(await send(`/rest/v1/rpc/${fn}`, { body: args })); },
      async server(body) { await fresh(); return check(await send('/functions/v1/admin', { body })); },
      async signIn(email, password) {
        const r = await auth('/auth/v1/token?grant_type=password', { open: true, body: { email, password } });
        if (!r.ok) throw fail('wrong_login');
        keep(r.data);
      },
      async signInWithCode(email, token) {
        const r = await auth('/auth/v1/verify', { open: true, body: { type: 'email', email, token } });
        if (!r.ok || !r.data || !r.data.access_token) throw fail('wrong_code');
        keep(r.data);
      },
      async setPassword(password) {
        await fresh();
        const r = await auth('/auth/v1/user', { method: 'PUT', body: { password } });
        // The same one as before is fine: they know it.
        if (!r.ok && !/same_password/.test(JSON.stringify(r.data || ''))) throw fail('weak_password');
      },
      // The second step they have, or a new one to set up: { id } or { id, qr, secret }.
      async secondStep() {
        await fresh();
        const me = check(await send('/auth/v1/user', { method: 'GET' }));
        const totp = (me.factors || []).filter((f) => f.factor_type === 'totp');
        const ready = totp.find((f) => f.status === 'verified');
        if (ready) return { id: ready.id };
        for (const f of totp) await send(`/auth/v1/factors/${f.id}`, { method: 'DELETE' });
        const made = check(await send('/auth/v1/factors', { body: { factor_type: 'totp', friendly_name: 'Circles admin', issuer: 'Circles admin' } }));
        const svg = String(made.totp.qr_code).replace(/^data:image\/svg\+xml;utf-?8,/, '');
        return { id: made.id, qr: `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`, secret: made.totp.secret };
      },
      async enterCode(id, code) {
        await fresh();
        const challenge = check(await auth(`/auth/v1/factors/${id}/challenge`, { body: {} }));
        const r = await auth(`/auth/v1/factors/${id}/verify`, { body: { challenge_id: challenge.id, code } });
        if (!r.ok) throw fail('wrong_code');
        keep(r.data);
      },
      async signOut() {
        if (session) await send('/auth/v1/logout?scope=local', {}).catch(() => {});
        keep(null);
      },
    };
  };
})();
