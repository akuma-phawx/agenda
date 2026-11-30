import { useMemo, useState, type ReactNode } from 'react';
import { addDays, fmtLong } from '../dates';
import { getDay, hasMark, mutate, SLOT_STATUSES, STATUS, toggleMark, updateDay, useApp, WORKOUT_STATUSES } from '../store';
import type { Day, Slot, Status } from '../types';
import { NumInput, Sheet } from '../ui';

const DEFAULT_FLAGS = ['🇳🇱', '🇬🇷', '🇧🇬', '🇦🇪', '🇮🇹', '🇩🇪', '🇧🇪'];

export function DayEditor({ date, onDate, onClose }: { date: string; onDate: (d: string) => void; onClose: () => void }) {
  const s = useApp();
  const day = getDay(s, date);
  const set = (fn: (d: Day) => void) => updateDay(date, fn);
  const [until, setUntil] = useState(addDays(date, 6));

  // Flags you've used, most frequent first.
  const flags = useMemo(() => {
    const c = new Map<string, number>();
    Object.values(s.days).forEach((d) => d.loc && c.set(d.loc, (c.get(d.loc) ?? 0) + 1));
    DEFAULT_FLAGS.forEach((f) => c.has(f) || c.set(f, 0));
    return [...c.entries()].sort((a, b) => b[1] - a[1]).map(([f]) => f).slice(0, 10);
  }, [s.days]);

  const fillLocation = () => {
    if (!day.loc || until < date) return;
    mutate((st) => {
      for (let d = date; d <= until; d = addDays(d, 1)) {
        const cur = getDay(st, d);
        cur.loc = day.loc;
        st.days[d] = cur;
      }
    });
  };

  return (
    <Sheet
      title={<span className="mono" style={{ fontSize: 15 }}>{fmtLong(date)}</span>}
      onClose={onClose}
      left={<button className="btn icon" onClick={() => onDate(addDays(date, -1))} aria-label="Previous day">←</button>}
      right={
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          <button className="btn icon" onClick={() => onDate(addDays(date, 1))} aria-label="Next day">→</button>
          <button className="btn icon accent" onClick={onClose} aria-label="Done">✓</button>
        </div>
      }
    >
      <div className="stack">
        <div className="row">
          {(['off', 'oncall', 'holiday'] as const).map((k) => (
            <button key={k} className={`chip${hasMark(s, k, date) ? ' on' : ''}`} style={{ ['--c' as string]: `var(--${k})` }} onClick={() => toggleMark(k, date)}>
              {k === 'off' ? '🏖 day off' : k === 'oncall' ? '🚨 on call' : '🎉 holiday'}
            </button>
          ))}
        </div>

        <div className="grid2">
          <label className="field">
            <span className="label">📍 location</span>
            <input className="input" value={day.loc} placeholder="🇳🇱 or city" onChange={(e) => set((d) => (d.loc = e.target.value))} />
          </label>
          <label className="field">
            <span className="label">⚖ kg</span>
            <NumInput value={day.kg} onChange={(n) => set((d) => (d.kg = n))} placeholder="72.40" />
          </label>
        </div>
        <div className="row">
          {flags.map((f) => (
            <button key={f} className={`chip${day.loc === f ? ' on' : ''}`} style={{ fontSize: 16 }} onClick={() => set((d) => (d.loc = d.loc === f ? '' : f))}>{f}</button>
          ))}
        </div>
        {day.loc && (
          <div className="field">
            <span className="label">same {day.loc} until</span>
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <input type="date" className="input" style={{ flex: 1 }} value={until} min={date} onChange={(e) => setUntil(e.target.value)} />
              <button className="btn" onClick={fillLocation}>apply</button>
            </div>
          </div>
        )}

        <SlotEditor cls="goal" label="🎯 goal task (1)" slot={day.goal} statuses={SLOT_STATUSES} placeholder="e.g. 💻 pia vibe coding"
          onChange={(v) => set((d) => (d.goal = v))}>
          {s.goals.length > 0 && (
            <label className="field">
              <span className="label">counts toward</span>
              <select className="select" value={day.goal.goalId ?? ''} onChange={(e) => set((d) => { d.goal.goalId = e.target.value || undefined; })}>
                <option value="">— no life goal —</option>
                {s.goals.filter((g) => g.status !== 'done' || g.id === day.goal.goalId).map((g) => (
                  <option key={g.id} value={g.id}>{g.title}</option>
                ))}
              </select>
            </label>
          )}
        </SlotEditor>

        <SlotEditor cls="workout" label="💪 workout (1)" slot={day.workout} statuses={WORKOUT_STATUSES} placeholder="e.g. 💪 workout (planche)"
          onChange={(v) => set((d) => (d.workout = v))}
          presets={[
            { label: '💪 workout', slot: { text: '💪 workout', status: 'pending' } },
            { label: '🚶 active rest', slot: { text: '🆓 active rest day', status: 'active' } },
            { label: '🥔 potato rest', slot: { text: '🆓 potato rest day', status: 'potato' } },
          ]} />

        {day.plans.map((p, i) => (
          <SlotEditor key={i} cls="plan" label={`plan ${'ABCD'[i]}`} slot={p} statuses={SLOT_STATUSES} placeholder="something to do"
            onChange={(v) => set((d) => (d.plans[i] = v))} />
        ))}
        <p className="faint mono" style={{ fontSize: 11, margin: 0 }}>max 4 things a day. changes save automatically.</p>
      </div>
    </Sheet>
  );
}

function SlotEditor({ cls, label, slot, statuses, placeholder, onChange, presets, children }: {
  cls: string; label: string; slot: Slot; statuses: Status[]; placeholder: string; onChange: (s: Slot) => void;
  presets?: { label: string; slot: Slot }[]; children?: ReactNode;
}) {
  return (
    <div className={`slot-ed ${cls}`}>
      <div className="spread">
        <span className="label">{label}</span>
        {(slot.text || slot.status !== 'free') && (
          <button className="btn sm" onClick={() => onChange({ text: '', status: 'free' })}>clear</button>
        )}
      </div>
      <input
        className="input"
        value={slot.text}
        placeholder={placeholder}
        onChange={(e) => {
          const text = e.target.value;
          onChange({ ...slot, text, status: slot.status === 'free' && text ? 'pending' : !text && slot.status === 'pending' ? 'free' : slot.status });
        }}
      />
      {presets && (
        <div className="row">
          {presets.map((p) => (
            <button key={p.label} className="chip" onClick={() => onChange(p.slot)}>{p.label}</button>
          ))}
        </div>
      )}
      <div className="status-row">
        {statuses.map((st) => (
          <button key={st} className={slot.status === st ? 'on' : ''} onClick={() => onChange({ ...slot, status: st })} aria-label={STATUS[st].label}>
            {STATUS[st].emoji}{slot.status === st && <small>{STATUS[st].label}</small>}
          </button>
        ))}
      </div>
      {children}
    </div>
  );
}
