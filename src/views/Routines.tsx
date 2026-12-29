import { useState } from 'react';
import { addDays, fmtShort, today } from '../dates';
import { clearFutureRepeats, DEFAULT_DUR, durText, fillRecurring, mutate, REPEAT_AHEAD, uid, useApp, weekday } from '../store';
import type { Recurring } from '../types';
import { Sheet } from '../ui';
import { Ic, Plus, Trash2 } from '../icons';
import { Pause, Play, Repeat, Utensils } from 'lucide-react';
import { MealsEditor } from './Meals';
import { TakesPicker } from './Takes';

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** "Mon · Wed · Fri", "weekdays", "every day". */
export const daysTxt = (days: number[]) => {
  const d = [...days].sort();
  if (d.length === 7) return 'every day';
  if (d.join() === '0,1,2,3,4') return 'weekdays';
  if (d.join() === '5,6') return 'weekends';
  return d.map((x) => WEEKDAYS[x]).join(' · ');
};

export const newRule = (text = '', date = today(), dur = DEFAULT_DUR): Recurring =>
  ({ id: '', text, dur, days: [weekday(date)], from: date, until: null, paused: false, filledUntil: addDays(date, -1) });

/** Repeating items. (Day templates were removed: ask Nova to plan a day instead.) */
export function Routines({ onClose }: { onClose: () => void }) {
  const s = useApp();
  const [rule, setRule] = useState<Recurring | null>(null);
  return (
    <Sheet title="routines" onClose={onClose}>
      <div className="stack">
        <div className="section-title" style={{ marginTop: 0 }}><Ic i={Repeat} />repeating</div>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>Fills free slots up to {REPEAT_AHEAD / 7} weeks ahead. Delete one on a day and it stays deleted; editing a repeat updates the days still to do.</p>
        <div className="card lines">
          {s.recurring.length === 0 && <p className="empty" style={{ margin: '10px 0' }}>nothing repeats yet.</p>}
          {s.recurring.map((r) => (
            <button key={r.id} className={`line rule${r.paused ? ' paused' : ''}`} onClick={() => setRule(r)}>
              <span className="nm">{r.text}</span>
              <span className="amt">{r.paused ? <span className="tag warn"><Ic i={Pause} />paused</span> : <span className="tag info"><Ic i={Repeat} />{daysTxt(r.days)}</span>}</span>
              <span className="nt">{durText(r.dur ?? DEFAULT_DUR)}{r.until && `, until ${fmtShort(r.until)}`}</span>
            </button>
          ))}
        </div>
        <button className="btn accent" style={{ alignSelf: 'flex-start' }} onClick={() => setRule(newRule())}><Ic i={Plus} />repeat something</button>

        <p className="muted" style={{ margin: '6px 0 0', fontSize: 13 }}>Want a typical day filled in? Ask Nova: “plan a normal office Tuesday”.</p>

        <div className="section-title"><Ic i={Utensils} />meal windows</div>
        <MealsEditor />
      </div>
      {rule && <RepeatEditor rule={rule} onClose={() => setRule(null)} />}
    </Sheet>
  );
}

export function RepeatEditor({ rule, onClose }: { rule: Recurring; onClose: () => void }) {
  const [r, setR] = useState(rule);
  const toggleDay = (d: number) => setR({ ...r, days: r.days.includes(d) ? r.days.filter((x) => x !== d) : [...r.days, d].sort() });
  const save = () => {
    if (!r.text.trim() || !r.days.length) return onClose();
    const t = today();
    mutate((s) => {
      const clean = { ...r, text: r.text.trim() };
      if (!clean.id) s.recurring.push({ ...clean, id: uid(), filledUntil: addDays(t, -1) });
      else {
        const old = s.recurring.find((x) => x.id === clean.id);
        const changed = !old || old.text !== clean.text || old.days.join() !== clean.days.join() || old.until !== clean.until || old.from !== clean.from || old.paused !== clean.paused;
        if (changed) clearFutureRepeats(s, clean.id, t); // redo the days still to do
        else if (old.dur !== clean.dur) { // only the length: the same items stay, and one you deleted stays deleted
          for (const [date, d] of Object.entries(s.days)) if (date >= t) for (const sl of d.slots) if (sl.rid === clean.id && sl.status === 'pending') sl.dur = clean.dur;
        }
        s.recurring = s.recurring.map((x) => (x.id === clean.id ? { ...clean, filledUntil: changed ? addDays(t, -1) : x.filledUntil } : x));
      }
      fillRecurring(s, t);
    }, rule.id ? `repeat updated: ${r.text.trim()}` : `repeating ${daysTxt(r.days)}: ${r.text.trim()}`);
    onClose();
  };
  const del = () => {
    mutate((s) => { clearFutureRepeats(s, r.id); s.recurring = s.recurring.filter((x) => x.id !== r.id); }, `stopped repeating ${r.text}`);
    onClose();
  };
  return (
    <Sheet title={r.id ? 'edit repeat' : 'repeat something'} onClose={onClose} right={<button className="btn primary sm" onClick={save}>save</button>}>
      <div className="stack">
        <label className="field"><span className="label">what (add a time like 20:00 if it has one)</span>
          <input className="input" value={r.text} onChange={(e) => setR({ ...r, text: e.target.value })} placeholder="20:00 💪 workout" autoFocus={!r.text} />
        </label>
        <div className="field"><span className="label">takes</span><TakesPicker value={r.dur ?? DEFAULT_DUR} onChange={(dur) => setR({ ...r, dur })} /></div>
        <div className="field"><span className="label">on</span>
          <div className="row weekday-pick">
            {WEEKDAYS.map((w, i) => <button key={w} className={`chip${r.days.includes(i) ? ' on' : ''}`} onClick={() => toggleDay(i)}>{w}</button>)}
          </div>
          <div className="row" style={{ marginTop: 6 }}>
            <button className="btn sm" onClick={() => setR({ ...r, days: [0, 1, 2, 3, 4] })}>weekdays</button>
            <button className="btn sm" onClick={() => setR({ ...r, days: [5, 6] })}>weekends</button>
            <button className="btn sm" onClick={() => setR({ ...r, days: [0, 1, 2, 3, 4, 5, 6] })}>every day</button>
          </div>
        </div>
        <div className="grid2">
          <label className="field"><span className="label">from</span><input className="input" type="date" value={r.from} onChange={(e) => setR({ ...r, from: e.target.value || today() })} /></label>
          <label className="field"><span className="label">until (optional)</span><input className="input" type="date" value={r.until ?? ''} min={r.from} onChange={(e) => setR({ ...r, until: e.target.value || null })} /></label>
        </div>
        {r.id && (
          <button className="btn" onClick={() => setR({ ...r, paused: !r.paused })}>
            <Ic i={r.paused ? Play : Pause} />{r.paused ? 'resume' : 'pause (keeps it, stops filling new days)'}
          </button>
        )}
        {r.id && <button className="btn danger" onClick={del}><Ic i={Trash2} />stop repeating</button>}
      </div>
    </Sheet>
  );
}
