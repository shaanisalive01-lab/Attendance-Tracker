// Accounts and sync through Supabase's REST API. No library; nothing is sent until a user signs in.
const SESSION = 'attendance-tracker/session';
const META = 'attendance-tracker/sync';

function role(key) {
  try { return JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role; } catch { return ''; }
}
export function isConfigured({ url, anonKey }) {
  return /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) && anonKey.length >= 30
    && !anonKey.startsWith('sb_secret_') && role(anonKey) !== 'service_role';
}

/** What to do with the two copies of the data: 'push', 'pull', 'conflict' (ask the user) or 'none'. */
export function syncDecision({ remoteAt, syncedAt, localChanged, hasLocal, otherUser = false }) {
  if (otherUser && hasLocal) return 'conflict';
  if (!remoteAt) return hasLocal ? 'push' : 'none';
  if (syncedAt === remoteAt) return localChanged ? 'push' : 'none';
  if (!syncedAt) return hasLocal ? 'conflict' : 'pull';
  return localChanged ? 'conflict' : 'pull';
}

export function fingerprint(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return `${text.length}:${h.toString(16)}`;
}

export function createCloud(config, storage = globalThis.localStorage) {
  const read = (k) => { try { return JSON.parse(storage.getItem(k)); } catch { return null; } };
  const write = (k, v) => (v ? storage.setItem(k, JSON.stringify(v)) : storage.removeItem(k));

  async function call(path, { method = 'GET', body, token, headers = {} } = {}) {
    const res = await fetch(config.url + path, {
      method,
      headers: { apikey: config.anonKey, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    const json = text ? JSON.parse(text) : null;
    if (!res.ok) throw Object.assign(new Error(json?.msg || json?.error_description || json?.message || `Server error ${res.status}`), { status: res.status });
    return json;
  }

  function keep(s) {
    if (!s?.access_token) return null;
    const session = { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: Date.now() + s.expires_in * 1000, user: { id: s.user.id, email: s.user.email } };
    write(SESSION, session);
    return session;
  }
  async function auth() {
    let s = read(SESSION);
    if (!s) throw new Error('Sign in first.');
    if (s.expires_at - Date.now() < 60000) s = keep(await call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: s.refresh_token } }));
    return s;
  }

  return {
    configured: isConfigured(config),
    user: () => read(SESSION)?.user || null,
    meta: () => read(META),
    setMeta: (m) => write(META, m),
    async signIn(email, password) { return keep(await call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } })); },
    /** Resolves to null when the project asks the user to confirm their email first. */
    async signUp(email, password) { return keep(await call('/auth/v1/signup', { method: 'POST', body: { email, password } })); },
    async signOut() {
      const s = read(SESSION);
      write(SESSION, null);
      if (s) await call('/auth/v1/logout', { method: 'POST', token: s.access_token }).catch(() => {});
    },
    async fetchRemote() {
      const s = await auth();
      const rows = await call(`/rest/v1/app_state?select=data,updated_at&user_id=eq.${s.user.id}`, { token: s.access_token });
      return rows[0] || null;
    },
    /** expectedAt is the version being replaced; the write is refused if another device saved in between. */
    async push(data, expectedAt) {
      const s = await auth();
      const headers = { Prefer: 'return=representation' };
      const rows = expectedAt
        ? await call(`/rest/v1/app_state?user_id=eq.${s.user.id}&updated_at=eq.${encodeURIComponent(expectedAt)}`, { method: 'PATCH', body: { data }, token: s.access_token, headers })
        : await call('/rest/v1/app_state', { method: 'POST', body: { data }, token: s.access_token, headers });
      if (!rows.length) throw new Error('Another device saved first. Sync again.');
      return rows[0].updated_at;
    },
    /** Sends only the fingerprint, so the server can say when the record existed. The photo stays on the phone. */
    async stampProof({ date, slotId, subject, hash }) {
      const s = await auth();
      const rows = await call('/rest/v1/proofs', { method: 'POST', token: s.access_token, headers: { Prefer: 'return=representation' }, body: { class_date: date, slot_id: slotId, subject, record_hash: hash } });
      return rows[0].created_at;
    },
  };
}
