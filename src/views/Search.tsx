import { useMemo, useState } from 'react';
import { dow, fmtShort, today } from '../dates';
import { isFilled, STATUS, useApp } from '../store';
import type { Slot } from '../types';
import { Sheet } from '../ui';
import { countryName, Flag } from '../flags';

/** Lowercase and strip accents so "cafe" finds "café". */
const norm = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

type Hit = { date: string; kind: string; slot: Slot };

function Mark({ text, q }: { text: string; q: string }) {
  const i = norm(text).indexOf(norm(q));
  if (i < 0 || !q) return <>{text}</>;
  return <>{text.slice(0, i)}<mark>{text.slice(i, i + q.length)}</mark>{text.slice(i + q.length)}</>;
}

export function Search({ onClose, onOpen }: { onClose: () => void; onOpen: (date: string) => void }) {
  const s = useApp();
  const [q, setQ] = useState('');
  const t = today();

  const hits = useMemo(() => {
    const nq = norm(q.trim());
    if (nq.length < 2) return [] as Hit[];
    const out: Hit[] = [];
    for (const [date, day] of Object.entries(s.days)) {
      const slots: [string, Slot][] = [['goal', day.goal], ['workout', day.workout], ...day.plans.map((p, i) => [`plan ${'ABCD'[i]}`, p] as [string, Slot])];
      for (const [kind, slot] of slots) if (isFilled(slot) && norm(slot.text).includes(nq)) out.push({ date, kind, slot });
      if (day.loc && (norm(day.loc).includes(nq) || norm(countryName(day.loc)).includes(nq))) out.push({ date, kind: 'location', slot: { text: day.loc, status: 'free' } });
    }
    return out;
  }, [s.days, q]);

  const upcoming = hits.filter((h) => h.date >= t).sort((a, b) => a.date.localeCompare(b.date));
  const past = hits.filter((h) => h.date < t).sort((a, b) => b.date.localeCompare(a.date));
  const doneCount = past.filter((h) => ['done', 'star', 'fire'].includes(h.slot.status)).length;

  const list = (items: Hit[]) => (
    <div className="card lines">
      {items.slice(0, 150).map((h, i) => (
        <button key={h.date + h.kind + i} className="line search-hit" onClick={() => onOpen(h.date)}>
          <span className="nm">{h.kind === 'location' ? <span className="row" style={{ gap: 8 }}><Flag loc={h.slot.text} /> {countryName(h.slot.text)}</span> : <Mark text={h.slot.text} q={q.trim()} />}</span>
          <span className="amt">{h.kind === 'location' ? '' : STATUS[h.slot.status].emoji}</span>
          <span className="nt">{dow(h.date)} {fmtShort(h.date)} {h.date.slice(0, 4)} · {h.kind}</span>
        </button>
      ))}
      {items.length > 150 && <p className="empty">+{items.length - 150} more…</p>}
    </div>
  );

  return (
    <Sheet title="search" onClose={onClose}>
      <div className="stack">
        <input className="input" autoFocus type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="massage, tattoo, dubai, greece…" autoCapitalize="off" autoCorrect="off" />
        {q.trim().length >= 2 && (
          <span className="mono faint" style={{ fontSize: 12 }}>
            {hits.length} match{hits.length === 1 ? '' : 'es'} · {upcoming.length} upcoming · {past.length} past{past.length ? ` (${doneCount} done)` : ''}
          </span>
        )}
        {upcoming.length > 0 && <><div className="section-title" style={{ margin: '6px 0 0' }}>upcoming</div>{list(upcoming)}</>}
        {past.length > 0 && <><div className="section-title" style={{ margin: '6px 0 0' }}>past</div>{list(past)}</>}
        {q.trim().length >= 2 && hits.length === 0 && <p className="empty">nothing found.</p>}
      </div>
    </Sheet>
  );
}
