/** The galaxy orb on every screen, and the Nova panel it opens. */
import { useEffect, useRef, useState } from 'react';
import { AudioLines, Mic, RotateCcw, SendHorizontal, Volume2, VolumeX, X } from 'lucide-react';
import { Ic } from '../icons';
import { syncOn } from '../sync';
import { ask, startCheckin, closeNova, decide, isVoiceOn, newChat, novaStatus, openNova, setPhase, setVoiceOn, showError, toggleItem, useNova, type Entry } from './brain';
import { canListen, listen, stopSpeaking, unlockAudio } from './voice';
import { Galaxy, type Mood } from './Galaxy';
import { NovaCardView } from './Cards';
import { getDay, isFilled, useApp } from '../store';
import { today } from '../dates';
import { daypart } from '../views/Hero';

const PHASE_TXT = { idle: 'standing by', listening: 'listening…', thinking: 'thinking…', speaking: 'speaking' } as const;

const CHIPS: [string, string][] = [
  ['☀️ briefing', 'Give me my briefing for today: what is planned, what is left over, birthdays and goals that need attention, and one suggestion.'],
  ['🌙 plan tomorrow', 'Help me plan tomorrow. Look at what is already planned and what is left over from this week, then suggest items and add the ones I approve.'],
  ['🎯 goals check', 'How am I doing on my goals? Be honest, and suggest one next step for the most important one.'],
  ['💶 money check', 'Give me a short check-up of my money: monthly flow, this month so far, anything owed to me, and the house plan.'],
  ['📅 my week', 'How did the last 7 days go, and what does the coming week look like?'],
];

/** How today is going, for the galaxy's mood. */
export function useDayMood(): Mood {
  const s = useApp();
  const items = getDay(s, today()).slots.filter(isFilled);
  const done = items.filter((x) => x.status === 'done').length;
  const p = daypart();
  return { progress: items.length ? done / items.length : 0.6, complete: items.length > 0 && done === items.length, part: p };
}

export function NovaOrb() {
  const { open, phase } = useNova();
  const mood = useDayMood();
  if (open) return null;
  return (
    <button className={`nova-orb ${phase}${mood.complete ? ' complete' : ''}`} onClick={() => { unlockAudio(); openNova(); }} aria-label="Talk to Nova">
      <Galaxy phase={phase} size={64} particles={260} mood={mood} />
    </button>
  );
}

export function NovaPanel({ onGetStarted }: { onGetStarted: () => void }) {
  const { open, phase, entries, busy } = useNova();
  const mood = useDayMood();
  const [draft, setDraft] = useState('');
  const [status, setStatus] = useState<{ ai: boolean; tts: string | null } | null | 'checking'>('checking');
  const stopRef = useRef<(() => void) | null>(null);
  // live conversation: after Nova answers, it listens again by itself (until you say "stop" or tap the button)
  const [live, setLive] = useState(false);
  const prevPhase = useRef(phase);
  const logRef = useRef<HTMLDivElement>(null);
  const [, force] = useState(0);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setStatus('checking');
    novaStatus().then((s) => live && setStatus(s));
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeNova();
    addEventListener('keydown', onKey);
    return () => { live = false; removeEventListener('keydown', onKey); };
  }, [open]);

  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: 'smooth' }); }, [entries]);
  useEffect(() => () => stopRef.current?.(), []);
  useEffect(() => {
    const was = prevPhase.current;
    prevPhase.current = phase;
    const waiting = entries.some((e) => e.kind === 'approval' && !e.done);
    if (live && open && !busy && !waiting && phase === 'idle' && (was === 'speaking' || was === 'thinking') && !stopRef.current) toggleMic();
  }); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!open) setLive(false); }, [open]);

  if (!open) return null;

  const send = (text = draft) => {
    unlockAudio();
    if (!text.trim()) return;
    setDraft('');
    void ask(text);
  };

  const toggleMic = () => {
    unlockAudio();
    if (stopRef.current) { stopRef.current(); stopRef.current = null; return; }
    stopSpeaking();
    setPhase('listening');
    stopRef.current = listen(
      (t) => setDraft(t),
      (t, err) => {
        stopRef.current = null;
        setPhase('idle');
        if (err) { setDraft(''); setLive(false); showError(err); return; }
        if (t && /^(stop|bye|goodbye|that'?s (all|it)|thanks,? that'?s all)\b/i.test(t.trim())) { setDraft(''); setLive(false); return; }
        if (t) { setDraft(''); void ask(t); }
        else setLive(false); // silence ends a live conversation
      },
    );
  };

  const notice = !syncOn()
    ? 'Nova lives on your own server. Connect it first: ⚙ data → server sync.'
    : status === null ? 'Can’t reach your server right now.'
    : status !== 'checking' && !status.ai ? 'Nova isn’t switched on yet: add ANTHROPIC_API_KEY to the server (README → Nova).'
    : null;

  return (
    <div className="nova-wrap" role="dialog" aria-modal="true" aria-label="Nova">
      <div className="nova-scrim" onClick={closeNova} />
      <section className={`nova-panel ${phase}`}>
        <header className="nova-head">
          <Galaxy phase={phase} size={56} particles={320} mood={mood} />
          <div className="nova-title">
            <h2>Nova</h2>
            <span className="mono">{PHASE_TXT[phase]}</span>
          </div>
          {canListen() && (
            <button className={`btn icon${live ? ' live-on' : ''}`} aria-pressed={live} title={live ? 'live conversation on: say “stop” to end' : 'live conversation'} aria-label="Live conversation"
              onClick={() => { const on = !live; setLive(on); if (on) { if (!isVoiceOn()) { setVoiceOn(true); force((n) => n + 1); } if (!busy && !stopRef.current) toggleMic(); } else stopRef.current?.(); }}>
              <Ic i={AudioLines} />
            </button>
          )}
          <button className="btn icon" onClick={() => { setVoiceOn(!isVoiceOn()); force((n) => n + 1); }} aria-label={isVoiceOn() ? 'Mute Nova' : 'Let Nova speak'} title={isVoiceOn() ? 'spoken replies on' : 'spoken replies off'}>
            <Ic i={isVoiceOn() ? Volume2 : VolumeX} />
          </button>
          <button className="btn icon" onClick={newChat} disabled={busy || !entries.length} aria-label="New conversation" title="new conversation"><Ic i={RotateCcw} /></button>
          <button className="btn icon" onClick={closeNova} aria-label="Close"><Ic i={X} /></button>
        </header>

        <div className="nova-log" ref={logRef} aria-live="polite">
          {notice && <p className="nova-notice">{notice}</p>}
          {!entries.length && (
            <div className="nova-hello">
              <Galaxy phase={phase} size={180} particles={900} mood={mood} />
              <p>{greeting()}. What can I do for you?</p>
              <button className="btn primary wrap" onClick={() => { closeNova(); onGetStarted(); }}>✨ get started: teach Nova about you</button>
            </div>
          )}
          {entries.map((e) => <Bubble key={e.id} e={e} />)}
        </div>

        <div className="nova-chips">
          {new Date().getHours() >= 17 && <button className="chip" disabled={busy} onClick={() => { unlockAudio(); startCheckin(); }}>🌙 check-in</button>}
          {CHIPS.map(([label, prompt]) => (
            <button key={label} className="chip" disabled={busy} onClick={() => send(prompt)}>{label}</button>
          ))}
        </div>

        <form className="nova-compose" onSubmit={(e) => { e.preventDefault(); send(); }}>
          {canListen() && (
            <button type="button" className={`nova-mic${phase === 'listening' ? ' on' : ''}`} onClick={toggleMic} disabled={busy} aria-label={phase === 'listening' ? 'Stop listening' : 'Talk'}>
              <Ic i={Mic} />
            </button>
          )}
          <textarea
            className="textarea"
            rows={1}
            value={draft}
            placeholder={phase === 'listening' ? 'listening…' : 'ask Nova anything'}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
          />
          <button type="submit" className="btn primary icon" disabled={busy || !draft.trim()} aria-label="Send"><Ic i={SendHorizontal} /></button>
        </form>
      </section>
    </div>
  );
}

function Bubble({ e }: { e: Entry }) {
  if (e.kind === 'approval') {
    return (
      <div className={`nova-approve${e.done ? ' done' : ''}`}>
        <h3>{e.items.length === 1 ? 'Nova would like to make a change' : `Nova would like to make ${e.items.length} changes`}</h3>
        {e.items.map((it, k) => (
          <label key={k} className="nova-prop">
            {!e.done && e.items.length > 1 && <input type="checkbox" checked={it.on} onChange={() => toggleItem(e.id, k)} />}
            <div>
              <strong>{it.p.title}</strong>
              <dl>{it.p.lines.map(([a, b], i) => <div key={i}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>
            </div>
          </label>
        ))}
        {e.done
          ? <p className="mono faint">{e.done}</p>
          : (
            <div className="row">
              <button className="btn primary" onClick={() => decide(e.id, true)} disabled={!e.items.some((it) => it.on)}>
                {e.items.length > 1 ? `approve ${e.items.filter((it) => it.on).length}` : 'approve'}
              </button>
              <button className="btn" onClick={() => decide(e.id, false)}>skip</button>
            </div>
          )}
      </div>
    );
  }
  if (e.kind === 'trace') return <p className="nova-trace mono">› {e.text}</p>;
  if (e.kind === 'card') return <NovaCardView spec={e.card} />;
  return <div className={`nova-msg ${e.kind}`}>{e.text || (e.kind === 'nova' ? '…' : '')}</div>;
}

const greeting = () => {
  const h = new Date().getHours();
  return h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
};
