// A pretend world for trying the app locally and for screenshots: a fake DigitalOcean account with a few apps,
// a mailbox with made-up mail, a stand-in for Claude that sorts it, and the real server in front of them, filled
// with the demo data from scripts/demo_data.py.
//
//   npm i --no-save hoodiecrow-imap
//   python3 ../scripts/demo_data.py /tmp/demo-data.json
//   DATABASE_URL=postgresql://postgres@127.0.0.1:5432/agenda_demo node test/demo.mjs /tmp/demo-data.json
//   (in another terminal, from the repo root)  npm run dev   → open it, life → settings → server sync → key: demo-key-0123456789abcdef
//
// The database's agenda tables are emptied first. Nothing here talks to the real internet.
import http from 'node:http';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { throwaway, refusal } from './safe.mjs';

const DB = process.env.DATABASE_URL;
if (!DB) { console.error('set DATABASE_URL'); process.exit(1); }
// This drops and rebuilds the agenda tables: never on anything but a throwaway database.
if (!throwaway(DB)) { console.error(refusal(DB)); process.exit(1); }
const hoodiecrow = createRequire(import.meta.url)('hoodiecrow-imap');
export const KEY = 'demo-key-0123456789abcdef';
const TOKEN = 'dop_v1_demo';
const PORT = Number(process.env.PORT || 8080);
const listen = (srv) => new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(srv.address().port)));
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const iso = (minsAgo) => new Date(Date.now() - minsAgo * 60_000).toISOString();
const ago = (mins) => new Date(Date.now() - mins * 60_000);

// ---------- sites ----------
let deskDown = process.argv.includes('--desk-down');
const sites = http.createServer(async (req, res) => {
  const slow = { '/academy': 180, '/desk': 90, '/agenda': 40, '/portfolio': 260, '/yachting': 140 }[req.url];
  if (slow == null) { res.statusCode = 404; return res.end(); }
  await wait(slow + Math.random() * 60);
  if (req.url === '/desk' && deskDown) { res.statusCode = 502; return res.end('bad gateway'); }
  res.end('ok');
});
const sitePort = await listen(sites);
const site = (p) => `http://127.0.0.1:${sitePort}${p}`;

// ---------- DigitalOcean ----------
const dep = (id, phase, mins, took, message, extra = {}) => ({
  id, phase, cause: `commit ${id.slice(-7)} pushed to github`, created_at: iso(mins), updated_at: iso(mins - took / 60),
  services: [{ name: 'web', source_commit_hash: `${id.slice(-7)}c0ffee1234567890abcdef1234567890ab` }],
  cause_details: { git_push: { commit_message: message, commit_author: 'Alex' } },
  progress: { success_steps: 6, total_steps: 6, steps: [] }, ...extra,
});
const failedSteps = { total_steps: 6, success_steps: 1, steps: [{ name: 'build', status: 'ERROR', steps: [{ name: 'components', status: 'ERROR', component_name: 'api', reason: { message: 'build failed: exit code 1' } }] }] };
const DOMAINS = { a1: [['academy.puertoink.example', 61]], a2: [['desk.puertoink.example', 12]] }; // domain, days until its certificate runs out
const APPS = [
  { id: 'a1', name: 'puerto-ink-academy', path: '/academy', repo: 'Puert-Ink-Academy/puerto-ink-academy', comps: { services: [{ name: 'web', instance_size_slug: 'apps-s-1vcpu-1gb', instance_count: 1 }], databases: [{ name: 'db', cluster_name: 'academy-db' }] },
    deploys: [dep('d1a7f3e21', 'ACTIVE', 190, 168, 'Lesson progress on the course page'), dep('d1b2c9d04', 'SUPERSEDED', 1500, 171, 'Fix invite email copy'), dep('d1c88aa10', 'SUPERSEDED', 4300, 165, 'Booking calendar: week view')] },
  { id: 'a2', name: 'puertodesk', path: '/desk', repo: 'Puert-Ink-Academy/puertodesk', comps: { services: [{ name: 'api', instance_size_slug: 'apps-s-1vcpu-0.5gb', instance_count: 1 }], static_sites: [{ name: 'web' }] },
    deploys: [dep('d2e41b7c9', 'ERROR', 26, 95, 'Switch reports to the new query builder', { progress: failedSteps }), dep('d2f09ad33', 'ACTIVE', 2900, 142, 'Daily takings report'), dep('d2a7711ee', 'SUPERSEDED', 7100, 150, 'Artist schedule')] },
  { id: 'a3', name: 'agenda', path: '/agenda', repo: 'akuma-phawx/agenda', comps: { static_sites: [{ name: 'web' }], services: [{ name: 'api', instance_size_slug: 'apps-s-1vcpu-0.5gb', instance_count: 1 }], databases: [{ name: 'db', cluster_name: 'agenda-db' }] },
    building: dep('d3bb20f51', 'BUILDING', 2, 0, 'Inbox and mission control', { progress: { success_steps: 2, total_steps: 6, steps: [{ name: 'build', status: 'RUNNING' }] } }),
    deploys: [dep('d39c1d2a8', 'ACTIVE', 75, 118, 'Claude connector: let Claude read and change the agenda'), dep('d3771e0b2', 'SUPERSEDED', 400, 121, 'New cosmos Home Screen icon')] },
];
const doApi = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = (code, body) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body)); };
  // The log address is a signed link on the real thing: no token goes with it.
  if (u.pathname === '/log') return res.end('› api: installing dependencies\nadded 212 packages in 9s\n› api: npm run build\n\n> puertodesk-api@1.4.0 build\n> tsc -p .\n\nsrc/reports/query.ts(42,18): error TS2339: Property \'groupByDay\' does not exist on type \'QueryBuilder<Taking>\'.\nsrc/reports/query.ts(57,9): error TS2554: Expected 2 arguments, but got 1.\n\nFound 2 errors in the same file, starting at: src/reports/query.ts:42\n\nERROR: failed to build: exit status 2\n');
  if (req.headers.authorization !== `Bearer ${TOKEN}`) return json(401, { message: 'Unable to authenticate you' });
  const shape = (a) => ({
    id: a.id, spec: { name: a.name, envs: [{ key: 'NODE_ENV', value: 'production' }, { key: 'DATABASE_URL', value: 'EV[1:demo]', type: 'SECRET' }, { key: 'SESSION_SECRET', value: 'EV[1:demo]', type: 'SECRET' }, { key: 'RESEND_API_KEY', value: 'EV[1:demo]', type: 'SECRET' }], ...Object.fromEntries(Object.entries(a.comps).map(([k, list]) => [k, list.map((c) => ({ ...c, github: { repo: a.repo, branch: 'main' } }))])) },
    live_url: site(a.path), region: { slug: 'ams', label: 'Amsterdam' }, updated_at: (a.building || a.deploys[0]).created_at, tier_slug: 'basic',
    active_deployment: a.deploys.find((d) => d.phase === 'ACTIVE'), in_progress_deployment: a.building || undefined, pinned_deployment: a.pinned || undefined,
    domains: (DOMAINS[a.id] || []).map(([domain, days]) => ({ spec: { domain }, phase: 'ACTIVE', certificate_expires_at: new Date(Date.now() + days * 864e5).toISOString() })),
  });
  if (req.method === 'POST') {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : {};
      let m = /^\/v2\/apps\/(\w+)\/(deployments|restart|rollback|rollback\/validate|rollback\/commit|rollback\/revert)$/.exec(u.pathname);
      const a = m && APPS.find((x) => x.id === m[1]);
      if (m && !a) return json(404, { message: 'app not found' });
      const start = (message, secs = 45) => { // a deploy that finishes by itself after a while
        const live = a.deploys.find((d) => d.phase === 'ACTIVE');
        const d = dep(`d${a.id.slice(1)}${Math.random().toString(16).slice(2, 9)}`, 'BUILDING', 0, 0, message, { progress: { success_steps: 1, total_steps: 6, steps: [{ name: 'build', status: 'RUNNING' }] } });
        a.building = d;
        setTimeout(() => { if (a.building === d) d.progress = { success_steps: 4, total_steps: 6, steps: [{ name: 'deploy', status: 'RUNNING' }] }; }, secs * 500).unref();
        setTimeout(() => {
          if (a.building !== d) return;
          if (live) live.phase = 'SUPERSEDED';
          Object.assign(d, { phase: 'ACTIVE', updated_at: new Date().toISOString(), progress: { success_steps: 6, total_steps: 6, steps: [] } });
          a.deploys.unshift(d); a.building = null;
        }, secs * 1000).unref();
        return d;
      };
      if (m && m[2] === 'deployments') return json(200, { deployment: start(body.force_build ? 'Manual deploy, built from scratch' : (a.deploys.find((d) => d.phase === 'ERROR') || a.deploys[0]).cause_details.git_push.commit_message) });
      if (m && m[2] === 'restart') return json(200, { deployment: start('Restart', 20) });
      if (m && m[2] === 'rollback/validate') {
        const to = a.deploys.find((d) => d.id === body.deployment_id);
        if (!to || to.phase !== 'SUPERSEDED') return json(200, { valid: false, error: { code: 'incompatible_result', message: 'deployment result is unsuitable for rollback' } });
        return json(200, { valid: true, warnings: (a.comps.static_sites || []).length ? [{ code: 'static_site_requires_rebuild', message: 'static sites need a rebuild' }] : [] });
      }
      if (m && m[2] === 'rollback') {
        const to = a.deploys.find((d) => d.id === body.deployment_id);
        const live = a.deploys.find((d) => d.phase === 'ACTIVE');
        if (live) live.phase = 'SUPERSEDED';
        const d = dep(`d${a.id.slice(1)}${Math.random().toString(16).slice(2, 9)}`, 'ACTIVE', 0, 30, to.cause_details.git_push.commit_message, { cloned_from: to.id });
        a.deploys.unshift(d); a.pinned = d;
        return json(200, { deployment: d });
      }
      if (m && m[2] === 'rollback/commit') { a.pinned = null; return json(200, {}); }
      if (m && m[2] === 'rollback/revert') { a.pinned = null; return json(200, { deployment: start('Back to the latest version', 30) }); }
      m = /^\/v2\/apps\/(\w+)\/deployments\/(\w+)\/cancel$/.exec(u.pathname);
      const x = m && APPS.find((y) => y.id === m[1]);
      if (x?.building?.id === m[2]) { const d = x.building; d.phase = 'CANCELED'; d.updated_at = new Date().toISOString(); x.deploys.unshift(d); x.building = null; return json(200, { deployment: d }); }
      json(409, { message: 'deployment is not in progress' });
    });
    return;
  }
  if (u.pathname === '/v2/apps/tiers/instance_sizes') return json(200, { instance_sizes: [{ slug: 'apps-s-1vcpu-0.5gb', usd_per_month: '5.00' }, { slug: 'apps-s-1vcpu-1gb', usd_per_month: '12.00' }] });
  if (u.pathname === '/v2/billing/my/costs') {
    const d = new Date(), month = d.toISOString().slice(0, 7), prev = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
    return json(200, { periods: [
      { period_start: `${prev}-01`, period_end: `${prev}-30`, status: 'final', gross_total: '58.12', net_total: '58.12', items: [] },
      { period_start: `${month}-01`, period_end: d.toISOString().slice(0, 10), status: 'estimated', gross_total: '41.87', net_total: '41.87', items: [
        { name: 'Managed Databases', gross: '22.40', net: '22.40' }, { name: 'App Platform', gross: '16.13', net: '16.13' }, { name: 'Spaces Object Storage', gross: '3.34', net: '3.34' }] }] });
  }
  let hm = /^\/v2\/apps\/(\w+)\/health$/.exec(u.pathname);
  if (hm) {
    const a = APPS.find((x) => x.id === hm[1]);
    return json(200, { app_health: { components: [...(a.comps.services || [])].map((c, i) => ({ name: c.name, cpu_usage_percent: 4 + hm[1].charCodeAt(1) % 7 + i, memory_usage_percent: 36 + hm[1].charCodeAt(1) % 11, replicas_desired: 1, replicas_ready: 1, state: 'HEALTHY' })) } });
  }
  if (u.pathname === '/v2/apps') return json(200, { apps: APPS.map(shape) });
  if (u.pathname === '/v2/account') return json(200, { account: { email: 'alex@example.com', team: { name: 'Puerto Ink' } } });
  if (u.pathname === '/v2/databases') return json(200, { databases: [
    { id: 'db1', name: 'agenda-db', engine: 'pg', version: '16', status: 'online', size: 'db-s-1vcpu-1gb', region: 'ams3', num_nodes: 1 },
    { id: 'db2', name: 'academy-db', engine: 'pg', version: '16', status: 'online', size: 'db-s-1vcpu-2gb', region: 'ams3', num_nodes: 1 }] });
  if (u.pathname === '/v2/customers/my/balance') return json(200, { month_to_date_usage: '41.87', generated_at: iso(60) });
  let m = /^\/v2\/apps\/(\w+)\/deployments$/.exec(u.pathname);
  if (m) { const a = APPS.find((x) => x.id === m[1]); return json(200, { deployments: [a.building, ...a.deploys].filter(Boolean).sort((x, y) => new Date(y.created_at) - new Date(x.created_at)) }); }
  m = /^\/v2\/apps\/(\w+)\/deployments\/(\w+)\/logs$/.exec(u.pathname);
  if (m) return json(200, { historic_urls: [`http://127.0.0.1:${doPort}/log`] });
  if (u.pathname.startsWith('/v2/monitoring/metrics/apps/')) {
    const t = Math.floor(Date.now() / 1000), mem = u.pathname.endsWith('memory_percentage');
    const seed = [...(u.searchParams.get('app_id') || 'x')].reduce((a, c) => a + c.charCodeAt(0), 0);
    const values = Array.from({ length: 180 }, (_, i) => [t - (179 - i) * 120, String((mem ? 38 : 6) + Math.sin((i + seed) / 9) * (mem ? 4 : 5) + Math.sin(i / 2.3) * 1.5 + (i > 150 && !mem ? (i - 150) * 0.6 : 0))]);
    return json(200, { status: 'success', data: { resultType: 'matrix', result: [{ metric: { app_component: mem ? 'api' : 'api', app_component_instance: 'api-0' }, values }] } });
  }
  json(404, { message: 'not found' });
});
const doPort = await listen(doApi);

// ---------- Claude (sorts the demo mail; answers chat with a line) ----------
const SORTED = {
  'Deed signing': { cat: 'todo', pri: 1, sum: 'Notary needs your ID copy before the signing appointment', todo: 'Send the ID copy', when: new Date(Date.now() + 6 * 864e5).toISOString().slice(0, 10), time: '10:30' },
  'Dinner on Friday': { cat: 'reply', pri: 1, sum: 'Asks if Friday 20:00 at Nikos works, and to bring the tickets', todo: 'Answer Maria' },
  'Mortgage offer': { cat: 'reply', pri: 2, sum: 'Advisor sent the offer and wants a call this week', todo: 'Pick a time for the call' },
  'invoice': { cat: 'receipt', pri: 3, sum: 'Hosting invoice for November, paid by card' },
  'Flight': { cat: 'event', pri: 2, sum: 'Booking confirmed: Amsterdam to Valencia, with check-in from 30 hours before', when: new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10), time: '09:45' },
  'New sign-in': { cat: 'security', pri: 2, sum: 'Sign-in to your account from a new laptop in Amsterdam' },
  'This week': { cat: 'newsletter', pri: 3, sum: 'Weekly digest of frontend articles' },
  'padel': { cat: 'social', pri: 3, sum: 'Club news and next month’s ladder' },
  'Quick question': { cat: 'reply', pri: 2, sum: 'Dana asks whether the booking export can include artist names', todo: 'Answer Dana' },
};
// A scripted Nova, enough to try the conversation: it uses the mailbox and apps tools the way the real one would.
function chat(j, res) {
  const ev = (o) => res.write(`event: ${o.type}\ndata: ${JSON.stringify(o)}\n\n`);
  res.setHeader('content-type', 'text/event-stream');
  ev({ type: 'message_start', message: { usage: { input_tokens: 10 } } });
  const say = (text) => {
    ev({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
    for (const w of text.split(' ')) ev({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: w + ' ' } });
    ev({ type: 'content_block_stop', index: 0 });
    ev({ type: 'message_delta', delta: { stop_reason: 'end_turn' } });
  };
  const use = (name, input) => {
    ev({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: `tu_${Date.now()}`, name, input: {} } });
    ev({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } });
    ev({ type: 'content_block_stop', index: 0 });
    ev({ type: 'message_delta', delta: { stop_reason: 'tool_use' } });
  };
  const blocks = (m) => (typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content);
  const last = j.messages[j.messages.length - 1];
  const asked = [...j.messages].reverse().find((m) => m.role === 'user' && blocks(m).some((b) => b.type === 'text'));
  const q = blocks(asked).filter((b) => b.type === 'text').map((b) => b.text).join(' ');
  const used = j.messages.filter((m) => m.role === 'assistant').flatMap(blocks).filter((b) => b.type === 'tool_use').map((b) => b.name);
  const has = (n) => j.tools.some((t) => t.name === n);
  const answering = blocks(last).some((b) => b.type === 'tool_result');
  const id = /message id (\S+?)\)/.exec(q)?.[1];
  if (/draft a reply/i.test(q) && id && has('draft_reply')) {
    if (!used.includes('read_email')) use('read_email', { id });
    else if (!used.includes('draft_reply')) use('draft_reply', { id, text: 'Hi Maria,\n\nFriday at 20:00 works, see you at Nikos. I have the tickets.\n\nAlex' });
    else say(/skipped/.test(JSON.stringify(last.content)) ? 'Left as it is. Say the word if you want another version.' : 'Saved in your Drafts, ready for you to send.');
  } else if (/roll.?back|go back/i.test(q) && has('app_action')) {
    if (!used.includes('app_history')) use('app_history', { app: 'academy' });
    else if (!used.includes('app_action')) use('app_action', { app: 'puerto-ink-academy', action: 'rollback' });
    else say(/skipped/.test(JSON.stringify(last.content)) ? 'Left as it is: the Academy stays on the current version.' : 'Done. The Academy is back on “Fix invite email copy” and held there, so new pushes wait. Keep it once you are sure, or undo it to return to the latest version.');
  } else if (/redeploy|deploy again|restart/i.test(q) && has('app_action')) {
    const action = /restart/i.test(q) ? 'restart' : 'redeploy';
    if (!used.includes('app_action')) use('app_action', { app: 'puertodesk', action });
    else say(/skipped/.test(JSON.stringify(last.content)) ? 'Left as it is.' : action === 'restart' ? 'PuertoDesk is restarting, one instance at a time.' : 'A new deploy of PuertoDesk has started. I will not know if the type error is fixed until the build gets there, so keep an eye on it.');
  } else if (/alcohol|habit|kept it|slipped/i.test(q) && has('mark_habit')) {
    const state = /slip|drank|had a (drink|beer|wine)/i.test(q) ? 'slipped' : 'kept';
    if (!used.includes('mark_habit')) use('mark_habit', { habit: 'no alcohol', state });
    else say(/skipped/.test(JSON.stringify(last.content)) ? 'Left as it is.' : state === 'kept' ? 'Noted: no alcohol today. That makes five days in a row.' : 'Noted as a slip. The count starts again with the next kept day.');
  } else if (/breakfast|lunch|dinner/i.test(q) && /window|move|shift|earlier|later/i.test(q) && has('set_meal_window')) {
    if (!used.includes('set_meal_window')) use('set_meal_window', { name: 'dinner', from: '19:30', to: '20:30' });
    else say(/skipped/.test(JSON.stringify(last.content)) ? 'Left as it is: dinner stays from 20:00 to 21:00.' : 'Dinner now runs from 19:30 to 20:30, every day.');
  } else if (/why|\blogs?\b|build/i.test(q) && has('app_logs')) {
    if (!used.includes('app_logs')) use('app_logs', { app: 'puertodesk', type: 'build' });
    else say('The build stopped on a type error: groupByDay does not exist on QueryBuilder<Taking>, in src/reports/query.ts line 42, and the call on line 57 is one argument short. The new query builder renamed that method, so update those two calls and push again. The version from two days ago is still serving, so nobody noticed.');
  } else if (/\b(week|money|goals?)\b/i.test(q) && has('show_card')) {
    const kind = /money/i.test(q) ? 'money' : /goal/i.test(q) ? 'goals' : 'week';
    if (!used.includes('show_card')) use('show_card', { kind });
    else say(kind === 'week' ? 'Two things left today. Friday is the full one: on call, Maria’s birthday and board games at 19:30, so keep Thursday evening light.'
      : kind === 'money' ? 'Payday is in three days, and every euro of it already has a place.' : 'One reached, six open. The 74 kg goal is the next one due.');
  } else if (/inbox|mail/i.test(q) && has('inbox')) {
    if (!answering) use('inbox', { filter: 'needs' });
    else say('Four are waiting. The notary first: they need a copy of your ID before Friday for Monday’s signing. Then Maria about dinner on Friday, Jeroen wants twenty minutes on the mortgage offer, and Dana has a question about the booking export.');
  } else if (/apps?\b/i.test(q) && has('apps_status')) {
    if (!answering) use('apps_status', {});
    else say('PuertoDesk’s last deploy failed while building, though the version before it is still live. Agenda is deploying as we speak, and the Academy, your portfolio and the yachting site are all answering normally.');
  } else if (blocks(last).some((b) => b.type === 'image')) {
    say('That is a ticket for Saturday at 20:30. Shall I put it in your agenda?');
  } else say('This is the stand-in for Claude that the demo uses, so my repertoire is short: ask me about your inbox or your apps.');
  ev({ type: 'message_stop' });
  res.end();
}

const ai = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const j = JSON.parse(body);
    if (j.stream) return chat(j, res);
    const text = typeof j.messages[0].content === 'string' ? j.messages[0].content : '';
    res.setHeader('content-type', 'application/json');
    if (text.includes('<log>')) return res.end(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ cause: 'The build stops in src/reports/query.ts: groupByDay does not exist on QueryBuilder (TS2339).', fix: 'Rename the call to the new method, or add groupByDay to the query builder, then deploy again.' }) }] }));
    if (/<email id=/.test(text)) {
      const out = [...text.matchAll(/<email id="(\d+)">[\s\S]*?Subject: (.*)/g)].map(([, id, subject]) => ({ id, ...(Object.entries(SORTED).find(([k]) => subject.toLowerCase().includes(k.toLowerCase()))?.[1] || { cat: 'info', pri: 3, sum: 'General update' }) }));
      return res.end(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(out) }] }));
    }
    res.end(JSON.stringify({ content: [{ type: 'text', text: 'TITLE: ☀️ A light Tuesday, one thing can’t wait\nTEXT: Good morning, Alex. Your run is done, so today is the side project and a clean flat. The notary needs your ID copy before Monday’s signing, and Maria is waiting to hear about Friday. PuertoDesk’s last deploy failed on a type error, the live version is fine. Maria’s birthday is in three days: worth sorting a gift tonight.' }] }));
  });
});
const aiPort = await listen(ai);

// ---------- the mailbox ----------
const mail = (h, body) => Object.entries(h).map(([k, v]) => `${k}: ${v}`).join('\r\n') + '\r\n\r\n' + body;
const m = (mins, flags, from, subject, body, extra = {}) => ({ internaldate: ago(mins), flags, raw: mail({ From: from, To: 'alex@example.com', Subject: subject, 'Message-ID': `<${Math.random().toString(36).slice(2)}@demo>`, ...extra }, body) });
const imap = hoodiecrow({
  plugins: ['ID', 'SPECIAL-USE', 'MOVE', 'UIDPLUS', 'X-GM-EXT-1', 'UNSELECT', 'LITERALPLUS', 'ENABLE'],
  users: { 'alex@example.com': { password: 'demo-app-password' } },
  storage: {
    INBOX: { messages: [
      m(3200, ['\\Seen'], 'Padel Club Oost <news@padel-oost.example>', 'Your padel club in December', 'Club news, the winter ladder and the new booking rules.', { 'List-Unsubscribe': '<https://padel-oost.example/u>' }),
      m(2700, ['\\Seen'], 'Frontend Weekly <hello@frontendweekly.example>', 'This week: view transitions everywhere', 'Ten links worth your time this week.', { 'List-Unsubscribe': '<https://frontendweekly.example/u>' }),
      m(1900, ['\\Seen'], 'Cloudhost Billing <billing@cloudhost.example>', 'Your invoice for November', 'Thanks for your payment. Total: EUR 41.87, paid by card ending 4417.'),
      m(1300, [], 'Account security <no-reply@accounts.example>', 'New sign-in to your account', 'We noticed a new sign-in from a laptop in Amsterdam. If this was you, there is nothing to do.'),
      m(840, [], 'Skyline Air <bookings@skyline-air.example>', 'Flight confirmed: Amsterdam to Valencia', 'Your booking XK4P2L is confirmed. Departure 09:45 from Amsterdam. Online check-in opens 30 hours before.'),
      m(420, [], 'Dana Visser <dana@puertoink.example>', 'Quick question about the booking export', 'Hi Alex,\r\n\r\nCan the booking export include the artist names? The studio managers keep asking.\r\n\r\nThanks,\r\nDana'),
      m(260, [], 'Jeroen de Wit <jeroen@hypotheekhuis.example>', 'Mortgage offer: can we call this week?', 'Hi Alex,\r\n\r\nThe bank sent the offer. I would like to walk you through it this week, 20 minutes is enough. Which day suits you?\r\n\r\nJeroen'),
      m(95, [], 'Maria P <maria@example.gr>', 'Dinner on Friday?', 'Hey! Are you free on Friday at 20:00? At Nikos. And bring the tickets!\r\n\r\nM.'),
      m(35, [], 'Notariskantoor Zuid <afspraken@notaris-zuid.example>', 'Deed signing: we still need your ID copy', 'Dear Alex,\r\n\r\nFor the signing appointment on Monday at 10:30 we still need a copy of your ID. Could you send it before Friday?\r\n\r\nKind regards,\r\nNotariskantoor Zuid'),
    ] },
    '': { separator: '/', folders: { '[Gmail]': { flags: ['\\Noselect'], folders: { 'All Mail': { 'special-use': '\\All' }, Drafts: { 'special-use': '\\Drafts' }, Trash: { 'special-use': '\\Trash' } } } } },
  },
});
const imapPort = await new Promise((ok) => imap.listen(0, () => ok(imap.address().port)));

// ---------- the server ----------
const db = new pg.Pool({ connectionString: DB });
await db.query('drop table if exists agenda_state, agenda_snapshots, agenda_kv, agenda_push, agenda_sent, agenda_connections, agenda_checks, agenda_mail, agenda_actions, mcp_clients, mcp_tokens, mcp_undo');
const server = spawn(process.execPath, [fileURLToPath(new URL('../server.mjs', import.meta.url))], {
  env: { ...process.env, DATABASE_URL: DB, SYNC_TOKEN: KEY, PORT: String(PORT), DO_API_URL: `http://127.0.0.1:${doPort}`, ANTHROPIC_API_URL: `http://127.0.0.1:${aiPort}`, ANTHROPIC_API_KEY: 'demo', MONITOR_ALLOW_PRIVATE: '1', APPS_CHECK_EVERY_MS: '4000', APPS_LIST_EVERY_MS: '5000' },
  stdio: 'inherit',
});
const base = `http://127.0.0.1:${PORT}`;
for (let i = 0; i < 80; i++) { if (await fetch(`${base}/api/health`).then((r) => r.ok).catch(() => false)) break; await wait(150); }
const api = async (path, method = 'GET', body) => {
  const r = await fetch(base + path, { method, headers: { Authorization: `Bearer ${KEY}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${JSON.stringify(j)}`);
  return j;
};

const file = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (file) await api('/api/state', 'PUT', { base: 0, state: JSON.parse(fs.readFileSync(file, 'utf8')) });
await api('/api/connections', 'POST', { kind: 'digitalocean', config: { actions: !process.argv.includes('--read-only') }, secret: { token: TOKEN } });
await api('/api/connections', 'POST', { kind: 'monitor', config: { name: 'Portfolio', url: site('/portfolio') } });
await api('/api/connections', 'POST', { kind: 'monitor', config: { name: 'VPP Yachting', url: site('/yachting') } });
await api('/api/connections', 'POST', { kind: 'imap', config: { user: 'alex@example.com', host: `localhost:${imapPort}`, ai: true }, secret: { password: 'demo-app-password' } });
await api('/api/mail?fresh=1');

// a day of made-up checks, so uptime bars and speed lines have something to show (PuertoDesk had a wobble at lunch)
const snap = await api('/api/apps?fresh=1');
for (const a of snap.apps) {
  const baseMs = { 'puerto-ink-academy': 190, puertodesk: 95, agenda: 45, Portfolio: 270, 'VPP Yachting': 150 }[a.name] || 120;
  const rows = [];
  for (let i = 287; i >= 1; i--) {
    const bad = a.name === 'puertodesk' && i > 118 && i < 126;
    rows.push(`('${a.id}', now() - interval '${i * 5} minutes', ${!bad}, ${bad ? 502 : 200}, ${Math.round(baseMs + Math.sin(i / 7) * baseMs * 0.18 + Math.random() * baseMs * 0.25)})`);
  }
  await db.query(`insert into agenda_checks (target, at, ok, status, ms) values ${rows.join(',')}`);
}
console.log(`\ndemo world is up → ${base}   sync key: ${KEY}\n`);

const stop = () => { server.kill(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
