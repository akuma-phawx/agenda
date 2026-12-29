// Nova writing on its own, on the server: the morning briefing (email + notification) and the evening check-in.
// Uses the same API key as the app's Nova (ANTHROPIC_API_KEY). Without it, callers fall back to the plain summaries.

import { addDays, birthdaysOn, dayItems, hasMark, localNow } from './agenda.mjs';
import { durText, overlapsOn } from './times.mjs';

const KEY = process.env.ANTHROPIC_API_KEY || '';
const AI_URL = (process.env.ANTHROPIC_API_URL || 'https://api.anthropic.com').replace(/\/+$/, ''); // another address only in tests
const MODEL = process.env.NOVA_MODEL || 'claude-opus-5-5';
export const novaWrites = () => !!KEY;

/** More for Nova to know about, from other parts of the server (the mailbox, mission control): async () => text. */
const providers = [];
export const addContext = (fn) => { providers.push(fn); };
const extras = async () => (await Promise.all(providers.map((f) => f().catch(() => '')))).filter(Boolean).join('\n');

const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const wd = (iso) => DOW[(new Date(iso + 'T12:00:00Z').getUTCDay() + 6) % 7];
const ST = { pending: 'to do', done: 'done', missed: 'missed' };

function dayLine(s, date) {
  const marks = ['off', 'oncall', 'holiday'].filter((m) => hasMark(s, m, date));
  const clashes = overlapsOn(s.days, date);
  const items = dayItems(s, date).map((x) => `${x.text} (${[ST[x.status] || x.status, x.takes ? `takes ${durText(x.takes)}` : '', clashes.has(x.i) ? `overlaps ${clashes.get(x.i).map((o) => o.text).join(' and ')}` : ''].filter(Boolean).join(', ')})`);
  const bdays = birthdaysOn(s, date).map((b) => `🎂 ${b.name}`);
  return `${date} ${wd(date)}${marks.length ? ` [${marks.join(', ')}]` : ''}: ${[...items, ...bdays].join('; ') || 'nothing planned'}`;
}

/** What Nova needs to know to write about today: profile, days around today, goals, money, trips. */
export function context(s, date) {
  const out = [];
  const p = s.profile || { answers: {}, facts: [] };
  const answers = Object.entries(p.answers || {}).filter(([, v]) => String(v).trim());
  if (answers.length || p.facts?.length) {
    out.push('ABOUT THE USER (from their profile; question ids show the topic):');
    for (const [k, v] of answers) out.push(`- ${k}: ${String(v).trim().slice(0, 600)}`);
    for (const f of p.facts || []) out.push(`- (${f.area}) ${f.text}`);
  }
  out.push('\nDAYS:');
  for (let i = -3; i <= 7; i++) out.push((i === 0 ? '▶ TODAY ' : '') + dayLine(s, addDays(date, i)));
  const goals = (s.goals || []).filter((g) => g.status !== 'done');
  if (goals.length) out.push('\nOPEN GOALS: ' + goals.map((g) => `${g.title} (by ${g.target}, ${g.priority}, ${g.status})`).join('; '));
  const soon = [];
  for (let i = 0; i <= 21; i++) for (const b of birthdaysOn(s, addDays(date, i))) soon.push(`${b.name} on ${addDays(date, i)}${b.note ? ` (${b.note})` : ''}`);
  if (soon.length) out.push('BIRTHDAYS IN 3 WEEKS: ' + soon.join('; '));
  const gifts = (s.gifts || []).filter((g) => !g.bought);
  if (gifts.length) out.push('GIFTS TO BUY: ' + gifts.map((g) => `${g.who} (${g.occasion})`).join('; '));
  const trips = (s.travel?.trips || []).filter((t) => t.to >= date).sort((a, b) => a.from.localeCompare(b.from)).slice(0, 2);
  if (trips.length) out.push('NEXT TRIPS: ' + trips.map((t) => `${t.cities || t.country} ${t.from}→${t.to}`).join('; '));
  const b = s.budget;
  if (b?.salary) out.push(`PAYDAY: day ${b.payday} of the month.`);
  const owed = (s.owed || []).filter((o) => !o.paid);
  if (owed.length) out.push('OWED TO THE USER: ' + owed.map((o) => `${o.who} €${o.amount}`).join('; '));
  if (s.settings?.kgGoal) out.push(`WEIGHT GOAL: ${s.settings.kgGoal} kg.`);
  return out.join('\n');
}

async function complete(system, user, maxTokens = 400) {
  const r = await fetch(`${AI_URL}/v1/messages`, {
    method: 'POST',
    headers: { 'x-api-key': KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL, max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }] }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!r.ok) throw new Error(`Claude API ${r.status}`);
  const j = await r.json();
  return (j.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('').trim();
}

const persona = (s) => {
  const tone = s.profile?.answers?.['nova.tone']?.trim();
  const wants = s.profile?.answers?.['nova.briefing']?.trim();
  return `You are Nova, the user's personal assistant inside their life-planner app: a witty, warm, impeccably competent butler with a cosmic streak${tone ? `; the user asked for this tone: "${tone}"` : ''}.${wants ? ` In briefings the user wants: "${wants}".` : ''} Plain text only: no markdown, no headings, no bullet symbols, no links.`;
};

/**
 * The morning briefing: { title, text }. title is a short notification title (max ~45 chars),
 * text is 2–5 sentences. Returns null when Nova isn't switched on or the API fails.
 */
export async function morningBriefing(s, date = localNow().date) {
  if (!KEY) return null;
  try {
    const more = await extras();
    const out = await complete(
      persona(s),
      `${context(s, date)}${more ? `\n\n${more}` : ''}\n\nWrite this morning's briefing for ${date} (${wd(date)}). Mention what matters today (times first), anything to prepare for in the next days (birthdays, gifts, trips, deadlines), and one encouraging or practical nudge tied to their goals or habits.${more ? ' If mail is waiting for the user or one of their apps has a problem, say so in one short clause each (who or which, not the details); if all is quiet there, leave it out.' : ''} 2–5 short sentences, under ${more ? 110 : 90} words. Don't mention money amounts.\n\nAnswer exactly in this format:\nTITLE: <a short, specific notification title, max 45 characters, may start with one emoji>\nTEXT: <the briefing>`,
    );
    const title = /TITLE:\s*(.+)/.exec(out)?.[1]?.trim();
    const text = /TEXT:\s*([\s\S]+)/.exec(out)?.[1]?.trim();
    return title && text ? { title: title.slice(0, 60), text: text.slice(0, 900) } : null;
  } catch (e) {
    console.error('nova briefing:', e.message);
    return null;
  }
}

/**
 * A quick spoken answer for Siri ("Hey Siri, ask Nova…"): read-only, from the same context as the briefing.
 * Returns plain text for the phone to read out.
 */
export async function quickAnswer(s, question, date = localNow().date) {
  if (!KEY) return null;
  const q = String(question || '').trim().slice(0, 800);
  if (!q) return 'What would you like to know?';
  const more = await extras();
  return complete(
    persona(s) + ' You are answering through Siri on the phone: the answer is read aloud. You can only look, not change anything here: if the user asks for a change, tell them to open the app and ask Nova there.',
    `${context(s, date)}${more ? `\n\n${more}` : ''}\n\nNow is ${localNow().date}, ${String(Math.floor(localNow().mins / 60)).padStart(2, '0')}:${String(localNow().mins % 60).padStart(2, '0')}.\n\nThe user asks: ${q}\n\nAnswer in 1–3 short spoken sentences. No lists, no emoji. Don't read out money amounts unless they asked about money.`,
    300,
  );
}
