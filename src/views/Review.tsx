import { useMemo, useState } from 'react';
import { addMonths, daysInMonth, dow, fmtMonth, fmtShort, monthKey, today } from '../dates';
import { eur, getDay, hasMark, isDone, isFilled, useApp } from '../store';
import type { Day, Slot, State, Status } from '../types';
import { Sheet } from '../ui';
import { KgSpark } from './Calendar';
import { Flag } from '../flags';

const GOOD: Status[] = ['done', 'star', 'fire'];
const counted = (sl: Slot) => isFilled(sl) && sl.status !== 'free';

/** Longest run of done slots within the given days (skip-statuses and empty days don't break it). */
const bestRun = (s: State, days: string[], pick: (d: Day) => Slot, skip: Status[]) => {
  let best = 0, cur = 0;
  for (const d of days) {
    const sl = pick(getDay(s, d));
    if (GOOD.includes(sl.status)) best = Math.max(best, ++cur);
    else if (!isFilled(sl) || skip.includes(sl.status)) continue;
    else cur = 0;
  }
  return best;
};

export function monthReview(s: State, mkey: string) {
  const t = today();
  const all = Array.from({ length: daysInMonth(mkey) }, (_, i) => `${mkey}-${String(i + 1).padStart(2, '0')}`);
  const days = all.filter((d) => d <= t);
  const ds = days.map((d) => ({ d, day: getDay(s, d) }));

  const goal = ds.map((x) => x.day.goal).filter(counted);
  const work = ds.map((x) => x.day.workout).filter((w) => isFilled(w));
  const plans = ds.flatMap((x) => x.day.plans).filter(counted);
  const every = [...goal, ...work.filter((w) => w.status !== 'free'), ...plans];

  const kg = ds.filter((x) => x.day.kg != null).map((x) => ({ d: x.d, kg: x.day.kg as number }));
  const places = new Map<string, number>();
  ds.forEach((x) => x.day.loc && places.set(x.day.loc, (places.get(x.day.loc) ?? 0) + 1));

  const txs = s.transactions.filter((tx) => tx.date.startsWith(mkey));
  const inc = txs.filter((x) => x.kind === 'in').reduce((a, x) => a + x.amount, 0);
  const out = txs.filter((x) => x.kind === 'out').reduce((a, x) => a + x.amount, 0);
  const fixed = new Set(s.budget.groups.flatMap((g) => g.items.map((i) => i.name)));
  const cats = new Map<string, number>();
  txs.filter((x) => x.kind === 'out' && !fixed.has(x.category)).forEach((x) => cats.set(x.category || '📦 Other', (cats.get(x.category || '📦 Other') ?? 0) + x.amount));

  const best = ds
    .map((x) => {
      const sl = [x.day.goal, x.day.workout, ...x.day.plans].filter(counted);
      return { d: x.d, done: sl.filter(isDone).length, total: sl.length, stars: sl.filter((y) => y.status === 'star' || y.status === 'fire').length };
    })
    .filter((x) => x.total > 0)
    .sort((a, b) => b.done - a.done || b.stars - a.stars || a.total - b.total)[0];

  const goalWork = s.goals
    .map((g) => ({ g, n: ds.filter((x) => x.day.goal.goalId === g.id && isDone(x.day.goal)).length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n);

  return {
    started: days.length > 0,
    partial: days.length < all.length,
    daysCount: days.length,
    done: every.filter(isDone).length,
    total: every.length,
    unmarked: every.filter((x) => x.status === 'pending').length,
    goal: { done: goal.filter(isDone).length, total: goal.length, star: goal.filter((x) => x.status === 'star').length, fire: goal.filter((x) => x.status === 'fire').length, missed: goal.filter((x) => x.status === 'missed').length },
    work: {
      done: work.filter((w) => GOOD.includes(w.status)).length,
      rest: work.filter((w) => w.status === 'active' || w.status === 'potato').length,
      missed: work.filter((w) => w.status === 'missed').length,
    },
    plans: { done: plans.filter(isDone).length, total: plans.length },
    streak: {
      goal: bestRun(s, days, (d) => d.goal, ['free']),
      work: bestRun(s, days, (d) => d.workout, ['free', 'active', 'potato']),
    },
    kg,
    marks: { off: all.filter((d) => hasMark(s, 'off', d)).length, oncall: all.filter((d) => hasMark(s, 'oncall', d)).length, holiday: all.filter((d) => hasMark(s, 'holiday', d)).length },
    places: [...places.entries()].sort((a, b) => b[1] - a[1]),
    money: { inc, out, net: inc - out, cats: [...cats.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3), hasTx: txs.length > 0 },
    best,
    goalWork,
  };
}

/** Which month the Today screen should offer a review for (end of month / first days of the next), if any. */
export const reviewMonthForToday = () => {
  const t = today();
  const d = Number(t.slice(8));
  if (d >= daysInMonth(monthKey(t)) - 2) return monthKey(t);
  if (d <= 5) return addMonths(monthKey(t), -1);
  return null;
};

export function MonthReview({ mkey: initial, onClose, onOpenDay }: { mkey: string; onClose: () => void; onOpenDay?: (d: string) => void }) {
  const s = useApp();
  const [mkey, setMkey] = useState(initial);
  const r = useMemo(() => monthReview(s, mkey), [s, mkey]);
  const pct = r.total ? Math.round((r.done / r.total) * 100) : 0;

  return (
    <Sheet
      title={<span className="mono" style={{ fontSize: 15 }}>📊 {fmtMonth(mkey)}</span>}
      onClose={onClose}
      left={<button className="btn icon" onClick={() => setMkey(addMonths(mkey, -1))} aria-label="Previous month">←</button>}
      right={
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          <button className="btn icon" onClick={() => setMkey(addMonths(mkey, 1))} aria-label="Next month">→</button>
          <button className="btn icon accent" onClick={onClose} aria-label="Close">✓</button>
        </div>
      }
    >
      {!r.started ? <p className="empty">this month hasn't started yet.</p> : (
        <div className="stack">
          <div className="card stack">
            <div className="spread">
              <span className="label">{r.partial ? `so far · ${r.daysCount} days` : 'whole month'}</span>
              <span className="mono faint" style={{ fontSize: 12 }}>{r.done}/{r.total} items done</span>
            </div>
            <span className="big" style={{ color: pct >= 80 ? 'var(--s-done)' : pct >= 50 ? 'var(--holiday)' : 'var(--s-missed)' }}>{pct}%</span>
            <div className="bar"><i style={{ width: `${pct}%`, background: pct >= 80 ? undefined : pct >= 50 ? 'var(--holiday)' : 'var(--s-missed)' }} /></div>
            {r.unmarked > 0 && <span className="mono" style={{ fontSize: 12, color: 'var(--holiday)' }}>⏳ {r.unmarked} past item{r.unmarked === 1 ? '' : 's'} never marked</span>}
          </div>

          <div className="stats" style={{ marginTop: 0 }}>
            <div className="stat"><div className="v">{r.goal.done}<span className="faint">/{r.goal.total}</span></div><div className="k">goal tasks · ⭐ {r.goal.star} · 🔥 {r.goal.fire}{r.goal.missed ? ` · ❌ ${r.goal.missed}` : ''}</div></div>
            <div className="stat"><div className="v">{r.work.done}</div><div className="k">workouts · {r.work.rest} rest{r.work.missed ? ` · ❌ ${r.work.missed}` : ''}</div></div>
            <div className="stat"><div className="v">{r.plans.done}<span className="faint">/{r.plans.total}</span></div><div className="k">plans done</div></div>
            <div className="stat"><div className="v" style={{ fontSize: 17 }}>🔥{r.streak.goal} 💪{r.streak.work}</div><div className="k">best streaks · goal / workout</div></div>
          </div>

          {r.best && (
            <button className="card spread" style={{ textAlign: 'left', width: '100%' }} onClick={() => onOpenDay?.(r.best!.d)}>
              <span><span className="label">best day</span><br /><span style={{ fontWeight: 600 }}>{dow(r.best.d)} {fmtShort(r.best.d)}</span></span>
              <span className="mono" style={{ color: 'var(--s-done)' }}>{r.best.done}/{r.best.total}{r.best.stars ? ` · ${'⭐'.repeat(Math.min(r.best.stars, 4))}` : ''}</span>
            </button>
          )}

          <div className="section-title" style={{ margin: '8px 0 0' }}>weight</div>
          <div className="card"><KgSpark points={r.kg} goal={s.settings.kgGoal} /></div>

          <div className="section-title" style={{ margin: '8px 0 0' }}>days</div>
          <div className="card lines">
            <div className="line"><span className="nm">🏖 days off</span><span className="amt">{r.marks.off}</span></div>
            <div className="line"><span className="nm">🚨 on call</span><span className="amt">{r.marks.oncall}</span></div>
            <div className="line"><span className="nm">🎉 holidays</span><span className="amt">{r.marks.holiday}</span></div>
            {r.places.length > 0 && <div className="line"><span className="nm">📍 where</span><span className="amt row" style={{ justifyContent: 'flex-end', gap: 10 }}>{r.places.map(([p, n]) => <span key={p} className="row" style={{ gap: 5 }}><Flag loc={p} /> {n}</span>)}</span></div>}
          </div>

          {r.goalWork.length > 0 && (
            <>
              <div className="section-title" style={{ margin: '8px 0 0' }}>life goals worked on</div>
              <div className="card lines">
                {r.goalWork.map(({ g, n }) => <div key={g.id} className="line"><span className="nm">{g.title}</span><span className="amt">{n} day{n === 1 ? '' : 's'}</span></div>)}
              </div>
            </>
          )}

          <div className="section-title" style={{ margin: '8px 0 0' }}>money</div>
          {!r.money.hasTx ? <p className="empty" style={{ margin: 0 }}>no money entries this month.</p> : (
            <div className="card lines">
              <div className="line"><span className="nm">income</span><span className="amt in">{eur(r.money.inc, 0)}</span></div>
              <div className="line"><span className="nm">outcome</span><span className="amt">{eur(r.money.out, 0)}</span></div>
              <div className="line total"><span className="nm">net</span><span className="amt" style={{ color: r.money.net >= 0 ? undefined : 'var(--danger)' }}>{eur(r.money.net, 0)}</span></div>
              {r.money.cats.length > 0 && <div className="line"><span className="nm faint">top spending</span><span className="amt" style={{ fontSize: 12 }}>{r.money.cats.map(([c, v]) => `${c.split(' ')[0]} ${eur(v, 0)}`).join(' · ')}</span></div>}
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}

