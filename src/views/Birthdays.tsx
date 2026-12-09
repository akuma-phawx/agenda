import { useState } from 'react';
import { dow, fmtShort } from '../dates';
import { daysUntil, nextDate, turns } from '../birthdays';
import { mutate, uid, useApp } from '../store';
import type { Birthday, BirthdayGroup } from '../types';
import { NumInput, Sheet } from '../ui';
import { Cake, GROUP_ICON, Ic } from '../icons';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const GROUPS: Record<BirthdayGroup, { label: string; plural: string }> = {
  family: { label: 'family', plural: 'family' },
  friend: { label: 'friend', plural: 'friends' },
  colleague: { label: 'colleague', plural: 'colleagues' },
};
/** "family" / "friend" / "colleague" as a coloured pill. */
export const GroupPill = ({ g }: { g: BirthdayGroup }) => <span className={`tag g-${g}`}><Ic i={GROUP_ICON[g]} />{GROUPS[g].label}</span>;
const GROUP_ORDER: BirthdayGroup[] = ['family', 'friend', 'colleague'];

export const whenTxt = (n: number) => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`);

export function Birthdays() {
  const s = useApp();
  const [edit, setEdit] = useState<Birthday | null>(null);
  const [filter, setFilter] = useState<BirthdayGroup | 'all'>('all');
  const list = s.birthdays
    .filter((b) => filter === 'all' || b.group === filter)
    .map((b) => ({ b, date: nextDate(b) }))
    .sort((a, z) => a.date.localeCompare(z.date));
  const count = (g: BirthdayGroup) => s.birthdays.filter((b) => b.group === g).length;

  return (
    <>
      <div className="spread bday-page" style={{ marginBottom: 10 }}>
        <span className="mono faint" style={{ fontSize: 12 }}>{s.birthdays.length} birthday{s.birthdays.length === 1 ? '' : 's'} · repeat every year · never added to plans</span>
        <button className="btn sm accent" onClick={() => setEdit({ id: '', name: '', month: 1, day: 1, year: null, note: '' })}>+ birthday</button>
      </div>

      {s.birthdays.length > 0 && (
        <div className="row" style={{ marginBottom: 10 }}>
          <button className={`chip${filter === 'all' ? ' on' : ''}`} onClick={() => setFilter('all')}>all · {s.birthdays.length}</button>
          {GROUP_ORDER.map((g) => (
            <button key={g} className={`chip${filter === g ? ' on' : ''}`} onClick={() => setFilter(g)}><Ic i={GROUP_ICON[g]} />{GROUPS[g].plural} · {count(g)}</button>
          ))}
        </div>
      )}

      {list.length === 0 && <p className="empty">{filter === 'all' ? 'no birthdays yet. add one with + birthday.' : `no ${GROUPS[filter].plural} yet. tap a birthday to set its type.`}</p>}
      {list.length > 0 && (
        <div className="card lines">
          {list.map(({ b, date }) => {
            const n = daysUntil(date);
            const age = turns(b, date);
            return (
              <button key={b.id} className={`line bday${n <= 7 ? ' soon' : ''}${n === 0 ? ' today' : ''}`} onClick={() => setEdit(b)}>
                <span className="nm ico-line"><Ic i={Cake} />{b.name}{b.group && <GroupPill g={b.group} />}</span>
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
    <Sheet title={isNew ? 'new birthday' : initial.name} onClose={onClose} right={<button className="btn primary sm" onClick={save}>save</button>}>
      <div className="stack">
        <label className="field"><span className="label">name</span>
          <input className="input" autoFocus={isNew} value={b.name} onChange={(e) => setB({ ...b, name: e.target.value })} placeholder="name" />
        </label>
        <div className="field"><span className="label">who</span>
          <div className="row">
            {GROUP_ORDER.map((g) => (
              <button key={g} className={`chip${b.group === g ? ' on' : ''}`} onClick={() => setB({ ...b, group: b.group === g ? undefined : g })}><Ic i={GROUP_ICON[g]} />{GROUPS[g].label}</button>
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
