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
  gifts: [],
  birthdays: [],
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

// ---- undo: one step, offered in a toast for a few seconds ----
export type UndoEntry = { label: string; prev: State; at: number };
let undo: UndoEntry | null = null;
const undoListeners = new Set<() => void>();
const emitUndo = () => undoListeners.forEach((l) => l());
export const useUndo = () =>
  useSyncExternalStore((l) => { undoListeners.add(l); return () => undoListeners.delete(l); }, () => undo);
export const undoLast = () => {
  if (!undo) return;
  state = undo.prev;
  undo = null;
  emit();
  emitUndo();
  scheduleSave();
};
export const dismissUndo = () => { undo = null; emitUndo(); };
const undoSet = (label: string, prev: State) => { undo = { label, prev, at: Date.now() }; emitUndo(); };

/**
 * Apply a change to a deep copy of the state, then persist.
 * Pass `label` for discrete actions (tap, delete, move…) to offer "undo" in a toast; leave it out for typing.
 */
export const mutate = (fn: (draft: State) => void, label?: string) => {
  const prev = state;
  const draft = structuredClone(state);
  fn(draft);
  state = draft;
  emit();
  scheduleSave();
  if (label) { undo = { label, prev, at: Date.now() }; emitUndo(); }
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

export const updateDay = (date: string, fn: (d: Day) => void, label?: string) =>
  mutate((s) => {
    const d = s.days[date] ? s.days[date] : emptyDay();
    fn(d);
    s.days[date] = d;
  }, label);

export const hasMark = (s: State, kind: MarkKind, date: string) => s.marks[kind].includes(date);

const MARK_LABEL: Record<MarkKind, string> = { off: 'day off', oncall: 'on call', holiday: 'holiday' };
export const toggleMark = (kind: MarkKind, date: string) => {
  const on = state.marks[kind].includes(date);
  mutate((s) => {
    const list = s.marks[kind];
    const i = list.indexOf(date);
    if (i >= 0) list.splice(i, 1);
    else list.push(date), list.sort();
  }, `${MARK_LABEL[kind]} ${on ? 'removed' : 'set'}`);
};

export type SlotRef = 'goal' | 'workout' | number; // number = plan index 0–3
export const slotName = (r: SlotRef) => (r === 'goal' ? 'goal task' : r === 'workout' ? 'workout' : `plan ${'ABCD'[r]}`);

/**
 * Move a goal / workout / plan to another day. Plans go into the first free plan slot there.
 * Returns an error message, or null when moved.
 */
export const moveSlot = (from: string, ref: SlotRef, to: string, label: string): string | null => {
  if (from === to) return 'Pick a different day.';
  const src = getDay(state, from);
  const slot = ref === 'goal' ? src.goal : ref === 'workout' ? src.workout : src.plans[ref];
  if (!isFilled(slot)) return 'Nothing to move.';
  const dst = getDay(state, to);
  let target: SlotRef;
  if (ref === 'goal' || ref === 'workout') {
    if (isFilled(dst[ref]) && dst[ref].status !== 'free') return `That day already has a ${slotName(ref)}.`;
    target = ref;
  } else {
    const i = dst.plans.findIndex((p) => !isFilled(p));
    if (i < 0) return 'That day already has 4 plans.';
    target = i;
  }
  const moved: Slot = { ...slot, status: slot.status === 'missed' ? 'pending' : slot.status };
  mutate((s) => {
    const a = s.days[from] ?? emptyDay();
    const b = from === to ? a : s.days[to] ?? emptyDay();
    if (ref === 'goal') a.goal = emptySlot(); else if (ref === 'workout') a.workout = emptySlot(); else a.plans[ref] = emptySlot();
    if (target === 'goal') b.goal = moved; else if (target === 'workout') b.workout = moved; else b.plans[target] = moved;
    s.days[from] = a;
    s.days[to] = b;
  }, label);
  return null;
};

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
  ({ pending: 'done', done: 'star', star: 'fire', fire: 'missed', missed: 'pending' } as Partial<Record<Status, Status>>)[s] ?? 'pending';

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

// ---- times inside item text ("19:30 haircut", "✈️ 10:35 amsterdam -> dubai") ----
const TIME_RE = /(^|[^\d])([01]?\d|2[0-3]):([0-5]\d)(?!\d)/;
export type Timed = { mins: number; label: string; rest: string };
/** First hh:mm in the text, plus the text without it. */
export const timeOf = (text: string): Timed | null => {
  const m = TIME_RE.exec(text);
  if (!m) return null;
  const h = Number(m[2]), mi = Number(m[3]);
  const start = m.index + m[1].length;
  const rest = (text.slice(0, start) + text.slice(start + m[2].length + 3)).replace(/\s{2,}/g, ' ').trim();
  return { mins: h * 60 + mi, label: `${String(h).padStart(2, '0')}:${m[3]}`, rest };
};
export const nowMins = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };

// ---- bulk: unfinished items ----
/** Slots on a day that are planned but still ⏳. */
export const unfinished = (s: State, date: string): SlotRef[] => {
  const d = getDay(s, date);
  const refs: SlotRef[] = [];
  if (isFilled(d.goal) && d.goal.status === 'pending') refs.push('goal');
  if (isFilled(d.workout) && d.workout.status === 'pending') refs.push('workout');
  d.plans.forEach((p, i) => isFilled(p) && p.status === 'pending' && refs.push(i));
  return refs;
};

/**
 * Move every ⏳ item from the given days to `to` (goal/workout into empty slots, plans into free plan slots).
 * Items that don't fit stay where they are. One undo step.
 */
export const moveUnfinished = (from: string[], to: string, label: (moved: number) => string) => {
  let moved = 0, left = 0;
  const prevState = state;
  mutate((s) => {
    const dst = s.days[to] ?? emptyDay();
    for (const date of from) {
      if (date === to) continue;
      const src = s.days[date];
      if (!src) continue;
      for (const ref of unfinished(s, date)) {
        const slot = ref === 'goal' ? src.goal : ref === 'workout' ? src.workout : src.plans[ref];
        if (ref === 'goal' || ref === 'workout') {
          if (isFilled(dst[ref]) && dst[ref].status !== 'free') { left++; continue; }
          dst[ref] = { ...slot };
          src[ref] = emptySlot();
        } else {
          const i = dst.plans.findIndex((p) => !isFilled(p));
          if (i < 0) { left++; continue; }
          dst.plans[i] = { ...slot };
          src.plans[ref] = emptySlot();
        }
        moved++;
      }
    }
    s.days[to] = dst;
  });
  // Register undo with the final count in the label.
  if (moved) { undoSet(label(moved) + (left ? ` · ${left} didn't fit` : ''), prevState); }
  else state = prevState, emit();
  return { moved, left };
};

/** Mark every ⏳ item on the given days as ❌ missed. One undo step. */
export const markMissed = (dates: string[]) => {
  let n = 0;
  const prevState = state;
  mutate((s) => {
    for (const date of dates) {
      const d = s.days[date];
      if (!d) continue;
      for (const ref of unfinished(s, date)) {
        if (ref === 'goal') d.goal.status = 'missed';
        else if (ref === 'workout') d.workout.status = 'missed';
        else d.plans[ref].status = 'missed';
        n++;
      }
    }
  });
  if (n) undoSet(`${n} item${n === 1 ? '' : 's'} marked missed`, prevState);
  return n;
};
