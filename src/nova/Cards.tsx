/** Answers as pictures: small live cards Nova can put in the conversation (show_card). */
import { addDays, today } from '../dates';
import { getDay, isFilled, useApp } from '../store';
import { DayRing } from '../views/Hero';
import type { Status } from '../types';

export type CardSpec = { kind: 'week' | 'money' | 'goals'; from?: string };
export const CARD_KINDS = ['week', 'money', 'goals'] as const;

const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const eur = (n: number) => `€${Math.round(n).toLocaleString('en-GB')}`;

export function NovaCardView({ spec }: { spec: CardSpec }) {
  if (spec.kind === 'week') return <WeekStrip from={spec.from} />;
  if (spec.kind === 'money') return <MoneyCard />;
  return <GoalsCard />;
}

/** Seven days as rings: how full each day is and how much got done. */
function WeekStrip({ from }: { from?: string }) {
  const s = useApp();
  const start = from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : today();
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  return (
    <div className="nova-viz week-strip">
      {days.map((d) => {
        const sl = getDay(s, d).slots.filter(isFilled);
        const order: Record<Status, number> = { done: 0, missed: 1, pending: 2, free: 3 };
        const st = sl.map((x) => x.status).sort((a, b) => order[a] - order[b]);
        const wd = DOW[(new Date(d + 'T12:00:00').getDay() + 6) % 7];
        return (
          <div key={d} className={`ws-day${d === today() ? ' now' : ''}`} title={sl.map((x) => x.text).join(' · ') || 'free'}>
            <span className="mono">{wd}</span>
            <DayRing statuses={st} size={38} />
            <span className="mono faint">{Number(d.slice(8))}</span>
          </div>
        );
      })}
    </div>
  );
}

/** This month: money in and out, and where the salary goes. */
function MoneyCard() {
  const s = useApp();
  const m = today().slice(0, 7);
  const tx = s.transactions.filter((x) => x.date.startsWith(m));
  const inn = tx.filter((x) => x.kind === 'in').reduce((a, x) => a + x.amount, 0);
  const out = tx.filter((x) => x.kind === 'out').reduce((a, x) => a + x.amount, 0);
  const groups = s.budget.groups.map((g) => ({ name: g.name, sum: g.items.reduce((a, x) => a + (Number(x.amount) || 0), 0) })).filter((g) => g.sum > 0);
  const max = Math.max(1, s.budget.salary, ...groups.map((g) => g.sum));
  return (
    <div className="nova-viz money-viz">
      <div className="mv-top">
        <div><span className="mono faint">in this month</span><b>{eur(inn)}</b></div>
        <div><span className="mono faint">out this month</span><b>{eur(out)}</b></div>
        {s.budget.salary > 0 && <div><span className="mono faint">salary</span><b>{eur(s.budget.salary)}</b></div>}
      </div>
      {groups.map((g) => (
        <div key={g.name} className="mv-row">
          <span>{g.name}</span>
          <span className="mv-bar"><span style={{ width: `${(100 * g.sum) / max}%` }} /></span>
          <span className="mono">{eur(g.sum)}</span>
        </div>
      ))}
    </div>
  );
}

/** Open goals with how far along they are. */
function GoalsCard() {
  const s = useApp();
  const open = s.goals.filter((g) => g.status !== 'done').sort((a, b) => (a.target || '9').localeCompare(b.target || '9')).slice(0, 8);
  const done = s.goals.length - s.goals.filter((g) => g.status !== 'done').length;
  return (
    <div className="nova-viz goals-viz">
      {open.map((g) => (
        <div key={g.id} className="gv-row">
          <span className={`gv-dot ${g.status}`} />
          <span className="gv-title">{g.title}</span>
          <span className="mono faint">{g.target}</span>
        </div>
      ))}
      <span className="mono faint">{done} done · {open.length} open</span>
    </div>
  );
}
