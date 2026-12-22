/**
 * Meal windows: fixed parts of every day set aside for eating. Like habits.ts this imports nothing at run time,
 * so the server's tests can check it against the server's copy.
 */
import type { Meal } from './types';

/** The windows a fresh install (and data from before meal windows existed) starts with. */
export const DEFAULT_MEALS = (): Meal[] => [
  { id: 'breakfast', name: 'breakfast', from: '08:00', to: '09:00' },
  { id: 'lunch', name: 'lunch', from: '12:00', to: '14:00' },
  { id: 'dinner', name: 'dinner', from: '20:00', to: '21:00' },
];

export const MAX_MEALS = 6;

const HM = /^([01]\d|2[0-3]):([0-5]\d)$/;
/** "12:30" → 750. Not a time → NaN. */
export const mins = (hm: unknown) => { const m = typeof hm === 'string' ? HM.exec(hm) : null; return m ? Number(m[1]) * 60 + Number(m[2]) : NaN; };

/** A window the app can draw: an id, a name, and an end after its start on the same day. */
export const validMeal = (m: unknown): m is Meal => {
  if (!m || typeof m !== 'object') return false;
  const x = m as Record<string, unknown>;
  return typeof x.id === 'string' && !!x.id && typeof x.name === 'string' && mins(x.to) > mins(x.from);
};

/** In the order of the day. */
export const byTime = (meals: Meal[]) => [...meals].sort((a, b) => mins(a.from) - mins(b.from));

/** The window a time of day (minutes since midnight) falls in: its start counts, its end doesn't. */
export const mealAt = (meals: Meal[], t: number) => meals.find((m) => t >= mins(m.from) && t < mins(m.to)) ?? null;

/** Where a window stands at a time of day. */
export const mealState = (m: Meal, t: number): 'past' | 'now' | 'later' => (t >= mins(m.to) ? 'past' : t >= mins(m.from) ? 'now' : 'later');

/** "12:00–14:00" */
export const windowText = (m: Meal) => `${m.from}–${m.to}`;

/**
 * The window a planned thing lands in, unless the thing is that meal itself ("13:00 lunch with Maria").
 * `at` is its time in minutes, `what` the rest of its text.
 */
export const clash = (meals: Meal[], at: number, what: string) => {
  const m = mealAt(meals, at);
  return m && m.name.trim() && what.toLowerCase().includes(m.name.trim().toLowerCase()) ? null : m;
};
