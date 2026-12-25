/**
 * Habits: one answer a day, kept it or slipped. Plain arithmetic on dates and a habit's log, with nothing imported
 * at run time, so the server's tests can load this very file and hold it against the server's copy (server/habits.mjs).
 */
import type { Habit } from './types';

export type Answer = 'kept' | 'slipped' | 'open';

const DAY = 86_400_000;
const utc = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
/** n days after (or before) a YYYY-MM-DD date. */
export const shift = (d: string, n: number) => new Date(utc(d) + n * DAY).toISOString().slice(0, 10);

/** What a day holds. Anything that isn't a clear yes or no counts as not answered. */
export const answer = (h: Habit, date: string): Answer => (h.log[date] === 1 ? 'kept' : h.log[date] === 0 ? 'slipped' : 'open');

/** Is this a day the habit asks about: on or after its start, and not in the future. */
export const counts = (h: Habit, date: string, today: string) => date >= h.since && date <= today;

/**
 * Kept days in a row, up to today. Today still being open doesn't break it (the day isn't over); a slip today,
 * or an open or slipped day before today, does.
 */
export function run(h: Habit, today: string): number {
  if (h.log[today] === 0) return 0;
  let n = 0;
  for (let d = h.log[today] === 1 ? today : shift(today, -1); d >= h.since && h.log[d] === 1; d = shift(d, -1)) n++;
  return n;
}

/** The longest run of kept days there has been. */
export function best(h: Habit): number {
  let top = 0, cur = 0, prev = '';
  for (const d of Object.keys(h.log).filter((k) => h.log[k] === 1 && k >= h.since).sort()) {
    cur = prev && shift(prev, 1) === d ? cur + 1 : 1;
    if (cur > top) top = cur;
    prev = d;
  }
  return top;
}

/** Days before today that still need an answer, oldest first. */
export function openDays(h: Habit, today: string): string[] {
  const out: string[] = [];
  for (let d = h.since; d < today; d = shift(d, 1)) if (answer(h, d) === 'open') out.push(d);
  return out;
}

/** A month ("2026-12") in numbers, over the days that count. */
export function monthTally(h: Habit, month: string, today: string) {
  let kept = 0, slipped = 0, open = 0;
  for (let d = `${month}-01`; d.slice(0, 7) === month; d = shift(d, 1)) {
    if (!counts(h, d, today)) continue;
    const a = answer(h, d);
    if (a === 'kept') kept++; else if (a === 'slipped') slipped++; else open++;
  }
  return { kept, slipped, open, days: kept + slipped + open };
}

/**
 * Set, change or clear a day's answer, as a new habit. Answering a day before the start moves the start back to it,
 * which is how an earlier stretch gets filled in.
 */
export function mark(h: Habit, date: string, to: Answer): Habit {
  const log = { ...h.log };
  if (to === 'open') delete log[date]; else log[date] = to === 'kept' ? 1 : 0;
  return { ...h, log, since: to !== 'open' && date < h.since ? date : h.since };
}

/** What a tap on a day does: open → kept → slipped → open. */
export const nextAnswer = (a: Answer): Answer => (a === 'open' ? 'kept' : a === 'kept' ? 'slipped' : 'open');

/** "12 days in a row", "1 day in a row". */
export const runText = (n: number) => `${n} day${n === 1 ? '' : 's'} in a row`;

/** Habits that ask about a day and have no answer for it yet. Daily checks don't ask: they are ticked or they aren't. */
export const unanswered = (habits: Habit[], date: string) => habits.filter((h) => !h.daily && date >= h.since && answer(h, date) === 'open');

/** At most this many daily checks, like the five things a day. */
export const MAX_CHECKS = 5;

/** The daily checks that belong to a day. */
export const checksOn = (habits: Habit[], date: string) => habits.filter((h) => h.daily && date >= h.since);
