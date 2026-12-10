import { addDays, dow, fmtShort, today } from '../dates';
import { getDay, hasMark, isDone, mutate, planned, unfinished, useApp, weekday, emptySlot, isFilled } from '../store';
import { birthdaysOn } from '../birthdays';
import type { State } from '../types';
import { CrownIcon, Sheet, useToast } from '../ui';
import { Flag, countryName } from '../flags';
import { ArrowRight, Cake, Check, ChevronRight, Ic, MARK_ICON, Plane } from '../icons';
import { CalendarRange } from 'lucide-react';

/** Which week to review: on Sunday this one, on Monday the one that just ended. Other days: none. */
export const reviewWeekForToday = (t = today()) => {
  const wd = weekday(t);
  if (wd === 6) return addDays(t, -6);
  if (wd === 0) return addDays(t, -7);
  return null;
};

export function weekReview(s: State, monday: string, t = today()) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const past = days.filter((d) => d <= t);
  const items = past.flatMap((d) => planned(getDay(s, d)));
  const perfect = past.filter((d) => { const p = planned(getDay(s, d)); return p.length > 0 && p.every(isDone); }).length;
  const best = past.map((d) => ({ d, n: planned(getDay(s, d)).filter(isDone).length })).sort((a, b) => b.n - a.n)[0];
  const kg = past.map((d) => getDay(s, d).kg).filter((x): x is number => x != null);
  const places = [...new Set(past.map((d) => getDay(s, d).loc).filter(Boolean))];
  const open = past.flatMap((d) => unfinished(s, d).map((i) => ({ d, i, text: getDay(s, d).slots[i].text })));
  // the week after
  const next = Array.from({ length: 7 }, (_, i) => addDays(monday, 7 + i));
  const ahead = {
    planned: next.reduce((a, d) => a + planned(getDay(s, d)).length, 0),
    oncall: next.filter((d) => hasMark(s, 'oncall', d)).length,
    off: next.filter((d) => hasMark(s, 'off', d) || hasMark(s, 'holiday', d)).length,
    birthdays: next.flatMap((d) => birthdaysOn(s, d).map((b) => ({ b, d }))),
    trips: s.travel.trips.filter((x) => x.from >= next[0] && x.from <= next[6]),
  };
  return {
    days, done: items.filter(isDone).length, total: items.length, missed: items.filter((x) => x.status === 'missed').length,
    perfect, best: best && best.n > 0 ? best : null, kgDelta: kg.length > 1 ? kg[kg.length - 1] - kg[0] : null, places, open, ahead,
  };
}

export function WeekReviewCard({ s, monday, onOpen }: { s: State; monday: string; onOpen: () => void }) {
  const r = weekReview(s, monday);
  if (!r.total) return null;
  return (
    <button className="card review-card" onClick={onOpen}>
      <span className="spread"><span className="label"><Ic i={CalendarRange} />your week · {fmtShort(monday)} – {fmtShort(addDays(monday, 6))}</span><span className="mono ico-line" style={{ color: 'var(--accent)', fontSize: 12, gap: 2 }}>open<Ic i={ChevronRight} /></span></span>
      <span className="mono" style={{ fontSize: 13 }}>{Math.round((r.done / r.total) * 100)}% done · {r.done}/{r.total} things · {r.perfect} perfect {r.perfect === 1 ? 'day' : 'days'}{r.open.length ? ` · ${r.open.length} unfinished` : ''}</span>
    </button>
  );
}

export function WeekReview({ monday, onClose }: { monday: string; onClose: () => void }) {
  const s = useApp();
  const r = weekReview(s, monday);
  const [toast, show] = useToast();
  const pct = r.total ? Math.round((r.done / r.total) * 100) : 0;

  /** Each unfinished item to the same weekday next week (first free slot there). */
  const moveAll = () => {
    let moved = 0, full = 0;
    mutate((st) => {
      const nextSunday = addDays(monday, 13);
      for (const { d, i } of r.open) {
        const src = st.days[d];
        if (!src) continue;
        // same weekday next week, or the first day after it (up to next Sunday) that has room
        let to = addDays(d, 7);
        while (to <= nextSunday && getDay(st, to).slots.every(isFilled)) to = addDays(to, 1);
        if (to > nextSunday) { full++; continue; }
        const dst = st.days[to] ?? getDay(st, to);
        const j = dst.slots.findIndex((x) => !isFilled(x));
        dst.slots[j] = { text: src.slots[i].text, status: 'pending' };
        src.slots[i] = emptySlot();
        st.days[to] = dst;
        moved++;
      }
    }, `moved ${r.open.length} unfinished to next week`);
    show(full ? `${moved} moved · ${full} didn't fit` : `${moved} moved to next week`);
  };

  return (
    <Sheet title={<span className="mono ico-line" style={{ fontSize: 15 }}><Ic i={CalendarRange} />week of {fmtShort(monday)}</span>} onClose={onClose}>
      <div className="stack">
        <div className="week-strip">
          {r.days.map((d) => {
            const p = planned(getDay(s, d));
            const done = p.filter(isDone).length;
            const all = p.length > 0 && done === p.length;
            return (
              <span key={d} className={`ws-day${all ? ' all' : ''}${d > today() ? ' future' : ''}`}>
                <span className="ws-dow">{dow(d).slice(0, 2)}</span>
                <span className="ws-bar"><i style={{ height: `${p.length ? (done / p.length) * 100 : 0}%` }} /></span>
                <span className="ws-n">{all ? <CrownIcon size={11} /> : p.length ? `${done}/${p.length}` : '·'}</span>
              </span>
            );
          })}
        </div>
        <div className="stats">
          <div className="stat"><div className="v">{pct}%</div><div className="k">{r.done} of {r.total} done</div></div>
          <div className="stat"><div className="v">{r.perfect}</div><div className="k">perfect days</div></div>
          {r.best && <div className="stat"><div className="v">{dow(r.best.d)}</div><div className="k">best day · {r.best.n} done</div></div>}
          {r.kgDelta != null && <div className="stat"><div className="v">{r.kgDelta >= 0 ? '+' : ''}{r.kgDelta.toFixed(1)}</div><div className="k">kg this week</div></div>}
        </div>
        {r.places.length > 0 && <div className="row" style={{ gap: 10 }}>{r.places.map((l) => <span key={l} className="ico-line"><Flag loc={l} />{countryName(l)}</span>)}</div>}

        {r.open.length > 0 && (
          <div className="card stack">
            <span className="label" style={{ color: 'var(--holiday)' }}>{r.open.length} unfinished</span>
            {r.open.slice(0, 6).map((x) => <span key={x.d + x.i} className="mono" style={{ fontSize: 13 }}><span className="faint">{dow(x.d)}</span> {x.text}</span>)}
            <button className="btn accent" style={{ alignSelf: 'flex-start' }} onClick={moveAll}><Ic i={ArrowRight} />move them to next week</button>
          </div>
        )}

        <div className="section-title">next week</div>
        <div className="card lines">
          <div className="line"><span className="nm">planned so far</span><span className="amt mono">{r.ahead.planned}</span></div>
          {r.ahead.oncall > 0 && <div className="line"><span className="nm ico-line"><Ic i={MARK_ICON.oncall} />on call</span><span className="amt"><span className="tag bad">{r.ahead.oncall}d</span></span></div>}
          {r.ahead.off > 0 && <div className="line"><span className="nm ico-line"><Ic i={MARK_ICON.off} />days off</span><span className="amt"><span className="tag ok">{r.ahead.off}d</span></span></div>}
          {r.ahead.trips.map((x) => <div key={x.id} className="line"><span className="nm ico-line"><Ic i={Plane} />{x.cities || countryName(x.country)}</span><span className="amt"><span className="tag info">{dow(x.from)}</span></span></div>)}
          {r.ahead.birthdays.map(({ b, d }) => <div key={b.id} className="line"><span className="nm ico-line"><Ic i={Cake} />{b.name}</span><span className="amt"><span className="tag bday">{dow(d)}</span></span></div>)}
          {r.ahead.planned === 0 && <div className="line"><span className="nm faint">nothing planned yet: a good moment to plan the week</span></div>}
        </div>
        {r.open.length === 0 && r.total > 0 && <span className="tag ok" style={{ alignSelf: 'flex-start' }}><Ic i={Check} />nothing left unfinished</span>}
      </div>
      {toast}
    </Sheet>
  );
}
