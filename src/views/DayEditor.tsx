import { useMemo, useState, type ReactNode } from 'react';
import { addDays, fmtLong, fmtShort } from '../dates';
import { getDay, hasMark, isFilled, moveSlot, moveUnfinished, mutate, unfinished, SLOT_STATUSES, slotName, STATUS, toggleMark, updateDay, useApp, WORKOUT_STATUSES, type SlotRef } from '../store';
import type { Day, Slot, Status } from '../types';
import { NumInput, Sheet, useToast } from '../ui';
import { codeToEmoji, COUNTRIES, countryName, emojiToCode, Flag } from '../flags';
import { birthdaysOn, turns } from '../birthdays';

const DEFAULT_FLAGS = ['🇳🇱', '🇬🇷', '🇧🇬', '🇦🇪', '🇮🇹', '🇩🇪', '🇧🇪'];

export function DayEditor({ date, onDate, onClose }: { date: string; onDate: (d: string) => void; onClose: () => void }) {
  const s = useApp();
  const day = getDay(s, date);
  const set = (fn: (d: Day) => void, label?: string) => updateDay(date, fn, label);
  const [until, setUntil] = useState(addDays(date, 6));
  const [toast, show] = useToast();
  const [picking, setPicking] = useState(false);
  const move = (ref: SlotRef, to: string) => {
    const err = moveSlot(date, ref, to, `${slotName(ref)} moved to ${to === addDays(date, 1) ? 'tomorrow' : fmtShort(to)}`);
    if (err) show(err);
  };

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
    }, `${countryName(day.loc)} set until ${fmtShort(until)}`);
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

        {birthdaysOn(s, date).map((b) => (
          <div key={b.id} className="bday-line">🎂 <b>{b.name}</b>'s birthday{turns(b, date) ? ` · turns ${turns(b, date)}` : ''}{b.note ? <span className="faint"> · {b.note}</span> : null}</div>
        ))}
        {unfinished(s, date).length > 0 && (
          <button className="btn sm" style={{ alignSelf: 'flex-start' }}
            onClick={() => { const r = moveUnfinished([date], addDays(date, 1), (n) => `${n} unfinished moved to ${fmtShort(addDays(date, 1))}`); if (r.left && !r.moved) show('Next day is full.'); }}>
            ⏳ move {unfinished(s, date).length} unfinished → next day
          </button>
        )}

        <div className="loc-row">
          <button className="loc-current" onClick={() => setPicking(true)} aria-label="Choose country">
            <span className="label">📍 location</span>
            <span className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
              {day.loc ? <><Flag loc={day.loc} size="lg" /><span className="loc-name">{countryName(day.loc)}</span></> : <span className="faint">none · tap to pick</span>}
            </span>
          </button>
          <label className="field" style={{ width: 110 }}>
            <span className="label">⚖ kg</span>
            <NumInput value={day.kg} onChange={(n) => set((d) => (d.kg = n))} placeholder="—" />
          </label>
        </div>
        <div className="row">
          {flags.map((f) => (
            <button key={f} className={`chip flag-chip${day.loc === f ? ' on' : ''}`} onClick={() => set((d) => (d.loc = d.loc === f ? '' : f))} aria-label={countryName(f)}><Flag loc={f} /></button>
          ))}
          <button className="chip" onClick={() => setPicking(true)}>🌍 all</button>
        </div>
        {day.loc && (
          <div className="field">
            <span className="label row" style={{ gap: 6 }}>same <Flag loc={day.loc} size="sm" /> until</span>
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <input type="date" className="input" style={{ flex: 1 }} value={until} min={date} onChange={(e) => setUntil(e.target.value)} />
              <button className="btn" onClick={fillLocation}>apply</button>
            </div>
          </div>
        )}

        <SlotEditor cls="goal" label="🎯 goal task (1)" slot={day.goal} statuses={SLOT_STATUSES} placeholder="e.g. 💻 pia vibe coding"
          date={date} onMove={(to) => move('goal', to)}
          onChange={(v, l) => set((d) => (d.goal = v), l)}>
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
          date={date} onMove={(to) => move('workout', to)}
          onChange={(v, l) => set((d) => (d.workout = v), l)}
          presets={[
            { label: '💪 workout', slot: { text: '💪 workout', status: 'pending' } },
            { label: '🚶 active rest', slot: { text: '🆓 active rest day', status: 'active' } },
            { label: '🥔 potato rest', slot: { text: '🆓 potato rest day', status: 'potato' } },
          ]} />

        {day.plans.map((p, i) => (
          <SlotEditor key={i} cls="plan" label={`plan ${'ABCD'[i]}`} slot={p} statuses={SLOT_STATUSES} placeholder="something to do"
            date={date} onMove={(to) => move(i, to)}
            onChange={(v, l) => set((d) => (d.plans[i] = v), l)}
            presetsOnlyWhenEmpty
            presets={[
              { label: '💻 wfh', slot: { text: '💻 wfh', status: 'pending' } },
              { label: '🏢 office', slot: { text: '💻 office', status: 'pending' } },
            ]} />
        ))}
        <p className="faint mono" style={{ fontSize: 11, margin: 0 }}>max 4 things a day. changes save automatically.</p>
      </div>
      {toast}
      {picking && <CountryPicker current={day.loc} onClose={() => setPicking(false)} onPick={(loc) => { set((d) => (d.loc = loc)); setPicking(false); }} />}
    </Sheet>
  );
}

function CountryPicker({ current, onPick, onClose }: { current: string; onPick: (loc: string) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const nq = q.trim().toLowerCase();
  const list = COUNTRIES.filter((c) => !nq || c.name.toLowerCase().includes(nq) || c.code === nq);
  const cur = emojiToCode(current);
  return (
    <Sheet title="location" onClose={onClose}>
      <div className="stack">
        <input className="input" type="search" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="search country…" autoCapitalize="off" autoCorrect="off" />
        {q.trim() && !list.length && (
          <button className="btn" onClick={() => onPick(q.trim())}>use “{q.trim()}” as a place name</button>
        )}
        <div className="card lines" style={{ padding: '0 14px' }}>
          {current && <button className="country" onClick={() => onPick('')}><span className="faint">✕</span><span>no location</span></button>}
          {list.map((c) => (
            <button key={c.code} className={`country${cur === c.code ? ' on' : ''}`} onClick={() => onPick(codeToEmoji(c.code))}>
              <Flag loc={codeToEmoji(c.code)} /><span>{c.name}</span>{cur === c.code && <span className="mono" style={{ marginLeft: 'auto', color: 'var(--accent)' }}>✓</span>}
            </button>
          ))}
        </div>
        {q.trim() && list.length > 0 && (
          <button className="btn sm" onClick={() => onPick(q.trim())}>or use “{q.trim()}” as a place name</button>
        )}
      </div>
    </Sheet>
  );
}

function SlotEditor({ cls, label, slot, statuses, placeholder, onChange, presets, presetsOnlyWhenEmpty, children, date, onMove }: {
  cls: string; label: string; slot: Slot; statuses: Status[]; placeholder: string; onChange: (s: Slot, undoLabel?: string) => void;
  presets?: { label: string; slot: Slot }[]; presetsOnlyWhenEmpty?: boolean; children?: ReactNode; date: string; onMove: (to: string) => void;
}) {
  const [moving, setMoving] = useState(false);
  const [to, setTo] = useState(addDays(date, 1));
  const filled = isFilled(slot);
  const name = label.replace(/^\S+\s/, '').replace(/ \(1\)$/, '');
  return (
    <div className={`slot-ed ${cls}`}>
      <div className="spread">
        <span className="label">{label}</span>
        <div className="row" style={{ flexWrap: 'nowrap', gap: 6 }}>
          {filled && <button className={`btn sm${moving ? ' accent' : ''}`} onClick={() => { setMoving(!moving); setTo(addDays(date, 1)); }}>move</button>}
          {(slot.text || slot.status !== 'free') && (
            <button className="btn sm" onClick={() => onChange({ text: '', status: 'free' }, `${name} cleared`)}>clear</button>
          )}
        </div>
      </div>
      {moving && filled && (
        <div className="move-row">
          <button className="btn sm primary" onClick={() => { onMove(addDays(date, 1)); setMoving(false); }}>→ tomorrow</button>
          <input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} />
          <button className="btn sm" onClick={() => { onMove(to); setMoving(false); }}>move</button>
        </div>
      )}
      <input
        className="input"
        value={slot.text}
        placeholder={placeholder}
        onChange={(e) => {
          const text = e.target.value;
          onChange({ ...slot, text, status: slot.status === 'free' && text ? 'pending' : !text && slot.status === 'pending' ? 'free' : slot.status });
        }}
      />
      {presets && (!presetsOnlyWhenEmpty || !slot.text || presets.some((p) => p.slot.text === slot.text)) && (
        <div className="row">
          {presets.map((p) => (
            <button key={p.label} className={`chip${slot.text === p.slot.text ? ' on' : ''}`} onClick={() => onChange({ ...p.slot, goalId: slot.goalId })}>{p.label}</button>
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
