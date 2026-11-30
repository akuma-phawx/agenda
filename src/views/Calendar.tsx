import { useEffect, useMemo, useRef, useState } from 'react';
import { addDays, addMonths, dayNum, dow, fmtMonth, monthGrid, monthKey, today, weekRange, weekStart } from '../dates';
import { getDay, goalStreak, hasMark, isDone, isFilled, nextStatus, nowMins, STATUS, timeOf, toggleMark, updateDay, useApp, workoutStreak } from '../store';
import { useSwipe } from '../ui';
import type { Day, MarkKind, Slot, State } from '../types';
import { DayEditor } from './DayEditor';
import { Flag } from '../flags';
import { MonthReview } from './Review';
import { Search } from './Search';

export const MARKS: { kind: MarkKind; label: string }[] = [
  { kind: 'off', label: 'day off' },
  { kind: 'oncall', label: 'on call' },
  { kind: 'holiday', label: 'holiday' },
];

export function Calendar() {
  const [mode, setMode] = useState<'week' | 'month'>(() => (localStorage.getItem('calMode') as 'week' | 'month') || 'week');
  const [anchor, setAnchor] = useState(today());
  const [editing, setEditing] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [review, setReview] = useState<string | null>(null);
  const setM = (m: 'week' | 'month') => { setMode(m); localStorage.setItem('calMode', m); };

  return (
    <>
      <header className="top">
        <h1><span className="num">01</span>agenda</h1>
        <div className="row" style={{ flexWrap: 'nowrap' }}>
        <button className="btn icon" onClick={() => setSearching(true)} aria-label="Search">🔍</button>
        <div className="seg" role="group" aria-label="View">
          <button className={mode === 'week' ? 'on' : ''} onClick={() => setM('week')}>week</button>
          <button className={mode === 'month' ? 'on' : ''} onClick={() => setM('month')}>month</button>
        </div>
        </div>
      </header>

      {mode === 'week'
        ? <Week start={weekStart(anchor)} setAnchor={setAnchor} onOpen={setEditing} />
        : <Month mkey={monthKey(anchor)} setAnchor={setAnchor} onOpen={setEditing} onWeek={(d) => { setAnchor(d); setM('week'); }} onReview={setReview} />}

      {editing && <DayEditor date={editing} onDate={setEditing} onClose={() => setEditing(null)} />}
      {searching && <Search onClose={() => setSearching(false)} onOpen={(d) => { setSearching(false); setAnchor(d); setEditing(d); }} />}
      {review && <MonthReview mkey={review} onClose={() => setReview(null)} onOpenDay={(d) => { setReview(null); setAnchor(d); setEditing(d); }} />}
    </>
  );
}

function Week({ start, setAnchor, onOpen }: { start: string; setAnchor: (d: string) => void; onOpen: (d: string) => void }) {
  const s = useApp();
  const t = today();
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const todayRef = useRef<HTMLLIElement>(null);
  const [dir, setDir] = useState<'next' | 'prev' | ''>('');
  const go = (n: number) => { setDir(n > 0 ? 'next' : 'prev'); setAnchor(addDays(start, n)); };
  const swipe = useSwipe(() => go(7), () => go(-7));
  useEffect(() => {
    if (todayRef.current) todayRef.current.scrollIntoView({ block: 'center', behavior: 'smooth' });
    else window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [start]);

  return (
    <>
      <div className="cal-toolbar">
        <span className="cal-range">{weekRange(start)}</span>
        <div className="cal-nav">
          <button className="btn" onClick={() => go(-7)}>← prev</button>
          <button className="btn accent" onClick={() => { setDir(''); setAnchor(t); }}>this week</button>
          <button className="btn" onClick={() => go(7)}>next →</button>
        </div>
      </div>
      <ol className={`week slide-${dir || 'none'}`} key={start} {...swipe}>
        {days.map((d) => (
          <DayCard key={d} date={d} s={s} isToday={d === t} isPast={d < t} onOpen={onOpen} ref={d === t ? todayRef : undefined} />
        ))}
      </ol>
      <StatusLegend />
      <WeekStats s={s} days={days} />
    </>
  );
}

export function DayCard({ date, s, isToday, isPast, onOpen, ref, label }: {
  date: string; s: State; isToday: boolean; isPast: boolean; onOpen: (d: string) => void; ref?: React.Ref<HTMLLIElement>; label?: string;
}) {
  const day = getDay(s, date);
  const linked = day.goal.goalId ? s.goals.find((g) => g.id === day.goal.goalId) : undefined;
  const marks = MARKS.filter((m) => hasMark(s, m.kind, date));
  type Row = { key: string; cls: string; label: string; slot: Slot | null; set?: (d: Day, v: Slot) => void };
  const rows: Row[] = [];
  rows.push({ key: 'g', cls: 'goal', label: linked ? `goal → ${linked.title}` : 'goal', slot: isFilled(day.goal) ? day.goal : null, set: (d, v) => (d.goal = v) });
  rows.push({ key: 'w', cls: 'workout', label: 'workout', slot: isFilled(day.workout) ? day.workout : null, set: (d, v) => (d.workout = v) });
  const freePlans: string[] = [];
  const planRows: Row[] = [];
  day.plans.forEach((p, i) => {
    if (isFilled(p)) planRows.push({ key: 'p' + i, cls: 'plan', label: 'plan ' + 'ABCD'[i], slot: p, set: (d, v) => (d.plans[i] = v) });
    else freePlans.push('ABCD'[i]);
  });
  // All-day plans (wfh, office…) first, then timed ones in time order.
  const tm = (r: Row) => (r.slot ? timeOf(r.slot.text)?.mins ?? -1 : -1);
  rows.push(...planRows.sort((a, b) => tm(a) - tm(b)));
  if (freePlans.length) rows.push({ key: 'pf', cls: 'plan', label: freePlans.length === 1 ? `plan ${freePlans[0]}` : `plans ${freePlans.join(' ')}`, slot: null });

  const counted = rows.filter((r): r is Row & { slot: Slot } => !!r.slot && r.slot.status !== 'free');
  const done = counted.filter((r) => isDone(r.slot)).length;
  const missed = counted.some((r) => r.slot.status === 'missed');

  return (
    <li ref={ref} className={`day${isToday ? ' today' : ''}${isPast && !isToday ? ' past' : ''}${marks.map((m) => ' m-' + m.kind).join('')}`}>
      <button className="day-head" onClick={() => onOpen(date)} aria-label={`Edit ${date}`}>
        <span className="dw">{label ?? (isToday ? 'today' : dow(date))}</span>
        <span className="n">{dayNum(date)}</span>
        <span className="flag-slot"><Flag loc={day.loc} size="lg" /></span>
      </button>
      <div style={{ minWidth: 0 }}>
        <div className="day-meta">
          {marks.map((m) => (
            <span key={m.kind} className={`tag ${m.kind}`}>
              {m.kind === 'oncall' && <i className="ping" aria-hidden="true" />}
              {m.kind === 'off' ? '🏖 ' : m.kind === 'holiday' ? '🎉 ' : ''}{m.label}
            </span>
          ))}
          {day.kg != null && <span className="kg">⚖ {day.kg.toFixed(2)} kg</span>}
          {counted.length > 0 && (
            <span className={`day-score${done === counted.length ? ' all' : missed ? ' bad' : ''}`}>{done}/{counted.length}</span>
          )}
        </div>
        <ul className="items">
          {rows.map((r) => r.slot ? (
            <li key={r.key} className={`item ${r.cls} s-${r.slot.status}`}>
              <button className="item-text" onClick={() => onOpen(date)}>
                <span className="k">{r.label}</span>
                <ItemText slot={r.slot} late={isToday && r.slot.status === 'pending'} />
              </button>
              <button
                className="st"
                aria-label={`Status: ${STATUS[r.slot.status].label}. Tap to change`}
                onClick={() => { const ns = nextStatus(r.slot!.status); updateDay(date, (d) => r.set!(d, { ...r.slot!, status: ns }), `${r.label.split(' →')[0]} → ${STATUS[ns].emoji} ${STATUS[ns].label}`); }}
              >
                {STATUS[r.slot.status].emoji}
              </button>
            </li>
          ) : (
            <li key={r.key} className={`item ${r.cls} free-slot`}>
              <button className="item-text" onClick={() => onOpen(date)}>
                <span className="k">{r.label}</span>
                <span className="t">free · tap to add</span>
              </button>
              <span className="st" aria-hidden="true">＋</span>
            </li>
          ))}
        </ul>
      </div>
    </li>
  );
}

/** Item text with its time pulled out into a small tag ("19:30"); amber if it's already past on today's card. */
function ItemText({ slot, late }: { slot: Slot; late: boolean }) {
  const t = timeOf(slot.text);
  if (!t) return <span className="t">{slot.text || STATUS[slot.status].label}</span>;
  return (
    <span className="t">
      <span className={`time${late && t.mins < nowMins() ? ' late' : ''}`}>{t.label}</span>{t.rest}
    </span>
  );
}

const LEGEND: [string, string][] = [
  ['pending', 'to do'], ['done', 'done'], ['star', 'above & beyond'], ['fire', 'ahead'],
  ['active', 'active rest'], ['potato', 'potato'], ['missed', 'missed'],
];
export function StatusLegend() {
  return (
    <div className="status-legend">
      {LEGEND.map(([k, l]) => <span key={k} style={{ ['--c' as string]: `var(--s-${k})` }}><i />{l}</span>)}
    </div>
  );
}

function WeekStats({ s, days }: { s: State; days: string[] }) {
  const ds = days.map((d) => getDay(s, d));
  const workouts = ds.filter((d) => ['done', 'star', 'fire'].includes(d.workout.status)).length;
  const goals = ds.filter((d) => isFilled(d.goal) && isDone(d.goal)).length;
  const kgs = ds.map((d) => d.kg).filter((k): k is number => k != null);
  const avg = kgs.length ? kgs.reduce((a, b) => a + b, 0) / kgs.length : null;
  const oncall = days.filter((d) => hasMark(s, 'oncall', d)).length;
  return (
    <div className="stats">
      <StreakTiles s={s} />
      <div className="stat"><div className="v">{goals}<span className="faint">/7</span></div><div className="k">goal tasks done</div></div>
      <div className="stat"><div className="v">{workouts}<span className="faint">/7</span></div><div className="k">workouts done</div></div>
      <div className="stat"><div className="v">{avg ? avg.toFixed(1) : '—'}</div><div className="k">avg kg</div></div>
      <div className="stat"><div className="v">{oncall}</div><div className="k">on-call days</div></div>
    </div>
  );
}

function Month({ mkey, setAnchor, onOpen, onWeek, onReview }: {
  mkey: string; setAnchor: (d: string) => void; onOpen: (d: string) => void; onWeek: (d: string) => void; onReview: (m: string) => void;
}) {
  const s = useApp();
  const t = today();
  const grid = monthGrid(mkey);
  const inMonth = grid.filter((d) => d.startsWith(mkey));
  const [tapMode, setTapMode] = useState<'open' | MarkKind>('open');
  const swipe = useSwipe(() => setAnchor(addMonths(mkey, 1) + '-01'), () => setAnchor(addMonths(mkey, -1) + '-01'));

  const stats = useMemo(() => {
    const ds = inMonth.map((d) => getDay(s, d));
    const count = (k: MarkKind) => inMonth.filter((d) => hasMark(s, k, d)).length;
    return {
      off: count('off'), oncall: count('oncall'), holiday: count('holiday'),
      workouts: ds.filter((d) => ['done', 'star', 'fire'].includes(d.workout.status)).length,
      goals: ds.filter((d) => isFilled(d.goal) && isDone(d.goal)).length,
      kg: inMonth.map((d) => ({ d, kg: getDay(s, d).kg })).filter((x): x is { d: string; kg: number } => x.kg != null),
      away: [...new Set(ds.map((d) => d.loc).filter(Boolean))],
    };
  }, [s, mkey]);

  const onCell = (d: string) => {
    if (tapMode === 'open') onOpen(d);
    else toggleMark(tapMode, d);
  };

  return (
    <>
      <div className="cal-toolbar">
        <span className="cal-range">{fmtMonth(mkey)}</span>
        <div className="cal-nav">
          <button className="btn" onClick={() => setAnchor(addMonths(mkey, -1) + '-01')}>← prev</button>
          <button className="btn accent" onClick={() => setAnchor(t)}>this month</button>
          <button className="btn" onClick={() => setAnchor(addMonths(mkey, 1) + '-01')}>next →</button>
        </div>
      </div>

      <div className="row" style={{ marginBottom: 10 }}>
        <span className="label">tap sets</span>
        {(['open', 'off', 'oncall', 'holiday'] as const).map((m) => (
          <button key={m} className={`chip${tapMode === m ? ' on' : ''}`} style={{ ['--c' as string]: m === 'open' ? 'var(--accent)' : `var(--${m})` }} onClick={() => setTapMode(m)}>
            {m === 'open' ? 'open day' : m === 'off' ? 'day off' : m === 'oncall' ? 'on call' : 'holiday'}
          </button>
        ))}
      </div>

      <div className="month" key={mkey} {...swipe}>
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="dow">{d}</div>)}
        {grid.map((d) => {
          const day = getDay(s, d);
          const slots = [day.goal, day.workout, ...day.plans].filter(isFilled);
          return (
            <button key={d} className={`mcell${d.startsWith(mkey) ? '' : ' out'}${d === t ? ' today' : ''}${(['off', 'oncall', 'holiday'] as MarkKind[]).filter((k) => hasMark(s, k, d)).map((k) => ' m-' + k).join('')}`} onClick={() => onCell(d)}>
              <span className="marks">{(['off', 'oncall', 'holiday'] as MarkKind[]).filter((k) => hasMark(s, k, d)).map((k) => <i key={k} className={k} />)}</span>
              <span className="n">{dayNum(d)}</span>
              <span className="f"><Flag loc={day.loc} size="sm" /></span>
              {hasMark(s, 'oncall', d) && <i className="ping corner" aria-label="on call" />}
              <span className="dots">
                {slots.filter((sl) => sl.status !== 'free').slice(0, 6).map((sl, i) => <i key={i} className={`s-${sl.status}`} />)}
              </span>
            </button>
          );
        })}
      </div>
      <div className="legend">
        <span style={{ ['--c' as string]: 'var(--off)' }}><i />day off</span>
        <span style={{ ['--c' as string]: 'var(--oncall)' }}><i />on call</span>
        <span style={{ ['--c' as string]: 'var(--holiday)' }}><i />holiday</span>
        <span className="faint">dots = items, coloured by status</span>
      </div>
      <StatusLegend />

      <div className="stats">
        <div className="stat"><div className="v">{stats.goals}</div><div className="k">goal tasks done</div></div>
        <div className="stat"><div className="v">{stats.workouts}</div><div className="k">workouts done</div></div>
        <div className="stat"><div className="v">{stats.off}<span className="faint"> / {stats.holiday}</span></div><div className="k">days off / holidays</div></div>
        <div className="stat"><div className="v">{stats.oncall}</div><div className="k">on-call days</div></div>
      </div>

      <div className="section-title">kg · {fmtMonth(mkey)}</div>
      <div className="card"><KgSpark points={stats.kg} goal={s.settings.kgGoal} /></div>

      <div className="row" style={{ marginTop: 14 }}>
        <button className="btn primary" onClick={() => onReview(mkey)}>📊 month review</button>
        <button className="btn" onClick={() => onWeek(inMonth.includes(t) ? t : mkey + '-01')}>open as weeks →</button>
        {stats.away.length > 0 && <span className="row faint mono" style={{ fontSize: 12, gap: 6 }}>📍 {stats.away.map((l) => <Flag key={l} loc={l} />)}</span>}
      </div>
    </>
  );
}

export function StreakTiles({ s }: { s: State }) {
  const g = goalStreak(s), w = workoutStreak(s);
  return (
    <>
      <div className="stat streak"><div className="v">{g > 0 ? '🔥 ' : ''}{g}</div><div className="k">goal tasks in a row</div></div>
      <div className="stat streak"><div className="v">{w > 0 ? '💪 ' : ''}{w}</div><div className="k">workouts in a row · rest days don't break it</div></div>
    </>
  );
}

export function KgSpark({ points, goal }: { points: { d: string; kg: number }[]; goal?: number | null }) {
  if (points.length < 2) return <div className="empty">{points.length ? `${points[0].kg} kg` : 'no weigh-ins in this period'}</div>;
  const W = 320, H = 90, P = 8;
  const ks = points.map((p) => p.kg);
  const lo = Math.min(...ks, goal ?? Infinity), hi = Math.max(...ks, goal ?? -Infinity);
  const span = hi - lo || 1;
  const x = (i: number) => P + (i * (W - 2 * P)) / (points.length - 1);
  const y = (k: number) => H - P - ((k - lo) * (H - 2 * P)) / span;
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.kg).toFixed(1)}`).join(' ');
  const first = ks[0], last = ks[ks.length - 1];
  const toGo = goal != null ? last - goal : null;
  return (
    <>
      <div className="spread" style={{ marginBottom: 6 }}>
        <span className="mono" style={{ fontSize: 13 }}>{last.toFixed(2)} kg</span>
        <span className="mono" style={{ fontSize: 12, color: last <= first ? 'var(--accent)' : 'var(--danger)' }}>
          {last - first >= 0 ? '+' : ''}{(last - first).toFixed(2)} · min {Math.min(...ks)} · max {Math.max(...ks)}
        </span>
      </div>
      <svg className="spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Weight trend">
        {goal != null && (
          <line x1={0} x2={W} y1={y(goal)} y2={y(goal)} stroke="var(--holiday)" strokeWidth="1.5" strokeDasharray="5 5" vectorEffect="non-scaling-stroke" />
        )}
        <path d={path} fill="none" stroke="var(--accent)" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        <circle cx={x(points.length - 1)} cy={y(last)} r="3" fill="var(--accent)" />
      </svg>
      {goal != null && toGo != null && (
        <div className="mono" style={{ fontSize: 12, marginTop: 6, color: toGo <= 0 ? 'var(--accent)' : 'var(--holiday)' }}>
          - - goal {goal} kg · {toGo <= 0 ? `reached ✓ (${Math.abs(toGo).toFixed(2)} under)` : `${toGo.toFixed(2)} kg to go`}
        </div>
      )}
    </>
  );
}
