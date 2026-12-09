import { useSyncExternalStore } from 'react';
import { del, get, set } from 'idb-keyval';
import { addDays, START, today } from './dates';
import { SLOTS, type Day, type MarkKind, type Slot, type State, type Status } from './types';

/** v2 = 5 simple slots per day. v1 (goal / workout / plans A–D) is kept untouched under its own key. */
const KEY = 'agenda-state-v2';
const LEGACY_KEY = 'agenda-state-v1';

export const uid = () => Math.random().toString(36).slice(2, 12);

export const emptySlot = (): Slot => ({ text: '', status: 'free' });
export const emptyDay = (): Day => ({ loc: '', kg: null, slots: Array.from({ length: SLOTS }, emptySlot) });

export const emptyState = (): State => ({
  version: 2,
  days: {},
  marks: { off: [], oncall: [], holiday: [] },
  goals: [],
  budget: { salary: 0, payday: 25, groups: [] },
  transactions: [],
  house: { price: 0, mortgage: 0, deedYear: new Date().getFullYear(), starter: false, ownerOccupied: true, myMoney: 0, items: [] },
  settings: { kgGoal: null },
  gifts: [],
  birthdays: [],
  travel: { trips: [], countries: {} },
  owed: [],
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
export const getState = () => state;

// Changes made on this device (not ones arriving from the sync server). Sync listens to push them.
const localListeners = new Set<() => void>();
export const onLocalChange = (l: () => void) => { localListeners.add(l); return () => localListeners.delete(l); };
const changedHere = () => localListeners.forEach((l) => l());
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
  changedHere();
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
  changedHere();
};

/** Replace the data with a version that came from the sync server (already merged with local changes). */
export const applyRemote = (next: State) => {
  state = normalize(next);
  if (undo) { undo = null; emitUndo(); } // undo would roll back the other device's changes too
  emit();
  scheduleSave();
};

export const load = async () => {
  try {
    const saved = await get<State>(KEY);
    if (saved) {
      state = normalize(saved);
      await set(KEY, state); // persist the clean-up (e.g. days before START removed)
    } else {
      // First run of the simplified version: bring everything over from v1 except the old agenda items.
      const old = await get<Record<string, unknown>>(LEGACY_KEY);
      if (old) {
        state = fromV1(old);
        await set(KEY, state);
      }
    }
  } catch (e) {
    console.error(e);
  }
  ready = true;
  emit();
  // Ask the browser not to evict our data under storage pressure.
  navigator.storage?.persist?.().catch(() => {});
};

const VALID: Status[] = ['free', 'pending', 'done', 'missed'];

export const normalize = (raw: Partial<State>): State => {
  const base = emptyState();
  const s: State = {
    ...base,
    ...raw,
    marks: { ...base.marks, ...(raw.marks ?? {}) },
    budget: { ...base.budget, ...(raw.budget ?? {}) },
    house: { ...base.house, ...(raw.house ?? {}) },
    settings: { ...base.settings, ...(raw.settings ?? {}) },
    travel: { ...base.travel, ...(raw.travel ?? {}) },
    version: 2,
  };
  // The agenda starts on START: drop anything dated earlier.
  for (const k of Object.keys(s.days)) if (k < START) delete s.days[k];
  for (const kind of Object.keys(s.marks) as MarkKind[]) s.marks[kind] = s.marks[kind].filter((d) => d >= START);
  for (const k of Object.keys(s.days)) {
    const d: Day = { ...emptyDay(), ...s.days[k] };
    d.slots = Array.from({ length: SLOTS }, (_, i) => {
      const sl = d.slots?.[i];
      return sl ? { text: sl.text ?? '', status: VALID.includes(sl.status) ? sl.status : 'pending' } : emptySlot();
    });
    s.days[k] = d;
  }
  return s;
};

/** Is this a backup from the old (goal / workout / plans) version? */
const isV1 = (raw: Record<string, unknown>) =>
  Object.values((raw.days ?? {}) as Record<string, Record<string, unknown>>).some((d) => d && ('plans' in d || 'goal' in d));

/**
 * Old version → simplified: keeps goals, gifts, birthdays, money, house, settings, day tags,
 * and each day's location + kg. Agenda items start fresh (they stay in the v1 data / backups).
 */
const fromV1 = (raw: Record<string, unknown>): State => {
  const days: Record<string, Day> = {};
  for (const [k, v] of Object.entries((raw.days ?? {}) as Record<string, { loc?: string; kg?: number | null }>)) {
    if (v?.loc || v?.kg != null) days[k] = { ...emptyDay(), loc: v.loc ?? '', kg: v.kg ?? null };
  }
  return normalize({ ...(raw as Partial<State>), days });
};

/** Parts of the data a file can carry. Import replaces only the parts present in the file. */
export const SECTIONS = ['days', 'marks', 'goals', 'gifts', 'birthdays', 'budget', 'house', 'settings', 'transactions', 'travel', 'owed'] as const;
export const sectionsIn = (raw: Record<string, unknown>) => SECTIONS.filter((k) => k in raw);

export const importState = (raw: unknown) => {
  if (!raw || typeof raw !== 'object' || !SECTIONS.some((k) => k in raw)) throw new Error('Not an agenda file');
  const r = raw as Record<string, unknown>;
  const incoming = isV1(r) ? fromV1(r) : normalize(r as Partial<State>);
  // A full backup has every section; a partial file (e.g. only the agenda) leaves the rest as it is.
  const merged = { ...state } as Record<string, unknown>;
  for (const k of sectionsIn(r)) merged[k] = (incoming as unknown as Record<string, unknown>)[k];
  state = normalize(merged as Partial<State>);
  emit();
  changedHere();
  return set(KEY, state);
};

/** The old version's data on this device, if any (for "download old agenda"). */
export const legacyState = () => get<Record<string, unknown>>(LEGACY_KEY);

/** Wipe everything this app stored on the device (current and old version). Files in Google Drive are not touched. */
export const eraseAll = async () => {
  clearTimeout(saveTimer);
  saveTimer = undefined;
  await del(KEY);
  await del(LEGACY_KEY);
  ['lastBackup', 'drive.last', 'drive.lastAt'].forEach((k) => localStorage.removeItem(k));
  state = emptyState();
  undo = null;
  emit();
  emitUndo();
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

export const slotName = (i: number) => `slot ${i + 1}`;

/**
 * Move one slot's item to another day, into the first free slot there.
 * Returns an error message, or null when moved.
 */
export const moveSlot = (from: string, i: number, to: string, label: string): string | null => {
  if (from === to) return 'Pick a different day.';
  const slot = getDay(state, from).slots[i];
  if (!isFilled(slot)) return 'Nothing to move.';
  const j = getDay(state, to).slots.findIndex((p) => !isFilled(p));
  if (j < 0) return `That day already has ${SLOTS} things.`;
  const moved: Slot = { ...slot, status: 'pending' };
  mutate((s) => {
    const a = s.days[from] ?? emptyDay();
    const b = s.days[to] ?? emptyDay();
    a.slots[i] = emptySlot();
    b.slots[j] = moved;
    s.days[from] = a;
    s.days[to] = b;
  }, label);
  return null;
};

export const STATUS: Record<Status, { emoji: string; label: string }> = {
  pending: { emoji: '⏳', label: 'to do' },
  done: { emoji: '✅', label: 'done' },
  missed: { emoji: '❌', label: 'missed' },
  free: { emoji: '·', label: 'free' },
};

/** Quick-tap cycle on a status badge: ⏳ → ✅ → ❌ → ⏳ */
export const nextStatus = (s: Status): Status =>
  ({ pending: 'done', done: 'missed', missed: 'pending' } as Partial<Record<Status, Status>>)[s] ?? 'pending';

export const isFilled = (slot: Slot) => slot.text.trim() !== '';
export const isDone = (slot: Slot) => slot.status === 'done';
/** The planned (non-empty) slots of a day. */
export const planned = (d: Day) => d.slots.filter(isFilled);

export const eur = (n: number, digits = 2) =>
  new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n || 0);

/**
 * Perfect-day streak: consecutive days (back from today) where everything planned got done.
 * Today doesn't count against you until it's complete; days with nothing planned are skipped.
 */
export const perfectStreak = (s: State) => {
  const first = Object.keys(s.days).sort()[0];
  if (!first) return 0;
  const perfect = (d: Day) => { const p = planned(d); return p.length > 0 && p.every(isDone); };
  let d = today();
  if (!perfect(getDay(s, d))) d = addDays(d, -1);
  let n = 0;
  for (; d >= first; d = addDays(d, -1)) {
    const day = getDay(s, d);
    if (!planned(day).length) continue;
    if (perfect(day)) n++;
    else break;
  }
  return n;
};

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
/** Indexes of slots on a day that are planned but still ⏳. */
export const unfinished = (s: State, date: string): number[] =>
  getDay(s, date).slots.flatMap((p, i) => (isFilled(p) && p.status === 'pending' ? [i] : []));

/**
 * Move every ⏳ item from the given days into free slots on `to`.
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
      for (const i of unfinished(s, date)) {
        const j = dst.slots.findIndex((p) => !isFilled(p));
        if (j < 0) { left++; continue; }
        dst.slots[j] = { ...src.slots[i] };
        src.slots[i] = emptySlot();
        moved++;
      }
    }
    s.days[to] = dst;
  });
  if (moved) undoSet(label(moved) + (left ? ` · ${left} didn't fit` : ''), prevState);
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
      for (const i of unfinished(s, date)) { d.slots[i].status = 'missed'; n++; }
    }
  });
  if (n) undoSet(`${n} item${n === 1 ? '' : 's'} marked missed`, prevState);
  return n;
};
