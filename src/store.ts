import { useSyncExternalStore } from 'react';
import { get, set } from 'idb-keyval';
import { addDays, today } from './dates';
import type { Day, MarkKind, Slot, State, Status } from './types';

const KEY = 'agenda-state-v1';

export const uid = () => Math.random().toString(36).slice(2, 12);

export const emptySlot = (): Slot => ({ text: '', status: 'free' });
export const emptyDay = (): Day => ({
  loc: '',
  kg: null,
  goal: emptySlot(),
  workout: emptySlot(),
  plans: [emptySlot(), emptySlot(), emptySlot(), emptySlot()],
});

export const emptyState = (): State => ({
  version: 1,
  days: {},
  marks: { off: [], oncall: [], holiday: [] },
  goals: [],
  budget: { salary: 0, payday: 25, groups: [] },
  transactions: [],
  house: { price: 0, mortgage: 0, deedYear: new Date().getFullYear(), starter: false, ownerOccupied: true, myMoney: 0, items: [] },
  settings: { kgGoal: null },
});

let state: State = emptyState();
let ready = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const useApp = () => useSyncExternalStore(subscribe, () => state);
export const useReady = () => useSyncExternalStore(subscribe, () => ready);

let saveTimer: number | undefined;
const scheduleSave = () => {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => set(KEY, state).catch(console.error), 250);
};
// Flush pending writes when the app goes to the background (iOS can kill it without warning).
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && saveTimer !== undefined) {
    clearTimeout(saveTimer);
    set(KEY, state).catch(console.error);
  }
});

/** Write pending changes now (e.g. before leaving the page for Google sign-in). */
export const flush = () => {
  clearTimeout(saveTimer);
  saveTimer = undefined;
  return set(KEY, state);
};

/** Apply a change to a deep copy of the state, then persist. */
export const mutate = (fn: (draft: State) => void) => {
  const draft = structuredClone(state);
  fn(draft);
  state = draft;
  emit();
  scheduleSave();
};

export const load = async () => {
  try {
    const saved = await get<State>(KEY);
    if (saved) state = normalize(saved);
  } catch (e) {
    console.error(e);
  }
  ready = true;
  emit();
  // Ask the browser not to evict our data under storage pressure.
  navigator.storage?.persist?.().catch(() => {});
};

const normalize = (raw: Partial<State>): State => {
  const base = emptyState();
  const s: State = {
    ...base,
    ...raw,
    marks: { ...base.marks, ...(raw.marks ?? {}) },
    budget: { ...base.budget, ...(raw.budget ?? {}) },
    house: { ...base.house, ...(raw.house ?? {}) },
    settings: { ...base.settings, ...(raw.settings ?? {}) },
    version: 1,
  };
  for (const k of Object.keys(s.days)) {
    const d = { ...emptyDay(), ...s.days[k] };
    while (d.plans.length < 4) d.plans.push(emptySlot());
    d.plans = d.plans.slice(0, 4);
    s.days[k] = d;
  }
  return s;
};

export const importState = (raw: unknown) => {
  if (!raw || typeof raw !== 'object' || !('days' in raw)) throw new Error('Not an agenda file');
  state = normalize(raw as Partial<State>);
  emit();
  return set(KEY, state);
};

export const exportState = () => ({ app: 'agenda', exportedAt: new Date().toISOString(), ...state });

// ---- helpers used across views ----

export const getDay = (s: State, date: string): Day => s.days[date] ?? emptyDay();

export const updateDay = (date: string, fn: (d: Day) => void) =>
  mutate((s) => {
    const d = s.days[date] ? s.days[date] : emptyDay();
    fn(d);
    s.days[date] = d;
  });

export const hasMark = (s: State, kind: MarkKind, date: string) => s.marks[kind].includes(date);

export const toggleMark = (kind: MarkKind, date: string) =>
  mutate((s) => {
    const list = s.marks[kind];
    const i = list.indexOf(date);
    if (i >= 0) list.splice(i, 1);
    else list.push(date), list.sort();
  });

export const STATUS: Record<Status, { emoji: string; label: string }> = {
  pending: { emoji: '⏳', label: 'to do' },
  done: { emoji: '✅', label: 'done' },
  star: { emoji: '⭐', label: 'above & beyond' },
  fire: { emoji: '🔥', label: 'ahead' },
  active: { emoji: '🚶', label: 'active rest' },
  potato: { emoji: '🥔', label: 'potato' },
  missed: { emoji: '❌', label: 'missed' },
  free: { emoji: '🆓', label: 'free' },
};

export const SLOT_STATUSES: Status[] = ['pending', 'done', 'star', 'fire', 'missed', 'free'];
export const WORKOUT_STATUSES: Status[] = ['pending', 'done', 'star', 'fire', 'active', 'potato', 'missed', 'free'];

/** Quick-tap cycle on a status badge. */
export const nextStatus = (s: Status): Status =>
  ({ pending: 'done', done: 'star', star: 'missed', missed: 'pending' } as Partial<Record<Status, Status>>)[s] ?? 'pending';

export const isFilled = (slot: Slot) => slot.text.trim() !== '' || ['active', 'potato'].includes(slot.status);
export const isDone = (slot: Slot) => ['done', 'star', 'fire', 'active', 'potato'].includes(slot.status);

export const eur = (n: number, digits = 2) =>
  new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n || 0);

const GOOD = new Set<Status>(['done', 'star', 'fire']);

/**
 * Consecutive days (back from today) where the slot was done.
 * Today still open doesn't break it; days in `skip` (or empty) are passed over; missed / undone past days end it.
 */
export const streak = (s: State, pick: (d: Day) => Slot, skip: Status[]) => {
  const first = Object.keys(s.days).sort()[0];
  if (!first) return 0;
  let d = today();
  const t = pick(getDay(s, d));
  if (!GOOD.has(t.status) && t.status !== 'missed') d = addDays(d, -1);
  let n = 0;
  for (; d >= first; d = addDays(d, -1)) {
    const sl = pick(getDay(s, d));
    if (GOOD.has(sl.status)) n++;
    else if (!isFilled(sl) || skip.includes(sl.status)) continue;
    else break;
  }
  return n;
};

export const goalStreak = (s: State) => streak(s, (d) => d.goal, ['free']);
export const workoutStreak = (s: State) => streak(s, (d) => d.workout, ['free', 'active', 'potato']);

/** Weigh-ins in [from, to], oldest first. */
export const kgSeries = (s: State, from: string, to: string) =>
  Object.entries(s.days)
    .filter(([d, v]) => d >= from && d <= to && v.kg != null)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([d, v]) => ({ d, kg: v.kg as number }));
