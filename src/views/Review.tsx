import { useMemo, useState } from 'react';
import { addMonths, daysInMonth, dow, fmtMonth, fmtShort, monthKey, START, today } from '../dates';
import { getDay, hasMark, isDone, planned, useApp } from '../store';
import type { State } from '../types';
import { Sheet } from '../ui';
import { KgSpark } from './Calendar';
import { Wrapped } from './Wrapped';
import { Play } from 'lucide-react';
import { Flag } from '../flags';
import { ChartColumn, Check, ChevronLeft, ChevronRight, Flame, Hourglass, Ic, MapPin, MARK_ICON } from '../icons';

export function monthReview(s: State, mkey: string) {
  const t = today();
  const all = Array.from({ length: daysInMonth(mkey) }, (_, i) => `${mkey}-${String(i + 1).padStart(2, '0')}`);
  const days = all.filter((d) => d <= t);
  const ds = days.map((d) => ({ d, day: getDay(s, d), items: planned(getDay(s, d)) }));
  const every = ds.flatMap((x) => x.items);

  const kg = ds.filter((x) => x.day.kg != null).map((x) => ({ d: x.d, kg: x.day.kg as number }));
  const places = new Map<string, number>();
  ds.forEach((x) => x.day.loc && places.set(x.day.loc, (places.get(x.day.loc) ?? 0) + 1));

  // Perfect days (everything planned done) and the longest run of them; empty days don't break a run.
  let perfect = 0, bestRun = 0, cur = 0;
  for (const x of ds) {
    if (!x.items.length) continue;
    if (x.items.every(isDone)) { perfect++; bestRun = Math.max(bestRun, ++cur); } else cur = 0;
  }

  const best = ds
    .map((x) => ({ d: x.d, done: x.items.filter(isDone).length, total: x.items.length }))
    .filter((x) => x.total > 0)
    .sort((a, b) => b.done - a.done || a.total - b.total)[0];

  return {
    started: days.length > 0,
    partial: days.length < all.length,
    daysCount: days.length,
    done: every.filter(isDone).length,
    total: every.length,
    missed: every.filter((x) => x.status === 'missed').length,
    unmarked: every.filter((x) => x.status === 'pending').length,
    perfect,
    bestRun,
    kg,
    marks: { off: all.filter((d) => hasMark(s, 'off', d)).length, oncall: all.filter((d) => hasMark(s, 'oncall', d)).length, holiday: all.filter((d) => hasMark(s, 'holiday', d)).length },
    places: [...places.entries()].sort((a, b) => b[1] - a[1]),
    best,
  };
}

/** Which month the Today screen should offer a review for (end of month / first days of the next), if any. */
export const reviewMonthForToday = () => {
  const t = today();
  const d = Number(t.slice(8));
  if (d >= daysInMonth(monthKey(t)) - 2) return monthKey(t);
  if (d <= 5) { const prev = addMonths(monthKey(t), -1); return prev >= monthKey(START) ? prev : null; }
  return null;
};

export function MonthReview({ mkey: initial, onClose, onOpenDay }: { mkey: string; onClose: () => void; onOpenDay?: (d: string) => void }) {
  const s = useApp();
  const [mkey, setMkey] = useState(initial);
  const r = useMemo(() => monthReview(s, mkey), [s, mkey]);
  const pct = r.total ? Math.round((r.done / r.total) * 100) : 0;
  const [story, setStory] = useState(false);

  if (story) return <Wrapped mkey={mkey} onClose={() => setStory(false)} />;
  return (
    <Sheet
      title={<span className="mono ico-line" style={{ fontSize: 15 }}><Ic i={ChartColumn} />{fmtMonth(mkey)}</span>}
      onClose={onClose}
      left={<button className="btn icon" disabled={mkey <= monthKey(START)} onClick={() => setMkey(addMonths(mkey, -1))} aria-label="Previous month"><Ic i={ChevronLeft} /></button>}
      right={
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          <button className="btn icon" onClick={() => setMkey(addMonths(mkey, 1))} aria-label="Next month"><Ic i={ChevronRight} /></button>
          <button className="btn icon accent" onClick={onClose} aria-label="Close"><Ic i={Check} /></button>
        </div>
      }
    >
      {!r.started ? <p className="empty">this month hasn't started yet.</p> : (
        <div className="stack">
          {r.total > 0 && <button className="btn primary play-wrapped" onClick={() => setStory(true)}><Ic i={Play} />play {fmtMonth(mkey).split(' ')[0]} wrapped</button>}
          <div className="card stack">
            <div className="spread">
              <span className="label">{r.partial ? `so far · ${r.daysCount} days` : 'whole month'}</span>
              <span className="mono faint" style={{ fontSize: 12 }}>{r.done}/{r.total} items done</span>
            </div>
            <span className="big" style={{ color: pct >= 80 ? 'var(--s-done)' : pct >= 50 ? 'var(--holiday)' : 'var(--s-missed)' }}>{pct}%</span>
            <div className="bar"><i style={{ width: `${pct}%`, background: pct >= 80 ? undefined : pct >= 50 ? 'var(--holiday)' : 'var(--s-missed)' }} /></div>
            {r.unmarked > 0 && <span className="tag warn" style={{ alignSelf: 'flex-start' }}><Ic i={Hourglass} />{r.unmarked} past item{r.unmarked === 1 ? '' : 's'} never marked</span>}
          </div>

          <div className="stats" style={{ marginTop: 0 }}>
            <div className="stat"><div className="v">{r.done}<span className="faint">/{r.total}</span></div><div className="k">things done</div></div>
            <div className="stat"><div className="v">{r.missed}</div><div className="k">missed</div></div>
            <div className="stat"><div className="v">{r.perfect}</div><div className="k">perfect days</div></div>
            <div className="stat"><div className="v streak-v">{r.bestRun > 0 && <Ic i={Flame} className="flame" />}{r.bestRun}</div><div className="k">best perfect run</div></div>
          </div>

          {r.best && (
            <button className="card spread" style={{ textAlign: 'left', width: '100%' }} onClick={() => onOpenDay?.(r.best!.d)}>
              <span><span className="label">best day</span><br /><span style={{ fontWeight: 600 }}>{dow(r.best.d)} {fmtShort(r.best.d)}</span></span>
              <span className="mono" style={{ color: 'var(--s-done)' }}>{r.best.done}/{r.best.total}</span>
            </button>
          )}

          <div className="section-title" style={{ margin: '8px 0 0' }}>weight</div>
          <div className="card"><KgSpark points={r.kg} goal={s.settings.kgGoal} /></div>

          <div className="section-title" style={{ margin: '8px 0 0' }}>days</div>
          <div className="card lines">
            <div className="line"><span className="nm ico-line"><Ic i={MARK_ICON.off} />days off</span><span className="amt">{r.marks.off}</span></div>
            <div className="line"><span className="nm ico-line"><Ic i={MARK_ICON.oncall} />on call</span><span className="amt">{r.marks.oncall}</span></div>
            <div className="line"><span className="nm ico-line"><Ic i={MARK_ICON.holiday} />holidays</span><span className="amt">{r.marks.holiday}</span></div>
            {r.places.length > 0 && <div className="line"><span className="nm ico-line"><Ic i={MapPin} />where</span><span className="amt row" style={{ justifyContent: 'flex-end', gap: 10 }}>{r.places.map(([p, n]) => <span key={p} className="row" style={{ gap: 5 }}><Flag loc={p} /> {n}</span>)}</span></div>}
          </div>

        </div>
      )}
    </Sheet>
  );
}

