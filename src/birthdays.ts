/** Yearly birthdays: a separate list, shown as reminders. They never go into plan slots. */
import { addDays, parse, today } from './dates';
import type { Birthday, State } from './types';

const pad = (n: number) => String(n).padStart(2, '0');
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** The date this birthday falls on in a given year (29 Feb → 28 Feb in non-leap years). */
export const dateInYear = (b: Birthday, y: number) =>
  `${y}-${pad(b.month)}-${pad(b.month === 2 && b.day === 29 && !isLeap(y) ? 28 : b.day)}`;

/** Next date on or after `from`. */
export const nextDate = (b: Birthday, from = today()) => {
  const y = Number(from.slice(0, 4));
  const d = dateInYear(b, y);
  return d >= from ? d : dateInYear(b, y + 1);
};

export const daysUntil = (iso: string, from = today()) =>
  Math.round((parse(iso).getTime() - parse(from).getTime()) / 86400000);

/** Age they turn on that date, if the birth year is known. */
export const turns = (b: Birthday, iso: string) => (b.year ? Number(iso.slice(0, 4)) - b.year : null);

export const birthdaysOn = (s: State, iso: string) =>
  s.birthdays.filter((b) => dateInYear(b, Number(iso.slice(0, 4))) === iso);

/** Birthdays in the next `days` days (incl. today), soonest first. */
export const upcomingBirthdays = (s: State, days: number, from = today()) => {
  const end = addDays(from, days);
  return s.birthdays
    .map((b) => ({ b, date: nextDate(b, from) }))
    .filter((x) => x.date <= end)
    .sort((a, z) => a.date.localeCompare(z.date));
};

const BDAY_RE = /birthday|b-?day|γενέθλια|🎂/i;

/** Birthdays mentioned in agenda items ("🎂 alex birthday") that aren't in the list yet. */
export const suggestionsFromAgenda = (s: State) => {
  const known = new Set(s.birthdays.map((b) => b.name.toLowerCase()));
  const found = new Map<string, { name: string; month: number; day: number }>();
  for (const [date, day] of Object.entries(s.days)) {
    for (const sl of [day.goal, day.workout, ...day.plans]) {
      if (!BDAY_RE.test(sl.text)) continue;
      const name = sl.text
        .replace(/\p{Extended_Pictographic}|️|‍/gu, '')
        .replace(/\b\d{1,2}:\d{2}\b/g, '')
        .replace(/birthday|b-?day|γενέθλια|party|gift/gi, '')
        .replace(/'s\b|’s\b/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!name) continue;
      const nice = name.charAt(0).toUpperCase() + name.slice(1);
      const key = nice.toLowerCase();
      if (known.has(key) || found.has(key)) continue;
      const d = parse(date);
      found.set(key, { name: nice, month: d.getMonth() + 1, day: d.getDate() });
    }
  }
  return [...found.values()];
};
