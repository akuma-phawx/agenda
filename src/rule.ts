/**
 * The rule of thumb: how a month's salary should split, and where it really goes. Plain arithmetic with nothing
 * imported at run time, so the server's tests can hold it against the server's copy (server/rule.mjs).
 */
import type { Budget, RuleId } from './types';

export const RULE: { id: RuleId; name: string; pct: number; note: string }[] = [
  { id: 'living', name: 'living', pct: 55, note: 'everything it costs to live' },
  { id: 'free', name: 'guilt-free', pct: 5, note: 'spend it on anything' },
  { id: 'short', name: 'short-term investing', pct: 20, note: 'a house, or something else soon' },
  { id: 'long', name: 'long-term investing', pct: 20, note: 'the rest, for later' },
];
const known = (id: unknown): RuleId | null => RULE.find((r) => r.id === id)?.id ?? null;
const cents = (n: number) => Math.round((Number(n) || 0) * 100);

/** The percentages in use: the user's own where there are any, the standard ones otherwise. */
export const percents = (b: Budget): Record<RuleId, number> =>
  Object.fromEntries(RULE.map((r) => [r.id, typeof b.rulePct?.[r.id] === 'number' ? b.rulePct[r.id] : r.pct])) as Record<RuleId, number>;

export type RuleLine = { name: string; from: string; amount: number };
export type RulePart = { id: RuleId; name: string; note: string; pct: number; target: number; actual: number; lines: RuleLine[] };
/** Money with no category yet: an account (by its id), or what is left of the salary ('left'). */
export type Loose = { id: string; name: string; amount: number };

/**
 * Where the salary goes, by category. An item counts under its own category, or under its account's when it has none.
 * What an account gets beyond its items (rounding up, or "the rest") follows the account.
 */
export function breakdown(b: Budget): { parts: RulePart[]; loose: Loose[] } {
  const pct = percents(b), salary = cents(b.salary);
  const lines: Record<RuleId, RuleLine[]> = { living: [], free: [], short: [], long: [] };
  const loose: Loose[] = [];
  const put = (rule: RuleId | null, line: RuleLine) => { if (rule && line.amount) lines[rule].push(line); };

  const sums = b.groups.map((g) => g.items.reduce((a, i) => a + cents(i.amount), 0));
  const sent = b.groups.map((g, k) => (g.remainder ? 0 : g.roundUp ? Math.ceil(sums[k] / 10000) * 10000 : sums[k]));
  const left = salary - sent.reduce((a, x) => a + x, 0);
  let rest = false;
  b.groups.forEach((g, k) => {
    const own = known(g.rule);
    let open = 0;
    for (const i of g.items) {
      const rule = known(i.rule) ?? own;
      if (rule) put(rule, { name: i.name, from: g.name, amount: cents(i.amount) / 100 }); else open += cents(i.amount);
    }
    const extra = g.remainder ? Math.max(0, left - sums[k]) : sent[k] - sums[k];
    if (g.remainder) rest = true;
    if (own) put(own, { name: g.remainder ? 'the rest of the salary' : 'rounding up', from: g.name, amount: extra / 100 }); else open += extra;
    if (open > 0) loose.push({ id: g.id, name: g.name, amount: open / 100 });
  });
  if (!rest && left > 0) {
    const rule = known(b.leftRule);
    if (rule) put(rule, { name: 'left for spending', from: '', amount: left / 100 }); else loose.push({ id: 'left', name: 'left for spending', amount: left / 100 });
  }

  // the targets add up to the salary to the cent when the percentages add up to 100: the last one takes the rounding
  const whole = Math.abs(RULE.reduce((a, r) => a + pct[r.id], 0) - 100) < 0.005;
  let over = salary;
  const parts = RULE.map((r, k) => {
    const target = whole && k === RULE.length - 1 ? over : Math.round((salary * pct[r.id]) / 100);
    over -= target;
    return { ...r, pct: pct[r.id], target: target / 100, actual: lines[r.id].reduce((a, l) => a + cents(l.amount), 0) / 100, lines: lines[r.id].sort((x, y) => y.amount - x.amount) };
  });
  return { parts, loose };
}
