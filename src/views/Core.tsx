/** The top of Today: the core with the 24 hours around it, and the readouts from the rest of the app. */
import { useEffect, useRef, useState } from 'react';
import { arcsOf } from '../arcs';
import { addDays } from '../dates';
import { byTime, mealState, mins } from '../meals';
import { go } from '../nav';
import { CoreSphere, type CoreState } from '../nova/CoreSphere';
import { appsData, pulse } from '../remote';
import { clock, durOf, getDay, isFilled, nowMins, timeOf, type Timed } from '../store';
import type { State, Status } from '../types';
import { CrownIcon } from '../ui';
import { daypart } from './Hero';
import { MealStrip } from './Meals';

// ---------------------------------------------------------------- the clock

export function Clock() {
  const [now, set] = useState(() => new Date());
  useEffect(() => { const i = window.setInterval(() => set(new Date()), 1000); return () => clearInterval(i); }, []);
  const two = (n: number) => String(n).padStart(2, '0');
  return <time className="clock" aria-label={`${two(now.getHours())}:${two(now.getMinutes())}`}>{two(now.getHours())}:{two(now.getMinutes())}<span aria-hidden="true">{two(now.getSeconds())}</span></time>;
}

// ---------------------------------------------------------------- the core and its dial

const C = 200, R = 172;
/** Where a time sits on the dial: midnight at the bottom, noon overhead, the morning climbing on the left. */
const at = (m: number, r = R): [number, number] => {
  const a = Math.PI / 2 + (Math.min(1440, Math.max(0, m)) / 1440) * 2 * Math.PI;
  return [C + r * Math.cos(a), C + r * Math.sin(a)];
};
const xy = ([x, y]: [number, number]) => `${x.toFixed(1)} ${y.toFixed(1)}`;
const sweep = (a: number, b: number, r = R) => `M ${xy(at(a, r))} A ${r} ${r} 0 ${b - a > 720 ? 1 : 0} 1 ${xy(at(b, r))}`;

/** A band around the dial from one time to another, its ends pulled in a little so that two in a row stay two. */
const band = (from: number, to: number, r0: number, r1: number) => {
  const gap = Math.min(2.5, (to - from) / 5), a = from + gap, b = to - gap, big = b - a > 720 ? 1 : 0;
  return `M ${xy(at(a, r1))} A ${r1} ${r1} 0 ${big} 1 ${xy(at(b, r1))} L ${xy(at(b, r0))} A ${r0} ${r0} 0 ${big} 0 ${xy(at(a, r0))} Z`;
};
/** Where a lane of bands starts, and how wide it is. */
const LANE = 11, WIDE = 9, lane = (n: number) => R + 7 + n * LANE;

/**
 * Today at a glance. The dial is the day: what has passed is lit, the ember hand is now, the meal windows are the wide
 * stretches. Around it everything with a time is a band as long as it takes (filled when done, filling up while it is
 * on), two that share time in two lanes with the shared part in ember. What has no length is a mark at its hour. The core inside it is the state of
 * everything the app watches, said in words right above it.
 */
export function DayCore({ s, date, onOpen }: { s: State; date: string; onOpen: () => void }) {
  const [, tick] = useState(0);
  useEffect(() => { const i = window.setInterval(() => tick((x) => x + 1), 30_000); return () => clearInterval(i); }, []);
  const p = pulse.use(90_000).data;

  const slots = getDay(s, date).slots;
  const items = slots.filter(isFilled);
  const n = items.length, done = items.filter((x) => x.status === 'done').length;
  const left = items.filter((x) => x.status === 'pending').length;
  const all = n > 0 && done === n;
  const now = nowMins();
  const yesterday = addDays(date, -1);
  const arcs = arcsOf(slots, date, now, getDay(s, yesterday).slots, yesterday);
  // how far out the bands reach around a time of day (one lane at least), so what is drawn there stays clear of them
  const reach = (t: number, near = 0) => lane(arcs.reduce((n, a) => (a.from <= t + near && a.to >= t - near ? Math.max(n, a.lane + 1) : n), 1));
  const timed = slots.map((sl, i) => ({ sl, i, t: timeOf(sl.text), dur: durOf(sl, date) })).filter((x): x is { sl: (typeof items)[number]; i: number; t: Timed; dur: number } => isFilled(x.sl) && !!x.t).sort((a, b) => a.t.mins - b.t.mins);
  const next = timed.find((x) => x.sl.status === 'pending' && x.t.mins >= now);
  // under way: begun, and its time isn't up yet
  const on = timed.filter((x) => x.sl.status === 'pending' && x.t.mins <= now && x.t.mins + x.dur > now).pop();
  const late = timed.filter((x) => x.sl.status === 'pending' && x.t.mins + x.dur < now).pop();

  const headline = !n ? 'free day' : all ? 'all done' : left === 0 ? `${done} of ${n} done` : `${left} to go`;
  const diff = next ? next.t.mins - now : 0;
  const inTxt = diff < 1 ? 'now' : diff < 60 ? `in ${diff} min` : `in ${Math.floor(diff / 60)} h${diff % 60 ? ` ${diff % 60}` : ''}`;
  const sub = on ? <>now {on.t.rest} until <b>{clock(on.t.mins + on.dur)}</b>{next && next !== on && <span className="core-in">, then {next.t.label} {next.t.rest}</span>}</>
    : next ? <>next <b>{next.t.label}</b> {next.t.rest} <span className="core-in">{inTxt}</span></>
    : late ? <><b>{late.t.label}</b> {late.t.rest} has passed and is still open</>
    : left > 0 ? <>the rest has no set time</>
    : all ? <>every single one</>
    : !n ? <>five free slots</> : <>nothing left open</>;

  // one cell per slot, done first, then missed, then to do, then free
  const order: Record<Status, number> = { done: 0, missed: 1, pending: 2, free: 3 };
  const cells = slots.map((x) => (isFilled(x) ? x.status : 'free')).sort((a, b) => order[a] - order[b]);
  const meals = byTime(s.settings.meals);
  const eating = meals.find((m) => mealState(m, now) === 'now');

  // what the core shows, and the same thing in words
  const issues = p?.apps?.issues ?? [], mail = p?.mail?.needs ?? 0;
  const state: CoreState = { tone: issues.length ? 'trouble' : all ? 'complete' : 'clear', warm: mail ? Math.min(0.3, 0.08 + mail * 0.035) : 0, progress: n ? done / n : 0.5 };
  const says = issues.length > 1 ? `${issues.length} apps in trouble`
    : issues.length ? (issues[0].status === 'down' ? `${issues[0].name} is down` : `${issues[0].name}: deploy failed`)
    : mail ? `${mail} email${mail === 1 ? ' needs' : 's need'} you`
    : 'all clear';
  const tone = issues.length ? 'bad' : mail ? 'warm' : 'ok';

  // ticking something off sends a wave through the core
  const [beat, setBeat] = useState(0);
  const before = useRef({ date, done });
  useEffect(() => {
    if (before.current.date === date && done > before.current.done) setBeat((b) => b + 1);
    before.current = { date, done };
  }, [date, done]);

  // the next thing's time stands outside the bands
  const label = next ? at(next.t.mins, reach(next.t.mins, 40) + 8) : null;
  const side = !label || Math.abs(label[0] - C) < 70 ? 'middle' : label[0] > C ? 'start' : 'end';
  return (
    <>
      <div className={`core tone-${state.tone} dp-${daypart()}`}>
        <div className="core-floor" aria-hidden="true"><i /></div>
        {tone === 'ok'
          ? <span className="core-says ok"><i />{says}</span>
          : <button className={`core-says ${tone}`} onClick={() => go(tone === 'bad' ? 'apps' : 'inbox')}><i />{says}</button>}
        <button className={`core-hit${all ? ' complete' : ''}`} onClick={onOpen} aria-label={`Today: ${headline}.${eating ? ` The ${eating.name} window is open until ${eating.to}.` : ''} Open the day.`}>
          <span className="core-stage">
            <CoreSphere state={state} beat={beat} />
            <svg viewBox="0 0 400 400" className="dial" aria-hidden="true">
              <circle cx={C} cy={C} r={R + 13} className="dial-reel" />
              <circle cx={C} cy={C} r={R} className="dial-track" />
              {meals.map((m) => <path key={m.id} d={sweep(mins(m.from), mins(m.to))} className={`dial-meal ${mealState(m, now)}`} />)}
              {now > 0 && <path d={sweep(0, now)} className="dial-gone" />}
              {Array.from({ length: 48 }, (_, k) => {
                const big = k % 12 === 0, [x1, y1] = at(k * 30, R - 7), [x2, y2] = at(k * 30, R - (big ? 17 : k % 2 ? 10 : 13));
                return <line key={k} x1={x1} y1={y1} x2={x2} y2={y2} className={`dial-tick${big ? ' big' : ''}`} />;
              })}
              {[0, 6, 12, 18].map((h) => { const [x, y] = at(h * 60, R - 27); return <text key={h} x={x} y={y + 4} className="dial-hour">{String(h).padStart(2, '0')}</text>; })}
              {arcs.map((a, k) => {
                const r0 = lane(a.lane), r1 = r0 + WIDE;
                return (
                  <g key={a.i} className={`arc ${a.state}`} style={{ ['--k' as string]: k }}>
                    <path d={band(a.from, a.to, r0, r1)} className="arc-band" />
                    {a.state === 'now' && now - a.from > 4 && <path d={band(a.from, now, r0, r1)} className="arc-gone" />}
                    {a.shared.map(([x, y]) => <path key={x} d={band(x, y, r0, r1)} className="arc-shared" />)}
                  </g>
                );
              })}
              {timed.filter((x) => !x.dur || x.sl.status === 'missed').map(({ sl, i, t, dur }) => {
                const [x, y] = at(t.mins);
                const cls = sl.status === 'done' ? 'done' : sl.status === 'missed' ? 'missed' : (on ? t === on.t : next && t === next.t) ? 'next' : t.mins + dur < now ? 'late' : 'todo';
                return <rect key={i} x={x - 6} y={y - 6} width={12} height={12} transform={`rotate(45 ${x.toFixed(1)} ${y.toFixed(1)})`} className={`dial-item ${cls}`} />;
              })}
              <line x1={at(now, R - 20)[0]} y1={at(now, R - 20)[1]} x2={at(now, reach(now) + 2)[0]} y2={at(now, reach(now) + 2)[1]} className="dial-now" />
              {label && next && <text x={label[0]} y={label[1] + (side === 'middle' && label[1] < C ? 0 : 5)} textAnchor={side} className="dial-next">{next.t.label}</text>}
            </svg>
          </span>
          <span className="core-head">{all && <CrownIcon size={34} />}{headline}</span>
          <span className="core-sub">{sub}</span>
          <span className="cells" aria-hidden="true">{cells.map((st, i) => <i key={i} className={`s-${st}`} />)}</span>
        </button>
      </div>
      <MealStrip meals={meals} />
    </>
  );
}

// ---------------------------------------------------------------- the readouts

/** The last two weeks, your apps and your inbox, each as one number and a line of evidence. Tap one to go there. */
export function Readouts({ s, date }: { s: State; date: string }) {
  const p = pulse.use(90_000).data;
  const apps = appsData.use(120_000).data?.apps.filter((a) => !a.hidden) ?? [];
  const days = Array.from({ length: 14 }, (_, i) => {
    const d = addDays(date, i - 13);
    const items = getDay(s, d).slots.filter(isFilled);
    return { d, n: items.length, done: items.filter((x) => x.status === 'done').length };
  });
  const total = days.reduce((a, x) => a + x.done, 0);
  // a half hour is bad when any app was down in it
  const bars = Array.from({ length: 48 }, (_, i) => {
    const seen = apps.map((a) => a.bars?.[i]).filter((b) => b === 0 || b === 1);
    return !seen.length ? '' : seen.includes(0) ? 'bad' : 'ok';
  });
  return (
    <div className="readouts">
      <button className="readout" onClick={() => go('cal')}>
        <span className="label">done, last 14 days</span>
        <span className="readout-n">{total}</span>
        <span className="days14" aria-hidden="true">{days.map((x) => <i key={x.d} className={x.n && x.done === x.n ? 'all' : ''} style={{ ['--h' as string]: x.done / 5 }}><b /></i>)}</span>
      </button>
      {p?.apps && p.apps.total > 0 && (
        <button className="readout" onClick={() => go('apps')}>
          <span className="label">apps live</span>
          <span className={`readout-n ${p.apps.issues.length ? 'bad' : 'ok'}`}>{p.apps.live}<small>/{p.apps.total}</small></span>
          {bars.some(Boolean) && <span className="ticks" aria-hidden="true">{bars.map((b, i) => <i key={i} className={b} />)}</span>}
        </button>
      )}
      {p?.mail && (
        <button className="readout" onClick={() => go('inbox')}>
          <span className="label">emails that need you</span>
          <span className={`readout-n ${p.mail.needs ? 'warm' : ''}`}>{p.mail.needs}</span>
          <span className="hint">{p.mail.unread} unread</span>
        </button>
      )}
    </div>
  );
}
