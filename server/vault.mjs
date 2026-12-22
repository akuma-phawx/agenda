// Connections: the outside services this app is linked to (a mailbox, a DigitalOcean account, a site to watch…),
// added from the app itself instead of the hosting console. Each one's secret (token, app password) is
// encrypted before it's stored, with a key derived from SYNC_TOKEN, and never sent back to the app.
//
//   GET    /api/connections             → { catalog, items }          what can be connected + what is
//   POST   /api/connections             ← { kind, label?, config?, secret? }   tested first; saved only if it works
//   PUT    /api/connections/:id         ← { label?, config?, secret? }         (a missing secret keeps the old one)
//   POST   /api/connections/:id/test    → { item }
//   DELETE /api/connections/:id
//
// A feature registers its kind (fields, how to test it) with registerKind(), and reads its connections with
// connectionsOf(kind). Kinds may also come from environment variables (fromEnv), for people who prefer those.
//
// Changing SYNC_TOKEN makes the stored secrets unreadable: the app then asks for them again.

import crypto from 'node:crypto';

let pool;
let key = null;
const KINDS = new Map();
const listeners = new Set();

export async function setupVault(p, syncToken) {
  pool = p;
  key = Buffer.from(crypto.hkdfSync('sha256', syncToken, 'agenda-vault-v1', 'connections', 32));
  await pool.query(`
    create table if not exists agenda_connections (
      id         text primary key,
      kind       text not null,
      label      text not null,
      config     jsonb not null default '{}',
      secret     jsonb,
      status     jsonb,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
  `);
}

// ---------- encryption (AES-256-GCM) ----------

/** Encrypt a JSON value. `k` is only passed by tests. */
export function seal(value, k = key) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', k, iv);
  const data = Buffer.concat([c.update(JSON.stringify(value), 'utf8'), c.final()]);
  return { v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') };
}

/** Decrypt what seal() made. Returns null when it can't (wrong key, damaged). */
export function unseal(blob, k = key) {
  try {
    if (!blob || blob.v !== 1) return null;
    const d = crypto.createDecipheriv('aes-256-gcm', k, Buffer.from(blob.iv, 'base64'));
    d.setAuthTag(Buffer.from(blob.tag, 'base64'));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(blob.data, 'base64')), d.final()]).toString('utf8'));
  } catch { return null; }
}

// ---------- kinds ----------

/**
 * def: {
 *   kind, title, about,
 *   fields: [{ key, label, secret?, type?: 'text' | 'toggle', placeholder?, help?, optional?, def? }],
 *   steps?: string[]            how to get the token, shown in the app
 *   link?: { label, url }       where to get it
 *   test({ config, secret }) → { label?, detail }   throws an Error with a message for the user
 *   fromEnv?() → [{ label, config, secret }]        connections set with environment variables
 * }
 */
export function registerKind(def) { KINDS.set(def.kind, def); }

export function onConnectionsChanged(fn) { listeners.add(fn); }
const changed = (kind) => { for (const fn of listeners) { try { fn(kind); } catch (e) { console.error('connections:', e.message); } } };

const catalog = () => [...KINDS.values()].map(({ kind, title, about, fields, steps, link }) => ({ kind, title, about, fields, steps: steps || [], link: link || null }));

const publicItem = (r) => ({
  id: r.id, kind: r.kind, label: r.label, config: r.config || {}, status: r.status || null,
  locked: !!r.locked, env: !!r.env, createdAt: r.created_at || null,
});

/** Every connection of a kind, with its secret decrypted (server-side use only). Env ones come first. */
export async function connectionsOf(kind) {
  const out = [];
  const def = KINDS.get(kind);
  let n = 0;
  for (const e of def?.fromEnv?.() || []) out.push({ id: `env-${kind}${n++ ? `-${n}` : ''}`, kind, label: e.label, config: e.config || {}, secret: e.secret || {}, env: true });
  const { rows } = await pool.query('select * from agenda_connections where kind = $1 order by created_at', [kind]);
  for (const r of rows) {
    const secret = r.secret ? unseal(r.secret) : {};
    if (r.secret && !secret) continue; // unreadable (SYNC_TOKEN changed): shown as locked in the app
    out.push({ id: r.id, kind, label: r.label, config: r.config || {}, secret: secret || {} });
  }
  return out;
}

async function listAll() {
  const items = [];
  for (const def of KINDS.values()) {
    let n = 0;
    for (const e of def.fromEnv?.() || []) items.push(publicItem({ id: `env-${def.kind}${n++ ? `-${n}` : ''}`, kind: def.kind, label: e.label, config: e.config, env: true, status: { ok: true, detail: 'set with environment variables', at: null } }));
  }
  const { rows } = await pool.query('select * from agenda_connections order by created_at');
  for (const r of rows) items.push(publicItem({ ...r, locked: !!r.secret && !unseal(r.secret) }));
  return items;
}

const str = (v, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Keep only the fields the kind declares, split into plain config and secret. */
function pick(def, body, old = null) {
  const config = {}, secret = {};
  for (const f of def.fields) {
    const from = f.secret ? body.secret : body.config;
    let v = from?.[f.key];
    if (f.type === 'toggle') v = v == null ? (old?.config?.[f.key] ?? f.def ?? false) : !!v;
    else v = str(v, f.secret ? 4000 : 300);
    if (f.secret) {
      if (v) secret[f.key] = v;
      else if (old?.secret?.[f.key]) secret[f.key] = old.secret[f.key]; // not re-typed: keep the saved one
      else if (!f.optional) throw Object.assign(new Error(`${f.label} is needed`), { status: 400 });
    } else {
      if (v === '' && old && body.config?.[f.key] === undefined) v = old.config?.[f.key] ?? '';
      if (v === '' && f.def != null && f.type !== 'toggle') v = f.def;
      if (v === '' && !f.optional) throw Object.assign(new Error(`${f.label} is needed`), { status: 400 });
      config[f.key] = v;
    }
  }
  return { config, secret };
}

async function runTest(def, config, secret) {
  try {
    const r = await def.test({ config, secret });
    return { status: { ok: true, detail: str(r?.detail, 200) || 'connected', at: new Date().toISOString() }, label: str(r?.label, 80) };
  } catch (e) {
    return { status: { ok: false, detail: str(e?.message, 300) || 'could not connect', at: new Date().toISOString() }, label: '' };
  }
}

/** Remember how a connection is doing (shown in the app). */
export async function noteStatus(id, ok, detail) {
  if (id.startsWith('env-')) return;
  await pool.query('update agenda_connections set status = $2::jsonb where id = $1', [id, JSON.stringify({ ok, detail: str(detail, 300), at: new Date().toISOString() })]).catch(() => {});
}

// ---------- http ----------

/** Returns true when the request was a connections one (and has been answered). The sync key is already checked. */
export async function handleConnections(req, res, path, send, readJson) {
  if (!path.startsWith('/api/connections')) return false;

  if (path === '/api/connections' && req.method === 'GET') return send(res, 200, { catalog: catalog(), items: await listAll() }), true;

  if (path === '/api/connections' && req.method === 'POST') {
    const body = await readJson(req);
    const def = KINDS.get(body?.kind);
    if (!def) return send(res, 400, { error: 'unknown kind of connection' }), true;
    const { config, secret } = pick(def, body || {});
    const t = await runTest(def, config, secret);
    if (!t.status.ok) return send(res, 400, { error: t.status.detail }), true;
    const id = 'c_' + crypto.randomBytes(6).toString('hex');
    const label = str(body.label, 80) || t.label || def.title;
    await pool.query('insert into agenda_connections (id, kind, label, config, secret, status) values ($1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb)',
      [id, def.kind, label, JSON.stringify(config), Object.keys(secret).length ? JSON.stringify(seal(secret)) : null, JSON.stringify(t.status)]);
    console.log(`connections: added ${def.kind} "${label}"`);
    changed(def.kind);
    return send(res, 200, { item: publicItem({ id, kind: def.kind, label, config, status: t.status }) }), true;
  }

  const m = /^\/api\/connections\/([\w-]+)(\/test)?$/.exec(path);
  if (!m) return send(res, 404, { error: 'not found' }), true;
  if (m[1].startsWith('env-')) return send(res, 400, { error: 'this one is set with environment variables on the server: change it there' }), true;
  const row = (await pool.query('select * from agenda_connections where id = $1', [m[1]])).rows[0];
  if (!row) return send(res, 404, { error: 'no such connection' }), true;
  const def = KINDS.get(row.kind);

  if (req.method === 'DELETE' && !m[2]) {
    await pool.query('delete from agenda_connections where id = $1', [row.id]);
    console.log(`connections: removed ${row.kind} "${row.label}"`);
    changed(row.kind);
    return send(res, 200, { ok: true }), true;
  }
  if (!def) return send(res, 400, { error: 'this kind of connection is no longer supported' }), true;
  const oldSecret = row.secret ? unseal(row.secret) : {};

  if (req.method === 'POST' && m[2]) {
    if (row.secret && !oldSecret) return send(res, 400, { error: 'the saved secret can no longer be read (the sync key changed): enter it again' }), true;
    const t = await runTest(def, row.config || {}, oldSecret || {});
    await pool.query('update agenda_connections set status = $2::jsonb where id = $1', [row.id, JSON.stringify(t.status)]);
    return send(res, 200, { item: publicItem({ ...row, status: t.status }) }), true;
  }

  if (req.method === 'PUT' && !m[2]) {
    const body = (await readJson(req)) || {};
    const { config, secret } = pick(def, body, { config: row.config || {}, secret: oldSecret || {} });
    const t = await runTest(def, config, secret);
    if (!t.status.ok) return send(res, 400, { error: t.status.detail }), true;
    const label = str(body.label, 80) || row.label;
    await pool.query('update agenda_connections set label = $2, config = $3::jsonb, secret = $4::jsonb, status = $5::jsonb, updated_at = now() where id = $1',
      [row.id, label, JSON.stringify(config), Object.keys(secret).length ? JSON.stringify(seal(secret)) : null, JSON.stringify(t.status)]);
    changed(row.kind);
    return send(res, 200, { item: publicItem({ ...row, label, config, status: t.status }) }), true;
  }

  return send(res, 405, { error: 'method not allowed' }), true;
}
