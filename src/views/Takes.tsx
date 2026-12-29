/** How long a thing takes: the picker (hours, then quarters of an hour) and the line that says what it overlaps. */
import { TriangleAlert } from 'lucide-react';
import { fmtShort } from '../dates';
import { Ic } from '../icons';
import { MINUTE_STEPS, type Overlap } from '../store';

const HOURS = Array.from({ length: 24 }, (_, h) => h);

/** Two plain selects, so a phone shows its own wheel. */
export function TakesPicker({ value, onChange }: { value: number; onChange: (mins: number) => void }) {
  const h = Math.floor(value / 60), m = value % 60;
  // a length that isn't in quarters (from somewhere else) is shown as it is until you pick another
  const steps = MINUTE_STEPS.includes(m) ? MINUTE_STEPS : [...MINUTE_STEPS, m].sort((a, b) => a - b);
  return (
    <span className="takes">
      <select className="input" value={h} aria-label="hours it takes" onChange={(e) => onChange(Number(e.target.value) * 60 + m)}>
        {HOURS.map((x) => <option key={x} value={x}>{x} h</option>)}
      </select>
      <select className="input" value={m} aria-label="minutes it takes" onChange={(e) => onChange(h * 60 + Number(e.target.value))}>
        {steps.map((x) => <option key={x} value={x}>{x} min</option>)}
      </select>
    </span>
  );
}

const name = (t: string) => (t.length > 34 ? `${t.slice(0, 33)}…` : t);
/** "“dentist”, 15:00 to 18:00", with its day when that is another one. */
export const overlapText = (o: Overlap, date: string) =>
  `“${name(o.text)}”, ${o.from === o.to ? `at ${o.from}` : `${o.from} to ${o.to}`}${o.date === date ? '' : ` on ${fmtShort(o.date)}`}`;

/** A heads-up, not a stop: the thing is saved either way. */
export function OverlapLine({ hits, date }: { hits: Overlap[]; date: string }) {
  return (
    <p className="slot-clash" role="status">
      <Ic i={TriangleAlert} />
      <span>overlaps {hits.map((o) => overlapText(o, date)).join(' and ')}</span>
    </p>
  );
}
