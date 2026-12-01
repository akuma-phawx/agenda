import { useState } from 'react';
import { dow, fmtShort } from '../dates';
import { daysUntil, nextDate, suggestionsFromAgenda, turns } from '../birthdays';
import { mutate, uid, useApp } from '../store';
import type { Birthday, BirthdayGroup } from '../types';
import { NumInput, Sheet } from '../ui';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const GROUPS: Record<BirthdayGroup, { ico: string; label: string; plural: string }> = {
  family: { ico: '🏠', label: 'family', plural: 'family' },
  friend: { ico: '🫂', label: 'friend', plural: 'friends' },
  colleague: { ico: '💼', label: 'colleague', plural: 'colleagues' },
};
const GROUP_ORDER: BirthdayGroup[] = ['family', 'friend', 'colleague'];

export const whenTxt = (n: number) => (n === 0 ? 'today 🎉' : n === 1 ? 'tomorrow' : `in ${n} days`);

export function Birthdays() {
  const s = useApp();
  const [edit, setEdit] = useState<Birthday | null>(null);
  const [filter, setFilter] = useState<BirthdayGroup | 'all'>('all');
  const list = s.birthdays
    .filter((b) => filter === 'all' || b.group === filter)
    .map((b) => ({ b, date: nextDate(b) }))
    .sort((a, z) => a.date.localeCompare(z.date));
  const count = (g: BirthdayGroup) => s.birthdays.filter((b) => b.group === g).length;
  const sugg = suggestionsFromAgenda(s);

  const addAll = (items: typeof sugg) =>
    mutate((st) => { items.forEach((x) => st.birthdays.push({ id: uid(), name: x.name, month: x.month, day: x.day, year: null, note: '' })); },
      `added ${items.length} birthday${items.length === 1 ? '' : 's'}`);

  return (
    <>
      <div className="spread" style={{ marginBottom: 10 }}>
        <span className="mono faint" style={{ fontSize: 12 }}>{s.birthdays.length} birthday{s.birthdays.length === 1 ? '' : 's'} · repeat every year · never added to plans</span>
        <button className="btn sm accent" onClick={() => setEdit({ id: '', name: '', month: 1, day: 1, year: null, note: '' })}>+ birthday</button>
      </div>

      {s.birthdays.length > 0 && (
        <div className="row" style={{ marginBottom: 10 }}>
          <button className={`chip${filter === 'all' ? ' on' : ''}`} onClick={() => setFilter('all')}>all · {s.birthdays.length}</button>
          {GROUP_ORDER.map((g) => (
            <button key={g} className={`chip${filter === g ? ' on' : ''}`} onClick={() => setFilter(g)}>{GROUPS[g].ico} {GROUPS[g].plural} · {count(g)}</button>
          ))}
        </div>
      )}

      {sugg.length > 0 && (
        <div className="card stack" style={{ marginBottom: 12, borderStyle: 'dashed' }}>
          <span className="label">found in your agenda</span>
          {sugg.map((x) => (
            <div key={x.name} className="spread">
              <span>🎂 {x.name} <span className="mono faint" style={{ fontSize: 12 }}>· {x.day} {MONTHS[x.month - 1]}</span></span>
              <button className="btn sm" onClick={() => addAll([x])}>+ add</button>
            </div>
          ))}
          {sugg.length > 1 && <button className="btn sm primary" style={{ alignSelf: 'flex-start' }} onClick={() => addAll(sugg)}>add all {sugg.length}</button>}
        </div>
      )}

      {list.length === 0 && !sugg.length && <p className="empty">{filter === 'all' ? 'no birthdays yet. add one with + birthday.' : `no ${GROUPS[filter].plural} yet. tap a birthday to set its type.`}</p>}
      {list.length > 0 && (
        <div className="card lines">
          {list.map(({ b, date }) => {
            const n = daysUntil(date);
            const age = turns(b, date);
            return (
              <button key={b.id} className={`line bday${n <= 7 ? ' soon' : ''}${n === 0 ? ' today' : ''}`} onClick={() => setEdit(b)}>
                <span className="nm">🎂 {b.name}{b.group && <span className={`bgroup g-${b.group}`}>{GROUPS[b.group].ico} {GROUPS[b.group].label}</span>}</span>
                <span className="amt">{b.day} {MONTHS[b.month - 1]}</span>
                <span className="nt">{dow(date)} {fmtShort(date)} · {whenTxt(n)}{age ? ` · turns ${age}` : ''}{b.note ? ` · ${b.note}` : ''}</span>
              </button>
            );
          })}
        </div>
      )}

      {edit && <BirthdayEditor b={edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function BirthdayEditor({ b: initial, onClose }: { b: Birthday; onClose: () => void }) {
  const [b, setB] = useState(initial);
  const isNew = !initial.id;
  const maxDay = new Date(2024, b.month, 0).getDate(); // leap year so 29 Feb is allowed
  const save = () => {
    if (!b.name.trim()) return onClose();
    const v = { ...b, name: b.name.trim(), day: Math.min(b.day, maxDay), year: b.year && b.year > 1900 && b.year < 2100 ? b.year : null };
    mutate((s) => {
      if (isNew) s.birthdays.push({ ...v, id: uid() });
      else s.birthdays = s.birthdays.map((x) => (x.id === v.id ? v : x));
    });
    onClose();
  };
  const del = () => {
    mutate((s) => { s.birthdays = s.birthdays.filter((x) => x.id !== b.id); }, `deleted ${b.name}'s birthday`);
    onClose();
  };
  return (
    <Sheet title={isNew ? 'new birthday' : `🎂 ${initial.name}`} onClose={onClose} right={<button className="btn primary sm" onClick={save}>save</button>}>
      <div className="stack">
        <label className="field"><span className="label">name</span>
          <input className="input" autoFocus={isNew} value={b.name} onChange={(e) => setB({ ...b, name: e.target.value })} placeholder="name" />
        </label>
        <div className="field"><span className="label">who</span>
          <div className="row">
            {GROUP_ORDER.map((g) => (
              <button key={g} className={`chip${b.group === g ? ' on' : ''}`} onClick={() => setB({ ...b, group: b.group === g ? undefined : g })}>{GROUPS[g].ico} {GROUPS[g].label}</button>
            ))}
          </div>
        </div>
        <div className="grid3">
          <label className="field"><span className="label">day</span>
            <select className="select" value={b.day} onChange={(e) => setB({ ...b, day: Number(e.target.value) })}>
              {Array.from({ length: maxDay }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
            </select>
          </label>
          <label className="field"><span className="label">month</span>
            <select className="select" value={b.month} onChange={(e) => setB({ ...b, month: Number(e.target.value) })}>
              {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </select>
          </label>
          <label className="field"><span className="label">born (opt.)</span>
            <NumInput value={b.year} onChange={(n) => setB({ ...b, year: n == null ? null : Math.round(n) })} placeholder="—" />
          </label>
        </div>
        <label className="field"><span className="label">note</span>
          <input className="input" value={b.note} onChange={(e) => setB({ ...b, note: e.target.value })} placeholder="e.g. loves board games" />
        </label>
        {!isNew && <button className="btn danger" onClick={del}>delete birthday</button>}
      </div>
    </Sheet>
  );
}
