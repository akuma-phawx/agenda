/**
 * Nova noticing things before you ask: small hints on Today, worked out on this device (no AI call),
 * each with the question that opens Nova on it.
 */
import { addDays, today } from '../dates';
import { isFilled } from '../store';
import { totalProgress } from '../profile';
import type { State } from '../types';

export type Hint = { id: string; text: string; prompt: string };

const clean = (t: string) => t.replace(/\p{Extended_Pictographic}|️/gu, '').replace(/\b\d{1,2}[:.]\d{2}\b/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

export function hints(s: State, now = new Date()): Hint[] {
  const t = today();
  const out: Hint[] = [];

  // the same thing planned again and again, but not a repeating item yet
  const counts = new Map<string, { n: number; label: string }>();
  for (let i = -14; i < 0; i++) {
    for (const sl of s.days[addDays(t, i)]?.slots ?? []) {
      if (!isFilled(sl) || sl.rid) continue;
      const k = clean(sl.text);
      if (k.length < 3) continue;
      const c = counts.get(k) ?? { n: 0, label: sl.text };
      c.n++; counts.set(k, c);
    }
  }
  const routine = [...counts.values()].filter((c) => c.n >= 3).sort((a, b) => b.n - a.n)[0];
  if (routine) out.push({
    id: 'routine', text: `“${routine.label}” came up ${routine.n}× in two weeks. Make it a routine?`,
    prompt: `"${routine.label}" was in my agenda ${routine.n} times in the last two weeks. Look at which weekdays I usually do it and propose a repeating item for it.`,
  });

  // something missed twice or more this week
  const missed = new Map<string, { n: number; label: string }>();
  for (let i = -7; i < 0; i++) {
    for (const sl of s.days[addDays(t, i)]?.slots ?? []) {
      if (sl.status !== 'missed') continue;
      const k = clean(sl.text), c = missed.get(k) ?? { n: 0, label: sl.text };
      c.n++; missed.set(k, c);
    }
  }
  const miss = [...missed.values()].filter((c) => c.n >= 2).sort((a, b) => b.n - a.n)[0];
  if (miss) out.push({
    id: 'missed', text: `“${miss.label}” slipped ${miss.n}× this week. Find it a better spot?`,
    prompt: `I missed "${miss.label}" ${miss.n} times this week. Look at my week and suggest a better time for it, then move or add it if I agree.`,
  });

  // a birthday soon without a gift
  for (const b of s.birthdays) {
    let d = `${t.slice(0, 4)}-${String(b.month).padStart(2, '0')}-${String(b.day).padStart(2, '0')}`;
    if (d < t) d = `${Number(t.slice(0, 4)) + 1}${d.slice(4)}`;
    const days = Math.round((Date.parse(d) - Date.parse(t)) / 864e5);
    const hasGift = s.gifts.some((g) => g.who.toLowerCase().includes(b.name.toLowerCase().split(' ')[0]));
    if (days > 0 && days <= 10 && !hasGift) {
      out.push({ id: `bday-${b.id}`, text: `${b.name}’s birthday in ${days} ${days === 1 ? 'day' : 'days'}, no gift yet.`, prompt: `${b.name}'s birthday is in ${days} days and I have no gift planned. Suggest a few gift ideas based on what you know, and add the one I pick to my gifts list.` });
      break;
    }
  }

  // a goal due soon that hasn't started
  const soonMonth = addDays(t, 45).slice(0, 7);
  const goal = s.goals.find((g) => g.status === 'preparing' && g.target && g.target <= soonMonth);
  if (goal) out.push({ id: `goal-${goal.id}`, text: `“${goal.title}” is due by ${goal.target} and not started.`, prompt: `My goal "${goal.title}" is due by ${goal.target} and I haven't started. Help me break it into first steps and put the first one in my agenda this week.` });

  // tomorrow still empty in the evening
  const tmrw = s.days[addDays(t, 1)];
  if (now.getHours() >= 17 && !(tmrw?.slots ?? []).some(isFilled)) {
    out.push({ id: 'tomorrow', text: 'Tomorrow is still empty. Plan it together?', prompt: 'Tomorrow is empty. Help me plan it: suggest a few things from my goals, routines and what is left over, and add the ones I approve.' });
  }

  // still getting to know you
  if (totalProgress(s.profile).pct < 30 && s.profile.facts.length < 10) {
    out.push({ id: 'profile', text: 'I barely know you yet. Five minutes of questions?', prompt: "Let's do a short Get started interview: ask me the most useful questions first, one at a time." });
  }
  return out.slice(0, 3);
}
