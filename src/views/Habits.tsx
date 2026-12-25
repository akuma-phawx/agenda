/**
 * Habits: things you answer once a day (kept it, or slipped). Each one shows its days in a row and a month you
 * fill in by tapping. The names are yours, and they never appear in a notification.
 */
import { useState } from 'react';
import { Pencil } from 'lucide-react';
import { addMonths, fmtMonth, fmtShort, monthKey, parse, today } from '../dates';
import { answer, best, checksOn, MAX_CHECKS, monthTally, nextAnswer, openDays, run, runText } from '../habits';
import { Check, ChevronLeft, ChevronRight, Ic, Plus, Trash2 } from '../icons';
import { goTo } from '../nav';
import { addHabit, checksLeft, keepOpenDays, markHabit, MAX_HABITS, removeHabit, saveHabit, useApp } from '../store';
import type { Habit, State } from '../types';
import { Sheet } from '../ui';

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const WORD = { kept: 'kept', slipped: 'slipped', open: 'no answer' } as const;
const CHECK_WORD = { kept: 'done', slipped: 'not done', open: 'not done' } as const;
const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;

export function Habits() {
  const s = useApp();
  const t = today();
  const [editing, setEditing] = useState<Habit | 'new' | null>(null);
  const full = s.habits.length >= MAX_HABITS;

  return (
    <>
      <header className="top">
        <h1>habits</h1>
        {s.habits.length > 0 && !full && <button className="btn icon" onClick={() => setEditing('new')} aria-label="Track something new"><Ic i={Plus} /></button>}
      </header>

      {s.habits.length === 0 ? (
        <div className="habit-start">
          <p>One answer a day: kept it, or slipped. The days in a row add up, and the month shows where they broke.</p>
          <div className="row">
            <button className="btn primary" onClick={() => addHabit('no alcohol')}><Ic i={Plus} />no alcohol</button>
            <button className="btn" onClick={() => setEditing('new')}><Ic i={Plus} />something else</button>
          </div>
          <p className="faint">Call it whatever you like. Notifications never show a habit’s name.</p>
        </div>
      ) : (
        <div className="habit-list">
          {s.habits.map((h) => <HabitCard key={h.id} h={h} t={t} onEdit={() => setEditing(h)} />)}
        </div>
      )}

      {editing && <HabitSheet habit={editing === 'new' ? null : s.habits.find((h) => h.id === editing.id) ?? null} isNew={editing === 'new'} onClose={() => setEditing(null)} />}
    </>
  );
}

function HabitCard({ h, t, onEdit }: { h: Habit; t: string; onEdit: () => void }) {
  const thisMonth = monthKey(t);
  const [month, setMonth] = useState(thisMonth);
  const word = h.daily ? CHECK_WORD : WORD;
  const n = run(h, t), top = best(h), tally = monthTally(h, month, t);
  const now = answer(h, t);
  const open = h.daily ? [] : openDays(h, t); // a check left unticked is an answer, not a question
  const started = t >= h.since;

  // the month as a grid, Monday first
  const first = parse(`${month}-01`);
  const lead = (first.getDay() + 6) % 7;
  const len = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const cells: (string | null)[] = [...Array<null>(lead).fill(null), ...Array.from({ length: len }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];

  return (
    <section className="card habit" aria-label={h.name}>
      <div className="habit-top">
        <h2>{h.name}</h2>
        <button className="btn sm icon" onClick={onEdit} aria-label={`Change “${h.name}”`}><Ic i={Pencil} /></button>
      </div>

      <div className="habit-run">
        <span className="habit-n">{n}</span>
        <span className="habit-unit">
          day{n === 1 ? '' : 's'} in a row
          {now === 'slipped' && <b className="bad">slipped today</b>}
          {!started && <b>counts from {fmtShort(h.since).toLowerCase()}</b>}
        </span>
        <span className="habit-best">longest<b>{days(top)}</b></span>
      </div>

      {started && h.daily && <DailyRow h={h} date={t} label="today" />}
      {started && !h.daily && now === 'open' && (
        <div className="habit-ask">
          <span>today</span>
          <button className="btn primary" onClick={() => markHabit(h.id, t, 'kept')}><Ic i={Check} />kept it</button>
          <button className="btn" onClick={() => markHabit(h.id, t, 'slipped')}>slipped</button>
        </div>
      )}

      <div className="habit-month">
        <button className="btn sm icon" onClick={() => setMonth(addMonths(month, -1))} disabled={month <= addMonths(thisMonth, -24)} aria-label="Earlier month"><Ic i={ChevronLeft} /></button>
        <span className="habit-month-name">{fmtMonth(month).toLowerCase()}</span>
        <button className="btn sm icon" onClick={() => setMonth(addMonths(month, 1))} disabled={month >= thisMonth} aria-label="Later month"><Ic i={ChevronRight} /></button>
        <span className="habit-tally">{tally.days ? <><b>{tally.kept}</b> of {tally.days} {h.daily ? 'done' : 'kept'}</> : 'not counted'}</span>
      </div>

      <div className="cal7" role="group" aria-label={`${h.name}, ${fmtMonth(month)}`}>
        {WEEKDAYS.map((d, i) => <span key={i} className="cal7-dow" aria-hidden="true">{d}</span>)}
        {cells.map((d, i) => {
          if (!d) return <span key={`gap${i}`} />;
          const a = answer(h, d);
          const state = d > t ? 'future' : d < h.since ? 'before' : a;
          const to = h.daily ? (state === 'kept' ? 'open' : 'kept') : nextAnswer(d < h.since ? 'open' : a);
          return (
            <button key={d} className={`hday ${state}${d === t ? ' today' : ''}`} disabled={d > t}
              aria-label={`${fmtShort(d)}: ${d > t ? 'not here yet' : d < h.since ? 'before the start' : word[a]}${d > t ? '' : `. Tap for ${word[to]}.`}`}
              onClick={() => markHabit(h.id, d, to)}>
              <span>{Number(d.slice(8))}</span>
            </button>
          );
        })}
      </div>

      <div className="habit-key" aria-hidden="true">
        <span><i className="kept" />{word.kept}</span>{!h.daily && <span><i className="slipped" />slipped</span>}<span><i className="open" />{word.open}</span>
        <span className="habit-key-tip">tap a day to change it</span>
      </div>

      {open.length > 0 && (
        <div className="habit-open">
          <span>{days(open.length)} before today {open.length === 1 ? 'has' : 'have'} no answer.</span>
          <button className="btn sm" onClick={() => keepOpenDays(h.id, t)}>mark {open.length === 1 ? 'it' : 'them'} as kept</button>
        </div>
      )}
    </section>
  );
}

/** Add a habit, or rename one, move its start, or delete it. */
function HabitSheet({ habit, isNew, onClose }: { habit: Habit | null; isNew: boolean; onClose: () => void }) {
  const t = today();
  const [name, setName] = useState(habit?.name ?? '');
  const [since, setSince] = useState(habit?.since ?? t);
  const room = checksLeft();
  const [daily, setDaily] = useState(false);
  const ok = name.trim().length > 0 && /^\d{4}-\d{2}-\d{2}$/.test(since);
  if (!isNew && !habit) return null; // deleted while the sheet was open

  const save = () => {
    if (!ok) return;
    if (habit) saveHabit(habit.id, { name, since }); else addHabit(name, since, daily && room);
    onClose();
  };

  return (
    <Sheet title={isNew ? 'track something' : 'change habit'} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <label className="field">
          <span className="label">what a good day is</span>
          <input className="input" value={name} maxLength={60} autoFocus={isNew} onChange={(e) => setName(e.target.value)} placeholder="no alcohol" />
        </label>
        {isNew && (
          <label className="toggle-line switch-line">
            <span><span className="switch-text">a checkbox in my day</span><small className="hint">{room ? 'Tick it when it’s done. No “slipped”, no questions about earlier days.' : `Your day already has ${MAX_CHECKS} checks, the most it holds.`}</small></span>
            <input type="checkbox" checked={daily && room} disabled={!room} onChange={(e) => setDaily(e.target.checked)} />
          </label>
        )}
        <label className="field">
          <span className="label">counts from</span>
          <input className="input" type="date" value={since} onChange={(e) => setSince(e.target.value)} />
        </label>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          {habit && since > habit.since ? 'Answers from before that day stay saved; they just stop counting.' : 'Call it whatever you like. Notifications never show a habit’s name.'}
        </p>
        <button className="btn primary big-btn" type="submit" disabled={!ok}>{isNew ? 'start tracking' : 'save'}</button>
        {habit && (
          <button className="btn danger" type="button" style={{ alignSelf: 'flex-start' }}
            onClick={() => { if (confirm(`Delete “${habit.name}” and all its answers?`)) { removeHabit(habit.id); onClose(); } }}>
            <Ic i={Trash2} />delete habit and its history
          </button>
        )}
      </form>
    </Sheet>
  );
}

/** One daily check: the whole row is the checkbox. */
function DailyRow({ h, date, label }: { h: Habit; date: string; label?: string }) {
  const on = answer(h, date) === 'kept';
  const n = run(h, date);
  return (
    <button className={`check-row${on ? ' on' : ''}`} role="checkbox" aria-checked={on} aria-label={h.name} onClick={() => markHabit(h.id, date, on ? 'open' : 'kept')}>
      <span className="check-box" aria-hidden="true">{on && <Ic i={Check} />}</span>
      <span className="check-name">{label ?? h.name}</span>
      {!label && n > 1 && <span className="check-run" aria-hidden="true">{n} days</span>}
    </button>
  );
}

/** The daily checks inside a day, under its five things: tick what you did. */
export function DailyChecks({ s, date }: { s: State; date: string }) {
  const list = checksOn(s.habits, date);
  if (!list.length) return null;
  const done = list.filter((h) => answer(h, date) === 'kept').length;
  return (
    <section className="checks" aria-label="every day">
      <div className="checks-top"><span>every day</span><span className={done === list.length ? 'all' : ''}>{done}/{list.length}</span></div>
      {list.map((h) => <DailyRow key={h.id} h={h} date={date} />)}
    </section>
  );
}

/** An earlier day's checks at a glance. Tapping opens the day, where they can still be ticked. */
export function DailyDots({ s, date, onOpen }: { s: State; date: string; onOpen: () => void }) {
  const list = checksOn(s.habits, date);
  if (!list.length) return null;
  const done = list.filter((h) => answer(h, date) === 'kept').length;
  return (
    <button className="check-dots" onClick={onOpen} aria-label={`every day: ${done} of ${list.length} done. Open the day`}>
      <span>every day</span>
      <span className="dots" aria-hidden="true">{list.map((h) => <i key={h.id} className={answer(h, date) === 'kept' ? 'on' : ''} />)}</span>
    </button>
  );
}

/** Today's check-in on the Today screen: one row per habit, answered in one tap. */
export function HabitsToday({ s }: { s: State }) {
  const t = today();
  const list = s.habits.filter((h) => !h.daily && t >= h.since);
  if (!list.length) return null;
  const earlier = list.reduce((a, h) => a + openDays(h, t).length, 0);
  return (
    <>
      <div className="section-title">habits</div>
      <div className="card lines habit-rows">
        {list.map((h) => {
          const a = answer(h, t);
          return (
            <div key={h.id} className="line habit-row">
              <button className="nm" onClick={() => goTo('habits')} aria-label={`${h.name}: open habits`}>
                {h.name}
                <small className={a === 'slipped' ? 'bad' : ''}>{a === 'slipped' ? 'slipped today' : runText(run(h, t))}</small>
              </button>
              {a === 'open' ? (
                <span className="habit-btns">
                  <button className="btn sm primary" onClick={() => markHabit(h.id, t, 'kept')}>kept it</button>
                  <button className="btn sm" onClick={() => markHabit(h.id, t, 'slipped')}>slipped</button>
                </span>
              ) : (
                <button className={`habit-said ${a}`} onClick={() => markHabit(h.id, t, 'open')} aria-label={`${WORD[a]} today. Tap to answer again.`}>
                  {a === 'kept' && <Ic i={Check} />}{WORD[a]}
                </button>
              )}
            </div>
          );
        })}
      </div>
      {earlier > 0 && <button className="habit-more" onClick={() => goTo('habits')}>{days(earlier)} before today still {earlier === 1 ? 'has' : 'have'} no answer<Ic i={ChevronRight} /></button>}
    </>
  );
}
