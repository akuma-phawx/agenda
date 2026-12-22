// Acting on your apps: the short list of things the app can change at DigitalOcean.
//
//   POST /api/apps/:id/action        ← { action, fresh?, deployment?, components? }  → { ok, did, deployment?, warnings? }
//   GET  /api/apps/:id/rollback?to=  → { valid, error, warnings, to }   can it go back to that version? (changes nothing)
//   GET  /api/apps/activity[?app=]   → { items: [{ at, app, name, action, ok, message, via }] }
//
// The actions:
//   redeploy   build and release the latest commit again (fresh: without the build cache)
//   restart    restart what is running, one instance at a time (components: only these parts)
//   cancel     stop the deploy that is running; the version before it stays live
//   rollback   go back to an earlier version (deployment: which one; without it, the newest one that can be).
//              The app is then pinned there: new deploys wait until the rollback is kept or undone.
//   keep       make the rollback permanent, so new deploys can go out again
//   undo       leave the rollback and go back to the latest version
//
// Nothing here deletes anything, changes settings or sizes, or touches a database, whatever the token would allow.
//
// Safety:
//   - only for connections where “let the app act” is switched on (settings → connections)
//   - at most 8 actions in 10 minutes, over all apps together
//   - every attempt, also a refused or failed one, is written to agenda_actions and shown in the app
//   - Nova and the Claude connector go through the same door, and Nova only after you approve the card

import { TZ } from './agenda.mjs';
import { DoError, doSend } from './do.mjs';
import { connectionsOf } from './vault.mjs';
import { deployOf, deploysOf, findApp, nudge, snapshot } from './apps.mjs';

export const ACTIONS = ['redeploy', 'restart', 'cancel', 'rollback', 'keep', 'undo'];
const LIMIT = 8, WINDOW_MIN = 10;
const KEEP_DAYS = 90;

let pool;

const fail = (status, message) => Object.assign(new Error(message), { status });
const cut = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
const when = (iso) => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: TZ }) : 'earlier');

/** Why DigitalOcean won't roll back to a version, in plain words. */
const NO_ROLLBACK = {
  incompatible_phase: 'that deploy never went live, so there is nothing to go back to',
  incompatible_result: 'that deploy never went live, so there is nothing to go back to',
  exceeded_revision_limit: 'that version is further back than this app’s plan can roll back to',
  app_pinned: 'the app is already pinned to a rollback: keep or undo that one first',
  database_config_conflict: 'the database settings were different in that version',
  region_conflict: 'the app ran in another region in that version',
};
const ROLLBACK_NOTE = { static_site_requires_rebuild: 'a static site in it has to be built again, so this takes a little longer' };

async function record(app, action, ok, message, via, detail = {}) {
  try {
    await pool.query('insert into agenda_actions (target, name, action, ok, message, via, detail) values ($1, $2, $3, $4, $5, $6, $7::jsonb)',
      [app?.id || '', cut(app?.name || '', 120), action, ok, cut(message, 400), via, JSON.stringify(detail)]);
  } catch (e) { console.error('apps: could not log an action:', e.message); }
  console.log(`apps: ${via} ${ok ? 'did' : 'could not'} ${action} ${app?.name || '?'}${ok ? '' : `: ${message}`}`);
}

/** The app, its connection and the token: everything an action needs, looked up fresh. */
async function target(id) {
  const snap = await snapshot({ fresh: true });
  const app = snap.apps.find((a) => a.id === id);
  if (!app) throw fail(404, 'no such app');
  if (app.source !== 'do') throw fail(400, 'only DigitalOcean apps can be acted on from here');
  const conn = (await connectionsOf('digitalocean')).find((c) => c.id === app.conn);
  if (!conn) throw fail(400, 'the DigitalOcean connection for this app is gone');
  return { app, conn, token: conn.secret.token };
}

async function validate(app, token, to) {
  const v = await doSend(token, 'POST', `/v2/apps/${app.doId}/rollback/validate`, { deployment_id: to.id });
  return {
    valid: !!v.valid, to,
    error: v.valid ? '' : NO_ROLLBACK[v.error?.code] || cut(v.error?.message, 200) || 'DigitalOcean says this version can’t be rolled back to',
    warnings: (v.warnings || []).map((w) => ROLLBACK_NOTE[w.code] || cut(w.message, 200)).filter(Boolean),
  };
}

/** The version to go back to: the one asked for, or else the newest earlier one DigitalOcean accepts. */
async function pickRollback(app, token, deploymentId) {
  const deploys = await deploysOf(app, token, 20);
  if (deploymentId) {
    const to = deploys.find((d) => d.id === deploymentId);
    if (!to) return { valid: false, to: null, error: 'that version is not among this app’s recent deploys', warnings: [] };
    if (to.id === app.active?.id) return { valid: false, to, error: 'that version is the one running now', warnings: [] };
    return validate(app, token, to);
  }
  let last = null;
  for (const to of deploys.filter((d) => d.phase === 'replaced' && d.id !== app.active?.id).slice(0, 4)) {
    last = await validate(app, token, to);
    if (last.valid) return last;
  }
  return last || { valid: false, to: null, error: 'there is no earlier version to go back to', warnings: [] };
}

/** Can this app go back to that version (or, with no id, to the one before)? Changes nothing. */
export async function rollbackCheck(id, deploymentId = '') {
  const { app, conn, token } = await target(id);
  if (!conn.config?.actions) throw fail(403, 'acting is switched off for this DigitalOcean connection');
  if (app.pinned) return { valid: false, to: null, error: NO_ROLLBACK.app_pinned, warnings: [] };
  return pickRollback(app, token, deploymentId);
}

/** Do one of ACTIONS on an app. via: 'app' (a button), 'nova' or 'claude'. Throws an Error with .status and a message for the user. */
export async function appAction(id, action, opts = {}, via = 'app') {
  if (!ACTIONS.includes(action)) throw fail(400, `unknown action: ${cut(action, 40)}`);
  const { app, conn, token } = await target(id);
  try {
    if (!conn.config?.actions) throw fail(403, 'acting is switched off for this DigitalOcean connection: turn on “let the app act” under settings → connections');
    const recent = Number((await pool.query(`select count(*) as n from agenda_actions where ok and at > now() - interval '${WINDOW_MIN} minutes'`)).rows[0].n);
    if (recent >= LIMIT) throw fail(429, `that is ${recent} actions in ${WINDOW_MIN} minutes: wait a few minutes before the next one`);

    const base = `/v2/apps/${app.doId}`;
    let out;
    if (action === 'redeploy') {
      if (app.pinned) throw fail(409, `${app.name} is pinned to an earlier version after a rollback: keep or undo the rollback first`);
      if (app.building) throw fail(409, `${app.name} is already deploying`);
      const d = deployOf((await doSend(token, 'POST', `${base}/deployments`, { force_build: !!opts.fresh })).deployment);
      out = { did: `Started a new deploy of ${app.name}${opts.fresh ? ', built from scratch' : ''}.`, deployment: d };
    } else if (action === 'restart') {
      if (!app.active) throw fail(409, `${app.name} has nothing running to restart`);
      const parts = Array.isArray(opts.components) ? [...new Set(opts.components)].filter((c) => app.components.some((x) => x.name === c)).slice(0, 20) : [];
      const d = deployOf((await doSend(token, 'POST', `${base}/restart`, parts.length ? { components: parts } : {})).deployment);
      out = { did: `Restarting ${parts.length ? `${parts.join(', ')} of ` : ''}${app.name}, one instance at a time.`, deployment: d };
    } else if (action === 'cancel') {
      if (!app.building) throw fail(409, `${app.name} has no deploy running`);
      await doSend(token, 'POST', `${base}/deployments/${app.building.id}/cancel`);
      out = { did: `Cancelled the running deploy of ${app.name}. The version before it stays live.`, deployment: app.building };
    } else if (action === 'rollback') {
      if (app.pinned) throw fail(409, `${app.name} is already pinned to a rollback: keep or undo that one first`);
      if (app.building) throw fail(409, `${app.name} is deploying: cancel that or wait for it first`);
      const check = await pickRollback(app, token, typeof opts.deployment === 'string' ? opts.deployment : '');
      if (!check.valid) throw fail(409, `Can’t roll ${app.name} back: ${check.error}.`);
      const d = deployOf((await doSend(token, 'POST', `${base}/rollback`, { deployment_id: check.to.id })).deployment);
      out = {
        did: `Rolling ${app.name} back to the version from ${when(check.to.at)}${check.to.message ? ` (“${cut(check.to.message, 80)}”)` : ''}. New deploys wait until you keep or undo it.`,
        deployment: d, to: check.to, warnings: check.warnings,
      };
    } else if (action === 'keep') {
      if (!app.pinned) throw fail(409, `${app.name} has no rollback to keep`);
      await doSend(token, 'POST', `${base}/rollback/commit`);
      out = { did: `Kept the rollback of ${app.name}. New deploys can go out again.` };
    } else {
      if (!app.pinned) throw fail(409, `${app.name} has no rollback to undo`);
      const d = deployOf((await doSend(token, 'POST', `${base}/rollback/revert`)).deployment);
      out = { did: `Undoing the rollback: ${app.name} is going back to its latest version.`, deployment: d };
    }
    await record(app, action, true, out.did, via, { deployment: out.deployment?.id || null, ...(opts.fresh ? { fresh: true } : {}), ...(out.to ? { to: out.to.id } : {}) });
    nudge(app.id);
    return { ok: true, app: app.name, action, ...out };
  } catch (e) {
    await record(app, action, false, e.message, via);
    // DigitalOcean's own refusals come back as a plain "can't" (never a 401: that means the sync key to the app)
    if (e instanceof DoError) throw fail(e.status >= 400 && e.status < 500 && e.status !== 429 ? 400 : 502, e.message);
    throw e.status ? e : fail(500, e.message);
  }
}

/** What was done lately: the newest first. */
export async function activity({ app = '', limit = 30 } = {}) {
  const { rows } = await pool.query(
    `select at, target, name, action, ok, message, via from agenda_actions ${app ? 'where target = $2' : ''} order by at desc limit $1`,
    app ? [Math.min(100, limit), app] : [Math.min(100, limit)]);
  return rows.map((r) => ({ at: r.at, app: r.target, name: r.name, action: r.action, ok: r.ok, message: r.message, via: r.via }));
}

/** For Nova and the Claude connector: the recent versions of an app (with the ids a rollback needs) and what was done to it. */
export async function historyText(name) {
  const found = await findApp(name);
  if (!found) return `No app called "${name}".`;
  if (found.source !== 'do') return `${found.name} is a watched address, not a DigitalOcean app: it has no deploys.`;
  const { app, token } = await target(found.id);
  const deploys = await deploysOf(app, token, 10);
  const lines = [`${app.name}: recent versions, newest first. ${app.canAct ? 'The app may act on it (always ask first).' : 'Acting on it is switched off (settings → connections → “let the app act”).'}`];
  if (app.pinned) lines.push('PINNED to an earlier version after a rollback. New deploys wait until the rollback is kept (action "keep") or undone (action "undo").');
  for (const d of deploys) {
    lines.push(`- ${d.id} · ${d.id === app.active?.id ? 'RUNNING NOW' : d.phase} · ${when(d.at)}${d.commit ? ` · ${d.commit}` : ''} · ${d.message || d.cause || 'deploy'}${d.failedAt ? ` · failed at: ${d.failedAt}` : ''}`);
  }
  const acts = await activity({ app: app.id, limit: 6 });
  if (acts.length) lines.push('', 'Done from the app lately:', ...acts.map((a) => `- ${when(a.at)} · ${a.action}${a.ok ? '' : ' (refused or failed)'} · by ${a.via} · ${a.message}`));
  return lines.join('\n');
}

/** For Nova and the Claude connector: act on an app by name. Returns text either way. */
export async function actionText(args, via) {
  const found = await findApp(args?.app);
  if (!found) return `No app called "${args?.app}".`;
  const action = { keep_rollback: 'keep', undo_rollback: 'undo' }[args.action] || args.action;
  const r = await appAction(found.id, action, { fresh: !!args.fresh, deployment: args.deployment, components: args.components }, via);
  return [r.did, ...(r.warnings || []).map((w) => `Note: ${w}.`)].join(' ');
}

// ---------- http ----------

/** Returns true when the request was one of these (and has been answered). Comes before handleApps. */
export async function handleOps(req, res, path, send, readJson, url) {
  if (path === '/api/apps/activity' && req.method === 'GET') {
    return send(res, 200, { items: await activity({ app: url.searchParams.get('app') || '', limit: 40 }) }), true;
  }
  const m = /^\/api\/apps\/([^/]+)\/(action|rollback)$/.exec(path);
  if (!m) return false;
  const id = decodeURIComponent(m[1]);
  try {
    if (m[2] === 'rollback' && req.method === 'GET') return send(res, 200, await rollbackCheck(id, url.searchParams.get('to') || '')), true;
    if (m[2] === 'action' && req.method === 'POST') {
      const body = (await readJson(req)) || {};
      return send(res, 200, await appAction(id, String(body.action || ''), body, 'app')), true;
    }
    return send(res, 405, { error: 'method not allowed' }), true;
  } catch (e) {
    if (e instanceof DoError) return send(res, e.status >= 400 && e.status < 500 && e.status !== 429 ? 400 : 502, { error: e.message }), true;
    return send(res, e.status && e.status !== 401 ? e.status : 500, { error: e.message }), true;
  }
}

export async function setupOps(p) {
  pool = p;
  await pool.query(`
    create table if not exists agenda_actions (
      id      bigserial primary key,
      at      timestamptz not null default now(),
      target  text not null,
      name    text not null,
      action  text not null,
      ok      boolean not null,
      message text not null default '',
      via     text not null default 'app',
      detail  jsonb not null default '{}'
    );
    create index if not exists agenda_actions_at on agenda_actions (at desc);
  `);
  setInterval(() => pool.query(`delete from agenda_actions where at < now() - interval '${KEEP_DAYS} days'`).catch(() => {}), 12 * 3600_000).unref?.();
}
