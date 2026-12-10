/** Badges earned from what's already in the app; nothing extra is stored. */
import type { LucideIcon } from 'lucide-react';
import { CalendarCheck, Crown, Flame, Gift, Globe, HandCoins, ListChecks, Medal, Plane, Scale, Target, Trophy, Zap } from 'lucide-react';
import { addDays, START, today } from './dates';
import { getDay, isDone, planned } from './store';
import { countryStats } from './travel';
import type { State } from './types';

export type Badge = { id: string; label: string; how: string; icon: LucideIcon; got: boolean; n: number; goal: number };

export function achievements(s: State, t = today()): Badge[] {
  // One pass over every day so far.
  let crowns = 0, done = 0, run = 0, bestRun = 0, kgRun = 0, bestKg = 0, fullDays = 0;
  for (let d = START; d <= t; d = addDays(d, 1)) {
    const day = getDay(s, d);
    const items = planned(day);
    done += items.filter(isDone).length;
    if (items.length === 5) fullDays++;
    if (items.length) {
      if (items.every(isDone)) { crowns++; bestRun = Math.max(bestRun, ++run); }
      else if (d < t) run = 0; // today can still be finished
    }
    if (day.kg != null) bestKg = Math.max(bestKg, ++kgRun);
    else if (d < t) kgRun = 0;
  }
  const countries = countryStats(s, t).filter((c) => c.visited).length;
  const trips = s.travel.trips.filter((x) => x.from <= t).length;
  const goalsDone = s.goals.filter((g) => g.status === 'done').length;
  const gifts = s.gifts;
  const giftsDone = gifts.length > 0 && gifts.every((g) => g.bought);
  const owedSquare = s.owed.length > 0 && s.owed.every((o) => o.paid);

  const b = (id: string, label: string, how: string, icon: LucideIcon, n: number, goal: number): Badge =>
    ({ id, label, how, icon, n: Math.min(n, goal), goal, got: n >= goal });
  return [
    b('crown1', 'first crown', 'finish everything you planned for a day', Crown, crowns, 1),
    b('run3', 'on a roll', '3 perfect days in a row', Flame, bestRun, 3),
    b('run7', 'perfect week', '7 perfect days in a row', Zap, bestRun, 7),
    b('crown30', 'crown collector', '30 perfect days', Trophy, crowns, 30),
    b('done100', 'hundred', '100 things done', ListChecks, done, 100),
    b('done500', 'machine', '500 things done', Medal, done, 500),
    b('full', 'full house', 'a day with all 5 slots planned', CalendarCheck, fullDays, 1),
    b('kg7', 'on the scale', 'log your weight 7 days in a row', Scale, bestKg, 7),
    b('goal1', 'goal getter', 'complete a goal', Target, goalsDone, 1),
    b('trips5', 'jet set', '5 trips', Plane, trips, 5),
    b('countries10', 'globetrotter', '10 countries', Globe, countries, 10),
    b('countries25', 'explorer', '25 countries', Globe, countries, 25),
    b('gifts', 'santa’s helper', 'buy every Christmas gift on the list', Gift, giftsDone ? 1 : 0, 1),
    b('owed', 'all square', 'everyone paid you back', HandCoins, owedSquare ? 1 : 0, 1),
  ];
}
