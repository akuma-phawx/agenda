import { useEffect, useRef, useState, type ReactNode } from 'react';
import { addDays, fmtLong, fmtShort, START, today } from '../dates';
import { carried, clock, DEFAULT_DUR, durOf, durText, getDay, hasMark, holdSort, isFilled, overlapsOn, type Overlap, planned, resortDay, timeOf, moveSlot, moveUnfinished, mutate, setKg, setKgSkip, unfinished, slotName, STATUS, toggleMark, updateDay, useApp } from '../store';
import { SLOTS, type Status as SlotStatus } from '../types';
import type { Day, Meal, Recurring, Slot, Status } from '../types';
import { NumInput, Sheet, useToast } from '../ui';
import { codeToEmoji, COUNTRIES, countryName, emojiToCode, Flag } from '../flags';
import { birthdaysOn, turns } from '../birthdays';
import { Repeat, Utensils } from 'lucide-react';
import { clash } from '../meals';
import { DailyChecks } from './Habits';
import { daysTxt, newRule, RepeatEditor } from './Routines';
import { OverlapLine, TakesPicker } from './Takes';
import { ArrowRight, CalendarDays, Trash2, Cake, Check, ChevronLeft, ChevronRight, CircleSlash, Globe, Ic, MapPin, MARK_ICON, Scale, StatusIcon, X } from '../icons';

/** One tap away; every other country is behind "all". */
const HOME_FLAGS = ['🇬🇷', '🇳🇱'];

export function DayEditor({ date, onDate, onClose }: { date: string; onDate: (d: string) => void; onClose: () => void }) {
  const s = useApp();
  const day = getDay(s, date);
  const set = (fn: (d: Day) => void, label?: string) => updateDay(date, fn, label);
  const [until, setUntil] = useState(addDays(date, 6));
  const [toast, show] = useToast();
  const [picking, setPicking] = useState(false);
  const [rule, setRule] = useState<Recurring | null>(null);
  // put the day in time order when you leave it (another day, or closing the editor)
  useEffect(() => () => resortDay(date), [date]);
  // what is still ahead and shares time with something else (the days gone by are left in peace)
  const clashes = date >= today() ? overlapsOn(s.days, date) : null;
  const total = planned(day).reduce((n, sl) => n + durOf(sl, date), 0);
  const move = (ref: number, to: string) => {
    const t = day.slots[ref].text;
    const err = moveSlot(date, ref, to, `${t.length > 22 ? t.slice(0, 21) + '…' : t || slotName(ref)} moved to ${to === addDays(date, 1) ? 'tomorrow' : fmtShort(to)}`);
    if (err) show(err);
  };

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
      left={<button className="btn icon" disabled={date <= START} onClick={() => onDate(addDays(date, -1))} aria-label="Previous day"><Ic i={ChevronLeft} /></button>}
      right={
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          <button className="btn icon" onClick={() => onDate(addDays(date, 1))} aria-label="Next day"><Ic i={ChevronRight} /></button>
          <button className="btn icon accent" onClick={onClose} aria-label="Done"><Ic i={Check} /></button>
        </div>
      }
    >
      <div className="stack">
        <div className="row">
          {(['off', 'oncall', 'holiday'] as const).map((k) => (
            <button key={k} className={`chip${hasMark(s, k, date) ? ' on' : ''}`} style={{ ['--c' as string]: `var(--${k})` }} onClick={() => toggleMark(k, date)}>
              <Ic i={MARK_ICON[k]} />{k === 'off' ? 'day off' : k === 'oncall' ? 'on call' : 'holiday'}
            </button>
          ))}
        </div>

        {birthdaysOn(s, date).map((b) => (
          <div key={b.id} className="bday-line"><Ic i={Cake} /> <b>{b.name}</b>'s birthday{turns(b, date) ? ` · turns ${turns(b, date)}` : ''}{b.note ? <span className="faint"> · {b.note}</span> : null}</div>
        ))}
        {unfinished(s, date).length > 0 && (
          <button className="btn sm" style={{ alignSelf: 'flex-start' }}
            onClick={() => { const r = moveUnfinished([date], addDays(date, 1), (n) => `${n} unfinished moved to ${fmtShort(addDays(date, 1))}`); if (r.left && !r.moved) show('Next day is full.'); }}>
            <Ic i={ArrowRight} />move {unfinished(s, date).length} unfinished to the next day
          </button>
        )}

        <div className="loc-row">
          <button className="loc-current" onClick={() => setPicking(true)} aria-label="Choose country">
            <span className="label"><Ic i={MapPin} />location</span>
            <span className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
              {day.loc ? <><Flag loc={day.loc} size="lg" /><span className="loc-name">{countryName(day.loc)}</span></> : <span className="faint">none · tap to pick</span>}
            </span>
          </button>
          <div className="field kg-field">
            <span className="label kg-label">
              <span><Ic i={Scale} />kg</span>
              {day.kg == null && (
                <button className={`kg-skip-mini${day.kgSkip ? ' on' : ''}`} onClick={() => setKgSkip(date, !day.kgSkip)} aria-pressed={!!day.kgSkip} title={day.kgSkip ? 'Skipped: tap to undo' : 'No weigh-in this day'}>
                  {day.kgSkip ? 'undo' : <><Ic i={CircleSlash} />skip</>}
                </button>
              )}
            </span>
            <NumInput value={day.kg} onChange={(n) => setKg(date, n)} placeholder={day.kgSkip ? 'skipped' : '—'} />
          </div>
        </div>
        <div className="row">
          {HOME_FLAGS.map((f) => (
            <button key={f} className={`chip flag-chip${day.loc === f ? ' on' : ''}`} onClick={() => set((d) => (d.loc = d.loc === f ? '' : f))} aria-label={countryName(f)}><Flag loc={f} /></button>
          ))}
          <button className="chip" onClick={() => setPicking(true)}><Ic i={Globe} />all</button>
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

        {day.slots.map((p, i) => (
          <SlotEditor key={i} label={`${i + 1}`} slot={p} placeholder={i === 0 ? 'e.g. haircut' : 'something to do'}
            date={date} onMove={(to) => move(i, to)} meals={s.settings.meals}
            rule={p.rid ? s.recurring.find((r) => r.id === p.rid) : undefined}
            onRepeat={(rule) => setRule(rule ?? newRule(p.text, date, p.dur))} clashes={clashes?.get(i)}
            onChange={(v, l) => set((d) => (d.slots[i] = v), l)}
            presets={[
              { label: '💻 wfh', slot: { text: '💻 wfh', status: 'pending' } },
              { label: '🏢 office', slot: { text: '💻 office', status: 'pending' } },
              { label: '💪 workout', slot: { text: '💪 workout', status: 'pending' } },
            ]} />
        ))}
        <p className="faint mono" style={{ fontSize: 11, margin: 0 }}>{total > 0 && <>{durText(total)} planned in all. </>}max {SLOTS} things a day, sorted by time. changes save automatically.</p>
        {date <= today() && <DailyChecks s={s} date={date} />}
      </div>
      {toast}
      {rule && <RepeatEditor rule={rule} onClose={() => setRule(null)} />}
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
          {current && <button className="country" onClick={() => onPick('')}><span className="faint"><X className="ic" aria-hidden="true" /></span><span>no location</span></button>}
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

const SLOT_STATUSES: SlotStatus[] = ['pending', 'done', 'missed'];
/** The same words, however the spaces between and around them were typed. */
const sameWords = (a: string, b: string) => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();

function SlotEditor({ label, slot, placeholder, onChange, presets, date, onMove, rule, onRepeat, meals, clashes }: {
  label: string; slot: Slot; placeholder: string; onChange: (s: Slot, undoLabel?: string) => void;
  presets: { label: string; slot: Slot }[]; date: string; onMove: (to: string) => void;
  rule?: Recurring; onRepeat: (rule?: Recurring) => void; meals: Meal[]; clashes?: Overlap[];
}) {
  const [moving, setMoving] = useState(false);
  const [to, setTo] = useState(addDays(date, 1));
  const filled = isFilled(slot);
  const t = timeOf(slot.text);
  const rest = t ? t.rest : slot.text;
  // The box shows what you typed for as long as that says the same as what is saved. The saved words carry no
  // space at the end, so reading them back after every key took each space away the moment it was typed.
  const [typing, setTyping] = useState<string | null>(null);
  const shown = typing !== null && sameWords(typing, rest) ? typing : rest;
  const meal = t && slot.status !== 'done' && slot.status !== 'missed' ? clash(meals, t.mins, t.rest) : null;
  const takes = filled ? durOf(slot, date) : DEFAULT_DUR;
  // the length survives the words being deleted and typed again, until you leave the row
  const lastTakes = useRef<number | null>(null);
  /** Item text is stored as "19:30 haircut" (what reminders, cards and Nova read). */
  const write = (time: string, what: string) => {
    const w = what.trim();
    if (!w && !time) { lastTakes.current = takes; return onChange({ text: '', status: 'free' }); }
    const text = time ? `${time} ${w}` : w;
    if (!filled) return onChange({ text, status: 'pending', dur: lastTakes.current ?? DEFAULT_DUR });
    onChange(carried({ ...slot, text }));
  };
  return (
    <div className={`slot-ed s-${filled ? slot.status : 'free'}`}
      onFocus={() => holdSort(date)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) { lastTakes.current = null; resortDay(date); } }}>
      <div className="slot-ed-row">
        <span className="slot-no">{label}</span>
        <input
          className="input slot-time"
          type="time"
          value={t?.label ?? ''}
          aria-label="time"
          onChange={(e) => write(e.target.value, rest)}
        />
        <input
          className="input"
          value={shown}
          placeholder={placeholder}
          onBlur={() => setTyping(null)}
          onChange={(e) => {
            const v = e.target.value;
            setTyping(v);
            // typed a time into the text? move it to the time box
            const found = timeOf(v);
            if (found && !t) write(found.label, found.rest);
            else write(t?.label ?? '', v);
          }}
        />
      </div>
      {filled && (
        <div className="slot-takes">
          <span className="slot-takes-word">takes</span>
          <TakesPicker value={takes} onChange={(dur) => onChange({ ...slot, dur })} />
          {t && takes > 0 && <span className="slot-until">until {clock(t.mins + takes)}</span>}
        </div>
      )}
      {clashes && <OverlapLine hits={clashes} date={date} />}
      {meal && <p className="slot-meal"><Ic i={Utensils} />inside your {meal.name} window, {meal.from} to {meal.to}</p>}
      {!filled && (
        <div className="row slot-presets">
          {presets.map((p) => <button key={p.label} className="chip" onClick={() => onChange({ ...p.slot, dur: DEFAULT_DUR })}>{p.label}</button>)}
        </div>
      )}
      {filled && (
        <div className="row slot-actions">
          <div className="status-row">
            {SLOT_STATUSES.map((st) => (
              <button key={st} className={slot.status === st ? 'on' : ''} onClick={() => onChange({ ...slot, status: st })} aria-label={STATUS[st].label}>
                <StatusIcon status={st} size={20} />{slot.status === st && <small>{STATUS[st].label}</small>}
              </button>
            ))}
          </div>
          <span style={{ flex: 1 }} />
          <button className={`btn sm${rule ? ' accent' : ' icon'}`} onClick={() => onRepeat(rule)} aria-label={rule ? `repeats ${daysTxt(rule.days)}` : 'repeat on certain weekdays'} title={rule ? `repeats ${daysTxt(rule.days)}` : 'repeat on certain weekdays'}><Ic i={Repeat} />{rule && daysTxt(rule.days)}</button>
          <button className={`btn sm icon${moving ? ' accent' : ''}`} onClick={() => { setMoving(!moving); setTo(addDays(date, 1)); }} aria-label="move to another day" title="move to another day"><Ic i={CalendarDays} /></button>
          <button className="btn sm icon" onClick={() => onChange({ text: '', status: 'free' }, `${slot.text.slice(0, 20)} cleared`)} aria-label="clear" title="clear"><Ic i={Trash2} /></button>
        </div>
      )}
      {moving && filled && (
        <div className="move-row">
          <button className="btn sm primary" onClick={() => { onMove(addDays(date, 1)); setMoving(false); }}><Ic i={ArrowRight} />tomorrow</button>
          <input type="date" className="input" value={to} min={START} onChange={(e) => setTo(e.target.value)} />
          <button className="btn sm" onClick={() => { onMove(to); setMoving(false); }}>move</button>
        </div>
      )}
    </div>
  );
}
