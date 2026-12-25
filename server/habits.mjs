// Habits and meal windows on the server: the same arithmetic as the app (src/habits.ts and src/meals.ts), for the
// evening reminder, the meal reminders and the Claude connector. test/unit.test.mjs holds the two copies together.
//
// A habit is { id, name, since, log, daily? }: one entry in `log` per answered day (1 = kept it, 0 = slipped). `daily`
// makes it a checkbox inside the day: 1 = ticked, no entry = not ticked. A habit's name
// is the user's own and private: it goes to the app, to Nova and to the connector, never into a notification.

const DAY = 86_400_000;
const utc = (d) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
/** n days after (or before) a YYYY-MM-DD date. */
export const shift = (d, n) => new Date(utc(d) + n * DAY).toISOString().slice(0, 10);

/** What a day holds: kept, slipped, or open (no answer). */
export const answer = (h, date) => (h.log?.[date] === 1 ? 'kept' : h.log?.[date] === 0 ? 'slipped' : 'open');

/** Kept days in a row up to today. Today still being open doesn't break it; a slip today, or a gap before it, does. */
export function run(h, today) {
  if (h.log?.[today] === 0) return 0;
  let n = 0;
  for (let d = h.log?.[today] === 1 ? today : shift(today, -1); d >= h.since && h.log?.[d] === 1; d = shift(d, -1)) n++;
  return n;
}

/** The longest run of kept days there has been. */
export function best(h) {
  let top = 0, cur = 0, prev = '';
  for (const d of Object.keys(h.log || {}).filter((k) => h.log[k] === 1 && k >= h.since).sort()) {
    cur = prev && shift(prev, 1) === d ? cur + 1 : 1;
    if (cur > top) top = cur;
    prev = d;
  }
  return top;
}

/** Days before today that still need an answer, oldest first. */
export function openDays(h, today) {
  const out = [];
  for (let d = h.since; d < today; d = shift(d, 1)) if (answer(h, d) === 'open') out.push(d);
  return out;
}

/** Set, change or clear a day's answer, as a new habit. Answering a day before the start moves the start back to it. */
export function mark(h, date, to) {
  const log = { ...(h.log || {}) };
  if (to === 'open') delete log[date]; else log[date] = to === 'kept' ? 1 : 0;
  return { ...h, log, since: to !== 'open' && date < h.since ? date : h.since };
}

/** Habits that ask about a day and have no answer for it yet. Daily checks don't ask: they are ticked or they aren't. */
export const unanswered = (habits, date) => (Array.isArray(habits) ? habits : []).filter((h) => h && !h.daily && typeof h.since === 'string' && date >= h.since && answer(h, date) === 'open');

/** At most this many daily checks, like the five things a day. */
export const MAX_CHECKS = 5;

/** The daily checks that belong to a day. */
export const checksOn = (habits, date) => (Array.isArray(habits) ? habits : []).filter((h) => h && h.daily && typeof h.since === 'string' && date >= h.since);

/** A habit as the connector shows it: where it stands, and the last two weeks day by day. */
export function habitView(h, today) {
  const recent = {};
  for (let i = 13; i >= 0; i--) { const d = shift(today, -i); if (d >= h.since) recent[d] = answer(h, d); }
  return { id: h.id, name: h.name, ...(h.daily ? { daily: true } : {}), since: h.since, daysInARow: run(h, today), longestRun: best(h), today: today < h.since ? 'not started' : answer(h, today), daysWithoutAnAnswer: openDays(h, today).length, last14Days: recent };
}

// ---------- meal windows ----------

/** The windows the app starts with, and shows for data from before meal windows existed. */
export const DEFAULT_MEALS = () => [
  { id: 'breakfast', name: 'breakfast', from: '08:00', to: '09:00' },
  { id: 'lunch', name: 'lunch', from: '12:00', to: '14:00' },
  { id: 'dinner', name: 'dinner', from: '20:00', to: '21:00' },
];
export const MAX_MEALS = 6;

const HM = /^([01]\d|2[0-3]):([0-5]\d)$/;
/** "12:30" → 750. Not a time → NaN. */
export const mins = (hm) => { const m = typeof hm === 'string' ? HM.exec(hm) : null; return m ? Number(m[1]) * 60 + Number(m[2]) : NaN; };
export const validMeal = (m) => !!m && typeof m === 'object' && typeof m.id === 'string' && !!m.id && typeof m.name === 'string' && mins(m.to) > mins(m.from);

/** The user's meal windows in the order of the day. Data that has never held any gets the standard ones, like in the app. */
export const mealsOf = (s) => (Array.isArray(s?.settings?.meals) ? s.settings.meals.filter(validMeal) : DEFAULT_MEALS()).sort((a, b) => mins(a.from) - mins(b.from));

/** The window a time of day (minutes since midnight) falls in: its start counts, its end doesn't. */
export const mealAt = (meals, t) => meals.find((m) => t >= mins(m.from) && t < mins(m.to)) ?? null;
