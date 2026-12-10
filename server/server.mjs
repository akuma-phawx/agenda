// Agenda sync server: keeps one copy of the app's data in Postgres so every device can sync to it.
//
//   GET  /api/health              → { ok, db }                      (no key needed; used by DigitalOcean's health check)
//   GET  /api/state?since=N       → { version, updatedAt, state }   (204 if the server is still at version N)
//   PUT  /api/state               ← { base, state } → { version, updatedAt }
//                                   409 + the server copy if someone else saved since `base`
//   GET  /api/snapshots           → [{ id, version, savedAt, bytes }]  (hourly history, newest first)
//   GET  /api/snapshots/:id       → { version, savedAt, state }
//   POST /api/add                 ← { text: "gym tomorrow at 18:00" } → adds "💪 18:00 gym" (Siri / Shortcuts)
//   + notifications, calendar feed, daily email: see features.mjs
//
// Every /api call except /health needs `Authorization: Bearer <SYNC_TOKEN>`.
//
// Environment:
//   DATABASE_URL     Postgres connection string (App Platform: ${db.DATABASE_URL})
//   CA_CERT          the database's CA certificate (App Platform: ${db.CA_CERT}); verifies the TLS connection
//   SYNC_TOKEN       the sync key you type into the app (16+ characters)
//   ALLOWED_ORIGINS  optional, comma-separated: other sites allowed to sync (e.g. https://akuma-phawx.github.io)
//   PORT             default 8080
//   KEEP_SNAPSHOTS   how many hourly snapshots to keep (default 720 ≈ 30 days of hourly use)
//   APP_TZ           time zone for reminders, default Europe/Amsterdam
//   APP_URL          the app's address (App Platform: ${APP_URL}), used as the push contact
//   RESEND_API_KEY, EMAIL_TO, EMAIL_FROM, EMAIL_AT   optional daily email (features.mjs)

import http from 'node:http';
import crypto from 'node:crypto';
import pg from 'pg';
import { handleCalendar, handleFeatures, setupFeatures } from './features.mjs';
import { localNow } from './agenda.mjs';
import { parseQuick } from './quickadd.mjs';

const PORT = Number(process.env.PORT || 8080);
const TOKEN = process.env.SYNC_TOKEN || '';
const ORIGINS = (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);
const KEEP_SNAPSHOTS = Math.max(1, Number(process.env.KEEP_SNAPSHOTS || 720));
const SNAPSHOT_EVERY_MS = 60 * 60 * 1000;
const MAX_BODY = 20 * 1024 * 1024;

if (TOKEN.length < 16 || TOKEN.startsWith('CHANGE-ME')) {
  console.error('SYNC_TOKEN is missing, shorter than 16 characters, or still the placeholder from .do/app.yaml. Set your own key in the app settings.');
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is missing. Attach the database to the app (App Platform: ${db.DATABASE_URL}).');
  process.exit(1);
}

// ---------- database ----------

function poolConfig() {
  const url = new URL(process.env.DATABASE_URL);
  const mode = url.searchParams.get('sslmode');
  url.searchParams.delete('sslmode'); // TLS is configured below; pg's own sslmode parsing would override it
  const local = mode === 'disable' || ['localhost', '127.0.0.1', '::1'].includes(url.hostname);
  const ssl = process.env.CA_CERT
    ? { ca: process.env.CA_CERT, rejectUnauthorized: true } // verified against the cluster's own CA
    : local ? false : { rejectUnauthorized: false }; // still encrypted, not verified
  return { connectionString: url.toString(), ssl, max: 4, idleTimeoutMillis: 30_000 };
}

const pool = new pg.Pool(poolConfig());
pool.on('error', (e) => console.error('db pool error:', e.message));

async function migrate() {
  await pool.query(`
    create table if not exists agenda_state (
      id         int primary key default 1 check (id = 1),
      version    int not null default 0,
      updated_at timestamptz,
      data       jsonb
    );
    insert into agenda_state (id, version) values (1, 0) on conflict (id) do nothing;
    create table if not exists agenda_snapshots (
      id       bigserial primary key,
      version  int not null,
      saved_at timestamptz not null default now(),
      bytes    int not null,
      data     jsonb not null
    );
  `);
}

const current = async (db = pool) =>
  (await db.query('select version, updated_at, data from agenda_state where id = 1')).rows[0];

const asState = (row) => ({ version: row.version, updatedAt: row.updated_at, state: row.data });

// ---------- auth (with a brake on guessing) ----------

const tokenHash = crypto.createHash('sha256').update(TOKEN).digest();
const fails = new Map(); // ip → { n, first }
const clientIp = (req) =>
  String(req.headers['do-connecting-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();

function authorized(req) {
  const ip = clientIp(req);
  const f = fails.get(ip);
  if (f && Date.now() - f.first > 15 * 60_000) fails.delete(ip);
  if ((fails.get(ip)?.n ?? 0) >= 10) return 'blocked';
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  const given = crypto.createHash('sha256').update(m ? m[1].trim() : '').digest();
  if (m && crypto.timingSafeEqual(given, tokenHash)) return 'ok';
  const cur = fails.get(ip) ?? { n: 0, first: Date.now() };
  cur.n++;
  fails.set(ip, cur);
  return 'no';
}

// ---------- http ----------

function send(res, status, body) {
  res.statusCode = status;
  if (body === undefined) return res.end();
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(Object.assign(new Error('invalid JSON'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

function cors(req, res) {
  const origin = (req.headers.origin || '').replace(/\/+$/, '');
  if (origin && ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, PUT, POST, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '86400');
  }
}

/** Save a new version (inside a transaction that holds the row lock) + the hourly history snapshot. */
async function writeState(client, json) {
  const saved = (await client.query(
    'update agenda_state set version = version + 1, updated_at = now(), data = $1::jsonb where id = 1 returning version, updated_at',
    [json],
  )).rows[0];
  // Hourly history, so a bad sync can always be rolled back.
  const last = (await client.query('select saved_at from agenda_snapshots order by id desc limit 1')).rows[0];
  if (!last || Date.now() - new Date(last.saved_at).getTime() > SNAPSHOT_EVERY_MS) {
    await client.query('insert into agenda_snapshots (version, bytes, data) values ($1, $2, $3::jsonb)', [saved.version, Buffer.byteLength(json), json]);
    await client.query('delete from agenda_snapshots where id not in (select id from agenda_snapshots order by id desc limit $1)', [KEEP_SNAPSHOTS]);
  }
  return saved;
}

const DOW = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const spokenDay = (date, today) => {
  const d = new Date(date + 'T12:00:00Z');
  const name = `${DOW[(d.getUTCDay() + 6) % 7]} ${d.getUTCDate()} ${d.toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' })}`;
  const tomorrow = new Date(new Date(today + 'T12:00:00Z').getTime() + 86_400_000).toISOString().slice(0, 10);
  return date === today ? 'today' : date === tomorrow ? `tomorrow, ${name}` : name;
};

/**
 * POST /api/add  { text: "gym tomorrow at 18:00" } → puts "💪 18:00 gym" in the first free slot of that day.
 * Made for Siri / Shortcuts: the reply's `say` is a sentence to read out. Devices pick the change up on their next sync.
 */
async function quickAdd(req, res) {
  const body = await readJson(req);
  const input = String(body?.text ?? body?.input ?? '').trim().slice(0, 300);
  if (!input) return send(res, 400, { error: 'nothing to add', say: "I didn't catch what to add." });
  const now = localNow();
  const client = await pool.connect();
  try {
    await client.query('begin');
    const row = (await client.query('select version, data from agenda_state where id = 1 for update')).rows[0];
    const s = row?.data;
    if (!s?.days) { await client.query('rollback'); return send(res, 409, { error: 'no agenda yet', say: 'Your agenda is not on the server yet. Open the app and connect sync first.' }); }
    const history = Object.values(s.days).flatMap((d) => (d.slots || []).map((x) => x.text)).filter((x) => x && x.trim());
    const r = parseQuick(input, { today: now.date, nowMins: now.mins, history });
    if (!r.text) { await client.query('rollback'); return send(res, 400, { error: 'no item text', say: 'I heard when, but not what to add.' }); }
    const day = s.days[r.date] ?? { loc: '', kg: null, slots: Array.from({ length: 5 }, () => ({ text: '', status: 'free' })) };
    const j = day.slots.findIndex((x) => !x.text || !x.text.trim());
    if (j < 0) { await client.query('rollback'); return send(res, 409, { error: 'day is full', say: `${spokenDay(r.date, now.date)} is already full, all 5 slots are taken.` }); }
    day.slots[j] = { text: r.full, status: 'pending' };
    s.days[r.date] = day;
    const saved = await writeState(client, JSON.stringify(s));
    await client.query('commit');
    send(res, 200, { ok: true, date: r.date, text: r.full, version: saved.version, say: `Added ${r.time ? `${r.text} at ${r.time}` : r.text}, ${spokenDay(r.date, now.date)}.` });
  } catch (e) {
    await client.query('rollback').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

async function putState(req, res) {
  const body = await readJson(req);
  const base = Number(body?.base);
  const state = body?.state;
  if (!Number.isInteger(base) || base < 0 || !state || typeof state !== 'object' || Array.isArray(state) || typeof state.days !== 'object') {
    return send(res, 400, { error: 'expected { base: number, state: { days, … } }' });
  }
  const json = JSON.stringify(state);
  const client = await pool.connect();
  try {
    await client.query('begin');
    const row = (await client.query('select version, updated_at, data from agenda_state where id = 1 for update')).rows[0];
    if (row.version !== base) {
      await client.query('rollback');
      return send(res, 409, asState(row)); // someone saved in between: the app merges and tries again
    }
    const saved = await writeState(client, json);
    await client.query('commit');
    send(res, 200, { version: saved.version, updatedAt: saved.updated_at });
  } catch (e) {
    await client.query('rollback').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const path = url.pathname.replace(/\/+$/, '') || '/';
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  cors(req, res);

  if (req.method === 'OPTIONS') return send(res, 204);

  if (path === '/api/health' && req.method === 'GET') {
    try { await pool.query('select 1'); return send(res, 200, { ok: true, db: true }); }
    catch { return send(res, 503, { ok: false, db: false }); }
  }

  if (!path.startsWith('/api/')) return send(res, 404, { error: 'not found' });
  if (await handleCalendar(req, res, path, send)) return; // has its own token in the address

  const auth = authorized(req);
  if (auth === 'blocked') return send(res, 429, { error: 'too many wrong keys, try again in 15 minutes' });
  if (auth !== 'ok') return send(res, 401, { error: 'wrong sync key' });

  if (await handleFeatures(req, res, path, send, readJson)) return;

  if (path === '/api/state' && req.method === 'GET') {
    const row = await current();
    const since = url.searchParams.get('since');
    if (since !== null && Number(since) === row.version) return send(res, 204);
    return send(res, 200, asState(row));
  }
  if (path === '/api/state' && req.method === 'PUT') return putState(req, res);
  if (path === '/api/add' && req.method === 'POST') return quickAdd(req, res);

  if (path === '/api/snapshots' && req.method === 'GET') {
    const { rows } = await pool.query('select id, version, saved_at, bytes from agenda_snapshots order by id desc limit 200');
    return send(res, 200, rows.map((r) => ({ id: Number(r.id), version: r.version, savedAt: r.saved_at, bytes: r.bytes })));
  }
  const snap = /^\/api\/snapshots\/(\d+)$/.exec(path);
  if (snap && req.method === 'GET') {
    const r = (await pool.query('select version, saved_at, data from agenda_snapshots where id = $1', [snap[1]])).rows[0];
    return r ? send(res, 200, { version: r.version, savedAt: r.saved_at, state: r.data }) : send(res, 404, { error: 'no such snapshot' });
  }

  return send(res, 404, { error: 'not found' });
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    if (!e.status) console.error(req.method, req.url, e);
    if (!res.headersSent) send(res, e.status || 500, { error: e.status ? e.message : 'server error' });
  });
});

await migrate();
await setupFeatures(pool);
server.listen(PORT, () => console.log(`agenda sync server on :${PORT}`));

const stop = () => server.close(() => pool.end().then(() => process.exit(0)));
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
