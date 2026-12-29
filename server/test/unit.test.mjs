// The parts of the server that need no database or network: run with `npm test` in server/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { seal, unseal } from '../vault.mjs';
import http from 'node:http';
import { appOf, deployOf, forecast, isPrivateAddress, priceApp, runningOf, safeUrl, statusOf } from '../apps.mjs';
import { diagnose, errorLines, parseWhy } from '../why.mjs';
import { dbName, throwaway } from './safe.mjs';
import { buildMessage, cleanText, encodeHeader, guess, htmlToText, needsYou, parseTriage, partsOf, serverOf, snippetOf, withQuote } from '../mail.mjs';
import { answer, best, checksOn, DEFAULT_MEALS, habitView, mark, MAX_MEALS, mealAt, mealsOf, mins, openDays, run, shift, unanswered, validMeal } from '../habits.mjs';
import { jobsFor, novaChatOn } from '../features.mjs';
import { buildIcs } from '../agenda.mjs';
import { parseQuick } from '../quickadd.mjs';
import * as times from '../times.mjs';

test('vault: a secret survives sealing, and only with the same key', () => {
  const key = crypto.randomBytes(32), other = crypto.randomBytes(32);
  const blob = seal({ token: 'dop_v1_secret', n: 1 }, key);
  assert.ok(!JSON.stringify(blob).includes('dop_v1_secret'));
  assert.deepEqual(unseal(blob, key), { token: 'dop_v1_secret', n: 1 });
  assert.equal(unseal(blob, other), null);
  assert.equal(unseal({ ...blob, data: Buffer.from('tampered').toString('base64') }, key), null);
  assert.equal(unseal(null, key), null);
});

test('apps: private addresses are recognised', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.5', '172.16.0.1', '172.31.255.1', '169.254.169.254', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', '100.64.0.1']) assert.ok(isPrivateAddress(ip), ip);
  for (const ip of ['8.8.8.8', '172.32.0.1', '104.16.1.1', '2606:4700::1111', '100.63.0.1']) assert.ok(!isPrivateAddress(ip), ip);
});

test('apps: only public web addresses may be watched', async () => {
  await assert.rejects(safeUrl('ftp://example.com'), /https:\/\//);
  await assert.rejects(safeUrl('not a url'), /web address/);
  await assert.rejects(safeUrl('http://127.0.0.1:8080/x'), /private network/);
  await assert.rejects(safeUrl('http://[::1]/'), /private network/);
  await assert.rejects(safeUrl('http://169.254.169.254/latest/meta-data'), /private network/);
});

const RAW_APP = {
  id: 'abc-123', live_url: 'https://desk.example.app', region: { slug: 'ams', label: 'Amsterdam' }, updated_at: '2026-12-20T10:00:00Z',
  spec: {
    name: 'puertodesk',
    services: [{ name: 'api', instance_size_slug: 'apps-s-1vcpu-0.5gb', instance_count: 1, github: { repo: 'Org/desk', branch: 'main' }, envs: [{ key: 'SECRET', value: 'hunter2' }] }],
    static_sites: [{ name: 'web', github: { repo: 'Org/desk', branch: 'main' } }],
    databases: [{ name: 'db', cluster_name: 'desk-db' }],
  },
  active_deployment: {
    id: 'dep-1', phase: 'ACTIVE', cause: 'commit 9a4df0b pushed to github/Org/desk', created_at: '2026-12-20T09:55:00Z', updated_at: '2026-12-20T09:58:10Z',
    services: [{ name: 'api', source_commit_hash: '9a4df0b8e161e323bc3cdf1dc71878080fe144fa' }],
    cause_details: { git_push: { commit_message: 'Fix login redirect\n\nlonger body', commit_author: 'Dev' } },
    progress: { success_steps: 6, total_steps: 6, steps: [] },
  },
};

test('apps: an app is summarised without its environment variables', () => {
  const app = appOf(RAW_APP, { id: 'c_1', label: 'DigitalOcean · Team' });
  assert.equal(app.id, 'do:abc-123');
  assert.equal(app.name, 'puertodesk');
  assert.equal(app.url, 'https://desk.example.app');
  assert.equal(app.repo, 'Org/desk');
  assert.deepEqual(app.components.map((c) => `${c.kind}:${c.name}`), ['service:api', 'static site:web']);
  assert.deepEqual(app.databases, ['desk-db']);
  assert.ok(!JSON.stringify(app).includes('hunter2'), 'env values must never leave the server');
  assert.equal(app.active.phase, 'live');
  assert.equal(app.active.commit, '9a4df0b');
  assert.equal(app.active.message, 'Fix login redirect');
  assert.equal(app.active.took, 190);
  assert.equal(app.building, null);
});

test('apps: deploy phases and failures', () => {
  assert.equal(deployOf(null), null);
  const failed = deployOf({ id: 'd2', phase: 'ERROR', cause: 'manual', created_at: '2026-12-21T10:00:00Z', updated_at: '2026-12-21T10:03:00Z', progress: { total_steps: 6, success_steps: 2, steps: [{ name: 'build', status: 'ERROR', steps: [{ name: 'components', status: 'ERROR', component_name: 'api', reason: { message: 'exit code 1' } }] }] } });
  assert.equal(failed.phase, 'failed');
  assert.equal(failed.failedAt, 'api: exit code 1');
  const building = deployOf({ id: 'd3', phase: 'BUILDING', created_at: '2026-12-21T10:00:00Z', progress: { total_steps: 6, success_steps: 1, steps: [{ name: 'build', status: 'RUNNING' }] } });
  assert.equal(building.phase, 'building');
  assert.equal(building.took, null);
  assert.deepEqual(building.steps, { done: 1, total: 6, now: 'build' });
});

test('apps: status in one word', () => {
  const app = appOf(RAW_APP, { id: 'c', label: 'x' });
  assert.equal(statusOf(app, { last: { ok: true } }), 'live');
  assert.equal(statusOf(app, {}), 'checking');
  assert.equal(statusOf(app, { down: true, last: { ok: false } }), 'down');
  assert.equal(statusOf(app, { last: { ok: true }, latest: { id: 'dep-9', phase: 'failed' } }), 'failed');
  assert.equal(statusOf(app, { last: { ok: true }, latest: { id: 'dep-1', phase: 'live' } }), 'live');
  assert.equal(statusOf({ ...app, building: { id: 'x' } }, { down: true }), 'deploying');
  assert.equal(statusOf({ ...app, active: null, url: '' }, {}), 'idle');
  assert.equal(statusOf({ source: 'monitor', url: 'https://x.y' }, { last: { ok: true } }), 'live');
});

test('mail: HTML becomes readable text', () => {
  const html = '<html><head><style>p{color:red}</style><title>x</title></head><body><!-- hidden --><p>Hi&nbsp;Alex,</p><div>Your order &amp; receipt &#8364;12 &#x2014; thanks!</div><ul><li>One</li><li>Two</li></ul><a href="https://track.example/x?y=1">View it</a><script>evil()</script></body></html>';
  const t = htmlToText(html);
  assert.equal(t, 'Hi Alex,\nYour order & receipt €12 — thanks!\n• One\n• Two\n\nView it');
  assert.ok(!t.includes('evil') && !t.includes('color:red') && !t.includes('track.example'));
});

test('mail: text is tidied and previews skip the quoted mail', () => {
  assert.equal(cleanText('a\u200b  b\r\n\r\n\r\n\r\nc  '), 'a b\n\nc');
  assert.equal(snippetOf('Sounds good, see you then.\n\nOn Mon, 21 Dec 2026 at 10:00, Maria <m@x.gr> wrote:\n> Dinner on Friday?'), 'Sounds good, see you then.');
  assert.equal(snippetOf('Ναι!\n> παλιό'), 'Ναι!');
  assert.ok(snippetOf('word '.repeat(100)).length <= 220);
});

test('mail: headers with Greek or emoji are encoded and folded', () => {
  assert.equal(encodeHeader('Re: plain subject'), 'Re: plain subject');
  const enc = encodeHeader('Απάντηση: δείπνο την Παρασκευή στο κέντρο της πόλης 🍽️');
  assert.ok(enc.split('\r\n ').every((w) => /^=\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=$/.test(w) && w.length <= 75), enc);
  const back = enc.split('\r\n ').map((w) => Buffer.from(w.slice(10, -2), 'base64').toString('utf8')).join('');
  assert.equal(back, 'Απάντηση: δείπνο την Παρασκευή στο κέντρο της πόλης 🍽️');
  assert.ok(!encodeHeader('a\r\nBcc: evil@x.y').includes('\n'), 'no header injection through line breaks');
});

test('mail: a reply draft is a well-formed message', () => {
  const raw = buildMessage({
    from: { name: '', address: 'me@example.com' }, to: [{ name: 'Maria Π', address: 'maria@example.gr' }, { name: 'bad', address: 'not-an-address' }],
    subject: 'Re: Dinner on Friday?', text: withQuote('Yes, 20:00 works.', { date: '2026-12-21T10:00:00Z', fromName: 'Maria', fromAddr: 'maria@example.gr', text: 'Dinner on Friday?\nAt Nikos.' }),
    inReplyTo: '<abc@mail.example.gr>', references: 'junk <one@x> <abc@mail.example.gr>',
  }).toString('utf8');
  const [head, body] = raw.split('\r\n\r\n');
  assert.match(head, /^From: me@example\.com$/m);
  assert.match(head, /^To: =\?UTF-8\?B\?.+\?= <maria@example\.gr>$/m);
  assert.ok(!head.includes('not-an-address'));
  assert.match(head, /^In-Reply-To: <abc@mail\.example\.gr>$/m);
  assert.match(head, /^References: <one@x> <abc@mail\.example\.gr>$/m);
  assert.match(head, /^Message-ID: <[0-9a-f-]+@example\.com>$/m);
  assert.match(head, /^Content-Transfer-Encoding: base64$/m);
  const text = Buffer.from(body.replace(/\r\n/g, ''), 'base64').toString('utf8');
  assert.match(text, /^Yes, 20:00 works\.\r\n\r\nOn .+, Maria wrote:\r\n> Dinner on Friday\?\r\n> At Nikos\./);
  assert.ok(body.split('\r\n').every((l) => l.length <= 76));
});

test('mail: where to connect', () => {
  assert.deepEqual(serverOf({ user: 'a@gmail.com' }), { host: 'imap.gmail.com', port: 993, secure: true, local: false });
  assert.deepEqual(serverOf({ user: 'a@icloud.com', host: '' }), { host: 'imap.mail.me.com', port: 993, secure: true, local: false });
  assert.deepEqual(serverOf({ user: 'a@corp.io', host: 'imaps://mail.corp.io:1993/' }), { host: 'mail.corp.io', port: 1993, secure: false, local: false });
  assert.deepEqual(serverOf({ user: 'a@x.y', host: 'localhost:1143' }), { host: 'localhost', port: 1143, secure: false, local: true });
  assert.throws(() => serverOf({ user: 'a@corp.io' }), /imap\.corp\.io/);
});

test('mail: text parts and attachments are found in a message structure', () => {
  const p = partsOf({ type: 'multipart/mixed', childNodes: [
    { type: 'multipart/alternative', childNodes: [{ part: '1.1', type: 'text/plain' }, { part: '1.2', type: 'text/html' }] },
    { part: '2', type: 'application/pdf', disposition: 'attachment', dispositionParameters: { filename: 'invoice.pdf' }, size: 1234 },
    { part: '3', type: 'image/png', parameters: { name: 'logo.png' }, size: 10 },
  ] });
  assert.equal(p.plain, '1.1'); assert.equal(p.html, '1.2');
  assert.deepEqual(p.attachments.map((a) => a.name), ['invoice.pdf', 'logo.png']);
  assert.deepEqual(partsOf({ type: 'text/html' }), { plain: null, html: '1', attachments: [] });
});

test('mail: sorting without AI', () => {
  assert.deepEqual(guess({ subject: 'Hi', hints: { cat: 'promotions' } }), { cat: 'promo', pri: 3, sum: '' });
  assert.equal(guess({ subject: 'Your receipt from Apple', hints: {} }).cat, 'receipt');
  assert.equal(guess({ subject: 'Weekly digest', hints: { list: true } }).cat, 'newsletter');
  assert.equal(guess({ subject: 'Security alert', hints: {} }).cat, 'security');
  assert.deepEqual(guess({ subject: 'Dinner?', hints: {}, unread: true }), { cat: 'reply', pri: 2, sum: '' });
  assert.equal(guess({ subject: 'Dinner?', hints: {}, unread: false }).pri, 3);
});

test('mail: the model\'s answer is cleaned up', () => {
  const answer = 'Here you go:\n[{"id":"1","cat":"reply","pri":1,"sum":"Asks  about dinner\\non Friday","todo":"Answer Maria","when":"2026-12-25","time":"9:30"},{"id":"2","cat":"nonsense","pri":1},{"id":"3","cat":"promo","pri":9,"sum":"Sale","when":"soon"}]';
  const m = parseTriage(answer, ['1', '2', '3']);
  assert.deepEqual(m.get('1'), { cat: 'reply', pri: 1, sum: 'Asks about dinner on Friday', todo: 'Answer Maria', when: '2026-12-25', time: '09:30' });
  assert.equal(m.has('2'), false);
  assert.deepEqual(m.get('3'), { cat: 'promo', pri: 3, sum: 'Sale' });
  assert.equal(parseTriage('sorry, no', ['1']).size, 0);
  assert.equal(parseTriage('[{"id":"1","cat":"info"', ['1']).size, 0);
});

test('mail: what still needs you', () => {
  const base = { in_inbox: true, handled: false, answered: false };
  assert.equal(needsYou({ ...base, triage: { cat: 'reply', pri: 2 } }), true);
  assert.equal(needsYou({ ...base, triage: { cat: 'reply', pri: 3 } }), false);
  assert.equal(needsYou({ ...base, triage: { cat: 'info', pri: 1 } }), true);
  assert.equal(needsYou({ ...base, triage: { cat: 'newsletter', pri: 2 } }), false);
  assert.equal(needsYou({ ...base, answered: true, triage: { cat: 'reply', pri: 1 } }), false);
  assert.equal(needsYou({ ...base, handled: true, triage: { cat: 'todo', pri: 1 } }), false);
  assert.equal(needsYou({ ...base, in_inbox: false, triage: { cat: 'todo', pri: 1 } }), false);
  assert.equal(needsYou({ ...base, triage: null }), false);
});

test('the demo and the tests only ever wipe a throwaway database', () => {
  assert.equal(dbName('postgresql://postgres@127.0.0.1:5432/agenda_test'), 'agenda_test');
  assert.ok(throwaway('postgresql://postgres@127.0.0.1:5432/agenda_test'));
  assert.ok(throwaway('postgresql://postgres@localhost/agenda_demo?sslmode=disable'));
  assert.ok(throwaway('postgres://u:p@db/agenda-test', ['test']));
  // the real thing, in the shapes a managed database comes in
  for (const real of [
    'postgresql://doadmin:secret@db-postgresql-ams3-1234-do-user-1.b.db.ondigitalocean.com:25060/defaultdb?sslmode=require',
    'postgresql://doadmin:secret@host:25060/agenda?sslmode=require',
    'postgresql://postgres@localhost:5432/agenda',
    'postgresql://postgres@localhost:5432/latest',
    'postgresql://postgres@localhost:5432/',
    'not an address',
    '',
  ]) assert.equal(throwaway(real), false, real);
  assert.equal(throwaway('postgresql://postgres@localhost/agenda_demo', ['test']), false, 'the tests want a _test database');
});

test('apps: what the app keeps of an app, and what it leaves out', () => {
  const a = appOf({
    id: 'x1', tier_slug: 'basic', live_url: 'https://desk.example',
    spec: { name: 'desk', envs: [{ key: 'SENTRY_DSN', value: 'https://secret@sentry', scope: 'RUN_TIME' }], services: [{ name: 'api', instance_size_slug: 'apps-s-1vcpu-1gb', instance_count: 2, envs: [{ key: 'DATABASE_URL', value: 'EV[1:abc]', type: 'SECRET' }] }], static_sites: [{ name: 'web' }] },
    domains: [{ spec: { domain: 'desk.example' }, phase: 'ACTIVE', certificate_expires_at: '2027-02-01T00:00:00Z' }, { phase: 'PENDING' }],
    pinned_deployment: { id: 'd9', phase: 'ACTIVE', created_at: '2026-12-01T10:00:00Z' },
  }, { id: 'c1', label: 'Team', config: { actions: true } });
  assert.equal(a.canAct, true);
  assert.equal(a.tier, 'basic');
  assert.deepEqual(a.domains, [{ name: 'desk.example', phase: 'active', certExpires: '2027-02-01T00:00:00Z' }]);
  assert.deepEqual(a.envs, [{ key: 'SENTRY_DSN', where: 'app', secret: false }, { key: 'DATABASE_URL', where: 'api', secret: true }]);
  assert.ok(!JSON.stringify(a).includes('sentry') && !JSON.stringify(a).includes('EV[1'), 'never a value');
  assert.equal(a.pinned.id, 'd9');
  assert.equal(appOf({ id: 'x2', spec: { name: 'ro' } }, { id: 'c2', label: 'T', config: {} }).canAct, false);

  priceApp(a, new Map([['apps-s-1vcpu-1gb', { usd: 12 }]]));
  assert.equal(a.cost, 24);
  assert.equal(a.components.find((c) => c.name === 'api').usd, 24);
  assert.equal(a.components.find((c) => c.name === 'web').usd, undefined);
  assert.equal(priceApp(appOf({ id: 'x3', spec: { name: 's', static_sites: [{ name: 'web' }] } }, { id: 'c', label: '', config: {} }), new Map()).cost, null);
});

test('apps: health of the running parts, in either shape', () => {
  const want = [{ name: 'web', state: 'healthy', cpu: 5.6, memory: 20.3, ready: 2, desired: 1 }];
  const comp = { name: 'web', cpu_usage_percent: 5.555, memory_usage_percent: 20.32, replicas_desired: 1, replicas_ready: 2, state: 'HEALTHY' };
  assert.deepEqual(runningOf({ app_health: { components: [comp] } }), want);
  assert.deepEqual(runningOf({ components: [comp] }), want);
  assert.deepEqual(runningOf({}), []);
  assert.deepEqual(runningOf({ components: [{ name: 'w', state: 'UNHEALTHY' }] }), [{ name: 'w', state: 'unhealthy', cpu: null, memory: null, ready: null, desired: null }]);
});

test('apps: where the month is heading', () => {
  assert.equal(forecast(10, new Date('2026-12-11T00:00:00Z')), 31); // 10 days gone, $1 a day, 31 days
  assert.equal(forecast(10, new Date('2026-12-02T06:00:00Z')), null, 'too early in the month to say');
  assert.equal(forecast(0, new Date('2026-12-20T00:00:00Z')), null);
  assert.equal(forecast(14, new Date('2027-02-15T00:00:00Z')), 28);
});

test('why a deploy failed: the telling lines of a log', async () => {
  const log = [
    '2026-12-22T10:00:01Z [api] npm warn deprecated inflight@1.0.6',
    '2026-12-22T10:00:05Z [api] > build',
    '2026-12-22T10:00:06Z [api] src/reports.ts(41,7): error TS2304: Cannot find name \'ReportRun\'.',
    '2026-12-22T10:00:06Z [api]     at compile (/workspace/node_modules/typescript/lib/tsc.js:1:1)',
    '2026-12-22T10:00:07Z [api] npm error Lifecycle script `build` failed with error:',
    '2026-12-22T10:00:07Z [api] building: exit status 2',
  ].join('\n');
  const lines = errorLines(log);
  assert.equal(lines[0], "src/reports.ts(41,7): error TS2304: Cannot find name 'ReportRun'.");
  assert.ok(!lines.some((l) => /deprecated|tsc\.js/.test(l)), 'warnings and stack frames are noise');
  assert.deepEqual(errorLines('all good\ndone'), []);

  // without a key for Claude the log itself has to do
  const plain = await diagnose({ app: 'desk', deploy: { failedAt: 'api: build failed' }, log });
  assert.equal(plain.by, 'log');
  assert.match(plain.cause, /failed with error|exit status 2/);
  assert.deepEqual(await diagnose({ app: 'desk', deploy: { failedAt: 'api: build failed' }, log: '' }), { cause: 'api: build failed', fix: '', by: 'step' });

  assert.deepEqual(parseWhy('Sure: {"cause":"No build script.","fix":"Add one."} hope that helps'), { cause: 'No build script.', fix: 'Add one.' });
  assert.equal(parseWhy('{"fix":"only a fix"}'), null);
  assert.equal(parseWhy('I cannot tell'), null);
  assert.equal(parseWhy('{"cause":' + JSON.stringify('x'.repeat(900)) + '}').cause.length, 240);
});

test('DigitalOcean: a refusal says what is missing, in words', async () => {
  const srv = http.createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url.startsWith('/v2/apps/a1/restart')) { res.statusCode = 403; return res.end(JSON.stringify({ id: 'forbidden', message: 'You are not authorized to perform this operation' })); }
    if (req.url.startsWith('/v2/apps/a1/rollback/commit')) { res.statusCode = 200; return res.end(''); }
    if (req.url.startsWith('/v2/apps/a1/deployments')) { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => res.end(JSON.stringify({ got: JSON.parse(b), method: req.method, type: req.headers['content-type'], auth: req.headers.authorization }))); return; }
    res.statusCode = 422; res.end(JSON.stringify({ message: 'the app is pinned' }));
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  process.env.DO_API_URL = `http://127.0.0.1:${srv.address().port}`;
  const { doSend, DoError } = await import('../do.mjs?unit');
  try {
    const sent = await doSend('tok', 'POST', '/v2/apps/a1/deployments', { force_build: true });
    assert.deepEqual(sent, { got: { force_build: true }, method: 'POST', type: 'application/json', auth: 'Bearer tok' });
    assert.deepEqual(await doSend('tok', 'POST', '/v2/apps/a1/rollback/commit'), {}, 'an empty answer is fine');
    await assert.rejects(doSend('tok', 'POST', '/v2/apps/a1/restart'), (e) => e instanceof DoError && e.status === 403 && /not allowed to change apps: it needs “update” for apps, or full access/.test(e.message));
    await assert.rejects(doSend('tok', 'POST', '/v2/apps/a1/other'), (e) => e.status === 422 && e.message === 'the app is pinned');
  } finally { delete process.env.DO_API_URL; srv.close(); }
});

// ---------- habits and meal windows ----------

const H = (since, log, name = 'no alcohol', id = 'h1') => ({ id, name, since, log });

test('habits: days in a row', () => {
  const t = '2026-12-22';
  // today having no answer yet does not break the run: the day is not over
  assert.equal(run(H('2026-12-01', { '2026-12-19': 1, '2026-12-20': 1, '2026-12-21': 1 }), t), 3);
  assert.equal(run(H('2026-12-01', { '2026-12-20': 1, '2026-12-21': 1, '2026-12-22': 1 }), t), 3);
  // a slip today ends it
  assert.equal(run(H('2026-12-01', { '2026-12-20': 1, '2026-12-21': 1, '2026-12-22': 0 }), t), 0);
  // before today, a day without an answer breaks it just like a slip
  assert.equal(run(H('2026-12-01', { '2026-12-18': 1, '2026-12-20': 1, '2026-12-21': 1 }), t), 2);
  assert.equal(run(H('2026-12-01', { '2026-12-19': 1, '2026-12-20': 0, '2026-12-21': 1 }), t), 1);
  // nothing before the start counts, even when an old answer is still stored
  assert.equal(run(H('2026-12-21', { '2026-12-19': 1, '2026-12-20': 1, '2026-12-21': 1 }), t), 1);
  // month ends, the year end, and the night the clocks change
  assert.equal(run(H('2026-11-01', { '2026-11-29': 1, '2026-11-30': 1, '2026-12-01': 1 }), '2026-12-02'), 3);
  assert.equal(run(H('2026-12-01', { '2026-12-30': 1, '2026-12-31': 1, '2027-01-01': 1 }), '2027-01-01'), 3);
  assert.equal(run(H('2027-03-01', { '2027-03-27': 1, '2027-03-28': 1, '2027-03-29': 1 }), '2027-03-29'), 3);
  // anything that is not a clear yes or no is no answer
  assert.equal(run(H('2026-12-01', { '2026-12-20': 1, '2026-12-21': 2 }), t), 0);
  assert.equal(answer(H('2026-12-01', { '2026-12-21': 2 }), '2026-12-21'), 'open');
  assert.equal(run(H('2026-12-22', {}), t), 0);
  assert.equal(run({ id: 'x', name: 'no log at all', since: '2026-12-01' }, t), 0);
});

test('habits: the longest run, the days still open, and changing a day', () => {
  const h = H('2026-12-01', { '2026-12-01': 1, '2026-12-02': 1, '2026-12-03': 0, '2026-12-04': 1, '2026-12-05': 1, '2026-12-06': 1, '2026-12-08': 1 });
  assert.equal(best(h), 3);
  assert.equal(best(H('2026-12-01', {})), 0);
  assert.equal(best(H('2026-12-05', h.log)), 2, 'days before the start are not part of a run');
  assert.deepEqual(openDays(h, '2026-12-10'), ['2026-12-07', '2026-12-09']);
  assert.deepEqual(openDays(h, '2026-12-01'), [], 'today is never an open day: it can still be answered');

  const kept = mark(h, '2026-12-07', 'kept');
  assert.equal(kept.log['2026-12-07'], 1);
  assert.equal(h.log['2026-12-07'], undefined, 'the habit that was passed in is left alone');
  assert.equal(best(kept), 5);
  assert.equal(mark(kept, '2026-12-07', 'slipped').log['2026-12-07'], 0);
  assert.equal('2026-12-07' in mark(kept, '2026-12-07', 'open').log, false);
  // answering a day before the start moves the start back, so an earlier stretch can be filled in
  const earlier = mark(h, '2026-11-28', 'kept');
  assert.equal(earlier.since, '2026-11-28');
  assert.deepEqual(openDays(earlier, '2026-12-01'), ['2026-11-29', '2026-11-30']);
  assert.equal(mark(h, '2026-11-28', 'open').since, '2026-12-01', 'clearing a day moves nothing');
});

test('habits: which still need an answer, and how the connector shows one', () => {
  const t = '2026-12-22';
  const list = [
    H('2026-12-01', { [t]: 1 }, 'no alcohol', 'a'),
    H('2026-12-01', {}, 'read', 'b'),
    H('2026-12-23', {}, 'starts tomorrow', 'c'),
    H('2026-12-01', { [t]: 0 }, 'slipped today', 'd'),
  ];
  assert.deepEqual(unanswered(list, t).map((h) => h.id), ['b']);
  assert.deepEqual(unanswered(undefined, t), []);
  assert.deepEqual(unanswered([null, { id: 'broken' }], t), []);

  const v = habitView(H('2026-12-18', { '2026-12-18': 1, '2026-12-19': 0, '2026-12-20': 1, '2026-12-21': 1 }), t);
  assert.deepEqual({ ...v, last14Days: undefined }, { id: 'h1', name: 'no alcohol', since: '2026-12-18', daysInARow: 2, longestRun: 2, today: 'open', daysWithoutAnAnswer: 0, last14Days: undefined });
  assert.deepEqual(v.last14Days, { '2026-12-18': 'kept', '2026-12-19': 'slipped', '2026-12-20': 'kept', '2026-12-21': 'kept', '2026-12-22': 'open' });
  assert.equal(habitView(H('2026-12-25', {}), t).today, 'not started');
});

test('meal windows: the standard ones, the user\'s own, and what does not count as one', () => {
  assert.deepEqual(mealsOf({}).map((m) => `${m.name} ${m.from}-${m.to}`), ['breakfast 08:00-09:00', 'lunch 12:00-14:00', 'dinner 20:00-21:00']);
  assert.deepEqual(mealsOf({ settings: { kgGoal: 74 } }).length, 3, 'data from before meal windows existed gets the standard ones');
  assert.deepEqual(mealsOf({ settings: { meals: [] } }), [], 'an empty list means the user switched them off');
  const own = { settings: { meals: [{ id: 'd', name: 'dinner', from: '19:30', to: '20:30' }, { id: 'b', name: 'brunch', from: '10:30', to: '12:00' }, { id: 'x', name: 'backwards', from: '14:00', to: '13:00' }, { name: 'no id', from: '01:00', to: '02:00' }, null] } };
  assert.deepEqual(mealsOf(own).map((m) => m.name), ['brunch', 'dinner'], 'in the order of the day, without the ones that make no sense');
  assert.equal(own.settings.meals.length, 5, 'reading them changes nothing');

  assert.equal(mins('12:30'), 750);
  for (const bad of ['24:00', '12:60', '1230', '', null, 12]) assert.ok(Number.isNaN(mins(bad)), String(bad));
  assert.equal(validMeal({ id: 'a', name: 'tea', from: '16:00', to: '16:00' }), false, 'it has to end after it starts');

  const meals = mealsOf({});
  assert.equal(mealAt(meals, 12 * 60).name, 'lunch', 'the start is inside');
  assert.equal(mealAt(meals, 13 * 60 + 59).name, 'lunch');
  assert.equal(mealAt(meals, 14 * 60), null, 'the end is not');
  assert.equal(mealAt(meals, 10 * 60), null);
});

const evening = { items: false, morning: null, weekly: false, evening: '21:00' };
const at = (hhmm, date = '2026-12-22') => ({ date, mins: Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)), weekday: 1 });
const slot = (text, status = 'pending') => ({ text, status });

test('daily checks: a tick is a kept day, nothing asks about them, and the evening counts what is not ticked', () => {
  const t = '2027-01-03';
  const a = { ...H('2027-01-01', { '2027-01-02': 1 }, 'something private', 'a'), daily: true };
  const b = { ...H('2027-01-01', { [t]: 1 }, 'russian', 'b'), daily: true };
  const later = { ...H('2027-02-01', {}, 'later', 'c'), daily: true };
  assert.deepEqual(checksOn([a, b, later, H('2027-01-01', {})], t).map((h) => h.id), ['a', 'b']);
  assert.deepEqual(checksOn(undefined, t), []);
  assert.deepEqual(unanswered([a, b], t), []);
  assert.equal(habitView(a, t).daily, true);
  assert.equal('daily' in habitView(H('2027-01-01', {}), t), false);
  assert.equal(mark(a, t, 'kept').daily, true, 'ticking keeps it a daily check');
  const evening = { evening: '21:00' }, at = { date: t, mins: 21 * 60 + 1 };
  const jobs = jobsFor({ days: {}, habits: [a, b, later] }, evening, at);
  assert.deepEqual([jobs.length, jobs[0].body, jobs[0].url], [1, '1 daily check not ticked yet. Tap to tick them.', './']);
  assert.deepEqual(jobsFor({ days: {}, habits: [b] }, evening, at), []);
});

test('the evening reminder counts the habits still to answer, and never names them', () => {
  const t = '2026-12-22';
  const habits = [H('2026-12-01', {}, 'no alcohol', 'a'), H('2026-12-01', {}, 'something private', 'b'), H('2026-12-01', { [t]: 1 }, 'answered already', 'c')];
  const names = /alcohol|private|answered already/i;

  // nothing planned and nothing to answer: no reminder, as before
  assert.deepEqual(jobsFor({ days: {} }, evening, at('21:01')), []);
  assert.deepEqual(jobsFor({ days: {}, habits: [habits[2]] }, evening, at('21:01')), []);

  // nothing planned, two habits open: one reminder that opens the habits
  const only = jobsFor({ days: {}, habits }, evening, at('21:01'));
  assert.equal(only.length, 1);
  assert.equal(only[0].url, './?open=habits');
  assert.equal(only[0].body, '2 habits are still to answer. Tap to answer.');
  assert.doesNotMatch(only[0].title + only[0].body, names);

  // things planned too: the usual check-in with Nova, with the habits added
  const s = { days: { [t]: { slots: [slot('18:00 gym'), slot('call mum', 'done'), slot(''), slot(''), slot('')] } }, habits: [habits[0], habits[2]] };
  const both = jobsFor(s, evening, at('21:03'));
  assert.equal(both.length, 1);
  assert.equal(both[0].url, './?nova=checkin');
  assert.equal(both[0].body, 'Still open: gym. Tap to check in with Nova. One habit is still to answer.');
  assert.doesNotMatch(both[0].title + both[0].body, names);

  // everything answered: the check-in reads exactly as it did before habits existed
  const done = jobsFor({ ...s, habits: [habits[2]] }, evening, at('21:03'));
  assert.equal(done[0].body, 'Still open: gym. Tap to check in with Nova.');
  assert.equal(jobsFor({ ...s, habits: undefined }, evening, at('21:03'))[0].body, 'Still open: gym. Tap to check in with Nova.');

  // not at another time, not with the check-in switched off, and one key a day so it goes out once
  assert.deepEqual(jobsFor({ days: {}, habits }, evening, at('20:59')), []);
  assert.deepEqual(jobsFor({ days: {}, habits }, { ...evening, evening: null }, at('21:01')), []);
  assert.equal(only[0].key, both[0].key);
});

test('a reminder when a meal window opens, only when it is switched on', () => {
  const quiet = { items: false, morning: null, weekly: false, evening: null };
  assert.deepEqual(jobsFor({ days: {} }, quiet, at('12:00')), [], 'off unless asked for');
  const lunch = jobsFor({ days: {} }, { ...quiet, meals: true }, at('12:02'));
  assert.deepEqual(lunch.map((j) => [j.title, j.body]), [['Time for lunch', 'Your window runs until 14:00.']]);
  assert.deepEqual(jobsFor({ days: {} }, { ...quiet, meals: true }, at('12:06')), [], 'only in the first minutes of the window');
  assert.deepEqual(jobsFor({ days: {} }, { ...quiet, meals: true }, at('13:00')), []);
  // the user's own windows, and none at all
  const own = { days: {}, settings: { meals: [{ id: 'd', name: 'dinner', from: '19:30', to: '20:30' }] } };
  assert.deepEqual(jobsFor(own, { ...quiet, meals: true }, at('19:30')).map((j) => j.title), ['Time for dinner']);
  assert.deepEqual(jobsFor(own, { ...quiet, meals: true }, at('20:00')), []);
  assert.deepEqual(jobsFor({ days: {}, settings: { meals: [] } }, { ...quiet, meals: true }, at('12:00')), []);
});

// The app keeps its own copy of this arithmetic (src/habits.ts, src/meals.ts). Node can load those files as they are
// when it knows how to drop the types (22.18 and later); where it can't, this one test is skipped.
const app = await Promise.all([import('../../src/habits.ts'), import('../../src/meals.ts')]).catch(() => null);

test('the app and the server agree on habits and meal windows', { skip: app ? false : 'this Node cannot load the app\'s TypeScript' }, () => {
  const [habits, meals] = app;
  const logs = [
    {}, { '2026-12-22': 1 }, { '2026-12-22': 0 }, { '2026-12-21': 1 }, { '2026-12-19': 1, '2026-12-20': 1, '2026-12-21': 1 },
    { '2026-12-01': 1, '2026-12-02': 1, '2026-12-03': 0, '2026-12-04': 1, '2026-12-05': 1, '2026-12-06': 1, '2026-12-08': 1, '2026-12-22': 1 },
    { '2026-11-28': 1, '2026-11-29': 1, '2026-11-30': 1, '2026-12-01': 1, '2026-12-21': 2, '2026-12-22': 1 },
    Object.fromEntries(Array.from({ length: 80 }, (_, i) => [shift('2026-10-05', i), i % 11 === 3 ? 0 : 1]).filter((_, i) => i % 17 !== 5)),
  ];
  let checked = 0;
  for (const log of logs) for (const since of ['2026-10-01', '2026-12-01', '2026-12-20', '2026-12-22', '2026-12-24']) for (const t of ['2026-12-22', '2026-12-23', '2027-01-02']) {
    const h = H(since, log);
    const what = `since ${since}, today ${t}, ${Object.keys(log).length} answers`;
    assert.equal(habits.run(h, t), run(h, t), `run: ${what}`);
    assert.equal(habits.best(h), best(h), `best: ${what}`);
    assert.deepEqual(habits.openDays(h, t), openDays(h, t), `open days: ${what}`);
    assert.equal(habits.answer(h, t), answer(h, t), `answer: ${what}`);
    assert.deepEqual(habits.unanswered([h], t).length, unanswered([h], t).length, `unanswered: ${what}`);
    for (const [d, to] of [[t, 'kept'], [t, 'slipped'], [t, 'open'], ['2026-09-30', 'kept'], ['2026-09-30', 'open']]) assert.deepEqual(habits.mark(h, d, to), mark(h, d, to), `mark ${d} ${to}: ${what}`);
    checked++;
  }
  assert.equal(checked, 120);
  assert.equal(habits.shift('2027-03-28', 1), shift('2027-03-28', 1));

  assert.deepEqual(meals.DEFAULT_MEALS(), DEFAULT_MEALS());
  assert.equal(meals.MAX_MEALS, MAX_MEALS);
  for (const v of ['00:00', '08:00', '12:30', '23:59', '24:00', '7:00', '12:60', '', null, 5]) assert.deepEqual(meals.mins(v), mins(v), String(v));
  for (const m of [{ id: 'a', name: 'tea', from: '16:00', to: '16:30' }, { id: 'a', name: 'tea', from: '16:00', to: '16:00' }, { id: '', name: 'tea', from: '16:00', to: '17:00' }, { id: 'a', from: '16:00', to: '17:00' }, { id: 'a', name: '', from: '16:00', to: '17:00' }, null, 'lunch']) {
    assert.equal(meals.validMeal(m), validMeal(m), JSON.stringify(m));
  }
  for (let t = 0; t < 1440; t += 7) assert.deepEqual(meals.mealAt(meals.DEFAULT_MEALS(), t), mealAt(DEFAULT_MEALS(), t), `at minute ${t}`);
});

test('the app: a planned thing inside a meal window is noticed, unless it is that meal', { skip: app ? false : 'this Node cannot load the app\'s TypeScript' }, () => {
  const { clash, DEFAULT_MEALS: d, mealState, byTime, windowText } = app[1];
  assert.equal(clash(d(), 12 * 60 + 30, 'pick up parcel').name, 'lunch');
  assert.equal(clash(d(), 20 * 60, '🍝 dinner with Sam'), null, 'dinner in the dinner window is the point');
  assert.equal(clash(d(), 20 * 60, 'Dinner at Mum\'s'), null);
  assert.equal(clash(d(), 20 * 60, '💪 workout').name, 'dinner');
  assert.equal(clash(d(), 15 * 60, 'dentist'), null);
  assert.equal(clash([], 12 * 60 + 30, 'pick up parcel'), null);
  assert.deepEqual([7 * 60, 12 * 60, 13 * 60 + 59, 14 * 60].map((t) => mealState(d()[1], t)), ['later', 'now', 'now', 'past']);
  assert.deepEqual(byTime([d()[2], d()[0], d()[1]]).map((m) => m.name), ['breakfast', 'lunch', 'dinner']);
  assert.equal(windowText(d()[1]), '12:00–14:00');
});

test('with Nova\'s chat switched off, the evening reminder opens the day\'s list, not a conversation', () => {
  const t = '2026-12-22';
  const day = (...slots) => ({ [t]: { slots: [...slots, slot(''), slot(''), slot(''), slot(''), slot('')].slice(0, 5) } });
  const off = { settings: { novaChat: false } };
  assert.deepEqual([novaChatOn(undefined), novaChatOn({}), novaChatOn({ settings: {} }), novaChatOn({ settings: { novaChat: true } }), novaChatOn(off)], [true, true, true, true, false]);

  // things still open: the same list, with something to do about it that needs no chat
  const open = jobsFor({ ...off, days: day(slot('18:00 gym'), slot('call mum', 'done')) }, evening, at('21:01'));
  assert.deepEqual([open[0].title, open[0].body, open[0].url], ['🌙 How did today go?', 'Still open: gym. Tap to tick them off.', './']);
  // everything done
  const done = jobsFor({ ...off, days: day(slot('call mum', 'done')) }, evening, at('21:01'));
  assert.deepEqual([done[0].title, done[0].body, done[0].url], ['👑 Everything done today', 'Nothing planned is left open.', './']);
  // habits are counted as before, and a day with only habits still opens the habits page
  const both = jobsFor({ ...off, days: day(slot('18:00 gym')), habits: [H('2026-12-01', {})] }, evening, at('21:01'));
  assert.equal(both[0].body, 'Still open: gym. Tap to tick them off. One habit is still to answer.');
  const only = jobsFor({ ...off, days: {}, habits: [H('2026-12-01', {})] }, evening, at('21:01'));
  assert.deepEqual([only[0].body, only[0].url], ['One habit is still to answer. Tap to answer.', './?open=habits']);
  for (const j of [open, done, both, only]) assert.doesNotMatch(j[0].title + j[0].body + j[0].url, /nova/i);

  // switched on, or never touched: exactly as it was
  for (const settings of [{ novaChat: true }, {}, undefined]) {
    const j = jobsFor({ settings, days: day(slot('18:00 gym')) }, evening, at('21:01'));
    assert.deepEqual([j[0].body, j[0].url], ['Still open: gym. Tap to check in with Nova.', './?nova=checkin']);
  }
});

// The app's three-way merge (src/merge.ts), loaded as it is where Node can.
const merging = await import('../../src/merge.ts').catch(() => null);

test('sync: what a new version fills in by itself never beats what another device chose', { skip: merging ? false : 'this Node cannot load the app\'s TypeScript' }, () => {
  const { merge3 } = merging;
  const standard = DEFAULT_MEALS();
  // another device, already on the new version, moved dinner and dropped breakfast
  const chosen = [{ id: 'lunch', name: 'lunch', from: '12:00', to: '14:00' }, { id: 'dinner', name: 'dinner', from: '19:30', to: '20:30' }];
  const here = { settings: { kgGoal: 74, meals: standard }, habits: [] }; // this device, just updated: the new version filled these in

  // The trap: with the copy both sides last agreed on left as the old version wrote it, the standard windows look
  // like changes made on this device, and would win.
  const trap = merge3({ settings: { kgGoal: 74 } }, here, { settings: { kgGoal: 74, meals: chosen }, habits: [] });
  assert.notDeepEqual(trap.settings.meals, chosen);
  // So the app reads that agreed copy the way it reads any data (src/sync.ts), which puts the standard windows in
  // it too. Then nothing changed here, and the other device's choice comes through whole.
  const right = merge3({ settings: { kgGoal: 74, meals: standard }, habits: [] }, here, { settings: { kgGoal: 74, meals: chosen }, habits: [] });
  assert.deepEqual(right.settings.meals, chosen);

  // a real change on this device still merges with the other one's: lunch shortened here, dinner moved and breakfast dropped there
  const mine = standard.map((m) => (m.id === 'lunch' ? { ...m, to: '13:30' } : m));
  const both = merge3({ settings: { meals: standard } }, { settings: { meals: mine } }, { settings: { meals: chosen } });
  assert.deepEqual(both.settings.meals, [{ id: 'lunch', name: 'lunch', from: '12:00', to: '13:30' }, chosen[1]]);

  // a switch this device has never heard of arrives as the other device set it, and its own untouched settings stay
  assert.deepEqual(merge3({ settings: { kgGoal: 74 } }, { settings: { kgGoal: 74 } }, { settings: { kgGoal: 74, novaChat: false } }).settings, { kgGoal: 74, novaChat: false });
  // an empty list of habits here never removes the habits made elsewhere, with or without it in the agreed copy
  const h = H('2026-12-01', { '2026-12-21': 1 });
  assert.deepEqual(merge3({}, { habits: [] }, { habits: [h] }).habits, [h]);
  assert.deepEqual(merge3({ habits: [] }, { habits: [] }, { habits: [h] }).habits, [h]);
  // two devices answering different days of the same habit keep both answers
  const a = { habits: [{ ...h, log: { ...h.log, '2026-12-22': 1 } }] }, b2 = { habits: [{ ...h, log: { ...h.log, '2026-12-20': 0 } }] };
  assert.deepEqual(merge3({ habits: [h] }, a, b2).habits[0].log, { '2026-12-20': 0, '2026-12-21': 1, '2026-12-22': 1 });
});

const appRule = await import('../../src/rule.ts').catch(() => null);

test('the rule of thumb: where the salary goes, by category', { skip: appRule ? false : 'this Node cannot load the app\'s TypeScript' }, async () => {
  const mine = await import('../rule.mjs');
  const it = (id, amount, rule) => ({ id, name: id, amount, note: '', ...(rule ? { rule } : {}) });
  const b = { salary: 6500, payday: 25, groups: [
    { id: 'p', name: 'Payments', roundUp: true, rule: 'living', items: [it('rent', 2100), it('energy', 1005.68), it('music', 13.99, 'free')] },
    { id: 's', name: 'Savings', rule: 'short', items: [it('savings', 1300)] },
    { id: 'r', name: 'Revolut', items: [it('hosting', 100), it('film', 28, 'free')] },
    { id: 'i', name: 'Investing', rule: 'long', items: [it('etf', 1300)] },
  ] };
  const now = (x) => Object.fromEntries(x.parts.map((p) => [p.id, p.actual]));
  const r = mine.breakdown(b);
  assert.deepEqual(now(r), { living: 3186.01, free: 41.99, short: 1300, long: 1300 }, 'rounding up follows the account, an item can go its own way');
  assert.deepEqual(r.loose, [{ id: 'r', name: 'Revolut', amount: 100 }, { id: 'left', name: 'left for spending', amount: 572 }]);
  assert.equal(r.parts.reduce((a, p) => a + p.actual, 0) + r.loose.reduce((a, l) => a + l.amount, 0), 6500, 'every euro of the salary is somewhere, once');
  assert.deepEqual(r.parts.map((p) => p.target), [3575, 325, 1300, 1300]);
  assert.deepEqual(mine.breakdown({ ...b, leftRule: 'free' }).loose.map((l) => l.id), ['r']);
  assert.deepEqual(mine.breakdown({ ...b, salary: 1000.01, rulePct: { living: 33.3, free: 33.3, short: 33.3, long: 0.1 } }).parts.reduce((a, p) => a + Math.round(p.target * 100), 0), 100001, 'targets add up to the cent');
  const rest = { ...b, groups: b.groups.map((g) => (g.id === 'r' ? { ...g, remainder: true, rule: 'free' } : g)) };
  assert.deepEqual([now(mine.breakdown(rest)).free, mine.breakdown(rest).loose], [713.99, []]);
  for (const x of [b, rest, { ...b, leftRule: 'free' }, { ...b, salary: 0 }, { ...b, salary: 3000 }, { salary: 10, payday: 1, groups: [] }, { ...b, rulePct: { living: 60 } }, { ...b, groups: [{ ...b.groups[0], rule: 'gone' }] }])
    assert.deepEqual(appRule.breakdown(x), mine.breakdown(x), 'the app and the server agree');
});

// ---------- how long things take, and what overlaps ----------

const day5 = (...slots) => ({ loc: '', kg: null, slots: [...slots, ...Array.from({ length: 5 - slots.length }, () => ({ text: '', status: 'free' }))] });
const todo = (text, dur, status = 'pending') => ({ text, status, ...(dur === undefined ? {} : { dur }) });
const hits = (days, date) => Object.fromEntries([...times.overlapsOn(days, date)].map(([i, l]) => [i, l.map((o) => o.text)]));

test('how long: an hour unless set, nothing on the days from before lengths existed', () => {
  const { durOf, durText, clock, validDur } = times;
  assert.equal(durOf(todo('12:00 lunch'), '2026-12-30'), 60);
  assert.equal(durOf(todo('12:00 lunch'), '2026-12-29'), 0, 'what was already there and done stays at nothing');
  assert.equal(durOf(todo('12:00 lunch', 45), '2026-12-10'), 45, 'unless a length was set');
  assert.equal(durOf(todo('12:00 lunch', 0), '2027-02-01'), 0, 'nothing is a length too');
  for (const bad of ['60', -15, 1440, 7.5, null, NaN]) assert.equal(durOf(todo('x', bad), '2027-02-01'), 60);
  assert.deepEqual([0, 15, 60, 90, 405].map(durText), ['0 min', '15 min', '1 h', '1 h 30 min', '6 h 45 min']);
  assert.deepEqual([600, 1440, 1530].map(clock), ['10:00', '00:00', '01:30']);
  assert.deepEqual([0, 45, 1425].map(validDur), [true, true, true]);
  assert.deepEqual([50, -15, 1440, '60'].map(validDur), [false, false, false, false]);
});

test('overlaps: shared time only, both sides told, midnight included', () => {
  const D = '2027-01-05', on = (...slots) => ({ [D]: day5(...slots) });
  assert.deepEqual(hits(on(todo('15:00 paint', 180), todo('17:00 dentist', 60)), D), { 0: ['dentist'], 1: ['paint'] }, '3 to 6 and something at 5');
  assert.deepEqual(hits(on(todo('10:00 a', 60), todo('11:00 b', 120)), D), {}, 'one ends at 11, the other starts at 11: no overlap');
  assert.deepEqual(hits(on(todo('10:00 a', 75), todo('11:00 b', 120)), D), { 0: ['b'], 1: ['a'] });
  assert.deepEqual(hits(on(todo('10:00 a'), todo('10:00 b')), D), { 0: ['b'], 1: ['a'] }, 'the same start, an hour each by default');
  assert.deepEqual(hits(on(todo('💻 wfh', 480), todo('10:00 b')), D), {}, 'a thing without a time is in nobody’s way');
  assert.deepEqual(hits(on(todo('15:00 a', 180, 'done'), todo('16:00 b', 60, 'missed'), todo('17:00 c', 60)), D), {}, 'done and missed are out of the way');
  // a moment with no length: inside something, at its start, at its end, and two moments together
  assert.deepEqual(hits(on(todo('15:00 a', 180), todo('17:00 pill', 0)), D), { 0: ['pill'], 1: ['a'] });
  assert.deepEqual(hits(on(todo('15:00 a', 180), todo('15:00 pill', 0)), D), { 0: ['pill'], 1: ['a'] });
  assert.deepEqual(hits(on(todo('15:00 a', 180), todo('18:00 pill', 0)), D), {});
  assert.deepEqual(hits(on(todo('15:00 a', 0), todo('15:00 b', 0)), D), {});
  // past midnight, over a change of year, seen from both days
  const eve = { '2026-12-31': day5(todo('23:00 party', 240)), '2027-01-01': day5(todo('01:30 call home', 15), todo('03:00 sleep', 60)) };
  assert.deepEqual(times.overlapsOn(eve, '2026-12-31').get(0), [{ date: '2027-01-01', i: 0, text: 'call home', from: '01:30', to: '01:45' }]);
  assert.deepEqual(times.overlapsOn(eve, '2027-01-01').get(0), [{ date: '2026-12-31', i: 0, text: 'party', from: '23:00', to: '03:00' }]);
  assert.equal(times.overlapsOn(eve, '2027-01-01').has(1), false, 'it ends at 03:00 sharp');
  assert.equal(times.overlapsOn({}, D).size, 0);
  assert.equal(times.overlapsOn(undefined, D).size, 0);
});

const arcing = await import('../../src/arcs.ts').catch(() => null);

test('the arcs around the core: as long as each thing takes, in lanes where they share time', { skip: arcing ? false : 'this Node cannot load the app\'s TypeScript' }, () => {
  const D = '2027-01-05', Y = '2027-01-04';
  const arcs = (now, slots, before = []) => arcing.arcsOf(day5(...slots).slots, D, now, day5(...before).slots, Y).map((a) => [a.text, a.from, a.to, a.lane, a.state, a.shared]);
  assert.deepEqual(arcs(700, [todo('07:30 russian', 90, 'done'), todo('10:15 office', 405), todo('16:00 dentist', 60), todo('18:00 gym')]), [
    ['russian', 450, 540, 0, 'done', []],
    ['office', 615, 1020, 0, 'now', [[960, 1020]]],
    ['dentist', 960, 1020, 1, 'todo', [[960, 1020]]],
    ['gym', 1080, 1140, 0, 'todo', []],
  ]);
  assert.deepEqual(arcs(0, [todo('10:00 a', 60), todo('11:00 b', 60)]).map((a) => [a[3], a[5]]), [[0, []], [0, []]], 'one after the other: one lane, nothing shared');
  assert.deepEqual(arcs(1100, [todo('10:00 a', 60), todo('10:30 b', 60)]).map((a) => [a[4], a[5]]), [['late', []], ['late', []]], 'an overlap that is over is not lit any more');
  assert.deepEqual(arcs(0, [todo('10:00 a', 120, 'done'), todo('11:00 b', 60)]).map((a) => [a[3], a[5]]), [[0, []], [1, []]], 'done and to do: two lanes, no clash');
  assert.deepEqual(arcs(0, [todo('💻 wfh', 480), todo('10:00 pill', 0), todo('12:00 x', 60, 'missed')]), [], 'no time, no length or missed: no arc');
  assert.deepEqual(arcs(60, [todo('23:00 late film', 180)], [todo('23:00 party', 240), todo('20:00 dinner', 60)]), [['party', 0, 180, 0, 'now', []], ['late film', 1380, 1440, 0, 'todo', []]], 'over midnight, from the day before and into the day after');
});

test('a copy from a version that does not know lengths gets them back', () => {
  const D = '2027-01-05';
  const prev = { days: { [D]: day5(todo('10:00 a', 45), todo('12:00 b', 90), todo('14:00 b', 30), todo('16:00 c')) } };
  const next = { days: { [D]: day5(todo('10:00 a', undefined, 'done'), todo('13:00 b'), todo('14:00 b'), todo('16:00 c'), todo('18:00 new')) } };
  assert.deepEqual(times.keepDurs(next, prev).days[D].slots.map((s) => s.dur), [45, 90, 30, undefined, undefined], 'by the same text first, then the same words at another time');
  assert.deepEqual(times.keepDurs({ days: { [D]: day5(todo('10:00 a', 15)) } }, prev).days[D].slots[0].dur, 15, 'one that is there is never replaced');
  assert.deepEqual(times.keepDurs({ days: {} }, prev), { days: {} });
  assert.deepEqual(times.keepDurs({ days: { [D]: day5(todo('x')) } }, null).days[D].slots[0], todo('x'));
});

test('the calendar feed shows how long things take', () => {
  const s = { days: { '2026-12-31': day5(todo('09:00 run', 45), todo('23:00 party', 240)), '2026-12-28': day5(todo('10:00 old', undefined, 'done')) } };
  const ics = buildIcs(s, '2026-12-31', { tz: 'Europe/Amsterdam' });
  assert.match(ics, /DTSTART;TZID=Europe\/Amsterdam:20261231T090000\r\nDTEND;TZID=Europe\/Amsterdam:20261231T094500/);
  assert.match(ics, /DTSTART;TZID=Europe\/Amsterdam:20261231T230000\r\nDTEND;TZID=Europe\/Amsterdam:20270101T030000/, 'past midnight it ends on the next day');
  assert.match(ics, /DTSTART;TZID=Europe\/Amsterdam:20261228T100000\r\nDTEND;TZID=Europe\/Amsterdam:20261228T103000/, 'a thing without a length keeps its half hour there');
});

test('quick add: how long, said in words', () => {
  const q = (t) => { const r = parseQuick(t, { today: '2026-12-30', nowMins: 600 }); return [r.time, r.dur, r.text]; };
  assert.deepEqual(q('gym tomorrow 18:00 for 2h'), ['18:00', 120, 'gym']);
  assert.deepEqual(q('gym 18h'), ['18:00', null, 'gym'], 'a plain 18h is still a time');
  assert.deepEqual(q('deep work from 15:00 to 18:00 friday'), ['15:00', 180, 'deep work']);
  assert.deepEqual(q('flight 23:00-02:30'), ['23:00', 210, 'flight']);
  assert.deepEqual(q('study for an hour and a half at 9'), ['09:00', 90, 'study']);
  assert.deepEqual(q('call mum for 45 min at 6'), ['18:00', 45, 'call mum']);
  assert.deepEqual(q('nap for 20 min'), [null, null, 'nap for 20 min'], 'not in quarters of an hour: it stays in the words');
  assert.deepEqual(q('buy presents for 3 friends'), [null, null, 'buy presents for 3 friends']);
});
