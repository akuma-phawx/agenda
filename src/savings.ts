/**
 * The savings plan as plain arithmetic: what you have, what each target asks of a month, and where the plan leads.
 * Only type imports, so the server's tests can load it as it is. server/savings.mjs is the server's copy.
 *
 * The months that still count: money comes in on payday, so a balance noted before that month's payday still has the
 * month's money to come, and one noted on or after it has it already.
 */
import type { Savings, SavingsLine, SavingsTarget } from './types';

export const MAX_TARGETS = 8;
export const MAX_LINES = 40;
/** No plan runs further than this. */
const MAX_MONTHS = 600;

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
export const isMonth = (m: unknown): m is string => typeof m === 'string' && MONTH.test(m);
const idx = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;
const key = (i: number) => `${String(Math.floor(i / 12)).padStart(4, '0')}-${String((i % 12) + 1).padStart(2, '0')}`;
export const shiftMonth = (m: string, n: number) => key(idx(m) + n);
/** Months from a up to and including b (0 when b is before a). */
export const monthsUntil = (a: string, b: string) => Math.max(0, idx(b) - idx(a) + 1);
/** The first month whose money is still to come on a given day. */
export const nextIn = (date: string, payday: number) => (Number(date.slice(8, 10)) < payday ? date.slice(0, 7) : shiftMonth(date.slice(0, 7), 1));
const monthly = (rate: number) => Math.max(0, 1 + (Number(rate) || 0) / 100) ** (1 / 12) - 1;

/** Every balance noted, oldest first. */
export const balances = (sv: Savings) => Object.entries(sv.log).filter(([, v]) => typeof v === 'number').sort(([a], [b]) => a.localeCompare(b)).map(([date, amount]) => ({ date, amount }));
/** The latest balance noted up to today. */
export const latest = (sv: Savings, today: string) => balances(sv).filter((x) => x.date <= today).pop() ?? null;

/** What one line of the plan brings in (or takes out) in a month. */
export const lineIn = (l: SavingsLine, m: string) => {
  if (l.off) return 0;
  if (l.kind === 'once') return l.from === m ? l.amount : 0;
  return (!l.from || m >= l.from) && (!l.until || m <= l.until) ? l.amount : 0;
};
export const planIn = (sv: Savings, m: string) => sv.lines.reduce((a, l) => a + lineIn(l, m), 0);

/** Where the plan leads: the total at the end of each month, from the latest balance on. */
export const projection = (sv: Savings, today: string, payday: number, until: string) => {
  const b = latest(sv, today);
  const first = nextIn(b?.date ?? today, payday), r = monthly(sv.rate);
  const out: { month: string; total: number }[] = [];
  let total = b?.amount ?? 0;
  for (let i = 0; i < Math.min(MAX_MONTHS, monthsUntil(first, until)); i++) {
    const month = shiftMonth(first, i);
    total = total * (1 + r) + planIn(sv, month);
    out.push({ month, total });
  }
  return out;
};

/** What has to come in each month to get from one amount to another in n months, growth included. */
export const needed = (from: number, to: number, n: number, rate: number) => {
  if (n <= 0) return null;
  const r = monthly(rate), grown = (1 + r) ** n;
  return Math.max(0, r === 0 ? (to - from) / n : ((to - from * grown) * r) / (grown - 1));
};

export type TargetView = {
  target: SavingsTarget;
  state: 'reached' | 'open' | 'late';
  /** The first month of this stretch and how many there are. */
  from: string; months: number;
  /** What each of those months has to bring in. The first open target counts from what you have, later ones from the target before. */
  perMonth: number | null;
  /** What the plan holds by then, and how far off that is (negative = short). */
  planned: number; diff: number;
};

export const byMonth = (t: SavingsTarget[]) => [...t].sort((a, b) => a.by.localeCompare(b.by) || a.amount - b.amount);

export const targetViews = (sv: Savings, today: string, payday: number): TargetView[] => {
  const have = latest(sv, today)?.amount ?? 0;
  let from = nextIn(today, payday), start = have;
  return byMonth(sv.targets).map((target) => {
    const months = monthsUntil(from, target.by);
    const planned = projection(sv, today, payday, target.by).pop()?.total ?? have;
    const state = have >= target.amount ? 'reached' : target.by < today.slice(0, 7) ? 'late' : 'open';
    const v: TargetView = { target, state, from, months, perMonth: state === 'open' ? needed(start, target.amount, months, sv.rate) : null, planned, diff: planned - target.amount };
    if (state === 'open' && months > 0) { from = shiftMonth(target.by, 1); start = Math.max(start, target.amount); }
    return v;
  });
};
