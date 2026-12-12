import { useState } from 'react';
import { fmtMonthShort, fmtShort, today } from '../dates';
import { computeStats, type Stats as StatsT } from '../stats';
import { useApp } from '../store';
import { CrownIcon, Sheet } from '../ui';
import { ChartColumn, Flame, Ic, Plane, Scale } from '../icons';
import { KgSpark } from './Calendar';

const P = (x: number) => `${Math.round(x * 100)}%`;
const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

type Bar = { key: string; label: string; p: number; done: number; total: number };

/**
 * Share done per group as one-hue bars. Only the best and worst carry their number;
 * tap any bar to read it in the line below the chart.
 */
function Bars({ title, bars, unit = 'things' }: { title: string; bars: Bar[]; unit?: string }) {
  const [sel, setSel] = useState<string | null>(null);
  const real = bars.filter((b) => b.total > 0);
  const hi = Math.max(...real.map((b) => b.p)), lo = Math.min(...real.map((b) => b.p));
  // ties share the title: every day at the top score is "best"
  const best = real.length > 1 && hi > lo ? real.filter((b) => b.p === hi) : [];
  const worst = real.length > 1 && hi > lo ? real.filter((b) => b.p === lo) : [];
  const names = (xs: Bar[]) => (xs.length > 3 ? `${xs.slice(0, 3).map((x) => x.label).join(', ')} +${xs.length - 3}` : xs.map((x) => x.label).join(', '));
  const picked = bars.find((b) => b.key === sel);
  return (
    <figure className="sbars">
      <figcaption className="label">{title}</figcaption>
      <div className="sbars-plot" role="list">
        {bars.map((b) => {
          const tag = best.includes(b) ? 'best' : worst.includes(b) ? 'worst' : '';
          return (
            <button key={b.key} role="listitem" className={`sbar${sel === b.key ? ' on' : ''}${tag ? ` ${tag}` : ''}${b.total ? '' : ' none'}`}
              onClick={() => setSel(sel === b.key ? null : b.key)}
              aria-label={`${b.label}: ${b.total ? `${P(b.p)} done, ${b.done} of ${b.total} ${unit}` : 'nothing planned'}`}>
              <span className="sbar-val">{tag && b.total ? P(b.p) : ''}</span>
              <span className="sbar-track"><i style={{ height: `${Math.max(b.total ? 3 : 0, b.p * 100)}%` }} /></span>
              <span className="sbar-lbl">{b.label}</span>
            </button>
          );
        })}
      </div>
      <div className="sbars-read mono" aria-live="polite">
        {picked ? (picked.total ? <><b>{picked.label}</b> · {P(picked.p)} done · {picked.done} of {picked.total} {unit}</> : <><b>{picked.label}</b> · nothing planned</>)
          : best.length ? <>best <b>{names(best)}</b> {P(hi)} · weakest <b>{names(worst)}</b> {P(lo)} · tap a bar</> : real.length > 1 ? <>all the same: {P(hi)} · tap a bar</> : 'tap a bar for its numbers'}
      </div>
    </figure>
  );
}

export function StatsView({ onClose }: { onClose: () => void }) {
  const s = useApp();
  const st: StatsT = computeStats(s);
  const w = st.weight;
  return (
    <Sheet title={<span className="mono ico-line" style={{ fontSize: 15 }}><Ic i={ChartColumn} />your stats</span>} onClose={onClose}>
      {st.all.total === 0 ? <p className="empty">No finished days yet. Stats fill up as you tick things off.</p> : (
        <div className="stack stats-page">
          <div className="stats">
            <div className="stat"><div className="v">{P(st.all.done / st.all.total)}</div><div className="k">{st.all.done} of {st.all.total} done</div></div>
            <div className="stat"><div className="v streak-v"><CrownIcon size={18} />{st.perfect}</div><div className="k">perfect days</div></div>
            <div className="stat"><div className="v streak-v">{st.current > 0 && <Ic i={Flame} className="flame" />}{st.current}</div><div className="k">streak now · best {st.bestRun}</div></div>
            <div className="stat"><div className="v">{st.daysPlanned}</div><div className="k">days planned{st.missed ? ` · ${st.missed} missed` : ''}</div></div>
          </div>

          <Bars title="done by weekday" bars={st.weekdays.map((x) => ({ key: String(x.i), label: WD[x.i], p: x.p, done: x.done, total: x.total }))} />

          {st.parts.length > 1 && (
            <Bars title="done by time of day" bars={st.parts.map((x) => ({ key: x.k, label: x.k === 'anytime' ? 'no time' : x.k, p: x.p, done: x.done, total: x.total }))} />
          )}

          {st.months.length > 1 && (
            <Bars title="done by month" bars={st.months.slice(-12).map((x) => ({ key: x.m, label: fmtMonthShort(x.m).split(' ')[0], p: x.p, done: x.done, total: x.total }))} />
          )}

          <div className="grid-2">
            {st.mostDone.length > 0 && (
              <section>
                <div className="label">done most</div>
                <ol className="rank">
                  {st.mostDone.map((x) => (
                    <li key={x.name}><span className="rank-e">{x.emoji}</span><span className="rank-n">{x.name}</span><span className="rank-v mono">×{x.done}</span></li>
                  ))}
                </ol>
              </section>
            )}
            {st.skipped.length > 0 && (
              <section>
                <div className="label">skipped most</div>
                <ol className="rank">
                  {st.skipped.map((x) => (
                    <li key={x.name}><span className="rank-e">{x.emoji}</span><span className="rank-n">{x.name}</span><span className="rank-v mono">{x.done}/{x.total}</span></li>
                  ))}
                </ol>
              </section>
            )}
          </div>

          {w.now != null && (
            <section className="card stack">
              <span className="label"><Ic i={Scale} />weight</span>
              <div className="stats">
                <div className="stat"><div className="v">{w.now.toFixed(1)}</div><div className="k">kg now{w.first ? ` · ${(w.now - w.first.kg >= 0 ? '+' : '')}${(w.now - w.first.kg).toFixed(1)} since ${fmtShort(w.first.d)}` : ''}</div></div>
                {w.perWeek != null && <div className="stat"><div className="v">{w.perWeek >= 0 ? '+' : ''}{w.perWeek.toFixed(2)}</div><div className="k">kg a week (last 30 days)</div></div>}
                <div className="stat"><div className="v">{w.weighed}<span className="faint">/{w.span}</span></div><div className="k">days weighed{w.skipped ? ` · ${w.skipped} skipped` : ''}</div></div>
                {w.goal != null && <div className="stat"><div className="v">{w.goal}</div><div className="k">{w.goalDate ? `goal ≈ ${fmtShort(w.goalDate)} at this pace` : Math.abs(w.goal - w.now) < 0.1 ? 'goal reached ✓' : 'goal · not heading there yet'}</div></div>}
              </div>
              <KgSpark points={w.series} goal={w.goal} />
            </section>
          )}

          {st.year.trips > 0 && (
            <section className="card stack">
              <span className="label"><Ic i={Plane} />{st.year.y} away</span>
              <div className="stats">
                <div className="stat"><div className="v">{st.year.trips}</div><div className="k">trips</div></div>
                <div className="stat"><div className="v">{st.year.countries}</div><div className="k">countries</div></div>
                <div className="stat"><div className="v">{st.year.daysAway}</div><div className="k">days away</div></div>
              </div>
            </section>
          )}
          <span className="mono faint" style={{ fontSize: 11 }}>from {fmtShort('2026-12-01')} to today ({fmtShort(today())}). Today counts only what's already done.</span>
        </div>
      )}
    </Sheet>
  );
}
