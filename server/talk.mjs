// Talking to Nova from outside the app: an iPhone Shortcut sends what you said, reads the answer out, and listens again
// while Nova is waiting for one. "Gym tomorrow at seven" → "How long?" → "An hour" → "That overlaps dinner. Add it
// anyway?" → "Yes" → "Done."
//
//   POST /api/talk/<token>   ← { text }  → { answer, more: "yes" | "no" }   no sync key: the long token in the address is
//                                                                             the key, and all it opens is this conversation
//   GET  /api/talk-link      → { path }                                      the address (sync key needed)
//   POST /api/talk-link      → { path }                                      a new one; the old one stops working
//
// It works on the agenda and nothing else: no mail, no apps, no money. There is no approval card here, because you say
// it yourself and hear what was done. Two things are decided by this file and not by the model:
//   - something that would overlap is not saved until you have answered (see `guard`)
//   - every change can be undone ("undo that"), like any change through the connector

import crypto from 'node:crypto';
import { addDays, localNow, TZ } from './agenda.mjs';
import { context } from './brief.mjs';
import { dryRun, runTool, toolDef } from './mcp.mjs';
import { allowed } from './nova.mjs';
import { overlapsOn } from './times.mjs';

const AI_URL = (process.env.ANTHROPIC_API_URL || 'https://api.anthropic.com').replace(/\/+$/, ''); // another address only in tests
const KEY = process.env.ANTHROPIC_API_KEY || '';
const MODEL = process.env.NOVA_MODEL || 'claude-opus-5-5';
const KEEP_MS = 5 * 60_000; // a conversation is forgotten after five quiet minutes
const KEEP_TURNS = 16;
const ROUNDS = 6; // tool calls in a row for one sentence

let pool;
export const setupTalk = (p) => { pool = p; };

const kvGet = async (k) => (await pool.query('select v from agenda_kv where k = $1', [k])).rows[0]?.v ?? null;
async function token(rotate = false) {
  let t = rotate ? null : await kvGet('talk_token');
  if (!t) {
    t = crypto.randomBytes(24).toString('base64url');
    await pool.query('insert into agenda_kv (k, v) values ($1, $2::jsonb) on conflict (k) do update set v = excluded.v', ['talk_token', JSON.stringify(t)]);
  }
  return t;
}

// ---------- the conversation ----------

/** One user, one phone, one conversation: what was said (words only), and what is waiting for a yes. */
const fresh = () => ({ at: 0, turn: 0, said: [], waiting: new Map(), silent: 0 });
let talk = fresh();

/** Does an answer wait for one? A question mark at the end, Latin or Greek. */
export const asks = (t) => /[?;\u037e]["”»)\s]*$/.test(t);

const spoken = (t) => t.replace(/[*_#`]+/g, '').replace(/\s+/g, ' ').trim();

const TOOLS = ['get_days', 'add_item', 'update_item', 'move_item', 'remove_item', 'undo_last_change'];
const GUARDED = new Set(['add_item', 'update_item', 'move_item']);

function tools() {
  return TOOLS.map((name) => {
    const t = toolDef(name);
    const schema = structuredClone(t.input_schema);
    if (name === 'add_item') schema.required = [...schema.required, 'duration_minutes'];
    if (GUARDED.has(name)) schema.properties.anyway = { type: 'boolean', description: 'true only after the user was told about this overlap and said yes' };
    return { ...t, input_schema: schema };
  });
}

/** Every slot on these days with something in it, as text: enough to see which one a change touched. */
const filled = (days, dates) => dates.flatMap((d) => (days?.[d]?.slots || []).filter((sl) => sl?.text?.trim()).map((sl) => `${d} ${sl.text} ${sl.dur ?? ''}`));

/** What a change would overlap, without making it. Throws what the tool itself would say if it can't be done. */
export function newOverlaps(state, name, args, today) {
  const dates = [...new Set([args.date, args.to])].filter((d) => typeof d === 'string' && d >= today);
  const draft = structuredClone(state);
  dryRun(name, draft, args);
  const left = filled(state.days, dates);
  const touched = filled(draft.days, dates).filter((x) => { const k = left.indexOf(x); return k < 0 || !left.splice(k, 1); });
  return dates.flatMap((date) => [...overlapsOn(draft.days, date)]
    .filter(([i]) => { const sl = draft.days[date].slots[i]; return touched.includes(`${date} ${sl.text} ${sl.dur ?? ''}`); })
    .flatMap(([, hits]) => hits));
}

const intent = (name, a) => `${name} ${a.date ?? ''} ${a.to ?? ''} ${a.slot ?? ''}`;

/** Run one tool call. A change that would overlap something waits until the user has heard about it and answered. */
async function call(name, input) {
  if (!TOOLS.includes(name)) return { text: `there is no tool ${name}`, error: true };
  const { anyway, ...args } = input && typeof input === 'object' ? input : {};
  if (GUARDED.has(name)) {
    if (name === 'add_item' && args.duration_minutes == null) return { text: 'Not added: how long does it take? Ask the user.', error: true };
    const state = (await pool.query('select data from agenda_state where id = 1')).rows[0]?.data;
    if (state) {
      let hits;
      try { hits = newOverlaps(state, name, args, localNow().date); } catch (e) { return { text: e.tool ? e.message : 'that did not work', error: true }; }
      const told = talk.waiting.get(intent(name, args));
      const known = told && told.turn < talk.turn && hits.every((h) => told.hits.includes(`${h.date} ${h.from} ${h.text}`)); // heard about each of these, and has spoken since
      if (hits.length && !(anyway === true && known)) {
        talk.waiting.set(intent(name, args), { turn: talk.turn, name, args, hits: hits.map((h) => `${h.date} ${h.from} ${h.text}`) });
        return { text: `NOT SAVED. It would overlap ${hits.map((h) => `"${h.text}" (${h.from} to ${h.to}${h.date === (args.to || args.date) ? '' : ` on ${h.date}`})`).join(' and ')}. Say so in one short sentence and ask whether to save it anyway. Only if they say yes, make the same call again with anyway: true.`, error: true };
      }
    }
  }
  const r = await runTool(name, args);
  if (r.ok) talk.waiting.clear();
  return { text: r.text, error: !r.ok };
}

function system(state) {
  const now = localNow();
  const hm = `${String(Math.floor(now.mins / 60)).padStart(2, '0')}:${String(now.mins % 60).padStart(2, '0')}`;
  const tone = state.profile?.answers?.['nova.tone']?.trim();
  const waiting = [...talk.waiting.values()].filter((w) => w.turn < talk.turn);
  return `You are Nova, the user's personal assistant, on the phone with them. They speak, their words are typed out by the phone (expect small mishearings), and your answer is read aloud.${tone ? ` They like this tone: "${tone}".` : ''}

Now it is ${now.date}, ${hm} (${TZ}). Tomorrow is ${addDays(now.date, 1)}.

HOW TO SPEAK
- One or two short sentences, plain words, no lists, no emoji, no markdown. Answer in the language they speak.
- Say times and days the way people do ("Thursday at eight"), never dates like 2027-01-07 and never slot numbers.
- End with a question only when you need an answer to go on: the phone listens again after a question and hangs up after anything else. So never end with "anything else?".

CHANGING THE AGENDA
- Do what they ask at once with the tools, then say what you did in one sentence. Say it is done only after the tool said so.
- To add something you need the day, the time, and how long it takes. If one is missing, ask, all in one question. "Anytime" is a fine answer for the time. If they don't know or don't care how long, it is 60 minutes. Never make up a length.
- Lengths go in quarters of an hour. Round up anything else and say the rounded length.
- "At seven" for sport or dinner tomorrow can be morning or evening: if the words and the day don't settle it, ask.
- Write items like the ones already there: a fitting emoji first, then the time, then a few lowercase English words ("💪 19:00 workout"), whatever language they spoke.
- When a tool answers NOT SAVED because of an overlap, nothing was changed: tell them what it overlaps and ask. "Yes", "do it", "never mind that" mean save it anyway. A different time means a new call with that time. "No" or "leave it" means change nothing and say so.
- Other things a tool refuses (a full day, a past date): say it in plain words and ask what they'd like instead.
- Remove something only when they clearly asked for that one thing. "Undo that" is undo_last_change.
- You can only see and change the agenda here. For anything else, say it has to wait for the app.
${waiting.length ? `\nWAITING FOR THEIR ANSWER ABOUT AN OVERLAP (nothing saved yet): ${waiting.map((w) => `${w.name} ${JSON.stringify(w.args)}`).join('; ')}\n` : ''}
${context(state, now.date)}`;
}

async function ask(sys, messages) {
  const r = await fetch(`${AI_URL}/v1/messages`, {
    method: 'POST',
    headers: { 'x-api-key': KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL, max_tokens: 700, system: sys, messages, tools: tools() }),
    signal: AbortSignal.timeout(40_000),
  });
  if (!r.ok) throw new Error(`Claude API ${r.status}`);
  return r.json();
}

/** One thing said → one thing to say back. */
async function reply(text) {
  if (Date.now() - talk.at > KEEP_MS) talk = fresh();
  talk.at = Date.now();
  if (!text) { // nothing was heard: ask once more, then leave it
    talk.silent++;
    return talk.silent > 1 ? 'I still hear nothing, so I left everything as it was.' : 'I didn’t catch that. Say it again?';
  }
  talk.silent = 0;
  talk.turn++;
  const state = (await pool.query('select data from agenda_state where id = 1')).rows[0]?.data;
  if (!state) return 'There is nothing on your server yet. Open the app with sync switched on once, then try again.';
  const sys = system(state);
  const messages = [...talk.said, { role: 'user', content: text }];
  let answer = '';
  for (let i = 0; i < ROUNDS; i++) {
    const j = await ask(sys, messages);
    const blocks = j.content || [];
    const uses = blocks.filter((b) => b.type === 'tool_use');
    if (!uses.length) { answer = spoken(blocks.filter((b) => b.type === 'text').map((b) => b.text).join(' ')); break; }
    const results = [];
    for (const u of uses) { // one after the other: the second change has to see the first
      const r = await call(u.name, u.input);
      results.push({ type: 'tool_result', tool_use_id: u.id, content: r.text, ...(r.error ? { is_error: true } : {}) });
    }
    messages.push({ role: 'assistant', content: blocks }, { role: 'user', content: results });
  }
  answer ||= 'I got tangled up there. Have a look in the app to see what changed.';
  talk.said = [...talk.said, { role: 'user', content: text }, { role: 'assistant', content: answer }].slice(-KEEP_TURNS);
  talk.at = Date.now();
  return answer;
}

// ---------- http ----------

let queue = Promise.resolve();
/** The conversation itself: its own token in the address, no sync key. */
export async function handleTalk(req, res, path, send, readJson) {
  const m = /^\/api\/talk\/([A-Za-z0-9_-]{20,})$/.exec(path);
  if (!m) return false;
  const t = await token();
  if (m[1].length !== t.length || !crypto.timingSafeEqual(Buffer.from(m[1]), Buffer.from(t))) return send(res, 404, { error: 'not found' }), true;
  if (req.method !== 'POST') return send(res, 405, { error: 'POST { "text": "…" }' }), true;
  const say = (answer, more = asks(answer)) => send(res, 200, { answer, more: more ? 'yes' : 'no' });
  if (!KEY) return say('I’m not switched on yet: the server has no Anthropic key.', false), true;
  if (!allowed()) return say('That was a lot at once. Try again in a few minutes.', false), true;
  const body = await readJson(req);
  const text = String(body?.text ?? '').trim().slice(0, 1000);
  // one sentence at a time, so two can't mix up what is waiting for an answer
  const mine = queue.then(() => reply(text));
  queue = mine.catch(() => {});
  try { say(await mine); }
  catch (e) { console.error('nova talk:', e.message); say('I couldn’t get through just now. Check the app to see whether it went in, or try again in a moment.', false); }
  return true;
}

/** The address for the Shortcut (sync key already checked). */
export async function handleTalkLink(req, res, path, send) {
  if (path !== '/api/talk-link' || !['GET', 'POST'].includes(req.method)) return false;
  return send(res, 200, { path: `/api/talk/${await token(req.method === 'POST')}`, ai: !!KEY }), true;
}
