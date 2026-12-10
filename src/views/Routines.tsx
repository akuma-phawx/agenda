import { useState } from 'react';
import { addDays, fmtShort, today } from '../dates';
import { clearFutureRepeats, fillRecurring, isFilled, mutate, REPEAT_AHEAD, uid, useApp, weekday } from '../store';
import type { Recurring, Template } from '../types';
import { Sheet } from '../ui';
import { Ic, Plus, Trash2 } from '../icons';
import { LayoutTemplate, Pause, Play, Repeat } from 'lucide-react';

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** "Mon · Wed · Fri", "weekdays", "every day". */
export const daysTxt = (days: number[]) => {
  const d = [...days].sort();
  if (d.length === 7) return 'every day';
  if (d.join() === '0,1,2,3,4') return 'weekdays';
  if (d.join() === '5,6') return 'weekends';
  return d.map((x) => WEEKDAYS[x]).join(' · ');
};

export const newRule = (text = '', date = today()): Recurring =>
  ({ id: '', text, days: [weekday(date)], from: date, until: null, paused: false, filledUntil: addDays(date, -1) });

/** Repeating items and day templates in one place. */
export function Routines({ onClose }: { onClose: () => void }) {
  const s = useApp();
  const [rule, setRule] = useState<Recurring | null>(null);
  const [tpl, setTpl] = useState<Template | null>(null);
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
              {r.until && <span className="nt">until {fmtShort(r.until)}</span>}
            </button>
          ))}
        </div>
        <button className="btn accent" style={{ alignSelf: 'flex-start' }} onClick={() => setRule(newRule())}><Ic i={Plus} />repeat something</button>

        <div className="section-title"><Ic i={LayoutTemplate} />day templates</div>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>A typical day in one tap: apply one from a day's editor. Save any day as a template from there too.</p>
        <div className="card lines">
          {s.templates.length === 0 && <p className="empty" style={{ margin: '10px 0' }}>no templates yet.</p>}
          {s.templates.map((t) => (
            <button key={t.id} className="line rule" onClick={() => setTpl(t)}>
              <span className="nm">{t.name}</span>
              <span className="amt mono faint" style={{ fontSize: 12 }}>{t.items.length} things</span>
              <span className="nt">{t.items.join(' · ')}</span>
            </button>
          ))}
        </div>
        <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => setTpl({ id: '', name: '', items: [''] })}><Ic i={Plus} />template</button>
      </div>
      {rule && <RepeatEditor rule={rule} onClose={() => setRule(null)} />}
      {tpl && <TemplateEditor tpl={tpl} onClose={() => setTpl(null)} />}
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

export function TemplateEditor({ tpl, onClose }: { tpl: Template; onClose: () => void }) {
  const [t, setT] = useState(tpl);
  const items = t.items.length < 5 && t.items[t.items.length - 1]?.trim() ? [...t.items, ''] : t.items;
  const save = () => {
    const clean = { ...t, name: t.name.trim(), items: t.items.map((x) => x.trim()).filter(Boolean).slice(0, 5) };
    if (!clean.name || !clean.items.length) return onClose();
    mutate((s) => {
      if (!clean.id) s.templates.push({ ...clean, id: uid() });
      else s.templates = s.templates.map((x) => (x.id === clean.id ? clean : x));
    }, `template saved: ${clean.name}`);
    onClose();
  };
  return (
    <Sheet title={t.id ? 'edit template' : 'new template'} onClose={onClose} right={<button className="btn primary sm" onClick={save}>save</button>}>
      <div className="stack">
        <label className="field"><span className="label">name</span>
          <input className="input" value={t.name} onChange={(e) => setT({ ...t, name: e.target.value })} placeholder="office day" autoFocus={!t.name} />
        </label>
        <div className="field"><span className="label">things (up to 5)</span>
          <div className="stack" style={{ gap: 6 }}>
            {items.map((x, i) => (
              <input key={i} className="input" value={x} placeholder={i === 0 ? '10:15 💻 office' : 'something'}
                onChange={(e) => { const next = [...items]; next[i] = e.target.value; setT({ ...t, items: next }); }} />
            ))}
          </div>
        </div>
        {t.id && <button className="btn danger" onClick={() => { mutate((s) => { s.templates = s.templates.filter((x) => x.id !== t.id); }, `deleted template ${t.name}`); onClose(); }}><Ic i={Trash2} />delete</button>}
      </div>
    </Sheet>
  );
}

/** Templates as chips inside a day's editor, plus "save this day". */
export function TemplateChips({ date, onApply, onSaveDay }: { date: string; onApply: (t: Template) => void; onSaveDay: () => void }) {
  const s = useApp();
  const day = s.days[date];
  const hasItems = !!day?.slots.some(isFilled);
  if (!s.templates.length && !hasItems) return null;
  return (
    <div className="row tpl-row">
      <span className="label" style={{ marginRight: 2 }}><Ic i={LayoutTemplate} />templates</span>
      {s.templates.map((t) => <button key={t.id} className="chip" onClick={() => onApply(t)}>{t.name}</button>)}
      {hasItems && <button className="chip ghost" onClick={onSaveDay}><Ic i={Plus} />save this day</button>}
    </div>
  );
}
