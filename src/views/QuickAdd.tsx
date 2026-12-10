import { useMemo, useRef, useState } from 'react';
import { learnEmoji, parseQuick } from '../../server/quickadd.mjs';
import { addDays, dow, fmtShort, today } from '../dates';
import { addItem, allItemTexts, getDay, isFilled, useApp } from '../store';
import { useToast } from '../ui';
import { Ic, Plus } from '../icons';
import { CornerDownLeft } from 'lucide-react';

const when = (d: string, t: string) => (d === t ? 'today' : d === addDays(t, 1) ? 'tomorrow' : `${dow(d)} ${fmtShort(d)}`);

/** Type it like you'd say it: "dinner with Nikos friday 20:00". Shows the day, time and emoji before adding. */
export function QuickAdd() {
  const s = useApp();
  const [v, setV] = useState('');
  const [pick, setPick] = useState<string | null>(null);
  const [toast, show] = useToast();
  const input = useRef<HTMLInputElement>(null);
  const t = today();
  const learned = useMemo(() => learnEmoji(allItemTexts(s)), [s.days]); // eslint-disable-line react-hooks/exhaustive-deps
  const now = new Date();
  const r = v.trim() ? parseQuick(v, { today: t, nowMins: now.getHours() * 60 + now.getMinutes(), learned }) : null;
  const emoji = pick && r?.choices.includes(pick) ? pick : r?.emoji;
  const full = r ? [emoji, r.time, r.text].filter(Boolean).join(' ') : '';
  const free = r?.date ? getDay(s, r.date).slots.filter((x) => !isFilled(x)).length : 0;

  const add = () => {
    if (!r?.text || !r.date) return;
    if (!addItem(r.date, full, `added to ${when(r.date, t)}: ${full}`)) { show(`${when(r.date, t)} is full (5 of 5)`); return; }
    show(`added to ${when(r.date, t)} ✓`);
    setV(''); setPick(null);
    input.current?.blur();
  };

  return (
    <div className={`quick${r ? ' open' : ''}`}>
      <label className="quick-field">
        <Ic i={Plus} className="quick-plus" />
        <input ref={input} value={v} onChange={(e) => { setV(e.target.value); setPick(null); }} onKeyDown={(e) => e.key === 'Enter' && add()}
          placeholder="add… e.g. gym tomorrow 18:00" aria-label="Quick add: type what and when" enterKeyHint="done" autoComplete="off" />
      </label>
      {r && (
        <div className="quick-preview">
          <span className="quick-what"><span className="quick-emoji">{emoji}</span>{r.time && <b className="mono">{r.time}</b>}<span>{r.text || <span className="faint">what?</span>}</span></span>
          <span className="quick-meta">
            <span className={`tag ${free ? 'info' : 'bad'}`}>{when(r.date!, t)}{!free && ' · full'}</span>
            {r.choices.length > 1 && (
              <span className="quick-choices" aria-label="Other emoji">
                {r.choices.map((e) => <button key={e} className={`chip${e === emoji ? ' on' : ''}`} onClick={() => setPick(e)} aria-label={`Use ${e}`}>{e}</button>)}
              </span>
            )}
            <button className="btn primary sm" disabled={!r.text || !free} onClick={add}><Ic i={CornerDownLeft} />add</button>
          </span>
        </div>
      )}
      {toast}
    </div>
  );
}
