// The parts of the server that need no database or network: run with `npm test` in server/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { seal, unseal } from '../vault.mjs';
import { appOf, deployOf, isPrivateAddress, safeUrl, statusOf } from '../apps.mjs';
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
