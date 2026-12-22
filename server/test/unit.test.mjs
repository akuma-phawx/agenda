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
