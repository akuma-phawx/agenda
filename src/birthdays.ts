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
