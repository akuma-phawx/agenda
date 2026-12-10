import { useState } from 'react';
import { achievements, type Badge } from '../achievements';
import { dow, fmtLong } from '../dates';
import { getDay, isFilled } from '../store';
import type { State, Status } from '../types';
import { CrownIcon, Sheet } from '../ui';
import { ChevronRight, Ic } from '../icons';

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

/** Top of Today: the ring, how the day is going, tinted by the time of day. */
export function DayHero({ s, date, extra }: { s: State; date: string; extra?: React.ReactNode }) {
  const slots = getDay(s, date).slots.filter(isFilled);
  // done first, then missed, then to do: the ring fills up clockwise
  const order: Record<Status, number> = { done: 0, missed: 1, pending: 2, free: 3 };
  const statuses = slots.map((x) => x.status).sort((a, b) => order[a] - order[b]);
  const n = statuses.length, done = statuses.filter((x) => x === 'done').length;
  const left = statuses.filter((x) => x === 'pending').length;
  const part = daypart();
  const headline = !n ? 'nothing planned yet' : done === n ? 'all done' : left === 0 ? `${done} of ${n} done` : `${left} to go`;

  return (
    <section className={`hero dp-${part}${n && done === n ? ' complete' : ''}`}>
      <div className="hero-ring">
        <DayRing statuses={statuses} />
        <span className="hero-count">{n && done === n ? <CrownIcon size={26} /> : n ? <span><b>{done}</b>/{n}</span> : '—'}</span>
      </div>
      <div className="hero-text">
        <span className="hero-part">{dow(date).toLowerCase()} {part}</span>
        <span className="hero-head">{headline}</span>
        <span className="hero-sub">{fmtLong(date)}{extra}</span>
      </div>
    </section>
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
