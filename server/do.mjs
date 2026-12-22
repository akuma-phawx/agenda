// Talking to the DigitalOcean API: reading (doGet) and, for the few actions the app can take, changing (doSend).
//
//   DO_API_URL   another API address (tests)

export const DO_API = (process.env.DO_API_URL || 'https://api.digitalocean.com').replace(/\/+$/, '');

export class DoError extends Error { constructor(status, message) { super(message); this.status = status; } }

const what = (path) => path.split('/').slice(2, 4).join(' ');

async function call(token, method, path, { params = {}, body } = {}) {
  const u = new URL(DO_API + path);
  for (const [k, v] of Object.entries(params)) if (v != null) u.searchParams.set(k, String(v));
  const write = method !== 'GET';
  let r;
  try {
    r = await fetch(u, {
      method,
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(write ? { 'Content-Type': 'application/json' } : {}) },
      ...(write ? { body: JSON.stringify(body ?? {}) } : {}),
      signal: AbortSignal.timeout(write ? 30_000 : 20_000),
    });
  } catch (e) { throw new DoError(0, e.name === 'TimeoutError' ? 'DigitalOcean took too long to answer' : "can't reach DigitalOcean"); }
  if (!r.ok) {
    let msg = '';
    try { msg = String((await r.json()).message || ''); } catch { /* not json */ }
    if (r.status === 401) msg = 'DigitalOcean did not accept this token';
    else if (r.status === 403) msg = write
      ? `this token is not allowed to change apps: it needs “update” for apps, or full access${msg ? ` (${msg})` : ''}`
      : `this token is not allowed to read ${what(path)}${msg ? ` (${msg})` : ''}`;
    else if (r.status === 429) msg = 'DigitalOcean says: too many requests, slow down';
    throw new DoError(r.status, msg || `DigitalOcean answered ${r.status}`);
  }
  if (r.status === 204) return {};
  try { return await r.json(); } catch { return {}; }
}

/** Read from DigitalOcean. */
export const doGet = (token, path, params = {}) => call(token, 'GET', path, { params });

/** Change something at DigitalOcean (only ever called for the short list of app actions in appops.mjs). */
export const doSend = (token, method, path, body = {}) => call(token, method, path, { body });
