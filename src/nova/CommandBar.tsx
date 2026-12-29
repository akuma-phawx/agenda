/**
 * ⌘K (or Ctrl+K, or /): one box for everything. Type like you'd say it ("gym tomorrow 18:00") to add it,
 * ask Nova anything, or jump somewhere.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { learnEmoji, parseQuick } from '../../server/quickadd.mjs';
import { addDays, dow, fmtShort, today } from '../dates';
import { addItem, allItemTexts, DEFAULT_DUR, durText, novaChat, useApp } from '../store';
import { openNova, showBriefing, startCheckin } from './brain';
import { unlockAudio } from './voice';
import { palette, setPalette } from '../theme';
import { go, goTo, type Tab } from '../nav';

type Action = { id: string; label: string; hint?: string; run: () => void };
const when = (d: string, t: string) => (d === t ? 'today' : d === addDays(t, 1) ? 'tomorrow' : `${dow(d)} ${fmtShort(d)}`);

export function CommandBar() {
  const s = useApp();
  const chat = novaChat(s);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const [note, setNote] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const learned = useMemo(() => learnEmoji(allItemTexts(s)), [s.days]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName) || (e.target as HTMLElement)?.isContentEditable;
      if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing)) {
        e.preventDefault(); setOpen((o) => !o); setQ(''); setSel(0); setNote('');
      } else if (e.key === 'Escape') setOpen(false);
    };
    const onOpen = () => { setOpen(true); setQ(''); setSel(0); setNote(''); };
    addEventListener('keydown', onKey);
    addEventListener('open-command-bar', onOpen);
    return () => { removeEventListener('keydown', onKey); removeEventListener('open-command-bar', onOpen); };
  }, []);
  useEffect(() => { if (open) setTimeout(() => input.current?.focus(), 30); }, [open]);

  const t = today();
  const actions: Action[] = useMemo(() => {
    const text = q.trim();
    const list: Action[] = [];
    if (text) {
      const now = new Date();
      const r = parseQuick(text, { today: t, nowMins: now.getHours() * 60 + now.getMinutes(), learned });
      if (r?.text && r.date) {
        const full = [r.emoji, r.time, r.text].filter(Boolean).join(' ');
        list.push({ id: 'add', label: `Add “${full}”`, hint: `${when(r.date, t)}, ${durText(r.dur ?? DEFAULT_DUR)}`, run: () => { if (addItem(r.date!, full, `added to ${when(r.date!, t)}: ${full}`, r.dur ?? undefined)) setOpen(false); else setNote(`${when(r.date!, t)} is full`); } });
      }
      if (chat) list.push({ id: 'ask', label: `Ask Nova: “${text}”`, hint: '✦', run: () => { unlockAudio(); setOpen(false); openNova(text); } });
    }
    const go_ = (label: string, tab: Tab, part?: string): Action => ({ id: `go-${tab}-${part ?? ''}`, label, hint: 'go to', run: () => { setOpen(false); goTo(tab, part); } });
    const nav: Action[] = [
      go_('Today', 'today'), go_('Agenda', 'cal'), go_('Inbox', 'inbox'), go_('Apps: how they’re doing', 'apps'), go_('Life: everything else', 'life'),
      go_('Habits: one answer a day', 'habits'), go_('Goals', 'goals', 'goals'), go_('Birthdays', 'goals', 'bdays'), go_('Money', 'money'), go_('Travel', 'plans', 'travel'), go_('House', 'plans', 'house'),
      go_('About you: what Nova knows', 'me'), go_('Settings', 'data'), go_('Connections: mailbox, DigitalOcean, websites', 'data', 'connections'),
      { id: 'nova', label: 'Talk to Nova', hint: '✦', run: () => { unlockAudio(); setOpen(false); openNova(); } },
      { id: 'brief', label: "Today's briefing", hint: '✦', run: () => { unlockAudio(); setOpen(false); void showBriefing(); } },
      { id: 'checkin', label: 'Evening check-in', hint: '✦', run: () => { unlockAudio(); setOpen(false); startCheckin(); } },
      { id: 'look', label: palette() === 'mono' ? 'Colours: cosmic' : 'Colours: astral mono', hint: 'look', run: () => { setPalette(palette() === 'mono' ? 'cosmic' : 'mono'); setOpen(false); } },
    ];
    const lq = text.toLowerCase();
    return [...list, ...nav.filter((a) => (chat || !['nova', 'brief', 'checkin'].includes(a.id)) && (!lq || a.label.toLowerCase().includes(lq)))];
  }, [q, t, learned, chat]);

  if (!open) return null;
  const pickAt = Math.min(sel, actions.length - 1);
  return (
    <div className="cmd-wrap" role="dialog" aria-modal="true" aria-label="Command bar">
      <div className="nova-scrim" onClick={() => setOpen(false)} />
      <div className="cmd">
        <input
          ref={input} value={q} placeholder={chat ? 'add “gym tomorrow 18:00”, ask Nova, or go…' : 'add “gym tomorrow 18:00”, or go…'} aria-label="Command"
          onChange={(e) => { setQ(e.target.value); setSel(0); setNote(''); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setSel((i) => Math.min(actions.length - 1, i + 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((i) => Math.max(0, i - 1)); }
            else if (e.key === 'Enter') { e.preventDefault(); actions[pickAt]?.run(); }
          }}
        />
        {note && <p className="cmd-note">{note}</p>}
        <ul className="cmd-list" role="listbox">
          {actions.map((a, i) => (
            <li key={a.id} role="option" aria-selected={i === pickAt}>
              <button className={i === pickAt ? 'on' : ''} onMouseEnter={() => setSel(i)} onClick={a.run}>
                <span>{a.label}</span>{a.hint && <span className="mono faint">{a.hint}</span>}
              </button>
            </li>
          ))}
        </ul>
        <p className="cmd-foot mono faint">↑↓ to pick · enter · esc to close</p>
      </div>
    </div>
  );
}
