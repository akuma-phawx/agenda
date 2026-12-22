// Mission control: the state of your own apps, in one place.
//
// Sources (added in the app under settings → connections, see vault.mjs):
//   - a DigitalOcean account (API token)  → every App Platform app in it: live or not, deploys, CPU and memory
//   - any web address ("monitor")         → uptime and speed, for things hosted anywhere
//
//   GET  /api/apps[?fresh=1]         → { at, apps, accounts, databases, balance }
//   GET  /api/apps/:id               → one app in detail: recent deploys, CPU / memory, a day of checks
//   GET  /api/apps/:id/logs?type=    → the end of the build / deploy / run log (for Nova: "why did it fail?")
//   (acting on an app, redeploy / restart / cancel / roll back, lives in appops.mjs)
//   PUT  /api/apps/prefs             ← { hidden: [ids] }
//
// The server looks at DigitalOcean every 2 minutes and pings every app's address every 5 minutes. It sends a
// notification (to devices that want them) when a deploy fails or goes live, and when an app goes down or comes back.
//
// Environment (all optional):
//   DO_API_TOKEN            a DigitalOcean token, instead of adding it in the app (DO_ACTIONS=on lets the app act with it)
//   DO_API_URL              another API address (tests)
//   MONITOR_ALLOW_PRIVATE   '1' lets monitors point at private addresses (tests, a home network)

import dns from 'node:dns/promises';
import net from 'node:net';
import { kv } from './kv.mjs';
import { connectionsOf, noteStatus, onConnectionsChanged, registerKind } from './vault.mjs';
import { doGet } from './do.mjs';
import { diagnose } from './why.mjs';

const ALLOW_PRIVATE = process.env.MONITOR_ALLOW_PRIVATE === '1';
const LIST_EVERY = Number(process.env.APPS_LIST_EVERY_MS) || 2 * 60_000; // (the two _MS settings are for tests)
const CHECK_EVERY = Number(process.env.APPS_CHECK_EVERY_MS) || 5 * 60_000;
const KEEP_DAYS = 31;
const DOWN_AFTER = 2; // failed checks in a row before an app counts as down
const BUCKETS = 48; // the last 24 hours in half-hour steps

let pool;
let notify = async () => 0; // set in setupApps (features.mjs → push notifications)

// ---------- DigitalOcean ----------

const PHASE = {
  ACTIVE: 'live', ERROR: 'failed', CANCELED: 'canceled', SUPERSEDED: 'replaced',
  PENDING_BUILD: 'queued', BUILDING: 'building', PENDING_DEPLOY: 'queued', DEPLOYING: 'deploying', UNKNOWN: 'unknown',
};
const secsBetween = (a, b) => { const n = (new Date(b) - new Date(a)) / 1000; return Number.isFinite(n) && n > 0 && n < 6 * 3600 ? Math.round(n) : null; };
const cut = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

/** A deployment as the app shows it. */
export function deployOf(d) {
  if (!d?.id) return null;
  const parts = [...(d.services || []), ...(d.static_sites || []), ...(d.workers || []), ...(d.jobs || []), ...(d.functions || [])];
  const push = d.cause_details?.git_push || {};
  const commit = parts.find((c) => c?.source_commit_hash)?.source_commit_hash || push.commit_sha || '';
  const p = d.progress || {};
  const flat = (steps) => (steps || []).flatMap((s) => [s, ...flat(s.steps)]);
  const steps = flat(p.steps);
  const failed = steps.filter((s) => s.status === 'ERROR').pop();
  const phase = PHASE[d.phase] || String(d.phase || 'unknown').toLowerCase();
  const done = ['live', 'failed', 'canceled', 'replaced'].includes(phase);
  return {
    id: d.id, phase,
    cause: cut(d.cause, 140),
    message: cut(String(push.commit_message || '').split('\n')[0], 140),
    author: cut(push.commit_author || push.username || '', 60),
    commit: String(commit).slice(0, 7),
    at: d.created_at || null,
    endedAt: done ? d.updated_at || d.phase_last_updated_at || null : null,
    took: done ? secsBetween(d.created_at, d.updated_at || d.phase_last_updated_at) : null,
    steps: p.total_steps ? { done: p.success_steps || 0, total: p.total_steps, now: steps.filter((s) => s.status === 'RUNNING').pop()?.name || null } : null,
    failedAt: failed ? cut(`${failed.component_name ? `${failed.component_name}: ` : ''}${failed.reason?.message || failed.message_base || `the ${failed.name} step failed`}`, 160) : null,
  };
}

const KINDS = [['services', 'service'], ['static_sites', 'static site'], ['workers', 'worker'], ['jobs', 'job'], ['functions', 'functions']];

/**
 * An App Platform app as the app shows it. Of its environment variables only the names are kept, never a value
 * (a plain one can hold a secret just as well as an encrypted one).
 */
export function appOf(a, conn) {
  const spec = a.spec || {};
  const comps = KINDS.flatMap(([k, kind]) => (spec[k] || []).map((c) => ({ c, kind })));
  const src = (c) => c.github || c.gitlab || c.bitbucket || null;
  const repo = comps.map(({ c }) => src(c)?.repo || c.git?.repo_clone_url || c.image?.repository || '').find(Boolean) || '';
  const envs = [
    ...(spec.envs || []).map((e) => ({ key: e.key, where: 'app', secret: e.type === 'SECRET' })),
    ...comps.flatMap(({ c }) => (c.envs || []).map((e) => ({ key: e.key, where: c.name, secret: e.type === 'SECRET' }))),
  ].filter((e) => typeof e.key === 'string' && e.key).slice(0, 80).map((e) => ({ ...e, key: e.key.slice(0, 80) }));
  return {
    id: `do:${a.id}`, source: 'do', conn: conn.id, account: conn.label, doId: a.id,
    name: spec.name || a.id,
    url: a.live_url || a.default_ingress || '',
    domain: a.live_domain || '',
    region: a.region?.label || a.region?.slug || spec.region || '',
    repo, branch: comps.map(({ c }) => src(c)?.branch).find(Boolean) || '',
    components: comps.map(({ c, kind }) => ({ name: c.name, kind, size: c.instance_size_slug || '', count: c.instance_count || (kind === 'service' || kind === 'worker' ? 1 : 0) })),
    databases: (spec.databases || []).map((d) => d.cluster_name || d.name).filter(Boolean),
    tier: a.tier_slug || '',
    domains: (a.domains || []).map((d) => ({ name: d.spec?.domain || '', phase: String(d.phase || 'unknown').toLowerCase(), certExpires: d.certificate_expires_at || null })).filter((d) => d.name).slice(0, 20),
    envs,
    canAct: !!conn.config?.actions,
    pinned: deployOf(a.pinned_deployment),
    active: deployOf(a.active_deployment),
    building: deployOf(a.in_progress_deployment) || deployOf(a.pending_deployment),
    createdAt: a.created_at || null,
    console: `https://cloud.digitalocean.com/apps/${a.id}`,
    _stamp: [a.updated_at, a.last_deployment_created_at, a.active_deployment?.id, a.in_progress_deployment?.id, a.pending_deployment?.id, a.pinned_deployment?.id].join('|'),
  };
}

// ---------- pinging addresses ----------

const PRIVATE = [/^127\./, /^10\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^169\.254\./, /^0\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./, /^::1?$/, /^f[cd][0-9a-f]{2}:/i, /^fe[89ab][0-9a-f]:/i];
export const isPrivateAddress = (ip) => {
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  return PRIVATE.some((re) => re.test(v4 ? v4[1] : ip));
};

/** A web address that is safe for the server to fetch (public http/https). Throws a message for the user. */
export async function safeUrl(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { throw new Error('that is not a web address (it should start with https://)'); }
  if (!/^https?:$/.test(u.protocol)) throw new Error('the address must start with https:// or http://');
  if (ALLOW_PRIVATE) return u.toString();
  const host = u.hostname.replace(/^\[|\]$/g, '');
  let addrs;
  if (net.isIP(host)) addrs = [{ address: host }];
  else { try { addrs = await dns.lookup(host, { all: true }); } catch { throw new Error(`can't find ${host}`); } }
  if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) throw new Error('addresses on a private network can’t be watched from the server');
  return u.toString();
}

/** One check: is it answering, with what, how fast. Redirects are followed (each hop checked like the first). */
export async function checkUrl(url) {
  const t0 = performance.now();
  const ms = () => Math.round(performance.now() - t0);
  try {
    let next = await safeUrl(url);
    for (let hop = 0; hop < 6; hop++) {
      const r = await fetch(next, { redirect: 'manual', signal: AbortSignal.timeout(10_000), headers: { 'user-agent': 'agenda-mission-control/1 (uptime check)', accept: '*/*' } });
      await r.body?.cancel().catch(() => {});
      const loc = r.status >= 300 && r.status < 400 ? r.headers.get('location') : null;
      if (!loc) return { ok: r.status < 500, status: r.status, ms: ms() };
      next = await safeUrl(new URL(loc, next).toString());
    }
    return { ok: false, status: 0, ms: ms(), error: 'too many redirects' };
  } catch (e) {
    const why = e.name === 'TimeoutError' ? 'no answer within 10 seconds' : e.cause?.code === 'ENOTFOUND' ? 'the address was not found' : e.cause?.code === 'ECONNREFUSED' ? 'connection refused' : e.cause?.code || e.message;
    return { ok: false, status: 0, ms: ms(), error: String(why).slice(0, 120) };
  }
}

// ---------- connection kinds ----------

registerKind({
  kind: 'digitalocean',
  title: 'DigitalOcean',
  about: 'Every App Platform app in the account: live or not, deploys, CPU and memory, with a heads-up when something breaks.',
  fields: [
    { key: 'token', label: 'API token', secret: true, placeholder: 'dop_v1_…' },
    { key: 'actions', type: 'toggle', def: false, label: 'let the app act', help: 'Redeploy, restart, cancel a deploy and roll back from here. Nova always asks first. Nothing is ever deleted.' },
  ],
  steps: [
    'In DigitalOcean, open API → Tokens → Generate New Token.',
    'Pick Custom Scopes, then tick read for “app” and for “monitoring”. Add read for “database” and “billing” if you want those shown too.',
    'To also redeploy, restart and roll back from here, tick update for “app” as well (a full access token works too), and switch on “let the app act” below.',
    'Copy the token (it starts with dop_v1_) and paste it here. A team’s apps need a token made inside that team.',
  ],
  link: { label: 'DigitalOcean tokens', url: 'https://cloud.digitalocean.com/account/api/tokens' },
  fromEnv: () => (process.env.DO_API_TOKEN ? [{ label: 'DigitalOcean', config: { actions: process.env.DO_ACTIONS === 'on' }, secret: { token: process.env.DO_API_TOKEN } }] : []),
  test: async ({ secret }) => {
    const n = ((await doGet(secret.token, '/v2/apps', { per_page: 200 })).apps || []).length;
    let who = '';
    try { const a = (await doGet(secret.token, '/v2/account')).account; who = a?.team?.name || a?.email || ''; } catch { /* that scope is optional */ }
    return { label: who || 'DigitalOcean', detail: `${n} app${n === 1 ? '' : 's'} found` };
  },
});

registerKind({
  kind: 'monitor',
  title: 'A website or API',
  about: 'Any address you want watched, wherever it’s hosted. Checked every 5 minutes for uptime and speed.',
  fields: [
    { key: 'name', label: 'name', placeholder: 'Portfolio' },
    { key: 'url', label: 'address', placeholder: 'https://example.com' },
  ],
  test: async ({ config }) => {
    const c = await checkUrl(config.url);
    if (!c.status) throw new Error(`no answer from that address: ${c.error}`);
    return { label: config.name, detail: `answered ${c.status} in ${c.ms} ms` };
  },
});

// ---------- what we know ----------

let cache = { at: null, apps: [], accounts: [], databases: [], balance: [] };
let state = {}; // per app: { stamp, latest, activeId, fails, down, downSince, lastOk }
let prefs = { hidden: [] };
let listing = null;
let lastList = 0;

const saveState = () => kv.set('apps|state', state).catch(() => {});
const fmtDur = (s) => (s == null ? '' : s < 90 ? `${s}s` : s < 5400 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`);
const isHidden = (id) => prefs.hidden.includes(id);

// ---------- what things cost ----------

const sizeCache = new Map(); // connection id → { at, sizes: Map slug → { usd } }
/** App Platform instance sizes with their monthly price (looked up once a day). */
async function sizesOf(conn) {
  const hit = sizeCache.get(conn.id);
  if (hit && Date.now() - hit.at < 24 * 3600_000) return hit.sizes;
  const sizes = new Map();
  try {
    for (const z of (await doGet(conn.secret.token, '/v2/apps/tiers/instance_sizes')).instance_sizes || []) {
      const usd = Number(z.usd_per_month);
      if (z.slug && Number.isFinite(usd)) sizes.set(z.slug, { usd });
    }
  } catch { /* shown without prices */ }
  if (sizes.size) sizeCache.set(conn.id, { at: Date.now(), sizes });
  return sizes;
}

const money = (n) => Math.round(n * 100) / 100;

/** Put a monthly price on an app's parts (what their sizes cost; databases and traffic are billed apart). */
export function priceApp(app, sizes) {
  let total = 0, priced = false;
  for (const c of app.components) {
    const z = sizes.get(c.size);
    if (z && c.count) { c.usd = money(z.usd * c.count); total += c.usd; priced = true; }
  }
  app.cost = priced ? money(total) : null;
  return app;
}

/** Where the month would end if it went on like this. Null in the first two days, when one day says too little. */
export function forecast(monthToDate, now = new Date()) {
  const days = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  const gone = now.getUTCDate() - 1 + now.getUTCHours() / 24;
  return gone >= 2 && monthToDate > 0 ? money((monthToDate / gone) * days) : null;
}

const costCache = new Map(); // connection id → { at, data }
const ymd = (d) => d.toISOString().slice(0, 10);
/** This month's bill by product, and last month's total (asked a few times a day at most). */
async function costsOf(conn) {
  const hit = costCache.get(conn.id);
  if (hit && Date.now() - hit.at < 6 * 3600_000) return hit.data;
  const now = new Date();
  let data = null;
  try {
    const j = await doGet(conn.secret.token, '/v2/billing/my/costs', {
      start_date: ymd(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1))), end_date: ymd(now), granularity: 'monthly', group_by: 'product',
    });
    const month = ymd(now).slice(0, 7);
    const cur = (j.periods || []).find((x) => String(x.period_start).startsWith(month));
    const prev = (j.periods || []).filter((x) => !String(x.period_start).startsWith(month)).pop();
    data = {
      lastMonth: prev && Number.isFinite(Number(prev.net_total)) ? money(Number(prev.net_total)) : null,
      products: (cur?.items || []).map((i) => ({ name: cut(i.name, 60), usd: money(Number(i.net) || 0) })).filter((i) => i.usd >= 0.01).sort((a, b) => b.usd - a.usd).slice(0, 8),
    };
  } catch { /* not allowed, or not there: remembered too, so it isn't asked every two minutes */ }
  costCache.set(conn.id, { at: Date.now(), data });
  return data;
}

/** Look at every DigitalOcean account and monitor again. */
async function refreshList() {
  if (listing) return listing;
  listing = (async () => {
    const apps = [], accounts = [], databases = [], balance = [];
    for (const conn of await connectionsOf('digitalocean')) {
      const token = conn.secret.token;
      try {
        const list = [];
        for (let page = 1; page <= 5; page++) {
          const j = await doGet(token, '/v2/apps', { per_page: 100, page });
          list.push(...(j.apps || []));
          if ((j.apps || []).length < 100) break;
        }
        const sizes = list.length ? await sizesOf(conn) : new Map();
        for (const raw of list) {
          const app = priceApp(appOf(raw, conn), sizes);
          const st = (state[app.id] ||= {});
          // the newest deploy (it may have failed, which the app list doesn't show): asked again only when something moved
          if (st.stamp !== app._stamp || !st.latestAt || Date.now() - st.latestAt > 30 * 60_000) {
            try {
              const d = (await doGet(token, `/v2/apps/${app.doId}/deployments`, { per_page: 1 })).deployments?.[0];
              st.latest = deployOf(d);
              st.stamp = app._stamp;
              st.latestAt = Date.now();
            } catch (e) { if (e.status !== 403) console.error(`apps: ${app.name} deployments:`, e.message); }
          }
          await deployAlerts(app, st, token);
          delete app._stamp;
          apps.push(app);
        }
        accounts.push({ id: conn.id, label: conn.label, ok: true, apps: list.length });
        await noteStatus(conn.id, true, `${list.length} app${list.length === 1 ? '' : 's'}`);
        // extras the token may or may not be allowed to read
        try {
          for (const d of (await doGet(token, '/v2/databases')).databases || []) {
            databases.push({ id: d.id, account: conn.label, name: d.name, engine: d.engine, version: d.version, status: d.status, size: d.size, region: d.region, nodes: d.num_nodes });
          }
        } catch { /* no database scope */ }
        try {
          const b = await doGet(token, '/v2/customers/my/balance');
          const monthToDate = Number(b.month_to_date_usage) || 0;
          const costs = await costsOf(conn);
          balance.push({ account: conn.label, monthToDate, at: b.generated_at || null, forecast: forecast(monthToDate), lastMonth: costs?.lastMonth ?? null, products: costs?.products || [] });
        } catch { /* no billing scope */ }
      } catch (e) {
        accounts.push({ id: conn.id, label: conn.label, ok: false, error: e.message });
        await noteStatus(conn.id, false, e.message);
        // keep showing what we knew about this account's apps, rather than making them vanish on one bad answer
        apps.push(...cache.apps.filter((a) => a.conn === conn.id));
      }
    }
    for (const conn of await connectionsOf('monitor')) {
      apps.push({ id: `mon:${conn.id}`, source: 'monitor', conn: conn.id, name: conn.config.name || conn.config.url, url: conn.config.url, account: '', components: [], databases: [], active: null, building: null });
    }
    // forget apps that no longer exist
    const ids = new Set(apps.map((a) => a.id));
    for (const id of Object.keys(state)) if (!ids.has(id)) delete state[id];
    cache = { at: new Date().toISOString(), apps, accounts, databases, balance };
    lastList = Date.now();
    await saveState();
  })().catch((e) => console.error('apps:', e.message)).finally(() => { listing = null; });
  return listing;
}

const looking = new Set(); // failed deploys being read right now

/**
 * A deploy failed: read its log once to say why, then tell the phone (one notification, with the cause in it).
 * Runs beside the listing, so looking again never waits for it.
 */
function deployFailed(app, st, token, tell) {
  const dep = st.latest;
  if (!dep || looking.has(dep.id)) return;
  looking.add(dep.id);
  (async () => {
    try {
      if (st.why?.id !== dep.id) {
        let log = '';
        for (const kind of ['BUILD', 'DEPLOY']) {
          try { log = await fetchLog(token, app.doId, dep.id, kind); } catch { /* that log isn't there */ }
          if (log.trim()) break;
        }
        const why = await Promise.race([diagnose({ app: app.name, deploy: dep, log }), new Promise((ok) => setTimeout(() => ok(null), 50_000).unref?.())]);
        st.why = { id: dep.id, ...(why || { cause: dep.failedAt || 'The deploy failed.', fix: '', by: 'step' }), at: new Date().toISOString() };
      }
      if (tell) {
        await notify('apps', `deployfail|${app.id}|${dep.id}`, {
          title: `🚨 ${app.name}: deploy failed`,
          body: cut(st.why.by !== 'step' && st.why.cause ? st.why.cause : dep.failedAt || dep.message || dep.cause || 'Tap to see what happened.', 170),
          tag: `app-${app.id}`, url: './?open=apps',
        });
      }
      st.failedId = dep.id;
      await saveState();
    } catch (e) { console.error(`apps: ${app.name}:`, e.message); }
    finally { looking.delete(dep.id); }
  })();
}

/** Tell the phone about a deploy that failed or went live. The first look at an app never notifies. */
async function deployAlerts(app, st, token) {
  const known = 'activeId' in st;
  const latest = st.latest;
  if (latest?.phase === 'failed') {
    if (latest.id !== st.failedId || st.why?.id !== latest.id) deployFailed(app, st, token, known && !isHidden(app.id) && latest.id !== st.failedId);
  } else if (st.why) delete st.why;
  if (known && !isHidden(app.id)) {
    if (app.active?.id && st.activeId && app.active.id !== st.activeId) {
      await notify('deploys', `deployed|${app.id}|${app.active.id}`, {
        title: `🚀 ${app.name} is live`,
        body: cut([app.active.message || app.active.cause, app.active.took ? `took ${fmtDur(app.active.took)}` : ''].filter(Boolean).join(' · ') || 'A new version is running.', 170),
        tag: `app-${app.id}`, url: './?open=apps',
      });
    }
  }
  st.activeId = app.active?.id || null;
}

let checking = false;
/** Ping every app that has an address, keep the result, and notify when one goes down or comes back. */
async function runChecks() {
  if (checking) return;
  checking = true;
  try {
    if (!cache.at) await refreshList();
    const targets = cache.apps.filter((a) => a.url);
    await Promise.all(targets.map(async (app) => {
      const c = await checkUrl(app.url);
      await pool.query('insert into agenda_checks (target, ok, status, ms) values ($1, $2, $3, $4)', [app.id, c.ok, c.status, c.ms]);
      const st = (state[app.id] ||= {});
      st.last = { ok: c.ok, status: c.status, ms: c.ms, error: c.error || null, at: new Date().toISOString() };
      if (c.ok) {
        if (st.down && !isHidden(app.id)) {
          const mins = st.downSince ? Math.max(1, Math.round((Date.now() - new Date(st.downSince)) / 60_000)) : null;
          await notify('apps', `up|${app.id}|${st.downSince}`, { title: `🟢 ${app.name} is back`, body: mins ? `It was down for about ${fmtDur(mins * 60)}.` : 'Answering again.', tag: `app-${app.id}`, url: './?open=apps' });
        }
        st.fails = 0; st.down = false; st.downSince = null;
      } else {
        st.fails = (st.fails || 0) + 1;
        if (!st.down && st.fails >= DOWN_AFTER) {
          st.down = true;
          st.downSince = new Date().toISOString();
          if (!isHidden(app.id)) {
            await notify('apps', `down|${app.id}|${st.downSince}`, { title: `🔴 ${app.name} is down`, body: c.status ? `It answers with error ${c.status}.` : `No answer: ${c.error || 'unreachable'}.`, tag: `app-${app.id}`, url: './?open=apps' });
          }
        }
      }
    }));
    await saveState();
  } catch (e) { console.error('apps checks:', e.message); }
  finally { checking = false; }
}

/** How an app is doing, in one word. */
export function statusOf(app, st = {}) {
  if (app.building) return 'deploying';
  if (st.down) return 'down';
  if (app.source === 'do' && st.latest?.phase === 'failed' && st.latest.id !== app.active?.id) return 'failed';
  if (app.source === 'do' && !app.active) return 'idle';
  if (app.url && !st.last) return 'checking';
  return 'live';
}

const pct = (ok, n) => (n ? Math.round((ok / n) * 1000) / 10 : null);

/** Everything the Apps screen shows: the apps with their status, uptime and a day of checks. */
export async function snapshot({ fresh = false } = {}) {
  if (fresh ? Date.now() - lastList > 15_000 : !cache.at) await refreshList();
  const ids = cache.apps.map((a) => a.id);
  const up = new Map(), day = new Map();
  if (ids.length) {
    const { rows } = await pool.query(`
      select target,
        count(*) filter (where at > now() - interval '24 hours') as n1, count(*) filter (where ok and at > now() - interval '24 hours') as ok1,
        count(*) filter (where at > now() - interval '7 days') as n7, count(*) filter (where ok and at > now() - interval '7 days') as ok7,
        count(*) as n30, count(*) filter (where ok) as ok30
      from agenda_checks where target = any($1) and at > now() - interval '30 days' group by target`, [ids]);
    for (const r of rows) up.set(r.target, { d1: pct(Number(r.ok1), Number(r.n1)), d7: pct(Number(r.ok7), Number(r.n7)), d30: pct(Number(r.ok30), Number(r.n30)), checks: Number(r.n30) });
    const recent = (await pool.query("select target, at, ok, ms from agenda_checks where target = any($1) and at > now() - interval '24 hours' order by at", [ids])).rows;
    const now = Date.now(), span = (24 * 3600_000) / BUCKETS;
    for (const r of recent) {
      const b = Math.min(BUCKETS - 1, Math.max(0, BUCKETS - 1 - Math.floor((now - new Date(r.at).getTime()) / span)));
      const d = day.get(r.target) || day.set(r.target, Array.from({ length: BUCKETS }, () => ({ n: 0, bad: 0, ms: 0 }))).get(r.target);
      d[b].n++; if (!r.ok) d[b].bad++; else d[b].ms += r.ms;
    }
  }
  const apps = cache.apps.map((a) => {
    const st = state[a.id] || {};
    const d = day.get(a.id);
    return {
      ...a,
      status: statusOf(a, st),
      latest: st.latest && st.latest.id !== a.active?.id && st.latest.id !== a.building?.id ? st.latest : null,
      why: st.why && st.latest?.phase === 'failed' && st.why.id === st.latest.id ? { cause: st.why.cause, fix: st.why.fix || '', by: st.why.by } : null,
      health: st.last || null,
      downSince: st.down ? st.downSince : null,
      uptime: up.get(a.id) || null,
      // per half hour: 1 = fine, 0 = something failed, null = not checked · and the average answer time
      bars: d ? d.map((x) => (x.n ? (x.bad ? 0 : 1) : null)) : null,
      speed: d ? d.map((x) => (x.n - x.bad > 0 ? Math.round(x.ms / (x.n - x.bad)) : null)) : null,
      hidden: isHidden(a.id),
    };
  });
  return { at: cache.at, apps, accounts: cache.accounts, databases: cache.databases, balance: cache.balance };
}

/** A few words for Nova's briefing, the widget and Today. Null when nothing is connected. */
export async function appsSummary() {
  if (!cache.at && !(await connectionsOf('digitalocean')).length && !(await connectionsOf('monitor')).length) return null;
  const s = await snapshot();
  const apps = s.apps.filter((a) => !a.hidden);
  if (!apps.length) return null;
  const issues = apps.filter((a) => a.status === 'down' || a.status === 'failed').map((a) => ({
    name: a.name, status: a.status,
    detail: a.status === 'down' ? (a.health?.status ? `answers with error ${a.health.status}` : a.health?.error || 'not answering') : a.why?.cause || a.latest?.failedAt || a.latest?.message || 'the last deploy failed',
  }));
  const deploying = apps.filter((a) => a.status === 'deploying').map((a) => a.name);
  const recent = apps.filter((a) => a.active?.at && Date.now() - new Date(a.active.at) < 24 * 3600_000).map((a) => ({ name: a.name, message: a.active.message || a.active.cause, at: a.active.at }));
  return { total: apps.length, live: apps.filter((a) => a.status === 'live').length, issues, deploying, recent };
}

// ---------- one app in detail ----------

export async function tokenFor(app) {
  return (await connectionsOf('digitalocean')).find((c) => c.id === app.conn)?.secret.token || null;
}

/** CPU or memory for the last hours: one line per component, at most ~60 points. */
async function metric(token, name, doId, hours) {
  const end = Math.floor(Date.now() / 1000), start = end - hours * 3600;
  const j = await doGet(token, `/v2/monitoring/metrics/apps/${name}`, { app_id: doId, start, end });
  const by = new Map();
  for (const s of j.data?.result || []) {
    const comp = s.metric?.app_component || 'app';
    const m = by.get(comp) || by.set(comp, new Map()).get(comp);
    for (const [t, v] of s.values || []) { const n = Number(v); if (Number.isFinite(n)) m.set(t, Math.max(m.get(t) ?? 0, n)); } // the busiest instance
  }
  return [...by].map(([component, m]) => {
    const pts = [...m].sort((a, b) => a[0] - b[0]);
    const step = Math.max(1, Math.ceil(pts.length / 60));
    const out = [];
    for (let i = 0; i < pts.length; i += step) {
      const chunk = pts.slice(i, i + step);
      out.push([chunk[chunk.length - 1][0], Math.round((chunk.reduce((a, p) => a + p[1], 0) / chunk.length) * 10) / 10]);
    }
    return { component, points: out, now: out.length ? out[out.length - 1][1] : null, peak: out.length ? Math.max(...out.map((p) => p[1])) : null };
  });
}

const pctNum = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 10) / 10 : null);

/** How each part of an app is running right now, from DigitalOcean's health answer. */
export function runningOf(j) {
  const h = j?.app_health || j || {};
  return (h.components || []).map((c) => ({
    name: String(c.name || ''), state: String(c.state || 'unknown').toLowerCase(),
    cpu: pctNum(c.cpu_usage_percent), memory: pctNum(c.memory_usage_percent),
    ready: Number.isFinite(Number(c.replicas_ready)) ? Number(c.replicas_ready) : null,
    desired: Number.isFinite(Number(c.replicas_desired)) ? Number(c.replicas_desired) : null,
  })).filter((c) => c.name);
}

/** The newest deploys of an app, as the app shows them. */
export async function deploysOf(app, token, n = 12) {
  return ((await doGet(token, `/v2/apps/${app.doId}/deployments`, { per_page: n })).deployments || []).map(deployOf).filter(Boolean);
}

/** Look at DigitalOcean again very soon (after the app changed something there). */
export function nudge(id) {
  if (state[id]) state[id].latestAt = 0;
  lastList = 0; // whoever asks next gets a fresh look, not what was true before the change
  for (const ms of [1_200, 7_000, 20_000]) setTimeout(() => { if (state[id]) state[id].latestAt = 0; refreshList().catch(() => {}); }, ms).unref?.();
}

async function detail(id) {
  const snap = await snapshot();
  const app = snap.apps.find((a) => a.id === id);
  if (!app) return null;
  const out = { app, deploys: [], cpu: [], memory: [], checks: [], notes: [], running: [], lastGood: null };
  out.checks = (await pool.query("select at, ok, status, ms from agenda_checks where target = $1 and at > now() - interval '24 hours' order by at", [id])).rows
    .map((r) => ({ at: r.at, ok: r.ok, status: r.status, ms: r.ms }));
  if (app.source !== 'do') return out;
  const token = await tokenFor(app);
  if (!token) { out.notes.push('The DigitalOcean connection for this app is gone.'); return out; }
  const [deps, cpu, mem, health] = await Promise.allSettled([
    doGet(token, `/v2/apps/${app.doId}/deployments`, { per_page: 12 }),
    metric(token, 'cpu_percentage', app.doId, 6),
    metric(token, 'memory_percentage', app.doId, 6),
    doGet(token, `/v2/apps/${app.doId}/health`),
  ]);
  if (deps.status === 'fulfilled') out.deploys = (deps.value.deployments || []).map(deployOf).filter(Boolean);
  else out.notes.push(`Deploy history: ${deps.reason.message}`);
  if (cpu.status === 'fulfilled') out.cpu = cpu.value; else if (cpu.reason.status === 403) out.notes.push('CPU and memory need the “monitoring: read” scope on the token.');
  if (mem.status === 'fulfilled') out.memory = mem.value;
  if (health.status === 'fulfilled') out.running = runningOf(health.value);
  // the newest earlier version that was live once: where "roll back" goes unless another is picked
  out.lastGood = out.deploys.find((d) => d.phase === 'replaced' && d.id !== app.active?.id)?.id || null;
  return out;
}

const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g;

/** Read a log address and keep the end of it. Live logs never finish, so reading stops after a few seconds. */
async function tail(url, maxChars = 14_000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 9_000);
  let text = '';
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok || !r.body) return '';
    const dec = new TextDecoder();
    for await (const chunk of r.body) {
      text += dec.decode(chunk, { stream: true });
      if (text.length > 600_000) text = text.slice(-300_000);
    }
  } catch { /* stopped reading: keep what arrived */ }
  finally { clearTimeout(timer); }
  text = text.replace(ANSI, '').replace(/\r/g, '');
  return text.length > maxChars ? '…' + text.slice(-maxChars).replace(/^[^\n]*\n/, '') : text;
}

const LOG_TYPES = { build: 'BUILD', deploy: 'DEPLOY', run: 'RUN', crash: 'RUN_RESTARTED' };

/** The end of an app's log. type: build | deploy | run | crash. Without a deployment id: the failed one, else the live one. */
export async function appLogs(id, type = 'build', deploymentId = '') {
  const snap = await snapshot();
  const app = snap.apps.find((a) => a.id === id);
  if (!app) throw Object.assign(new Error('no such app'), { status: 404 });
  if (app.source !== 'do') throw Object.assign(new Error('logs are only available for DigitalOcean apps'), { status: 400 });
  const token = await tokenFor(app);
  if (!token) throw Object.assign(new Error('the DigitalOcean connection for this app is gone'), { status: 400 });
  const kind = LOG_TYPES[type] || 'BUILD';
  const dep = deploymentId || (kind === 'RUN' || kind === 'RUN_RESTARTED' ? app.active?.id : app.latest?.id || app.building?.id || app.active?.id);
  if (!dep) throw Object.assign(new Error('this app has no deployment yet'), { status: 400 });
  return { app: app.name, type, deployment: dep, text: await fetchLog(token, app.doId, dep, kind) };
}

/** The end of one deployment's log of one kind (BUILD, DEPLOY, RUN, RUN_RESTARTED). Empty when there is none. */
async function fetchLog(token, doId, dep, kind) {
  const j = await doGet(token, `/v2/apps/${doId}/deployments/${dep}/logs`, { type: kind, follow: false, pod_connection_timeout: '10s' });
  const ok = process.env.DO_API_URL ? /^https?:\/\// : /^https:\/\//; // plain http only against a stand-in API (tests)
  const urls = [...(j.historic_urls || []), ...(j.historic_logs || []), j.url, j.live_url].filter((u) => typeof u === 'string' && ok.test(u));
  for (const u of [...new Set(urls)]) {
    const text = await tail(u);
    if (text.trim()) return text;
  }
  return '';
}

/** Find an app by (part of) its name, for Nova and the Claude connector. */
export async function findApp(name) {
  const snap = await snapshot();
  const q = String(name || '').trim().toLowerCase();
  const apps = snap.apps;
  return apps.find((a) => a.id === name) || apps.find((a) => a.name.toLowerCase() === q) || apps.find((a) => a.name.toLowerCase().replace(/[^a-z0-9]/g, '').includes(q.replace(/[^a-z0-9]/g, ''))) || null;
}

/** The apps as short text, for Nova and the Claude connector. */
export async function appsText() {
  const snap = await snapshot({ fresh: true });
  if (!snap.apps.length) return 'No apps are connected yet. The user can add a DigitalOcean token or a web address in the app: life → settings → connections.';
  const ago = (iso) => { if (!iso) return ''; const m = Math.round((Date.now() - new Date(iso)) / 60_000); return m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
  const lines = snap.apps.filter((a) => !a.hidden).map((a) => {
    const bits = [`${a.name}: ${a.status.toUpperCase()}`];
    if (a.url) bits.push(a.url);
    if (a.health) bits.push(a.health.ok ? `answers ${a.health.status} in ${a.health.ms} ms` : `check failed (${a.health.status || a.health.error})`);
    if (a.uptime?.d7 != null) bits.push(`uptime ${a.uptime.d7}% over 7 days`);
    if (a.building) bits.push(`deploying now (${a.building.steps ? `${a.building.steps.done}/${a.building.steps.total} steps` : a.building.phase}): ${a.building.message || a.building.cause}`);
    if (a.active) bits.push(`live version from ${ago(a.active.at)}${a.active.commit ? ` (${a.active.commit})` : ''}: ${a.active.message || a.active.cause}`);
    if (a.latest?.phase === 'failed') bits.push(`LAST DEPLOY FAILED ${ago(a.latest.at)}: ${a.latest.failedAt || a.latest.message || a.latest.cause}`);
    if (a.why) bits.push(`why it failed: ${a.why.cause}${a.why.fix ? ` Fix: ${a.why.fix}` : ''}`);
    if (a.pinned) bits.push('PINNED to an earlier version after a rollback: new deploys wait until the rollback is kept or undone');
    if (a.cost != null) bits.push(`about $${a.cost} a month`);
    if (a.source === 'do') bits.push(a.canAct ? 'the app may act on it (redeploy, restart, cancel, roll back): always ask first' : 'read-only: acting on it is switched off');
    if (a.components?.length) bits.push(a.components.map((c) => `${c.kind} ${c.name}${c.size ? ` (${c.size}${c.count > 1 ? ` ×${c.count}` : ''})` : ''}`).join(', '));
    return '- ' + bits.join(' · ');
  });
  for (const d of snap.databases) lines.push(`- database ${d.name}: ${d.engine} ${d.version}, ${d.status}, ${d.size}`);
  for (const b of snap.balance) lines.push(`- DigitalOcean usage this month so far${b.account ? ` (${b.account})` : ''}: $${b.monthToDate.toFixed(2)}`);
  return lines.join('\n');
}

// ---------- http ----------

/** Returns true when the request was an apps one (and has been answered). The sync key is already checked. */
export async function handleApps(req, res, path, send, readJson, url) {
  if (!path.startsWith('/api/apps')) return false;
  if (path === '/api/apps' && req.method === 'GET') return send(res, 200, await snapshot({ fresh: url.searchParams.has('fresh') })), true;
  if (path === '/api/apps/prefs' && req.method === 'PUT') {
    const body = await readJson(req);
    prefs = { hidden: Array.isArray(body?.hidden) ? body.hidden.filter((x) => typeof x === 'string').slice(0, 200) : [] };
    await kv.set('apps|prefs', prefs);
    return send(res, 200, { ok: true, prefs }), true;
  }
  const m = /^\/api\/apps\/([^/]+)(\/logs)?$/.exec(path);
  if (m && req.method === 'GET') {
    const id = decodeURIComponent(m[1]);
    if (m[2]) {
      try { return send(res, 200, await appLogs(id, url.searchParams.get('type') || 'build', url.searchParams.get('deployment') || '')), true; }
      catch (e) { return send(res, e.status && e.status >= 400 && e.status < 500 ? e.status : 502, { error: e.message }), true; }
    }
    const d = await detail(id);
    return d ? send(res, 200, d) : send(res, 404, { error: 'no such app' }), true;
  }
  return send(res, 404, { error: 'not found' }), true;
}

export async function setupApps(p, notifier) {
  pool = p;
  if (notifier) notify = notifier;
  await pool.query(`
    create table if not exists agenda_checks (
      target text not null,
      at     timestamptz not null default now(),
      ok     boolean not null,
      status int not null,
      ms     int not null
    );
    create index if not exists agenda_checks_target_at on agenda_checks (target, at desc);
  `);
  state = (await kv.get('apps|state')) || {};
  prefs = { hidden: [], ...((await kv.get('apps|prefs')) || {}) };
  const guard = (fn) => () => fn().catch((e) => console.error('apps:', e.message));
  onConnectionsChanged((kind) => { if (kind === 'digitalocean' || kind === 'monitor') refreshList().then(runChecks).catch(() => {}); });
  setTimeout(guard(async () => { await refreshList(); await runChecks(); }), 6_000).unref?.();
  setInterval(guard(refreshList), LIST_EVERY).unref?.();
  setInterval(guard(runChecks), CHECK_EVERY).unref?.();
  setInterval(guard(() => pool.query(`delete from agenda_checks where at < now() - interval '${KEEP_DAYS} days'`)), 6 * 3600_000).unref?.();
}
