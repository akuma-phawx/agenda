// The savings plan on the server: the same arithmetic as the app (src/savings.ts), for the Claude connector.
// test/unit.test.mjs holds the two copies together.

export const MAX_TARGETS = 8;
export const MAX_LINES = 40;
const MAX_MONTHS = 600;

export const isMonth = (m) => typeof m === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
const idx = (m) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;
const key = (i) => `${String(Math.floor(i / 12)).padStart(4, '0')}-${String((i % 12) + 1).padStart(2, '0')}`;
export const shiftMonth = (m, n) => key(idx(m) + n);
export const monthsUntil = (a, b) => Math.max(0, idx(b) - idx(a) + 1);
/** The first month whose money is still to come: this one until its payday, the next one from then on. */
export const nextIn = (date, payday) => (Number(date.slice(8, 10)) < payday ? date.slice(0, 7) : shiftMonth(date.slice(0, 7), 1));
const monthly = (rate) => Math.max(0, 1 + (Number(rate) || 0) / 100) ** (1 / 12) - 1;

/** The plan in the data, with whatever is missing filled in (data from before the plan existed has none of it). */
export const savingsOf = (s) => ({ ...(s.savings || {}), targets: s.savings?.targets || [], lines: s.savings?.lines || [], log: s.savings?.log || {}, rate: Number(s.savings?.rate) || 0 });

export const balances = (sv) => Object.entries(sv.log).filter(([, v]) => typeof v === 'number').sort(([a], [b]) => a.localeCompare(b)).map(([date, amount]) => ({ date, amount }));
export const latest = (sv, today) => balances(sv).filter((x) => x.date <= today).pop() ?? null;

export const lineIn = (l, m) => {
  if (l.off) return 0;
  if (l.kind === 'once') return l.from === m ? l.amount : 0;
  return (!l.from || m >= l.from) && (!l.until || m <= l.until) ? l.amount : 0;
};
export const planIn = (sv, m) => sv.lines.reduce((a, l) => a + lineIn(l, m), 0);

/** The total at the end of each month if the plan is followed, from the latest balance on. */
export function projection(sv, today, payday, until) {
  const b = latest(sv, today);
  const first = nextIn(b?.date ?? today, payday), r = monthly(sv.rate);
  const out = [];
  let total = b?.amount ?? 0;
  for (let i = 0; i < Math.min(MAX_MONTHS, monthsUntil(first, until)); i++) {
    const month = shiftMonth(first, i);
    total = total * (1 + r) + planIn(sv, month);
    out.push({ month, total });
  }
  return out;
}

export function needed(from, to, n, rate) {
  if (n <= 0) return null;
  const r = monthly(rate), grown = (1 + r) ** n;
  return Math.max(0, r === 0 ? (to - from) / n : ((to - from * grown) * r) / (grown - 1));
}

export function targetViews(sv, today, payday) {
  const have = latest(sv, today)?.amount ?? 0;
  let from = nextIn(today, payday), start = have;
  return [...sv.targets].sort((a, b) => a.by.localeCompare(b.by) || a.amount - b.amount).map((target) => {
    const months = monthsUntil(from, target.by);
    const planned = projection(sv, today, payday, target.by).pop()?.total ?? have;
    const state = have >= target.amount ? 'reached' : target.by < today.slice(0, 7) ? 'late' : 'open';
    const v = { target, state, from, months, perMonth: state === 'open' ? needed(start, target.amount, months, sv.rate) : null, planned, diff: planned - target.amount };
    if (state === 'open' && months > 0) { from = shiftMonth(target.by, 1); start = Math.max(start, target.amount); }
    return v;
  });
}

const r0 = (n) => (n == null ? null : Math.round(n));
/** What the connector shows: the stored parts with ids, and what they work out to. */
export function savingsView(s, today) {
  const sv = savingsOf(s), payday = s.budget?.payday || 25, b = latest(sv, today);
  return {
    balance: b, balances: balances(sv), yearlyGrowthPercent: sv.rate,
    targets: targetViews(sv, today, payday).map((v) => ({ ...v.target, state: v.state, monthsLeft: v.months, countedFrom: v.from, neededPerMonth: r0(v.perMonth), planReaches: r0(v.planned), planVersusTarget: r0(v.diff) })),
    plan: sv.lines, planBringsInNextMonth: r0(planIn(sv, shiftMonth(today.slice(0, 7), 1))),
    notes: 'Each target after the first counts from the one before it. A minus amount in the plan is money going out. Lines with off: true are left out of the sums.',
  };
}
