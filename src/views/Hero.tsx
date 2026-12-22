import { useEffect, useState } from 'react';
import { achievements, type Badge } from '../achievements';
import { byTime, mealState, mins } from '../meals';
import { getDay, isFilled, nowMins, timeOf, type Timed } from '../store';
import type { State, Status } from '../types';
import { CrownIcon, Sheet } from '../ui';
import { ChevronRight, Ic } from '../icons';
import { MealStrip } from './Meals';

/** Part of the day, for the tint and the label. */
export const daypart = (h = new Date().getHours()) =>
  h < 5 ? 'night' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : h < 21 ? 'evening' : 'night';

const C = 50, R = 40;
function arc(a0: number, a1: number) {
  const p = (a: number) => [C + R * Math.cos((a * Math.PI) / 180), C + R * Math.sin((a * Math.PI) / 180)];
  const [x0, y0] = p(a0), [x1, y1] = p(a1);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${R} ${R} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

/** The app icon's ring, live: one segment per planned thing, lit when done, gold when the day is complete. */
export function DayRing({ statuses, size = 96 }: { statuses: Status[]; size?: number }) {
  const n = statuses.length;
  const done = statuses.filter((x) => x === 'done').length;
  const all = n > 0 && done === n;
  const gap = n > 1 ? 22 : 0;
  return (
    <svg className={`day-ring${all ? ' all' : ''}`} viewBox="0 0 100 100" width={size} height={size} role="img" aria-label={n ? `${done} of ${n} done` : 'nothing planned'}>
      {n === 0 && <circle cx={C} cy={C} r={R} className="seg empty" />}
      {n === 1 && <circle cx={C} cy={C} r={R} className={`seg s-${statuses[0]}`} />}
      {n > 1 && statuses.map((st, i) => {
        const a0 = -90 + (i * 360) / n + gap / 2;
        return <path key={i} d={arc(a0, a0 + 360 / n - gap)} className={`seg s-${st}`} />;
      })}
    </svg>
  );
}

// ---------------------------------------------------------------- the day arc

const AW = 340, AH = 178, ACX = 170, ACY = 160, AR = 140;
/** Where a time of day sits on the arc: midnight at the left horizon, noon overhead, midnight again on the right. */
const arcAt = (mins: number, r = AR): [number, number] => {
  const a = Math.PI * (1 - Math.min(1440, Math.max(0, mins)) / 1440);
  return [ACX + r * Math.cos(a), ACY - r * Math.sin(a)];
};
const xy = ([x, y]: [number, number]) => `${x.toFixed(1)} ${y.toFixed(1)}`;

/**
 * Today as a sky: the day rises on the left and sets on the right, "now" travels along it, and everything with a
 * time is a star at its hour (lit when done). The meal windows are the wider stretches of the track, lit while one
 * is open. Under it, the day in words and the five slots as pips, then the meal windows by name.
 */
export function DayArc({ s, date, onOpen }: { s: State; date: string; onOpen: () => void }) {
  const [, tick] = useState(0);
  useEffect(() => { const i = window.setInterval(() => tick((x) => x + 1), 30_000); return () => clearInterval(i); }, []);
  const slots = getDay(s, date).slots;
  const items = slots.filter(isFilled);
  const n = items.length, done = items.filter((x) => x.status === 'done').length;
  const left = items.filter((x) => x.status === 'pending').length;
  const all = n > 0 && done === n;
  const now = nowMins();
  const timed = items.map((sl) => ({ sl, t: timeOf(sl.text) })).filter((x): x is { sl: (typeof items)[number]; t: Timed } => !!x.t).sort((a, b) => a.t.mins - b.t.mins);
  const next = timed.find((x) => x.sl.status === 'pending' && x.t.mins >= now);
  const late = timed.filter((x) => x.sl.status === 'pending' && x.t.mins < now).pop();

  const headline = !n ? 'free day' : all ? 'all done' : left === 0 ? `${done} of ${n} done` : `${left} to go`;
  const diff = next ? next.t.mins - now : 0;
  const inTxt = diff < 1 ? 'now' : diff < 60 ? `in ${diff} min` : `in ${Math.floor(diff / 60)} h${diff % 60 ? ` ${diff % 60}` : ''}`;
  const sub = next ? <>next <b>{next.t.label}</b> {next.t.rest} <span className="arc-in">{inTxt}</span></>
    : late ? <><b>{late.t.label}</b> {late.t.rest} has passed and is still open</>
    : left > 0 ? <>the rest has no set time</>
    : all ? <>every single one</>
    : !n ? <>five free slots</> : <>nothing left open</>;

  // one pip per slot, done first, then missed, then to do, then free
  const order: Record<Status, number> = { done: 0, missed: 1, pending: 2, free: 3 };
  const pips = slots.map((x) => (isFilled(x) ? x.status : 'free')).sort((a, b) => order[a] - order[b]);
  const [nx, ny] = arcAt(now);
  const meals = byTime(s.settings.meals);
  const eating = meals.find((m) => mealState(m, now) === 'now');
  const labelAt = next ? arcAt(next.t.mins, AR + 17) : null;

  return (
    <>
    <button className={`arc${all ? ' complete' : ''} dp-${daypart()}`} onClick={onOpen} aria-label={`Today: ${headline}.${eating ? ` The ${eating.name} window is open until ${eating.to}.` : ''} Open the day.`}>
      <svg viewBox={`0 0 ${AW} ${AH}`} className="arc-svg" aria-hidden="true">
        <path d={`M ${xy(arcAt(0))} A ${AR} ${AR} 0 0 1 ${xy(arcAt(1440))}`} className="arc-track" />
        {meals.map((m) => <path key={m.id} d={`M ${xy(arcAt(mins(m.from)))} A ${AR} ${AR} 0 0 1 ${xy(arcAt(mins(m.to)))}`} className={`arc-meal ${mealState(m, now)}`} />)}
        <path d={`M ${xy(arcAt(0))} A ${AR} ${AR} 0 0 1 ${xy([nx, ny])}`} className="arc-gone" />
        {Array.from({ length: 23 }, (_, k) => {
          const h = k + 1, big = h % 6 === 0;
          return <line key={h} x1={arcAt(h * 60, AR - 6)[0]} y1={arcAt(h * 60, AR - 6)[1]} x2={arcAt(h * 60, AR - (big ? 13 : 9))[0]} y2={arcAt(h * 60, AR - (big ? 13 : 9))[1]} className={`arc-tick${big ? ' big' : ''}`} />;
        })}
        {[6, 12, 18].map((h) => <text key={h} x={arcAt(h * 60, AR - 25)[0]} y={arcAt(h * 60, AR - 25)[1] + 3.5} className="arc-hour">{String(h).padStart(2, '0')}</text>)}
        <line x1={8} y1={ACY} x2={AW - 8} y2={ACY} className="arc-horizon" />
        {timed.map(({ sl, t }, i) => {
          const [x, y] = arcAt(t.mins);
          const cls = sl.status === 'done' ? 'done' : sl.status === 'missed' ? 'missed' : next && t === next.t ? 'next' : t.mins < now ? 'late' : 'todo';
          return <circle key={i} cx={x} cy={y} r={cls === 'next' ? 6 : 5} className={`arc-star ${cls}`} />;
        })}
        <circle cx={nx} cy={ny} r={9} className="arc-now-glow" />
        <circle cx={nx} cy={ny} r={3.6} className="arc-now" />
        {labelAt && next && <text x={Math.min(AW - 18, Math.max(18, labelAt[0]))} y={labelAt[1] + 3.5} className="arc-next-label">{next.t.label}</text>}
      </svg>
      <span className="arc-text">
        <span className={`arc-head${headline.length > 8 ? ' mid' : ''}`}>{all && <CrownIcon size={22} />}{headline}</span>
        <span className="arc-sub">{sub}</span>
        <span className="pips" aria-hidden="true">{pips.map((st, i) => <i key={i} className={`s-${st}`} />)}</span>
      </span>
    </button>
    <MealStrip meals={meals} />
    </>
  );
}

/** Earned badges, with the closest one to earn next. Tap for all of them. */
export function AchievementsCard({ s }: { s: State }) {
  const [open, setOpen] = useState(false);
  const all = achievements(s);
  const got = all.filter((b) => b.got);
  const next = all.filter((b) => !b.got).sort((a, b) => b.n / b.goal - a.n / a.goal)[0];
  return (
    <>
      <button className="card ach-card" onClick={() => setOpen(true)}>
        <span className="spread">
          <span className="label">achievements · {got.length}/{all.length}</span>
          <Ic i={ChevronRight} className="faint" />
        </span>
        <span className="ach-row">
          {all.map((b) => <BadgeDot key={b.id} b={b} />)}
        </span>
        {next && (
          <span className="ach-next">
            <span>next: <b>{next.label}</b>, {next.how}</span>
            <span className="ach-bar"><i style={{ width: `${(next.n / next.goal) * 100}%` }} /></span>
          </span>
        )}
      </button>
      {open && (
        <Sheet title="achievements" onClose={() => setOpen(false)}>
          <div className="ach-list">
            {all.map((b) => (
              <div key={b.id} className={`ach-item${b.got ? ' got' : ''}`}>
                <BadgeDot b={b} big />
                <span className="ach-txt"><b>{b.label}</b><span>{b.how}</span></span>
                <span className={`tag${b.got ? ' ok' : ''}`}>{b.got ? 'earned' : `${b.n}/${b.goal}`}</span>
              </div>
            ))}
          </div>
        </Sheet>
      )}
    </>
  );
}

const BadgeDot = ({ b, big }: { b: Badge; big?: boolean }) => (
  <span className={`badge${b.got ? ' got' : ''}${big ? ' big' : ''}`} title={`${b.label}: ${b.how}`}>
    <Ic i={b.icon} />
  </span>
);
