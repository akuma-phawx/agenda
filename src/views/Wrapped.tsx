import { useEffect, useState } from 'react';
import { addMonths, fmtMonth, monthKey } from '../dates';
import { getDay, planned, timeOf, useApp } from '../store';
import type { State } from '../types';
import { CrownIcon } from '../ui';
import { Flag, countryName } from '../flags';
import { ChevronLeft, ChevronRight, Ic, X } from '../icons';
import { KgSpark } from './Calendar';
import { monthReview } from './Review';

/** What you planned most often this month ("💪 workout" ×12), times stripped. */
function topThings(s: State, mkey: string) {
  const n = new Map<string, number>();
  for (let i = 1; i <= 31; i++) {
    const d = `${mkey}-${String(i).padStart(2, '0')}`;
    for (const x of planned(getDay(s, d))) {
      const name = (timeOf(x.text)?.rest ?? x.text).trim().toLowerCase();
      if (name) n.set(name, (n.get(name) ?? 0) + 1);
    }
  }
  return [...n.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
}

type Card = { key: string; tone: string; body: React.ReactNode };

/** The month as a few full-screen story cards. Tap right for next, left for back. */
export function Wrapped({ mkey, onClose }: { mkey: string; onClose: () => void }) {
  const s = useApp();
  const r = monthReview(s, mkey);
  const top = topThings(s, mkey);
  const [i, setI] = useState(0);
  const month = fmtMonth(mkey).split(' ')[0];
  const pct = r.total ? Math.round((r.done / r.total) * 100) : 0;
  const kgDelta = r.kg.length > 1 ? r.kg[r.kg.length - 1].kg - r.kg[0].kg : null;

  const cards: Card[] = [
    { key: 'intro', tone: 'mint', body: <><span className="w-kicker">your month</span><span className="w-giant w-word">{month}</span><span className="w-sub">{r.daysCount} days · {r.total} things planned</span></> },
    { key: 'done', tone: 'mint', body: <><span className="w-kicker">you got done</span><span className="w-giant">{pct}%</span><span className="w-sub">{r.done} of {r.total} things{r.missed ? ` · ${r.missed} missed` : ''}</span></> },
  ];
  if (r.perfect) cards.push({ key: 'crowns', tone: 'gold', body: <>
    <span className="w-kicker">perfect days</span>
    <span className="w-giant">{r.perfect}</span>
    <span className="w-crowns">{Array.from({ length: Math.min(r.perfect, 21) }, (_, k) => <CrownIcon key={k} size={22} />)}</span>
    <span className="w-sub">longest run: {r.bestRun} {r.bestRun === 1 ? 'day' : 'days'} in a row</span>
  </> });
  if (top.length) cards.push({ key: 'top', tone: 'violet', body: <>
    <span className="w-kicker">on repeat</span>
    <ol className="w-top">{top.map(([name, n], k) => <li key={name}><span className="w-rank">{k + 1}</span><span className="w-name">{name}</span><span className="w-n">×{n}</span></li>)}</ol>
  </> });
  if (r.places.length) cards.push({ key: 'places', tone: 'blue', body: <>
    <span className="w-kicker">where you were</span>
    <div className="w-places">{r.places.slice(0, 5).map(([loc, n]) => <span key={loc} className="w-place"><Flag loc={loc} size="lg" /><span>{countryName(loc)}</span><b>{n}d</b></span>)}</div>
  </> });
  if (kgDelta != null) cards.push({ key: 'kg', tone: 'amber', body: <>
    <span className="w-kicker">weight</span>
    <span className="w-giant">{kgDelta >= 0 ? '+' : ''}{kgDelta.toFixed(1)}<small> kg</small></span>
    <div className="w-spark"><KgSpark points={r.kg} goal={s.settings.kgGoal} /></div>
  </> });
  cards.push({ key: 'outro', tone: 'mint', body: <><span className="w-kicker">next up</span><span className="w-giant w-word">{fmtMonth(addMonths(mkey, 1)).split(' ')[0]}</span><span className="w-sub">{mkey === monthKey(new Date().toISOString().slice(0, 10)) ? 'keep it going' : 'let’s go'}</span></> });

  const go = (d: number) => setI((x) => { const n = x + d; if (n >= cards.length) { onClose(); return x; } return Math.max(0, n); });
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'ArrowRight' || e.key === ' ') go(1); else if (e.key === 'ArrowLeft') go(-1); else if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });
  const card = cards[i];

  return (
    <div className={`wrapped tone-${card.tone}`} role="dialog" aria-label={`${month} wrapped`}>
      <div className="w-bars">{cards.map((c, k) => <i key={c.key} className={k < i ? 'seen' : k === i ? 'now' : ''} />)}</div>
      <button className="w-close" onClick={onClose} aria-label="Close"><Ic i={X} /></button>
      <div className="w-card" key={card.key}>{card.body}</div>
      <button className="w-tap left" aria-label="Previous" onClick={() => go(-1)}><Ic i={ChevronLeft} /></button>
      <button className="w-tap right" aria-label="Next" onClick={() => go(1)}><Ic i={ChevronRight} /></button>
    </div>
  );
}
