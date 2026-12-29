import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { addDays, addMonths, clampStart, dayNum, daysInMonth, dow, fmtMonth, fmtShort, monthGrid, monthKey, parse, START, today, weekRange, weekStart } from '../dates';
import { durOf, durText, getDay, hasMark, isDone, isFilled, kgSeries, moveItemTo, nextStatus, nowMins, overlapsOn, STATUS, timeOf, toggleMark, updateDay, useApp, planned, perfectStreak } from '../store';
import { CrownIcon, noteItemSwipe, useSwipe } from '../ui';
import { shareImage, yearPoster } from '../poster';
import { Routines } from './Routines';
import { StatsView } from './Stats';
import { Repeat, Utensils } from 'lucide-react';
import { clash } from '../meals';
import { Image as ImageIcon } from 'lucide-react';
import { ArrowRight, Cake, ChartColumn, ChevronLeft, ChevronRight, CircleSlash, Flame, GROUP_ICON, Ic, MapPin, MARK_ICON, Plus, Scale, Search as SearchI, StatusIcon, TriangleAlert, CalendarDays as CalendarDaysIcon } from '../icons';
import type { Day, MarkKind, Slot, State, Status } from '../types';
import { DayEditor } from './DayEditor';
import { DailyChecks, DailyDots } from './Habits';
import { Flag } from '../flags';
import { birthdaysOn, turns } from '../birthdays';
import { MonthReview } from './Review';
import { Search } from './Search';

export const MARKS: { kind: MarkKind; label: string }[] = [
  { kind: 'off', label: 'day off' },
  { kind: 'oncall', label: 'on call' },
  { kind: 'holiday', label: 'holiday' },
];

export function Calendar() {
  type Mode = 'week' | 'month' | 'year';
  const [mode, setMode] = useState<Mode>(() => (localStorage.getItem('calMode') as Mode) || 'week');
  const [anchor, setAnchor] = useState(today());
  const [editing, setEditing] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [review, setReview] = useState<string | null>(null);
  const [routines, setRoutines] = useState(false);
  const setM = (m: Mode) => { setMode(m); localStorage.setItem('calMode', m); };

  return (
    <>
      <header className="top">
        <h1>agenda</h1>
        <div className="row" style={{ flexWrap: 'nowrap' }}>
        <button className="btn icon" onClick={() => setSearching(true)} aria-label="Search"><Ic i={SearchI} /></button>
        <div className="seg" role="group" aria-label="View">
          <button className={mode === 'week' ? 'on' : ''} onClick={() => setM('week')}>week</button>
          <button className={mode === 'month' ? 'on' : ''} onClick={() => setM('month')}>month</button>
          <button className={mode === 'year' ? 'on' : ''} onClick={() => setM('year')}>year</button>
        </div>
        </div>
      </header>

      {mode === 'year' && <Year year={Number(anchor.slice(0, 4))} setAnchor={setAnchor} onOpen={setEditing} onMonth={(m) => { setAnchor(m + '-01'); setM('month'); }} />}
      {mode === 'week' && <Week start={weekStart(anchor)} setAnchor={setAnchor} onOpen={setEditing} onRoutines={() => setRoutines(true)} />}
      {mode === 'month' && <Month mkey={monthKey(anchor)} setAnchor={setAnchor} onOpen={setEditing} onWeek={(d) => { setAnchor(d); setM('week'); }} onReview={setReview} />}

      {editing && <DayEditor date={editing} onDate={setEditing} onClose={() => setEditing(null)} />}
      {routines && <Routines onClose={() => setRoutines(false)} />}
      {searching && <Search onClose={() => setSearching(false)} onOpen={(d) => { setSearching(false); setAnchor(d); setEditing(d); }} />}
      {review && <MonthReview mkey={review} onClose={() => setReview(null)} onOpenDay={(d) => { setReview(null); setAnchor(d); setEditing(d); }} />}
    </>
  );
}

function Week({ start, setAnchor, onOpen, onRoutines }: { start: string; setAnchor: (d: string) => void; onOpen: (d: string) => void; onRoutines: () => void }) {
  const s = useApp();
  const t = today();
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const todayRef = useRef<HTMLLIElement>(null);
  const [dir, setDir] = useState<'next' | 'prev' | ''>('');
  const canPrev = start > weekStart(START);
  const go = (n: number) => { if (n < 0 && !canPrev) return; setDir(n > 0 ? 'next' : 'prev'); setAnchor(clampStart(addDays(start, n))); };
  const swipe = useSwipe(() => go(7), () => go(-7));
  useEffect(() => {
    if (todayRef.current) todayRef.current.scrollIntoView({ block: 'center', behavior: 'smooth' });
    else window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [start]);

  return (
    <>
      <div className="cal-toolbar">
        <span className="cal-range">{weekRange(start)}<button className="btn sm routines-btn" onClick={onRoutines} aria-label="Routines: repeating items"><Ic i={Repeat} />routines</button></span>
        <div className="cal-nav">
          <button className="btn" disabled={!canPrev} onClick={() => go(-7)}><Ic i={ChevronLeft} />prev</button>
          <button className="btn accent" onClick={() => { setDir(''); setAnchor(t); }}>this week</button>
          <button className="btn" onClick={() => go(7)}>next<Ic i={ChevronRight} /></button>
        </div>
      </div>
      <ol className={`week week-grid slide-${dir || 'none'}`} key={start} {...swipe}>
        {days.filter((d) => d >= START).map((d) => (
          <DayCard key={d} date={d} s={s} isToday={d === t} isPast={d < t} onOpen={onOpen} ref={d === t ? todayRef : undefined} />
        ))}
      </ol>
      <StatusLegend />
      <WeekStats s={s} days={days.filter((d) => d >= START)} />
    </>
  );
}

export function DayCard({ date, s, isToday, isPast, onOpen, ref, label }: {
  date: string; s: State; isToday: boolean; isPast: boolean; onOpen: (d: string) => void; ref?: React.Ref<HTMLLIElement>; label?: string;
}) {
  const day = getDay(s, date);
  const marks = MARKS.filter((m) => hasMark(s, m.kind, date));
  // Untimed things (wfh, gym…) first, then timed ones in time order.
  const tm = (i: number) => timeOf(day.slots[i].text)?.mins ?? -1;
  const rows = day.slots.map((_, i) => i).filter((i) => isFilled(day.slots[i])).sort((a, b) => tm(a) - tm(b) || a - b);
  const free = day.slots.length - rows.length;
  const done = rows.filter((i) => isDone(day.slots[i])).length;
  const missed = rows.some((i) => day.slots[i].status === 'missed');
  // where "now" falls among today's timed items (before the first one that's still ahead)
  const nowAt = (() => { const n = nowMins(); const k = rows.findIndex((i) => (timeOf(day.slots[i].text)?.mins ?? -1) > n); return k < 0 ? rows.length : k; })();
  // how long the whole day takes, and what shares time with something else (only what is still ahead)
  const total = rows.reduce((n, i) => n + durOf(day.slots[i], date), 0);
  const clashes = isPast ? null : overlapsOn(s.days, date);
  // a thing still to do, on today or later, whose time falls in a meal window
  const inMeal = (sl: Slot) => { const tm = !isPast && sl.status === 'pending' ? timeOf(sl.text) : null; return tm ? clash(s.settings.meals, tm.mins, tm.rest) : null; };

  return (
    <li ref={ref} data-date={date} data-full={free === 0 ? 'true' : 'false'} className={`day${isToday ? ' today' : ''}${isPast && !isToday ? ' past' : ''}${marks.map((m) => ' m-' + m.kind).join('')}`}>
      <div className="day-top">
      <button className="day-head" onClick={() => onOpen(date)} aria-label={`Edit ${date}`}>
        <span className="n">{dayNum(date)}</span>
        <span className="dw">{label ?? (isToday ? 'today' : dow(date))}</span>
        <span className="flag-slot"><Flag loc={day.loc} size="lg" /></span>
      </button>
        <div className="day-meta">
          {marks.map((m) => (
            <span key={m.kind} className={`tag ${m.kind}`}>
              {m.kind === 'oncall' ? <i className="ping" aria-hidden="true" /> : <Ic i={MARK_ICON[m.kind]} />}
              {m.label}
            </span>
          ))}
          {birthdaysOn(s, date).map((b) => (
            <span key={b.id} className="tag bday"><Ic i={Cake} />{b.name}{turns(b, date) ? ` · ${turns(b, date)}` : ''}{b.group && <Ic i={GROUP_ICON[b.group]} className="dim" />}</span>
          ))}
          {day.kg != null ? <span className="kg"><Ic i={Scale} /> {day.kg.toFixed(2)} kg</span>
            : day.kgSkip && <span className="kg skipped" title="No weigh-in (skipped)"><Ic i={CircleSlash} /> skipped</span>}
          {rows.length > 0 && (
            <span className="day-nums">
              {total > 0 && <span className="day-total">{durText(total)}<span className="w"> planned</span></span>}
              <span className={`day-score${done === rows.length ? ' all' : missed ? ' bad' : ''}`}>{done === rows.length && <CrownIcon size={11} className="score-crown" />}{done}/{rows.length}</span>
            </span>
          )}
        </div>
      </div>
        <ul className="items">
          {rows.map((i, k) => {
            const sl = day.slots[i];
            const setStatus = (ns: Status, el: HTMLElement | null) => {
              const completes = ns === 'done' && rows.every((j) => j === i || isDone(day.slots[j]));
              updateDay(date, (d) => { d.slots[i].status = ns; }, completes ? `${short(sl.text)} → done · perfect day` : `${short(sl.text)} → ${STATUS[ns].label}`);
              if (ns === 'done' && el) celebrate(el, completes);
            };
            return (
              <Fragment key={i}>
              {isToday && k === nowAt && <li className="now-line" aria-label="now"><span>now · {nowLabel()}</span></li>}
              <SwipeItem className={`item slot s-${sl.status}`}
                onRight={(li) => setStatus(sl.status === 'done' ? 'pending' : 'done', li.querySelector('.st'))}
                onLeft={() => setStatus(sl.status === 'missed' ? 'pending' : 'missed', null)}
                onFarLeft={() => { if (!moveItemTo(date, i, addDays(date, 1), null)) navigator.vibrate?.([30, 40, 30]); }}
                rightUndo={sl.status === 'done'} leftUndo={sl.status === 'missed'} date={date} index={i}>
                <button className="item-text" onClick={() => onOpen(date)}>
                  <ItemText slot={sl} dur={durOf(sl, date)} late={isToday && sl.status === 'pending'} />
                  {sl.rid && <Ic i={Repeat} className="rep" label="repeats" />}
                  {inMeal(sl) && <Ic i={Utensils} className="rep" label={`inside your ${inMeal(sl)!.name} window`} />}
                  {clashes?.has(i) && <span className="item-clash"><Ic i={TriangleAlert} />overlaps {clashes.get(i)!.map((o) => short(o.text)).join(', ')}</span>}
                </button>
                <button
                  className="st"
                  aria-label={`Status: ${STATUS[sl.status].label}. Tap to change`}
                  onClick={(e) => {
                    const ns = nextStatus(sl.status);
                    const completes = ns === 'done' && rows.every((j) => j === i || isDone(day.slots[j]));
                    updateDay(date, (d) => { d.slots[i].status = ns; }, completes ? `${short(sl.text)} → done · perfect day` : `${short(sl.text)} → ${STATUS[ns].label}`);
                    if (ns === 'done') celebrate(e.currentTarget, completes);
                  }}
                >
                  <StatusIcon status={sl.status} />
                </button>
              </SwipeItem>
              </Fragment>
            );
          })}
          {isToday && nowAt === rows.length && rows.some((i) => timeOf(day.slots[i].text)) && <li className="now-line" aria-label="now"><span>now · {nowLabel()}</span></li>}
          {free > 0 && (
            <li className="item slot free-slot">
              <button className="item-text" onClick={() => onOpen(date)}>
                <span className="t">{free === day.slots.length ? 'free day · tap to plan' : `${free} free · tap to add`}</span>
              </button>
              <span className="st" aria-hidden="true"><Ic i={Plus} /></span>
            </li>
          )}
        </ul>
        {isToday ? <DailyChecks s={s} date={date} /> : isPast && <DailyDots s={s} date={date} onOpen={() => onOpen(date)} />}
    </li>
  );
}

const nowLabel = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

const short = (t: string) => (t.length > 24 ? t.slice(0, 23) + '…' : t);

/**
 * An item row you can swipe: right = done, left = missed (again = back to to do), a long swipe left = move to tomorrow.
 * Press and hold to pick it up, then drag it onto another day to move it, or within its day to reorder.
 * Vertical scrolling stays native (touch-action: pan-y); a short drag or a tap still taps.
 */
const ARM = 72;
const FAR = ARM + 30; // (after the damping) a long swipe left
const HOLD_MS = 380;
type Gesture = {
  x: number; y: number; id: number; on: boolean; dx: number;
  hold?: number; drag?: boolean; ghost?: HTMLElement; target?: HTMLElement | null; lastY?: number; raf?: number;
};
const blockScroll = (e: TouchEvent) => e.preventDefault();

function SwipeItem({ className, children, onRight, onLeft, onFarLeft, rightUndo, leftUndo, date, index }: {
  className: string; children: React.ReactNode; onRight: (li: HTMLElement) => void; onLeft: (li: HTMLElement) => void; onFarLeft?: () => void;
  rightUndo: boolean; leftUndo: boolean; date: string; index: number;
}) {
  const ref = useRef<HTMLLIElement>(null);
  const g = useRef<Gesture | null>(null);
  const swallow = useRef(false);
  const quietClick = () => { swallow.current = true; setTimeout(() => { swallow.current = false; }, 350); };
  const set = (dx: number) => {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty('--dx', `${dx}px`);
    el.style.setProperty('--p', String(Math.min(1, Math.abs(dx) / ARM)));
    el.dataset.dir = dx > 0 ? 'right' : dx < 0 ? 'left' : '';
    el.classList.toggle('armed', Math.abs(dx) >= ARM);
    const far = !!onFarLeft && dx <= -FAR;
    if (far !== (el.dataset.far === 'left')) navigator.vibrate?.(8);
    el.dataset.far = far ? 'left' : '';
  };
  const end = (commit: boolean) => {
    const st = g.current;
    g.current = null;
    const el = ref.current;
    if (!st || !el) return;
    clearTimeout(st.hold);
    if (st.drag) return drop(st, commit);
    if (st.on) {
      quietClick();
      if (commit && st.dx >= ARM) onRight(el);
      else if (commit && onFarLeft && st.dx <= -FAR) onFarLeft();
      else if (commit && st.dx <= -ARM) onLeft(el);
    }
    el.classList.add('settling');
    set(0);
    setTimeout(() => el.classList.remove('settling', 'swiping'), 450);
  };

  // ---- press & hold → drag to another day
  const pickUp = () => {
    const st = g.current, el = ref.current;
    if (!st || !el || st.on) return;
    st.drag = true;
    el.setPointerCapture(st.id);
    const r = el.getBoundingClientRect();
    const ghost = el.cloneNode(true) as HTMLElement;
    ghost.classList.add('drag-ghost');
    // inline, so the row's own `position: relative` can't win over it
    Object.assign(ghost.style, { position: 'fixed', zIndex: '300', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, margin: '0' });
    document.body.appendChild(ghost);
    st.ghost = ghost;
    el.classList.add('dragging');
    document.body.classList.add('is-dragging');
    document.addEventListener('touchmove', blockScroll, { passive: false });
    navigator.vibrate?.(15);
    // scroll the page when the finger is near the top or bottom edge
    const tick = () => {
      if (!g.current?.drag) return;
      const y = g.current.lastY ?? 0, edge = 90;
      if (y < edge) window.scrollBy(0, -Math.ceil((edge - y) / 6));
      else if (y > innerHeight - edge) window.scrollBy(0, Math.ceil((y - (innerHeight - edge)) / 6));
      g.current.raf = requestAnimationFrame(tick);
    };
    st.raf = requestAnimationFrame(tick);
  };
  const hover = (st: Gesture, x: number, y: number) => {
    st.ghost!.style.transform = `translate(${x - st.x}px, ${y - st.y}px) scale(1.03) rotate(-0.6deg)`;
    st.lastY = y;
    const over = (document.elementFromPoint(x, y)?.closest('li.day[data-date]') as HTMLElement | null) ?? null;
    if (over !== st.target) {
      st.target?.classList.remove('drop-target', 'drop-full');
      st.target = over;
    }
    if (over) {
      const full = over.dataset.date !== date && over.dataset.full === 'true';
      over.classList.add('drop-target');
      over.classList.toggle('drop-full', full);
    }
  };
  const drop = (st: Gesture, commit: boolean) => {
    const el = ref.current!;
    cancelAnimationFrame(st.raf ?? 0);
    document.removeEventListener('touchmove', blockScroll);
    document.body.classList.remove('is-dragging');
    st.ghost?.remove();
    el.classList.remove('dragging');
    st.target?.classList.remove('drop-target', 'drop-full');
    quietClick();
    const to = st.target?.dataset.date;
    if (!commit || !to) return;
    // put it in front of the first row below the finger
    const rows = [...st.target!.querySelectorAll<HTMLElement>('li.item.slot[data-index]')].filter((r) => !(to === date && r === el));
    const below = rows.find((r) => { const b = r.getBoundingClientRect(); return st.lastY! < b.top + b.height / 2; });
    const before = below ? Number(below.dataset.index) : null;
    if (to === date && (before === index)) return;
    if (!moveItemTo(date, index, to, before)) navigator.vibrate?.([30, 40, 30]); // that day is full
  };

  return (
    <li ref={ref} className={`${className} swipe`} data-index={index} data-undo-right={rightUndo || undefined} data-undo-left={leftUndo || undefined}
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        g.current = { x: e.clientX, y: e.clientY, id: e.pointerId, on: false, dx: 0 };
        g.current.hold = window.setTimeout(pickUp, HOLD_MS);
      }}
      onPointerMove={(e) => {
        const st = g.current;
        if (!st || e.pointerId !== st.id) return;
        if (st.drag) { hover(st, e.clientX, e.clientY); return; }
        const dx = e.clientX - st.x, dy = e.clientY - st.y;
        if (Math.abs(dx) > 8 || Math.abs(dy) > 8) clearTimeout(st.hold); // moved before the hold: not a pick-up
        if (!st.on) {
          if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { g.current = null; return; } // scrolling
          if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.3) return;
          st.on = true;
          ref.current?.setPointerCapture(e.pointerId);
          ref.current?.classList.add('swiping');
        }
        noteItemSwipe();
        // past the trigger point it gets heavier, so it never flies off
        const lim = ARM + 40;
        st.dx = Math.abs(dx) <= ARM ? dx : Math.sign(dx) * Math.min(lim, ARM + (Math.abs(dx) - ARM) * 0.35);
        set(st.dx);
      }}
      onPointerUp={() => end(true)}
      onPointerCancel={() => end(false)}
      onContextMenu={(e) => e.preventDefault()}
      onClickCapture={(e) => { if (swallow.current) { e.stopPropagation(); e.preventDefault(); } }}
    >
      <span className="sw-bg sw-right" aria-hidden="true"><StatusIcon status={rightUndo ? 'pending' : 'done'} size={20} /></span>
      <span className="sw-bg sw-left" aria-hidden="true">
        <span className="near"><StatusIcon status={leftUndo ? 'pending' : 'missed'} size={20} /></span>
        {onFarLeft && <span className="far mono" style={{ fontSize: 11, gap: 4, alignItems: 'center' }}><Ic i={ArrowRight} />tmrw</span>}
      </span>
      {children}
    </li>
  );
}

/** A little burst on the ticked ring; a gold glow on the whole day when it was the last one. */
function celebrate(btn: HTMLElement, wholeDay: boolean) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const run = (el: Element | null, cls: string) => {
    if (!el) return;
    el.classList.remove(cls);
    void (el as HTMLElement).offsetWidth; // restart the animation
    el.classList.add(cls);
    el.addEventListener('animationend', () => el.classList.remove(cls), { once: true });
  };
  run(btn, 'burst');
  if (wholeDay) run(btn.closest('.day'), 'celebrate');
  navigator.vibrate?.(wholeDay ? [12, 60, 18] : 10);
}

/** Item text with its time pulled out into a small tag ("19:30") and how long it takes after it; amber if its time is over on today's card. */
function ItemText({ slot, dur, late }: { slot: Slot; dur: number; late: boolean }) {
  const t = timeOf(slot.text);
  return (
    <>
      <span className={`when${t ? '' : ' any'}${t && late && t.mins + dur < nowMins() ? ' late' : ''}`}>{t ? t.label : 'anytime'}</span>
      <span className="t">{t ? t.rest : slot.text || STATUS[slot.status].label}{dur > 0 && <>{'\u2002'}<span className="len">{durText(dur)}</span></>}</span>
    </>
  );
}

const LEGEND: [string, string][] = [['pending', 'to do'], ['done', 'done'], ['missed', 'missed']];
export function StatusLegend() {
  return (
    <div className="status-legend">
      {LEGEND.map(([k, l]) => <span key={k}><StatusIcon status={k as Status} size={15} />{l}</span>)}
    </div>
  );
}

function WeekStats({ s, days }: { s: State; days: string[] }) {
  const ds = days.map((d) => getDay(s, d));
  const items = ds.flatMap(planned);
  const done = items.filter(isDone).length;
  const perfect = ds.filter((d) => planned(d).length > 0 && planned(d).every(isDone)).length;
  const kgs = ds.map((d) => d.kg).filter((k): k is number => k != null);
  const avg = kgs.length ? kgs.reduce((a, b) => a + b, 0) / kgs.length : null;
  const skipped = ds.filter((d) => d.kgSkip && d.kg == null).length;
  const oncall = days.filter((d) => hasMark(s, 'oncall', d)).length;
  return (
    <div className="stats">
      <StreakTiles s={s} />
      <div className="stat"><div className="v">{done}<span className="faint">/{items.length}</span></div><div className="k">done this week</div></div>
      <div className="stat"><div className="v">{perfect}<span className="faint">/7</span></div><div className="k">perfect days</div></div>
      <div className="stat"><div className="v">{avg ? avg.toFixed(1) : '—'}</div><div className="k">avg kg{skipped ? ` · ${skipped} skipped` : ''}</div></div>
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
  const canPrev = mkey > monthKey(START);
  const swipe = useSwipe(() => setAnchor(addMonths(mkey, 1) + '-01'), () => canPrev && setAnchor(addMonths(mkey, -1) + '-01'));
  const [kgRange, setKgRange] = useKgRange();
  // 30-day window ends today, or at the end of the month you're looking at if that's earlier.
  const kgEnd = inMonth[inMonth.length - 1] < t ? inMonth[inMonth.length - 1] : t;

  const stats = useMemo(() => {
    const ds = inMonth.map((d) => getDay(s, d));
    const count = (k: MarkKind) => inMonth.filter((d) => hasMark(s, k, d)).length;
    return {
      off: count('off'), oncall: count('oncall'), holiday: count('holiday'),
      done: ds.flatMap(planned).filter(isDone).length,
      total: ds.flatMap(planned).length,
      perfect: ds.filter((d) => planned(d).length > 0 && planned(d).every(isDone)).length,
      kg: inMonth.map((d) => ({ d, kg: getDay(s, d).kg })).filter((x): x is { d: string; kg: number } => x.kg != null),
      away: [...new Set(ds.map((d) => d.loc).filter(Boolean))],
    };
  }, [s, mkey]);

  const onCell = (d: string) => {
    if (d < START) return;
    if (tapMode === 'open') onOpen(d);
    else toggleMark(tapMode, d);
  };

  return (
    <>
      <div className="cal-toolbar">
        <span className="cal-range">{fmtMonth(mkey)}</span>
        <div className="cal-nav">
          <button className="btn" disabled={!canPrev} onClick={() => setAnchor(addMonths(mkey, -1) + '-01')}><Ic i={ChevronLeft} />prev</button>
          <button className="btn accent" onClick={() => setAnchor(t)}>this month</button>
          <button className="btn" onClick={() => setAnchor(addMonths(mkey, 1) + '-01')}>next<Ic i={ChevronRight} /></button>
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
          const slots = planned(day);
          return (
            <button key={d} disabled={d < START} className={`mcell${d.startsWith(mkey) && d >= START ? '' : ' out'}${d === t ? ' today' : ''}${(['off', 'oncall', 'holiday'] as MarkKind[]).filter((k) => hasMark(s, k, d)).map((k) => ' m-' + k).join('')}`} onClick={() => onCell(d)}>
              <span className="marks">{(['off', 'oncall', 'holiday'] as MarkKind[]).filter((k) => hasMark(s, k, d)).map((k) => <i key={k} className={k} />)}</span>
              <span className="n">{dayNum(d)}</span>
              <span className="f"><Flag loc={day.loc} size="sm" /></span>
              {hasMark(s, 'oncall', d) && <i className="ping corner" aria-label="on call" />}
              {birthdaysOn(s, d).length > 0 && <span className="mbday" aria-label="birthday"><Ic i={Cake} /></span>}
              {slots.length > 0 && (
                <span className="mitems" aria-hidden="true">
                  {day.slots.filter((sl) => sl.text).sort((a, b) => (timeOf(a.text)?.mins ?? -1) - (timeOf(b.text)?.mins ?? -1))
                    .map((sl, i) => <span key={i} className={`mi s-${sl.status}`}>{sl.text}</span>)}
                </span>
              )}
              {slots.length > 0 && slots.every(isDone) ? (
                <span className="mcrown"><CrownIcon size={15} /></span>
              ) : (
                <span className="dots">
                  {slots.filter((sl) => sl.status !== 'free').slice(0, 6).map((sl, i) => <i key={i} className={`s-${sl.status}`} />)}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="legend">
        <span style={{ ['--c' as string]: 'var(--off)' }}><i />day off</span>
        <span style={{ ['--c' as string]: 'var(--oncall)' }}><i />on call</span>
        <span style={{ ['--c' as string]: 'var(--holiday)' }}><i />holiday</span>
        <span className="faint row" style={{ gap: 4 }}>dots = items by status · <CrownIcon size={11} /> = all done</span>
      </div>
      <StatusLegend />

      <MonthList mkey={mkey} s={s} onOpen={onOpen} />

      <div className="stats">
        <div className="stat"><div className="v">{stats.done}<span className="faint">/{stats.total}</span></div><div className="k">things done</div></div>
        <div className="stat"><div className="v">{stats.perfect}</div><div className="k">perfect days</div></div>
        <div className="stat"><div className="v">{stats.off}<span className="faint"> / {stats.holiday}</span></div><div className="k">days off / holidays</div></div>
        <div className="stat"><div className="v">{stats.oncall}</div><div className="k">on-call days</div></div>
      </div>

      <div className="spread" style={{ margin: '22px 0 10px' }}>
        <span className="section-title" style={{ margin: 0 }}>kg · {kgRange === '30d' ? `30 days to ${fmtShort(kgEnd)}` : fmtMonth(mkey)}</span>
        <KgRangeToggle value={kgRange} onChange={setKgRange} />
      </div>
      <div className="card"><KgSpark points={kgRange === '30d' ? kgSeries(s, addDays(kgEnd, -29), kgEnd) : stats.kg} goal={s.settings.kgGoal} /></div>

      <div className="row" style={{ marginTop: 14 }}>
        <button className="btn primary" onClick={() => onReview(mkey)}><Ic i={ChartColumn} />month review</button>
        <button className="btn" onClick={() => onWeek(inMonth.includes(t) ? t : mkey + '-01')}><Ic i={CalendarDaysIcon} />open as weeks</button>
        {stats.away.length > 0 && <span className="row faint mono" style={{ fontSize: 12, gap: 6 }}><Ic i={MapPin} />{stats.away.map((l) => <Flag key={l} loc={l} />)}</span>}
      </div>
    </>
  );
}

/** The month as a readable list: every day with plans, from today on (or the whole month when it's in the past). */
function MonthList({ mkey, s, onOpen }: { mkey: string; s: State; onOpen: (d: string) => void }) {
  const t = today();
  const days = monthGrid(mkey).filter((d) => d.startsWith(mkey) && d >= START);
  const from = mkey === monthKey(t) ? t : days[0];
  const shown = days.filter((d) => d >= from).filter((d) => planned(getDay(s, d)).length > 0 || birthdaysOn(s, d).length > 0 || MARKS.some((m) => hasMark(s, m.kind, d)));
  return (
    <>
      <div className="section-title">{mkey === monthKey(t) ? 'rest of the month' : 'this month'}</div>
      {shown.length === 0 ? <p className="faint mono" style={{ fontSize: 13 }}>nothing planned yet · tap a day to add</p> : (
        <ul className="mlist">
          {shown.map((d) => {
            const day = getDay(s, d);
            const items = day.slots.filter(isFilled);
            const marks = MARKS.filter((m) => hasMark(s, m.kind, d));
            return (
              <li key={d}>
                <button className={`mlist-day${d === t ? ' today' : ''}`} onClick={() => onOpen(d)}>
                  <span className="mlist-date"><span className="n">{dayNum(d)}</span><span className="dw">{d === t ? 'today' : dow(d)}</span><Flag loc={day.loc} size="sm" /></span>
                  <span className="mlist-items">
                    {marks.map((m) => <span key={m.kind} className={`tag ${m.kind}`}>{m.label}</span>)}
                    {birthdaysOn(s, d).map((b) => <span key={b.id} className="tag bday"><Ic i={Cake} />{b.name}</span>)}
                    {items.map((sl, i) => {
                      const tm = timeOf(sl.text);
                      return <span key={i} className={`mlist-item s-${sl.status}`}><span className="when">{tm?.label ?? ''}</span><span className="t">{tm ? tm.rest : sl.text}</span></span>;
                    })}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

export function StreakTiles({ s }: { s: State }) {
  const n = perfectStreak(s);
  return (
    <div className="stat streak" style={{ gridColumn: '1 / -1' }}>
      <div className="v streak-v">{n > 0 && <Ic i={Flame} className="flame" />}{n}</div>
      <div className="k">perfect days in a row · everything planned done (empty days don't break it)</div>
    </div>
  );
}

export type KgRange = '30d' | 'month';
/** Weight chart range, shared by Today and the month view; remembered on this device. Default: last 30 days. */
export function useKgRange() {
  const [r, setR] = useState<KgRange>(() => (localStorage.getItem('kgRange') as KgRange) || '30d');
  return [r, (v: KgRange) => { setR(v); localStorage.setItem('kgRange', v); }] as const;
}
export function KgRangeToggle({ value, onChange }: { value: KgRange; onChange: (v: KgRange) => void }) {
  return (
    <div className="seg seg-sm" role="group" aria-label="Weight range">
      <button className={value === '30d' ? 'on' : ''} onClick={() => onChange('30d')}>30 days</button>
      <button className={value === 'month' ? 'on' : ''} onClick={() => onChange('month')}>this month</button>
    </div>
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

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** How a day did: share of planned items that got done (past/today only). */
const dayLevel = (s: State, date: string, t: string) => {
  const sl = planned(getDay(s, date));
  if (date > t) return sl.length ? 'f' : 'e';
  if (!sl.length) return 'e';
  const r = sl.filter(isDone).length / sl.length;
  if (r === 0) return sl.some((x) => x.status === 'missed') ? 'x' : 'p';
  return r < 0.5 ? 'l1' : r < 0.8 ? 'l2' : r < 1 ? 'l3' : 'crown';
};

function Year({ year, setAnchor, onOpen, onMonth }: { year: number; setAnchor: (d: string) => void; onOpen: (d: string) => void; onMonth: (m: string) => void }) {
  const s = useApp();
  const t = today();
  const swipe = useSwipe(() => setAnchor(`${year + 1}-01-01`), () => year > Number(START.slice(0, 4)) && setAnchor(`${year - 1}-01-01`));
  const [posting, setPosting] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const savePoster = async () => {
    setPosting(true);
    try { await shareImage(await yearPoster(s, year), `agenda-${year}.png`); } finally { setPosting(false); }
  };

  const stats = useMemo(() => {
    let tracked = 0, perfect = 0, done = 0, total = 0, missed = 0, best = 0, cur = 0;
    for (let d = `${year}-01-01`; d <= `${year}-12-31` && d <= t; d = addDays(d, 1)) {
      const sl = planned(getDay(s, d));
      missed += sl.filter((x) => x.status === 'missed').length;
      if (!sl.length) continue;
      tracked++;
      const n = sl.filter(isDone).length;
      done += n; total += sl.length;
      if (n === sl.length) { perfect++; best = Math.max(best, ++cur); } else cur = 0;
    }
    return { tracked, perfect, pct: total ? Math.round((done / total) * 100) : 0, done, missed, best };
  }, [s, year, t]);

  return (
    <>
      <div className="cal-toolbar">
        <span className="cal-range">{year}</span>
        <div className="cal-nav">
          <button className="btn" disabled={year <= Number(START.slice(0, 4))} onClick={() => setAnchor(`${year - 1}-01-01`)}><Ic i={ChevronLeft} />{year - 1}</button>
          <button className="btn accent" onClick={() => setAnchor(t)}>this year</button>
          <button className="btn" onClick={() => setAnchor(`${year + 1}-01-01`)}>{year + 1}<Ic i={ChevronRight} /></button>
        </div>
      </div>

      <div className="year" key={year} {...swipe}>
        {MON.map((m, i) => {
          const mkey = `${year}-${String(i + 1).padStart(2, '0')}`;
          if (mkey < monthKey(START)) return null;
          const first = parse(mkey + '-01');
          const lead = (first.getDay() + 6) % 7;
          const n = daysInMonth(mkey);
          return (
            <div key={m} className="ymonth">
              <button className="yname" onClick={() => onMonth(mkey)}>{m}</button>
              <div className="ygrid">
                {Array.from({ length: lead }, (_, k) => <i key={'b' + k} className="yc blank" />)}
                {Array.from({ length: n }, (_, k) => {
                  const d = `${mkey}-${String(k + 1).padStart(2, '0')}`;
                  const lv = dayLevel(s, d, t);
                  return <button key={d} className={`yc ${lv}${d === t ? ' now' : ''}`} onClick={() => onOpen(d)} aria-label={d}>{lv === 'crown' && <CrownIcon size={8} className="ycrown" />}</button>;
                })}
              </div>
            </div>
          );
        })}
      </div>
      <div className="ylegend">
        <span>less</span><i className="yc p" /><i className="yc l1" /><i className="yc l2" /><i className="yc l3" /><span>more</span>
        <span style={{ marginLeft: 10 }}><i className="yc crown"><CrownIcon size={7} className="ycrown" /></i> all done</span>
        <span style={{ marginLeft: 10 }}><i className="yc x" /> missed</span>
        <span><i className="yc f" /> planned</span>
      </div>

      <div className="stats">
        <div className="stat"><div className="v">{stats.pct}%</div><div className="k">done · {stats.done} items</div></div>
        <div className="stat"><div className="v">{stats.perfect}</div><div className="k">perfect days · best run {stats.best}</div></div>
        <div className="stat"><div className="v">{stats.tracked}</div><div className="k">days tracked</div></div>
        <div className="stat"><div className="v">{stats.missed}</div><div className="k">missed</div></div>
      </div>
      <button className="btn poster-btn" onClick={() => setStatsOpen(true)}><Ic i={ChartColumn} />all stats</button>
      {statsOpen && <StatsView onClose={() => setStatsOpen(false)} />}
      <button className="btn poster-btn" disabled={posting} onClick={savePoster}><Ic i={ImageIcon} />{posting ? 'drawing…' : `share ${year} as a poster`}</button>
    </>
  );
}
