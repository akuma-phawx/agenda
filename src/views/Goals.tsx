import { useMemo, useState } from 'react';
import { daysUntilMonthEnd, fmtMonthShort, fmtShort, today } from '../dates';
import { goalProgress, isDone, mutate, uid, useApp } from '../store';
import type { Goal, GoalStatus, Priority } from '../types';
import { Gifts } from './Gifts';
import { Birthdays } from './Birthdays';
import { NumInput, Sheet } from '../ui';
import { Repeat } from 'lucide-react';
import { Cake, Check, ClipboardList, Gift as GiftI, Hourglass, Ic, Target, Flag as FlagI } from '../icons';

const STATUS_LABEL: Record<GoalStatus, string> = { preparing: 'preparing', progress: 'in progress', done: 'completed' };
const STATUS_ICON = { preparing: ClipboardList, progress: Hourglass, done: Check } as const;
const NEXT: Record<GoalStatus, GoalStatus> = { preparing: 'progress', progress: 'done', done: 'preparing' };
const PRIO_ORDER: Record<Priority, number> = { high: 0, medium: 1, low: 2 };

export function Goals() {
  type V = 'goals' | 'gifts' | 'bdays';
  const [view, setView] = useState<V>(() => (localStorage.getItem('goalsView') as V) || 'goals');
  const set = (v: V) => { setView(v); localStorage.setItem('goalsView', v); };
  return (
    <>
      <header className="top">
        <h1><span className="num">02</span>{view === 'goals' ? 'goals' : view === 'gifts' ? 'gifts' : 'birthdays'}</h1>
        <div className="seg">
          <button className={view === 'goals' ? 'on' : ''} onClick={() => set('goals')}>goals</button>
          <button className={view === 'gifts' ? 'on' : ''} onClick={() => set('gifts')} aria-label="Christmas gifts"><Ic i={GiftI} /></button>
          <button className={view === 'bdays' ? 'on' : ''} onClick={() => set('bdays')} aria-label="Birthdays"><Ic i={Cake} /></button>
        </div>
      </header>
      {view === 'goals' ? <GoalList /> : view === 'gifts' ? <Gifts /> : <Birthdays />}
    </>
  );
}

function GoalList() {
  const s = useApp();
  const [filter, setFilter] = useState<'active' | 'all' | 'done'>('active');
  const [group, setGroup] = useState<'category' | 'due'>('category');
  const [editing, setEditing] = useState<Goal | null>(null);

  const done = s.goals.filter((g) => g.status === 'done').length;
  const list = s.goals
    .filter((g) => (filter === 'all' ? true : filter === 'done' ? g.status === 'done' : g.status !== 'done'))
    .sort((a, b) => (a.target || '9999').localeCompare(b.target || '9999') || PRIO_ORDER[a.priority] - PRIO_ORDER[b.priority]);

  const groups = new Map<string, Goal[]>();
  for (const g of list) {
    const k = group === 'category' ? g.category || 'Other' : g.target ? fmtMonthShort(g.target) : 'No date';
    groups.set(k, [...(groups.get(k) ?? []), g]);
  }
  const categories = [...new Set(s.goals.map((g) => g.category).filter(Boolean))];

  return (
    <>

      <div className="card stack">
        <div className="spread">
          <span className="big">{done}<span className="faint">/{s.goals.length}</span></span>
          <span className="mono faint" style={{ fontSize: 12 }}>
            {s.goals.filter((g) => g.status === 'progress').length} in progress · {s.goals.filter((g) => g.status === 'preparing').length} preparing
          </span>
        </div>
        <div className="bar"><i style={{ width: `${s.goals.length ? (done / s.goals.length) * 100 : 0}%` }} /></div>
      </div>

      <div className="spread" style={{ margin: '14px 0 4px' }}>
        <div className="seg">
          {(['active', 'all', 'done'] as const).map((f) => <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>{f}</button>)}
        </div>
        <div className="seg">
          <button className={group === 'category' ? 'on' : ''} onClick={() => setGroup('category')}>by area</button>
          <button className={group === 'due' ? 'on' : ''} onClick={() => setGroup('due')}>by date</button>
        </div>
      </div>
      <button className="btn accent sm" style={{ marginTop: 8 }} onClick={() => setEditing({ id: '', category: categories[0] ?? '', title: '', target: '', priority: 'medium', status: 'preparing', notes: '' })}>+ goal</button>

      {list.length === 0 && <p className="empty">nothing here.</p>}
      <div className="masonry">
        {[...groups.entries()].map(([k, gs]) => (
          <section key={k}>
            <div className="section-title">{k}</div>
            <div className="stack">
              {gs.map((g) => <GoalCard key={g.id} g={g} onEdit={() => setEditing(g)} />)}
            </div>
          </section>
        ))}
      </div>

      {editing && <GoalEditor goal={editing} categories={categories} onClose={() => setEditing(null)} />}
    </>
  );
}

function GoalCard({ g, onEdit }: { g: Goal; onEdit: () => void }) {
  const left = daysUntilMonthEnd(g.target);
  const due = g.status === 'done' || left == null ? null
    : left < 0 ? { cls: 'late', txt: `${-left}d overdue` }
    : left <= 45 ? { cls: 'soon', txt: `${left}d left` }
    : { cls: '', txt: `${Math.round(left / 30)} mo left` };
  return (
    <div className={`card goal-card${g.status === 'done' ? ' done' : ''}`}>
      <button className="title" style={{ border: 0, background: 'none', padding: 0, textAlign: 'left' }} onClick={onEdit}>{g.title}</button>
      {g.notes && <div className="muted" style={{ fontSize: 13 }}>{g.notes}</div>}
      <div className="row">
        <button className={`pill ${g.status}`} onClick={() => mutate((s) => { const x = s.goals.find((y) => y.id === g.id); if (x) x.status = NEXT[x.status]; }, `${g.title} → ${STATUS_LABEL[NEXT[g.status]]}`)}>
          <Ic i={STATUS_ICON[g.status]} />{STATUS_LABEL[g.status]}
        </button>
        <span className={`pill ${g.priority}`}><Ic i={FlagI} />{g.priority}</span>
        <span className="due ico-line" style={{ gap: 5 }}><Ic i={Target} />{g.target ? fmtMonthShort(g.target) : 'no date'}</span>
        {due && <span className={`tag ${due.cls === 'late' ? 'bad' : due.cls === 'soon' ? 'warn' : ''}`}>{due.txt}</span>}
      </div>
      {g.track?.word && <GoalTrack g={g} />}
    </div>
  );
}

/** "💪 workout 7/12 this month": how often the tracked word was done in the agenda. */
function GoalTrack({ g }: { g: Goal }) {
  const s = useApp();
  const tr = g.track!;
  const n = goalProgress(s, tr);
  const pct = Math.min(100, (n / Math.max(1, tr.target)) * 100);
  return (
    <div className="goal-track">
      <span className="spread">
        <span className="mono" style={{ fontSize: 12 }}><Ic i={Repeat} /> “{tr.word}” this {tr.per}</span>
        <span className={`tag${n >= tr.target ? ' ok' : ''}`}>{n >= tr.target && <Ic i={Check} />}{n}/{tr.target}</span>
      </span>
      <span className="ach-bar"><i style={{ width: `${pct}%` }} /></span>
    </div>
  );
}

function GoalEditor({ goal, categories, onClose }: { goal: Goal; categories: string[]; onClose: () => void }) {
  const [g, setG] = useState(goal);
  const isNew = !goal.id;
  const save = () => {
    if (!g.title.trim()) return onClose();
    mutate((s) => {
      if (isNew) s.goals.push({ ...g, id: uid() });
      else s.goals = s.goals.map((x) => (x.id === g.id ? g : x));
    });
    onClose();
  };
  const del = () => {
    mutate((s) => { s.goals = s.goals.filter((x) => x.id !== g.id); }, `deleted ${g.title}`);
    onClose();
  };
  const up = <K extends keyof Goal>(k: K, v: Goal[K]) => setG({ ...g, [k]: v });

  return (
    <Sheet title={isNew ? 'new goal' : 'edit goal'} onClose={onClose} right={<button className="btn primary sm" onClick={save}>save</button>}>
      <div className="stack">
        <label className="field"><span className="label">goal</span>
          <input className="input" value={g.title} onChange={(e) => up('title', e.target.value)} placeholder="🏍️ Get motorcycle license" autoFocus={isNew} />
        </label>
        <label className="field"><span className="label">area</span>
          <input className="input" list="goal-cats" value={g.category} onChange={(e) => up('category', e.target.value)} placeholder="💼 Career" />
          <datalist id="goal-cats">{categories.map((c) => <option key={c} value={c} />)}</datalist>
        </label>
        <div className="grid2">
          <label className="field"><span className="label">target month</span>
            <input className="input" type="month" value={g.target} onChange={(e) => up('target', e.target.value)} />
          </label>
          <label className="field"><span className="label">priority</span>
            <select className="select" value={g.priority} onChange={(e) => up('priority', e.target.value as Priority)}>
              <option value="high">high</option><option value="medium">medium</option><option value="low">low</option>
            </select>
          </label>
        </div>
        <div className="field"><span className="label">status</span>
          <div className="row">
            {(Object.keys(STATUS_LABEL) as GoalStatus[]).map((st) => (
              <button key={st} className={`chip${g.status === st ? ' on' : ''}`} onClick={() => up('status', st)}><Ic i={STATUS_ICON[st]} />{STATUS_LABEL[st]}</button>
            ))}
          </div>
        </div>
        <label className="field"><span className="label">notes</span>
          <textarea className="textarea" value={g.notes} onChange={(e) => up('notes', e.target.value)} />
        </label>
        <div className="field"><span className="label">track it from the agenda (optional)</span>
          <div className="track-row">
            <input className="input" value={g.track?.word ?? ''} placeholder="workout" autoCapitalize="off"
              onChange={(e) => up('track', e.target.value ? { word: e.target.value, target: g.track?.target ?? 8, per: g.track?.per ?? 'month' } : null)} />
            <NumInput value={g.track?.target ?? null} placeholder="×" onChange={(n) => g.track && up('track', { ...g.track, target: n ?? 1 })} />
            <select className="select" value={g.track?.per ?? 'month'} disabled={!g.track} onChange={(e) => g.track && up('track', { ...g.track, per: e.target.value as 'week' | 'month' })}>
              <option value="week">per week</option><option value="month">per month</option>
            </select>
          </div>
          <span className="faint mono" style={{ fontSize: 11 }}>counts things marked done whose text contains this word</span>
        </div>
        {!isNew && <button className="btn danger" onClick={del}>delete goal</button>}
      </div>
    </Sheet>
  );
}
