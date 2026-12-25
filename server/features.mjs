// Extras on top of sync: push notifications, a calendar feed and a daily email.
//
//   GET  /api/features                → what's available (+ the public push key)
//   POST /api/push/subscribe          ← { subscription, prefs }   this device gets notifications
//   POST /api/push/unsubscribe        ← { endpoint }
//   POST /api/push/test               ← { endpoint }              send a test notification now
//   GET  /api/calendar/link           → { path }                  private .ics address
//   POST /api/calendar/rotate         → { path }                  new address (the old one stops working)
//   GET  /api/calendar/<token>.ics    → the calendar (no key: the long token in the address is the key)
//   POST /api/email/test              → send today's email now
//   GET  /api/nova/briefing[?make=1]  → { date, briefing }          today's briefing by Nova (make: write it now if missing)
//   GET  /api/widget                  → today at a glance, for a home-screen widget (Scriptable: docs/widget)
//   GET  /api/pulse                   → { mail, apps }: mail that needs you and how your apps are doing (see mail.mjs, apps.mjs)
//   POST /api/nova/ask   { text }     → { answer }                    a quick spoken answer, for Siri (read-only)
//
// Notifications and the calendar need no setup: the server makes its own keys and keeps them in the database.
// The daily email needs RESEND_API_KEY and EMAIL_TO (see README). With ANTHROPIC_API_KEY set, Nova writes it.

import crypto from 'node:crypto';
import * as webpush from 'web-push';
import { addDays, buildIcs, dayItems, daySummary, localNow, TZ, weekSummary } from './agenda.mjs';
import { answer, checksOn, mealsOf, mins as mealMins, unanswered } from './habits.mjs';
import { morningBriefing, novaWrites, quickAnswer } from './brief.mjs';
import { allowed as novaAllowed } from './nova.mjs';

// apps: an app went down / came back / a deploy failed · deploys: a new version went live · mail: mail that can't wait
// meals: a meal window opens (off unless switched on)
export const DEFAULT_PREFS = { items: true, lead: 10, morning: '07:30', evening: '21:00', weekly: true, apps: true, deploys: true, mail: true, meals: false };
const EMAIL = {
  key: process.env.RESEND_API_KEY || '',
  to: process.env.EMAIL_TO || '',
  from: process.env.EMAIL_FROM || 'Nova <onboarding@resend.dev>',
  at: process.env.EMAIL_AT || '07:00',
};
const emailOn = () => !!(EMAIL.key && EMAIL.to);
/** Is Nova's chat shown in the app (settings)? With it off, notifications open the plain screens. */
export const novaChatOn = (s) => s?.settings?.novaChat !== false;
const hhmm = (t) => { const m = /^(\d{1,2}):(\d{2})$/.exec(t || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const short = (s) => crypto.createHash('sha256').update(s).digest('base64url').slice(0, 12);

let pool;
const kv = {
  get: async (k) => (await pool.query('select v from agenda_kv where k = $1', [k])).rows[0]?.v ?? null,
  set: (k, v) => pool.query('insert into agenda_kv (k, v) values ($1, $2::jsonb) on conflict (k) do update set v = excluded.v', [k, JSON.stringify(v)]),
};
let vapid = null;

export async function setupFeatures(p) {
  pool = p;
  await pool.query(`
    create table if not exists agenda_kv (k text primary key, v jsonb not null);
    create table if not exists agenda_push (
      endpoint   text primary key,
      sub        jsonb not null,
      prefs      jsonb not null,
      created_at timestamptz not null default now()
    );
    create table if not exists agenda_sent (k text primary key, at timestamptz not null default now());
  `);
  vapid = await kv.get('vapid');
  if (!vapid) { vapid = webpush.generateVAPIDKeys(); await kv.set('vapid', vapid); }
  // Push services want a way to reach whoever runs the server: the app's own address works.
  const saved = await kv.get('app_url');
  setContact(process.env.APP_URL || saved || 'mailto:agenda@example.com');
  setInterval(() => tick().catch((e) => console.error('scheduler:', e.message)), 30_000);
  setTimeout(() => tick().catch(() => {}), 5_000);
}

let contact = '';
function setContact(c) {
  if (c === contact) return;
  contact = c;
  webpush.setVapidDetails(c, vapid.publicKey, vapid.privateKey);
}
/** Without APP_URL, learn the app's public address from the first request that comes through it. */
async function learnAddress(req) {
  if (process.env.APP_URL || contact.startsWith('https://')) return;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (!host || /^(localhost|127\.|\[::1\])/.test(host)) return;
  const url = `https://${host}`;
  setContact(url);
  await kv.set('app_url', url);
}

const calToken = async (rotate = false) => {
  let t = rotate ? null : await kv.get('calendar_token');
  if (!t) { t = crypto.randomBytes(24).toString('base64url'); await kv.set('calendar_token', t); }
  return t;
};

/** Only the first one to claim a key gets true: makes every notification / email go out once, even across restarts. */
const claim = async (key) => (await pool.query('insert into agenda_sent (k) values ($1) on conflict do nothing returning k', [key])).rowCount === 1;

/** Nova's briefing for a day, written once and kept (so the email and notifications say the same thing). */
export async function briefingFor(s, date) {
  const k = `brief|${date}`;
  const saved = await kv.get(k);
  if (saved) return saved;
  const b = await morningBriefing(s, date);
  if (b) await kv.set(k, b);
  return b;
}

/** A notification shows about two lines: the first sentences that fit. */
const teaser = (t, max = 170) => {
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  return end > 60 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, '') + '…';
};

async function push(row, payload) {
  try {
    await webpush.sendNotification(row.sub, JSON.stringify(payload), { TTL: 60 * 60, urgency: 'high' });
    return true;
  } catch (e) {
    if (e.statusCode === 404 || e.statusCode === 410) await pool.query('delete from agenda_push where endpoint = $1', [row.endpoint]); // unsubscribed / app removed
    else console.error('push failed:', e.statusCode || '', e.body || e.message);
    return false;
  }
}

/**
 * A notification from another part of the server (mission control, the mailbox) to every device that wants
 * that kind (prefs[kind], on unless switched off). `key` makes it go out once per device, even across restarts.
 */
export async function notify(kind, key, payload) {
  const subs = (await pool.query('select endpoint, sub, prefs from agenda_push')).rows;
  let sent = 0;
  for (const row of subs) {
    if (!{ ...DEFAULT_PREFS, ...row.prefs }[kind]) continue;
    if (!(await claim(`${short(row.endpoint)}|${key}`))) continue;
    if (await push(row, payload)) sent++;
  }
  return sent;
}

/** What's waiting outside the agenda (mail that needs you, apps with a problem): set by server.mjs. */
let pulse = async () => ({ mail: null, apps: null });
export const setPulse = (fn) => { pulse = fn; };

// ---------- the scheduler: every 30 s, in the app's time zone ----------

/** Within 5 minutes after `target` (so a restart or a slow tick doesn't skip it). */
const due = (now, target) => target != null && now >= target && now < target + 5;

export function jobsFor(s, prefs, now) {
  const p = { ...DEFAULT_PREFS, ...prefs };
  const jobs = [];
  if (p.items) {
    for (const x of dayItems(s, now.date)) {
      if (x.status !== 'pending' || !x.t) continue;
      if (!due(now.mins, x.t.mins - (Number(p.lead) || 0))) continue;
      const what = x.t.rest || x.text;
      jobs.push({ key: `item|${now.date}|${x.t.label}|${short(x.text)}`, title: what, body: p.lead ? `at ${x.t.label} · in ${p.lead} min` : `now · ${x.t.label}`, tag: `item-${now.date}-${x.i}` });
    }
  }
  if (p.morning && due(now.mins, hhmm(p.morning))) {
    const d = daySummary(s, now.date);
    jobs.push({ key: `morning|${now.date}`, kind: 'morning', title: d.title, body: d.body, tag: `morning-${now.date}` });
  }
  if (p.evening && due(now.mins, hhmm(p.evening))) {
    // the evening check-in: on days that had something planned, or with a habit still to answer.
    // Tapping opens Nova to tick things off together (or, with only habits open, the habits themselves).
    // Habits are counted, never named: a name could say more on a lock screen than the user wants.
    const items = dayItems(s, now.date);
    const open = items.filter((x) => x.status === 'pending');
    const habits = unanswered(s.habits, now.date).length;
    const habitsTxt = habits ? `${habits === 1 ? 'One habit is' : `${habits} habits are`} still to answer.` : '';
    const checks = checksOn(s.habits, now.date).filter((h) => answer(h, now.date) !== 'kept').length;
    const checksTxt = checks ? `${checks} daily check${checks === 1 ? '' : 's'} not ticked yet.` : '';
    const alsoTxt = [habitsTxt, checksTxt].filter(Boolean).join(' ');
    const chat = novaChatOn(s); // off: the same reminder, but it opens today's list instead of a conversation
    const still = `Still open: ${open.slice(0, 3).map((x) => x.t ? x.t.rest || x.text : x.text).join(', ')}${open.length > 3 ? ` +${open.length - 3}` : ''}.`;
    if (items.length) jobs.push({
      key: `evening|${now.date}`, kind: 'evening', tag: `evening-${now.date}`, url: chat ? './?nova=checkin' : './',
      title: open.length ? '🌙 How did today go?' : '👑 Everything done today',
      body: (open.length
        ? `${still} ${chat ? 'Tap to check in with Nova.' : 'Tap to tick them off.'}`
        : chat ? 'Tap to tell Nova how it went.' : 'Nothing planned is left open.') + (alsoTxt ? ` ${alsoTxt}` : ''),
    });
    else if (habits) jobs.push({ key: `evening|${now.date}`, kind: 'evening', tag: `evening-${now.date}`, url: './?open=habits', title: '🌙 How did today go?', body: `${alsoTxt} Tap to answer.` });
    else if (checks) jobs.push({ key: `evening|${now.date}`, kind: 'evening', tag: `evening-${now.date}`, url: './', title: '🌙 How did today go?', body: `${checksTxt} Tap to tick them.` });
  }
  if (p.meals) {
    for (const m of mealsOf(s)) {
      if (!due(now.mins, mealMins(m.from))) continue;
      jobs.push({ key: `meal|${now.date}|${m.id}`, title: `Time for ${m.name}`, body: `Your window runs until ${m.to}.`, tag: `meal-${now.date}-${m.id}` });
    }
  }
  if (p.weekly && now.weekday === 6 && due(now.mins, 19 * 60)) {
    const w = weekSummary(s, now.date);
    jobs.push({ key: `weekly|${now.date}`, title: w.title, body: w.body, tag: `weekly-${now.date}` });
  }
  return jobs;
}

let lastPrune = '';
async function tick() {
  const now = localNow();
  const s = (await pool.query('select data from agenda_state where id = 1')).rows[0]?.data;
  if (!s) return;
  const subs = (await pool.query('select endpoint, sub, prefs from agenda_push')).rows;
  for (const row of subs) {
    for (const job of jobsFor(s, row.prefs, now)) {
      if (!(await claim(`${short(row.endpoint)}|${job.key}`))) continue;
      if (job.kind === 'morning' && novaWrites()) {
        // Nova's briefing (written once a day, shared by every device and the email); tapping opens it in the app
        const b = await briefingFor(s, now.date);
        if (b) { await push(row, { title: b.title, body: teaser(b.text), tag: job.tag, url: novaChatOn(s) ? './?nova=briefing' : './' }); continue; }
      }
      await push(row, { title: job.title, body: job.body, tag: job.tag, url: job.url || './' });
    }
  }
  if (emailOn() && due(now.mins, hhmm(EMAIL.at)) && (await claim(`email|${now.date}`))) await sendEmail(s, now).catch((e) => console.error('email:', e.message));
  if (lastPrune !== now.date) { lastPrune = now.date; await pool.query("delete from agenda_sent where at < now() - interval '14 days'"); }
}

// ---------- daily email (Resend) ----------

const h = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const fmtDay = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

/** The morning email: Nova's briefing on top (when Nova is on), then the day's items and what's coming up. */
export function emailContent(s, date, brief = null) {
  const d = daySummary(s, date);
  const rows = d.items.map((x) => `<tr><td style="padding:8px 12px 8px 0;font:13px ui-monospace,monospace;color:#ff9447;white-space:nowrap">${x.t ? x.t.label : ''}</td><td style="padding:8px 0;font:15px system-ui,sans-serif;color:${x.status === 'done' ? '#8e83b3' : '#efe9ff'}">${x.status === 'done' ? '✅ ' : ''}${h(x.t ? x.t.rest || x.text : x.text)}</td></tr>`).join('');
  // the week ahead: birthdays and trips
  const ahead = [];
  for (let i = 1; i <= 7; i++) {
    const day = addDays(date, i);
    for (const b of s.birthdays || []) if (`${day.slice(5)}` === `${String(b.month).padStart(2, '0')}-${String(b.day).padStart(2, '0')}`) ahead.push(`🎂 ${b.name} · ${fmtDay(day)}`);
    for (const t of s.travel?.trips || []) if (t.from === day) ahead.push(`✈️ ${t.cities || t.country.toUpperCase()} · ${fmtDay(day)}`);
  }
  const title = brief?.title || d.title;
  const subject = `${title} · ${fmtDay(date)}`;
  const html = `<!doctype html><html><body style="margin:0;background:#07041a;padding:28px 16px">
  <div style="max-width:520px;margin:0 auto;background:linear-gradient(160deg,#1d1046,#120a2e 60%,#1a0f28);border:1px solid #3a2470;border-radius:18px;padding:24px">
    <div style="font:13px ui-monospace,monospace;color:#ff9447">✦ nova</div>
    <h1 style="margin:6px 0 2px;font:600 25px system-ui,sans-serif;color:#efe9ff">${h(title)}</h1>
    <div style="font:13px ui-monospace,monospace;color:#b3a7d6;margin-bottom:16px">${h(fmtDay(date))}</div>
    ${brief ? `<p style="font:16px/1.55 system-ui,sans-serif;color:#efe9ff;margin:0 0 18px">${h(brief.text).replace(/\n+/g, '<br><br>')}</p>` : ''}
    ${d.lines.map((l) => `<div style="font:14px system-ui,sans-serif;color:#ffc35b;margin:4px 0">${h(l)}</div>`).join('')}
    ${rows ? `<table style="border-collapse:collapse;margin-top:10px">${rows}</table>` : '<p style="font:15px system-ui,sans-serif;color:#b3a7d6">Nothing planned. A free day!</p>'}
    ${ahead.length ? `<div style="margin-top:22px;font:12px ui-monospace,monospace;color:#b58cff">coming up</div>${ahead.map((l) => `<div style="font:14px system-ui,sans-serif;color:#d9d0f5;margin:6px 0">${h(l)}</div>`).join('')}` : ''}
  </div></body></html>`;
  const text = `${title} · ${fmtDay(date)}\n\n${brief ? brief.text + '\n\n' : ''}${d.lines.join('\n')}\n${d.items.map((x) => `${x.t ? x.t.label + '  ' : ''}${x.t ? x.t.rest || x.text : x.text}${x.status === 'done' ? ' ✓' : ''}`).join('\n')}\n\n${ahead.length ? 'coming up\n' + ahead.join('\n') : ''}`;
  return { subject, html, text };
}

async function sendEmail(s, now) {
  const { subject, html, text } = emailContent(s, now.date, await briefingFor(s, now.date));
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${EMAIL.key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: EMAIL.from, to: EMAIL.to.split(',').map((x) => x.trim()), subject, html, text }),
  });
  if (!r.ok) throw new Error(`Resend ${r.status}: ${(await r.text()).slice(0, 200)}`);
}

// ---------- http ----------

/** The calendar feed: authorised by the long token in its address, not the sync key (calendar apps can't send one). */
export async function handleCalendar(req, res, path, send) {
  const m = /^\/api\/calendar\/([A-Za-z0-9_-]{20,})\.ics$/.exec(path);
  if (!m || req.method !== 'GET') return false;
  const token = await calToken();
  const ok = m[1].length === token.length && crypto.timingSafeEqual(Buffer.from(m[1]), Buffer.from(token));
  if (!ok) { send(res, 404, { error: 'not found' }); return true; }
  const s = (await pool.query('select data from agenda_state where id = 1')).rows[0]?.data || {};
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', 'inline; filename="agenda.ics"');
  res.end(buildIcs(s, localNow().date));
  return true;
}

/** The other feature routes (sync key already checked). Returns false if the path isn't one of them. */
export async function handleFeatures(req, res, path, send, readJson) {
  await learnAddress(req);
  if (path === '/api/features' && req.method === 'GET') {
    const n = Number((await pool.query('select count(*) from agenda_push')).rows[0].count);
    return send(res, 200, {
      push: { publicKey: vapid.publicKey, devices: n }, calendar: true, tz: TZ,
      email: emailOn() ? { to: EMAIL.to.replace(/^(.).*(@.*)$/, '$1…$2'), at: EMAIL.at } : null,
    }), true;
  }
  if (path === '/api/push/subscribe' && req.method === 'POST') {
    const { subscription, prefs } = await readJson(req);
    if (!subscription?.endpoint || !subscription?.keys?.p256dh) return send(res, 400, { error: 'expected a push subscription' }), true;
    const clean = { ...DEFAULT_PREFS, ...(prefs || {}) };
    await pool.query('insert into agenda_push (endpoint, sub, prefs) values ($1, $2::jsonb, $3::jsonb) on conflict (endpoint) do update set sub = excluded.sub, prefs = excluded.prefs',
      [subscription.endpoint, JSON.stringify(subscription), JSON.stringify(clean)]);
    return send(res, 200, { ok: true, prefs: clean }), true;
  }
  if (path === '/api/push/unsubscribe' && req.method === 'POST') {
    const { endpoint } = await readJson(req);
    await pool.query('delete from agenda_push where endpoint = $1', [endpoint]);
    return send(res, 200, { ok: true }), true;
  }
  if (path === '/api/push/test' && req.method === 'POST') {
    const { endpoint } = await readJson(req);
    const row = (await pool.query('select endpoint, sub, prefs from agenda_push where endpoint = $1', [endpoint])).rows[0];
    if (!row) return send(res, 404, { error: 'this device has no notifications turned on' }), true;
    const s = (await pool.query('select data from agenda_state where id = 1')).rows[0]?.data || {};
    const d = daySummary(s, localNow().date);
    const ok = await push(row, { title: 'Notifications are on ✓', body: `${d.title}. ${d.body.split('\n')[0]}`, tag: 'test', url: './' });
    return send(res, ok ? 200 : 502, ok ? { ok: true } : { error: 'the push service refused it; try turning notifications off and on' }), true;
  }
  if (path === '/api/pulse' && req.method === 'GET') return send(res, 200, await pulse()), true;
  if (path === '/api/nova/briefing' && req.method === 'GET') {
    const date = localNow().date;
    const saved = await kv.get(`brief|${date}`);
    if (saved || !new URL(req.url, 'http://x').searchParams.has('make')) return send(res, 200, { date, briefing: saved }), true;
    const s = (await pool.query('select data from agenda_state where id = 1')).rows[0]?.data || {};
    return send(res, 200, { date, briefing: await briefingFor(s, date) }), true;
  }
  if (path === '/api/widget' && req.method === 'GET') {
    const s = (await pool.query('select data from agenda_state where id = 1')).rows[0]?.data || {};
    const date = localNow().date;
    const d = daySummary(s, date);
    const items = d.items.map((x) => ({ text: x.t ? x.t.rest || x.text : x.text, time: x.t?.label ?? null, status: x.status }));
    const brief = await kv.get(`brief|${date}`);
    const p = await pulse().catch(() => ({ mail: null, apps: null }));
    return send(res, 200, {
      date, title: d.title, lines: d.lines, items,
      done: items.filter((x) => x.status === 'done').length, total: items.length,
      next: items.find((x) => x.status === 'pending') ?? null,
      briefing: brief ? { title: brief.title, text: brief.text } : null,
      mail: p.mail ? { needs: p.mail.needs, unread: p.mail.unread } : null,
      apps: p.apps ? { total: p.apps.total, live: p.apps.live, issues: p.apps.issues.map((i) => `${i.name}: ${i.status}`) } : null,
    }), true;
  }
  if (path === '/api/nova/ask' && req.method === 'POST') {
    if (!novaWrites()) return send(res, 503, { error: 'Nova is not switched on: set ANTHROPIC_API_KEY' }), true;
    if (!novaAllowed()) return send(res, 429, { error: 'too many requests' }), true;
    const body = await readJson(req);
    const s = (await pool.query('select data from agenda_state where id = 1')).rows[0]?.data || {};
    try { return send(res, 200, { answer: await quickAnswer(s, body?.text) }), true; }
    catch (e) { console.error('nova ask:', e.message); return send(res, 502, { answer: "Sorry, I couldn't reach my brain just now. Try again in a moment." }), true; }
  }
  if (path === '/api/calendar/link' && req.method === 'GET') return send(res, 200, { path: `/api/calendar/${await calToken()}.ics` }), true;
  if (path === '/api/calendar/rotate' && req.method === 'POST') return send(res, 200, { path: `/api/calendar/${await calToken(true)}.ics` }), true;
  if (path === '/api/email/test' && req.method === 'POST') {
    if (!emailOn()) return send(res, 400, { error: 'email is not set up (RESEND_API_KEY and EMAIL_TO)' }), true;
    const s = (await pool.query('select data from agenda_state where id = 1')).rows[0]?.data || {};
    try { await sendEmail(s, localNow()); return send(res, 200, { ok: true }), true; }
    catch (e) { return send(res, 502, { error: e.message }), true; }
  }
  return false;
}
