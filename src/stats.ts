/** Everything the stats page shows, worked out from your days so far. */
import { leadingEmoji } from '../server/quickadd.mjs';
import { addDays, START, today } from './dates';
import { getDay, isDone, kgSeries, perfectStreak, planned, timeOf, weekday } from './store';
import type { State } from './types';

export type Ratio = { done: number; total: number };
const pct = (r: Ratio) => (r.total ? r.done / r.total : 0);
export { pct };

/** "💪 19:00 workout" and "💪 10:00 workout" are the same thing: "workout". */
const thingOf = (text: string) => {
  const e = leadingEmoji(text);
  const rest = (e ? text.slice(e.length) : text).trim();
  const name = (timeOf(rest)?.rest ?? rest).trim().toLowerCase();
  return { key: name, emoji: e ?? '', name };
};

export function computeStats(s: State, t = today()) {
  const all: Ratio = { done: 0, total: 0 };
  let missed = 0, daysPlanned = 0, perfect = 0, run = 0, bestRun = 0, fullDays = 0;
  const byWeekday: Ratio[] = Array.from({ length: 7 }, () => ({ done: 0, total: 0 }));
  const byMonth = new Map<string, Ratio>();
  const byPart: Record<'morning' | 'afternoon' | 'evening' | 'anytime', Ratio> = {
    morning: { done: 0, total: 0 }, afternoon: { done: 0, total: 0 }, evening: { done: 0, total: 0 }, anytime: { done: 0, total: 0 },
  };
  const things = new Map<string, { name: string; emoji: string; done: number; total: number }>();

  // Today is still going: count it only for what's already done, not against you.
  for (let d = START; d <= t; d = addDays(d, 1)) {
    const items = planned(getDay(s, d));
    if (!items.length) continue; // an empty day neither makes nor breaks a streak
    const counted = d === t ? items.filter(isDone) : items;
    if (!counted.length) continue;
    daysPlanned++;
    const done = items.filter(isDone).length;
    if (items.length === 5) fullDays++;
    if (done === items.length) { perfect++; bestRun = Math.max(bestRun, ++run); } else if (d < t) run = 0;
    const mk = d.slice(0, 7);
    const mr = byMonth.get(mk) ?? { done: 0, total: 0 };
    for (const x of counted) {
      const ok = isDone(x) ? 1 : 0;
      all.done += ok; all.total++;
      if (x.status === 'missed') missed++;
      byWeekday[weekday(d)].done += ok; byWeekday[weekday(d)].total++;
      mr.done += ok; mr.total++;
      const tm = timeOf(x.text);
      const part = !tm ? 'anytime' : tm.mins < 12 * 60 ? 'morning' : tm.mins < 17 * 60 ? 'afternoon' : 'evening';
      byPart[part].done += ok; byPart[part].total++;
      const th = thingOf(x.text);
      if (!th.key) continue;
      const tt = things.get(th.key) ?? { name: th.name, emoji: th.emoji, done: 0, total: 0 };
      tt.done += ok; tt.total++;
      if (!tt.emoji && th.emoji) tt.emoji = th.emoji;
      things.set(th.key, tt);
    }
    byMonth.set(mk, mr);
  }

  const list = [...things.values()];
  const mostDone = list.filter((x) => x.done > 0).sort((a, b) => b.done - a.done || b.total - a.total).slice(0, 6);
  // skipped most: planned at least 3 times, lowest share done
  const skipped = list.filter((x) => x.total >= 3 && x.done < x.total).sort((a, b) => pct(a) - pct(b) || b.total - a.total).slice(0, 4);

  // weight: trend over the last 30 days with weigh-ins, and when the goal would be reached at that pace
  const kg = kgSeries(s, START, t);
  const recent = kg.filter((p) => p.d >= addDays(t, -30));
  let perWeek: number | null = null;
  if (recent.length >= 3) {
    const xs = recent.map((p) => (Date.parse(p.d) - Date.parse(recent[0].d)) / 864e5), ys = recent.map((p) => p.kg);
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
    const den = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
    if (den > 0) perWeek = (xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / den) * 7;
  }
  // how regular: weigh-ins and skips over the last 30 days (or since the start)
  const from30 = addDays(t, -29) > START ? addDays(t, -29) : START;
  let span = 0, weighed = 0, skippedKg = 0;
  for (let d = from30; d <= t; d = addDays(d, 1)) {
    span++;
    const day = getDay(s, d);
    if (day.kg != null) weighed++;
    else if (day.kgSkip) skippedKg++;
  }
  const goal = s.settings.kgGoal;
  const now = kg.length ? kg[kg.length - 1].kg : null;
  let goalDate: string | null = null;
  if (goal != null && now != null && perWeek && Math.sign(goal - now) === Math.sign(perWeek) && Math.abs(goal - now) > 0.05) {
    const weeks = (goal - now) / perWeek;
    if (weeks < 104) goalDate = addDays(t, Math.round(weeks * 7));
  }

  // this year away
  const y = t.slice(0, 4);
  const trips = s.travel.trips.filter((x) => x.from.startsWith(y) && x.from <= t);
  const daysAway = trips.reduce((a, x) => a + Math.max(0, Math.round((Date.parse(x.to < t ? x.to : t) - Date.parse(x.from)) / 864e5) + 1), 0);

  const weekdays = byWeekday.map((r, i) => ({ i, ...r, p: pct(r) }));
  const withData = weekdays.filter((w) => w.total >= 2);
  return {
    all, missed, daysPlanned, perfect, bestRun, current: perfectStreak(s), fullDays,
    weekdays, best: withData.length ? withData.reduce((a, b) => (b.p > a.p ? b : a)) : null, worst: withData.length ? withData.reduce((a, b) => (b.p < a.p ? b : a)) : null,
    months: [...byMonth.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([m, r]) => ({ m, ...r, p: pct(r) })),
    parts: (Object.entries(byPart) as [keyof typeof byPart, Ratio][]).map(([k, r]) => ({ k, ...r, p: pct(r) })).filter((x) => x.total > 0),
    mostDone, skipped,
    weight: { first: kg[0] ?? null, now, min: kg.length ? Math.min(...kg.map((p) => p.kg)) : null, perWeek, goal, goalDate, series: kg.slice(-60), span, weighed, skipped: skippedKg },
    year: { y, trips: trips.length, countries: new Set(trips.map((x) => x.country)).size, daysAway },
  };
}
export type Stats = ReturnType<typeof computeStats>;
