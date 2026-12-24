import { useSyncExternalStore } from 'react';
import { del, get, set } from 'idb-keyval';
import { addDays, parse, START, today } from './dates';
import { mark as markDay, openDays, type Answer } from './habits';
import { isMonth } from './savings';
import { DEFAULT_MEALS, validMeal } from './meals';
import { SLOTS, type Day, type Habit, type MarkKind, type Meal, type Slot, type State, type Status } from './types';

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
  settings: { kgGoal: null, meals: DEFAULT_MEALS() },
  gifts: [],
  birthdays: [],
  travel: { trips: [], countries: {} },
  owed: [],
  recurring: [],
  templates: [],
  profile: { answers: {}, facts: [] },
  habits: [],
  savings: { targets: [], lines: [], log: {}, rate: 0 },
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
  sortDays(draft);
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
    profile: { ...base.profile, ...(raw.profile ?? {}) },
    savings: { ...base.savings, ...(isRec(raw.savings) ? raw.savings : {}) },
    version: 2,
  };
  // The agenda starts on START: drop anything dated earlier.
  for (const k of Object.keys(s.days)) if (k < START) delete s.days[k];
  for (const kind of Object.keys(s.marks) as MarkKind[]) s.marks[kind] = s.marks[kind].filter((d) => d >= START);
  for (const k of Object.keys(s.days)) {
    const d: Day = { ...emptyDay(), ...s.days[k] };
    d.slots = Array.from({ length: SLOTS }, (_, i) => {
      const sl = d.slots?.[i];
      if (!sl) return emptySlot();
      const out: Slot = { text: sl.text ?? '', status: VALID.includes(sl.status) ? sl.status : 'pending' };
      if (typeof sl.rid === 'string') out.rid = sl.rid;
      return out;
    });
    if (d.kg != null || d.kgSkip !== true) delete d.kgSkip;
    s.days[k] = d;
  }
  // Habits and meal windows. Data from before they existed gets no habits and the standard windows. What is well
  // formed is kept exactly as it is, unknown fields and values included, so something a newer version adds survives
  // a round trip through this one; only what the app could not draw at all is left out.
  s.habits = (Array.isArray(s.habits) ? s.habits : []).filter((h) => isRec(h) && typeof h.id === 'string' && !!h.id).map((h) => {
    const log = isRec(h.log) ? h.log : {};
    return { ...h, name: typeof h.name === 'string' ? h.name : '', log, since: DATE_RE.test(h.since) ? h.since : Object.keys(log).sort()[0] ?? today() } as Habit;
  });
  s.settings.meals = Array.isArray(s.settings.meals) ? s.settings.meals.filter(validMeal) : DEFAULT_MEALS();
  // The savings plan, by the same rule: only what could not be drawn or added up is left out.
  const sv = s.savings;
  const listed = <T,>(x: T[], ok: (y: T) => boolean) => (Array.isArray(x) ? x.filter((y) => isRec(y) && typeof (y as { id?: unknown }).id === 'string' && ok(y)) : []);
  sv.targets = listed(sv.targets, (x) => Number.isFinite(x.amount) && isMonth(x.by));
  sv.lines = listed(sv.lines, (x) => Number.isFinite(x.amount)).map((x) => ({ ...x, name: x.name ?? '', from: x.from ?? '', until: x.until ?? '', note: x.note ?? '' }));
  sv.log = isRec(sv.log) ? sv.log : {};
  sv.rate = Number.isFinite(sv.rate) ? sv.rate : 0;
  return s;
};
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isRec = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);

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
export const SECTIONS = ['days', 'marks', 'goals', 'gifts', 'birthdays', 'budget', 'house', 'settings', 'transactions', 'travel', 'owed', 'recurring', 'templates', 'profile', 'habits', 'savings'] as const;
export const sectionsIn = (raw: Record<string, unknown>) => SECTIONS.filter((k) => k in raw);

export const importState = (raw: unknown) => {
  if (!raw || typeof raw !== 'object' || !SECTIONS.some((k) => k in raw)) throw new Error('Not an agenda file');
  const r = raw as Record<string, unknown>;
  const incoming = isV1(r) ? fromV1(r) : normalize(r as Partial<State>);
  // A full backup has every section; a partial file (e.g. only the agenda) leaves the rest as it is.
  const merged = { ...state } as Record<string, unknown>;
  for (const k of sectionsIn(r)) merged[k] = (incoming as unknown as Record<string, unknown>)[k];
  // A file from before meal windows or the switch for Nova's chat existed says nothing about them. That is not the
  // same as "none" or "shown", so what the app has now stays.
  if ('settings' in r) {
    const given = (isRec(r.settings) ? r.settings : {}) as { meals?: unknown; novaChat?: unknown };
    const kept: Partial<State['settings']> = {};
    if (!Array.isArray(given.meals)) kept.meals = state.settings.meals;
    if (typeof given.novaChat !== 'boolean' && state.settings.novaChat !== undefined) kept.novaChat = state.settings.novaChat;
    merged.settings = { ...incoming.settings, ...kept };
  }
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

/** A backup says outright whether Nova's chat is shown, so restoring it restores that too. (Older files don't say, and leave it as it is.) */
export const exportState = () => ({ app: 'agenda', exportedAt: new Date().toISOString(), ...state, settings: { ...state.settings, novaChat: novaChat(state) } });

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

/** Weight for a day: a number clears "skipped", empty keeps it as is. */
export const setKg = (date: string, kg: number | null) =>
  updateDay(date, (d) => { d.kg = kg; if (kg != null) delete d.kgSkip; });
/** Mark a day as "no weigh-in" (or take it back). */
export const setKgSkip = (date: string, on: boolean) =>
  updateDay(date, (d) => { if (on) { d.kg = null; d.kgSkip = true; } else delete d.kgSkip; }, on ? 'weigh-in skipped' : 'skip removed');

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

/** Sort key: things without a time first (wfh, gym…), then by time. */
const slotKey = (sl: Slot) => (isFilled(sl) ? timeOf(sl.text)?.mins ?? -1 : Infinity);
/** Put a day's items in time order, empty slots last. Returns true if anything moved. */
export const sortSlots = (d: Day) => {
  const next = d.slots.map((sl, i) => ({ sl, i })).sort((a, b) => slotKey(a.sl) - slotKey(b.sl) || a.i - b.i);
  if (next.every((x, k) => x.i === k)) return false;
  d.slots = next.map((x) => x.sl);
  return true;
};
/** A day being typed into is left alone until its editor lets go (so rows don't jump mid-edit). */
let held: string | null = null;
export const holdSort = (date: string | null) => { held = date; };
const sortDays = (s: State) => {
  for (const [date, d] of Object.entries(s.days)) if (date !== held) sortSlots(d);
};
/** Sort one day now (after its editor lets go). */
export const resortDay = (date: string) => {
  if (held === date) held = null;
  const d = state.days[date];
  if (!d) return;
  const copy = structuredClone(d);
  if (sortSlots(copy)) mutate((s) => { s.days[date] = copy; });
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
        dst.slots[j] = { text: src.slots[i].text, status: src.slots[i].status }; // moved: no longer tied to a repeat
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

// ---- repeating items ----
export const REPEAT_AHEAD = 28; // days ahead that repeating items get filled in

/** Weekday 0 = Monday … 6 = Sunday. */
export const weekday = (date: string) => (parse(date).getDay() + 6) % 7;

/**
 * Put repeating items into free slots up to REPEAT_AHEAD days ahead. Each date is filled once:
 * if you delete or move one, it doesn't come back. Two devices filling the same day are cleaned up.
 */
export const fillRecurring = (draft: State, t = today()) => {
  let changed = false;
  const horizon = addDays(t, REPEAT_AHEAD);
  // clean up doubles (same rule twice on one day, e.g. after two devices synced)
  for (const [date, d] of Object.entries(draft.days)) {
    if (date < t) continue;
    const seen = new Set<string>();
    d.slots.forEach((sl, i) => {
      if (!sl.rid) return;
      if (seen.has(sl.rid) && sl.status === 'pending') { d.slots[i] = emptySlot(); changed = true; }
      seen.add(sl.rid);
    });
  }
  for (const r of draft.recurring) {
    if (r.paused || !r.text.trim() || !r.days.length) continue;
    const end = r.until && r.until < horizon ? r.until : horizon;
    let d = [r.from, START, addDays(r.filledUntil || addDays(t, -1), 1), t].sort().pop()!;
    for (; d <= end; d = addDays(d, 1)) {
      if (!r.days.includes(weekday(d))) continue;
      const day = draft.days[d] ?? emptyDay();
      if (day.slots.some((sl) => sl.rid === r.id)) continue;
      const j = day.slots.findIndex((sl) => !isFilled(sl));
      if (j < 0) continue; // day is full
      day.slots[j] = { text: r.text.trim(), status: 'pending', rid: r.id };
      draft.days[d] = day;
      changed = true;
    }
    if (r.filledUntil < end) { r.filledUntil = end; changed = true; }
  }
  return changed;
};

/** Run fillRecurring and save only if it changed something. */
export const refreshRecurring = () => {
  if (fillRecurring(structuredClone(state))) mutate((s) => { fillRecurring(s); });
};

/** Remove a rule's future items that weren't touched yet (still ⏳), e.g. after editing or deleting it. */
export const clearFutureRepeats = (draft: State, rid: string, t = today()) => {
  for (const [date, d] of Object.entries(draft.days)) {
    if (date < t) continue;
    d.slots.forEach((sl, i) => { if (sl.rid === rid && sl.status === 'pending') d.slots[i] = emptySlot(); });
  }
};

/** How often a goal's tracked word was done this week / month. */
export const goalProgress = (s: State, track: { word: string; per: 'week' | 'month' }, t = today()) => {
  const word = track.word.trim().toLowerCase();
  if (!word) return 0;
  const from = track.per === 'week' ? addDays(t, -weekday(t)) : t.slice(0, 8) + '01';
  const to = track.per === 'week' ? addDays(from, 6) : t.slice(0, 8) + '31';
  let n = 0;
  for (const [date, d] of Object.entries(s.days)) {
    if (date < from || date > to) continue;
    n += d.slots.filter((sl) => sl.status === 'done' && sl.text.toLowerCase().includes(word)).length;
  }
  return n;
};

/** Put one item into the first free slot of a day. Returns false if the day is full. */
export const addItem = (date: string, text: string, label?: string) => {
  const day = getDay(state, date);
  if (day.slots.every(isFilled)) return false;
  mutate((s) => {
    const d = s.days[date] ?? emptyDay();
    const j = d.slots.findIndex((sl) => !isFilled(sl));
    d.slots[j] = { text, status: 'pending' };
    s.days[date] = d;
  }, label ?? `added ${text}`);
  return true;
};

/** Every item text you've written (to learn which emoji you use for what). */
export const allItemTexts = (s: State) => Object.values(s.days).flatMap((d) => d.slots.filter(isFilled).map((x) => x.text));

/**
 * Drag & drop: move one item to another day (first free slot), or reorder it within its day.
 * `before` = slot index on the target day to put it in front of (null = at the end).
 * Returns false if the target day is full.
 */
export const moveItemTo = (from: string, i: number, to: string, before: number | null) => {
  const src = getDay(state, from).slots[i];
  if (!src || !isFilled(src)) return false;
  if (from !== to && getDay(state, to).slots.every(isFilled)) return false;
  const label = from === to ? `reordered ${src.text}` : `moved ${src.text} → ${to}`;
  mutate((s) => {
    const a = s.days[from] ?? emptyDay();
    const item = from === to ? { ...a.slots[i] } : { text: a.slots[i].text, status: a.slots[i].status }; // moved: no longer tied to a repeat
    a.slots[i] = emptySlot();
    s.days[from] = a;
    const b = s.days[to] ?? emptyDay();
    // filled slots in order, with the item put in front of `before`
    const order = b.slots.map((_, k) => k).filter((k) => isFilled(b.slots[k]));
    const at = before == null ? order.length : Math.max(0, order.indexOf(before));
    const list = order.map((k) => b.slots[k]);
    list.splice(at === -1 ? list.length : at, 0, item);
    b.slots = [...list, ...Array.from({ length: b.slots.length - list.length }, emptySlot)].slice(0, b.slots.length);
    s.days[to] = b;
  }, label);
  return true;
};

// ---------------------------------------------------------------- habits

export const MAX_HABITS = 12;

/** Start tracking something. Returns its id, or null when the list is full or the name is empty. */
export const addHabit = (name: string, since = today()): string | null => {
  const n = name.trim().slice(0, 60);
  if (!n || state.habits.length >= MAX_HABITS) return null;
  const id = uid();
  mutate((s) => { s.habits.push({ id, name: n, since, log: {} }); }, `tracking “${n}”`);
  return id;
};

/** Answer one day of a habit, change the answer, or clear it. */
export const markHabit = (id: string, date: string, to: Answer, label?: string) =>
  mutate((s) => { const i = s.habits.findIndex((h) => h.id === id); if (i >= 0) s.habits[i] = markDay(s.habits[i], date, to); }, label);

/** Rename a habit or move the day it starts counting from. Answers from before a later start are kept, just not counted. */
export const saveHabit = (id: string, patch: { name?: string; since?: string }) =>
  mutate((s) => {
    const h = s.habits.find((x) => x.id === id);
    if (!h) return;
    if (patch.name?.trim()) h.name = patch.name.trim().slice(0, 60);
    if (patch.since && DATE_RE.test(patch.since)) h.since = patch.since;
  });

/** Stop tracking a habit and drop its history (the undo toast brings it back). */
export const removeHabit = (id: string) => {
  const h = state.habits.find((x) => x.id === id);
  if (h) mutate((s) => { s.habits = s.habits.filter((x) => x.id !== id); }, `“${h.name}” and its history deleted`);
};

/** Every day before today that has no answer becomes a kept day. Returns how many. */
export const keepOpenDays = (id: string, t = today()) => {
  const h = state.habits.find((x) => x.id === id);
  const days = h ? openDays(h, t) : [];
  if (days.length) mutate((s) => { const x = s.habits.find((y) => y.id === id); if (x) for (const d of days) x.log[d] = 1; }, `${days.length} open day${days.length === 1 ? '' : 's'} marked as kept`);
  return days.length;
};

// ---------------------------------------------------------------- Nova's chat

/** Is Nova's chat shown in the app? On unless it was switched off in settings. */
export const novaChat = (s: State = state) => s.settings.novaChat !== false;
export const setNovaChat = (on: boolean) => mutate((s) => { s.settings.novaChat = on; }, on ? 'Nova’s chat is back' : 'Nova’s chat is hidden');

// ---------------------------------------------------------------- meal windows

/**
 * Replace the meal windows. They stay in the order given (so a row doesn't jump while its time is being typed);
 * whoever shows them puts them in the order of the day. Windows that end before they start are left out.
 */
export const setMeals = (meals: Meal[], label?: string) =>
  mutate((s) => { s.settings.meals = meals.filter(validMeal); }, label);

