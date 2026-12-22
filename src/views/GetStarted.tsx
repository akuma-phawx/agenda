/** Get started: teach Nova about you, area by area, by typing or by letting Nova interview you. */
import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, Mic, Trash2 } from 'lucide-react';
import { Ic } from '../icons';
import { novaChat, useApp } from '../store';
import { AREAS, areaProgress, removeFact, setAnswer, totalProgress, unanswered, type Area } from '../profile';
import { openNova } from '../nova/brain';
import { unlockAudio } from '../nova/voice';
import { Galaxy } from '../nova/Galaxy';
import type { Profile } from '../types';

/** Every question with its id, so Nova can always file an answer under the right one (✓ = already answered). */
const idList = (p: Profile, areas: Area[]) =>
  areas.map((a) => `${a.name}:\n${a.qs.map((q) => `- ${q.id}${(p.answers[q.id] ?? '').trim() ? ' ✓' : ''}: ${q.q}${q.hint ? ` (${q.hint})` : ''}`).join('\n')}`).join('\n');

function interview(p: Profile, area?: Area) {
  unlockAudio();
  const areas = area ? [area] : AREAS;
  const open = areas.some((a) => unanswered(p, a).length);
  const focus = `INTERVIEW MODE (Get started${area ? `, area: ${area.name}` : ', all areas'}).
Ask one question at a time, in a warm, curious way, and follow up briefly when an answer is thin or interesting. Go through the questions without ✓ in order.
Every two or three answers, call save_profile with "answers": one entry per question answered, under its exact id from the list below (e.g. "family.parents"), with the full answer text merged with anything saved before. Only details that fit no question go in "facts".
When ${area ? 'this area' : 'an area'} is done, ${area ? 'say so and offer to continue with another area' : 'move on to the next area with open questions'}.${open ? '' : '\nEverything is answered already: ask deeper follow-up questions, and add what you learn to the matching answers.'}

Questions (id: question, ✓ = answered):
${idList(p, areas)}`;
  openNova(area ? `Interview me about ${area.name.toLowerCase()}.` : "Let's do Get started: interview me so you really know me.", focus);
}

/** Move what Nova saved as loose facts into the Get started answers they belong to. */
function sortFacts(p: Profile) {
  unlockAudio();
  const facts = p.facts.map((f) => `- ${f.id} (${f.area}): ${f.text}`).join('\n');
  const focus = `SORTING THE PROFILE.
The user's profile has ${p.facts.length} loose facts that should mostly be answers to Get started questions. Move them:
- For each question that one or more facts answer, write the answer: merge those facts (and any answer already saved under that id) into one clear text in the user's own voice.
- In the same save_profile call, list the facts you moved in "remove_fact_ids". Facts that fit no question stay where they are.
- Work through the areas in order, a few areas per save_profile call (at most about 20 answers per call), then continue with the next areas after each approval, until all facts are sorted. Keep your messages to one short line between calls.

Questions (id: question, ✓ = answered):
${idList(p, AREAS)}

Facts (id (area): text):
${facts}`;
  openNova(`Please sort the ${p.facts.length} things you learned about me into my Get started answers.`, focus);
}

export function GetStarted() {
  const s = useApp();
  const p = s.profile;
  const [areaId, setAreaId] = useState<string | null>(null);
  const area = AREAS.find((a) => a.id === areaId);
  const t = totalProgress(p);
  const chat = novaChat(s);

  if (area) return <AreaView area={area} p={p} back={() => setAreaId(null)} />;

  return (
    <>
      <header className="top">
        <h1>about you</h1>
      </header>

      <div className="card gs-intro">
        <Galaxy phase="idle" size={120} particles={500} />
        <div>
          <h2>Teach Nova about you</h2>
          <p className="muted">{chat ? 'The more Nova knows, the better it plans with you. Type your answers, or let Nova interview you out loud.' : 'What you write here goes into Nova’s morning briefing. Type your answers.'} Everything stays in your own data, on your devices and your server.</p>
          <div className="gs-bar" aria-label={`${t.pct}% complete`}><span style={{ width: `${t.pct}%` }} /></div>
          <p className="mono faint">{t.answered} of {t.total} answered · {p.facts.length} {p.facts.length === 1 ? 'thing' : 'things'} learned in conversation</p>
          <div className="row">
            {chat && <button className="btn primary" onClick={() => interview(p)}><Ic i={Mic} /> let Nova interview me</button>}
            {chat && p.facts.length > 0 && <button className="btn" onClick={() => sortFacts(p)}>🧭 sort {p.facts.length} learned {p.facts.length === 1 ? 'thing' : 'things'} into answers</button>}
          </div>
        </div>
      </div>

      <div className="gs-grid">
        {AREAS.map((a) => {
          const pr = areaProgress(p, a);
          const pct = Math.round((100 * pr.answered) / pr.total);
          return (
            <button key={a.id} className={`card gs-area${pct === 100 ? ' done' : ''}`} onClick={() => { setAreaId(a.id); scrollTo(0, 0); }}>
              <span className="gs-emoji" aria-hidden="true">{a.emoji}</span>
              <strong>{a.name}</strong>
              <span className="gs-bar sm"><span style={{ width: `${pct}%` }} /></span>
              <span className="mono faint">{pr.answered}/{pr.total}{pr.facts ? ` · ${pr.facts} learned` : ''}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}

function AreaView({ area, p, back }: { area: Area; p: Profile; back: () => void }) {
  const chat = novaChat();
  const facts = p.facts.filter((f) => f.area === area.id);
  const pr = areaProgress(p, area);
  return (
    <>
      <header className="top">
        <button className="btn icon" onClick={back} aria-label="Back to all areas"><Ic i={ChevronLeft} /></button>
        <h1 style={{ flex: 1 }}>{area.emoji} {area.name.toLowerCase()}</h1>
      </header>
      <p className="muted">{area.blurb}</p>
      <div className="row" style={{ margin: '10px 0 18px' }}>
        {chat && <button className="btn primary" onClick={() => interview(p, area)}><Ic i={Mic} /> interview me about this</button>}
        <span className="mono faint">{pr.answered}/{pr.total} answered</span>
      </div>

      <div className="stack">
        {area.qs.map((q) => <QuestionField key={q.id} id={q.id} q={q.q} hint={q.hint} long={q.long} saved={p.answers[q.id] ?? ''} />)}
      </div>

      {facts.length > 0 && (
        <>
          <h3 className="section-title">learned in conversation</h3>
          <ul className="gs-facts">
            {facts.map((f) => (
              <li key={f.id}>
                <span>{f.text}</span>
                <button className="btn icon sm" onClick={() => removeFact(f.id)} aria-label="Forget this"><Ic i={Trash2} /></button>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function QuestionField({ id, q, hint, long, saved }: { id: string; q: string; hint?: string; long?: boolean; saved: string }) {
  const [v, setV] = useState(saved);
  const focused = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => { if (!focused.current) setV(saved); }, [saved]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const save = (text: string) => { clearTimeout(timer.current); if (text !== saved) setAnswer(id, text); };
  return (
    <label className={`card gs-q${saved.trim() ? ' answered' : ''}`}>
      <span className="gs-qtext">{q}</span>
      {long ? (
        <textarea
          className="textarea"
          value={v}
          placeholder={hint ?? 'your answer'}
          onFocus={() => { focused.current = true; }}
          onBlur={() => { focused.current = false; save(v); }}
          onChange={(e) => { setV(e.target.value); clearTimeout(timer.current); const t = e.target.value; timer.current = window.setTimeout(() => setAnswer(id, t), 800); }}
        />
      ) : (
        <input
          className="input"
          value={v}
          placeholder={hint ?? 'your answer'}
          onFocus={() => { focused.current = true; }}
          onBlur={() => { focused.current = false; save(v); }}
          onChange={(e) => { setV(e.target.value); clearTimeout(timer.current); const t = e.target.value; timer.current = window.setTimeout(() => setAnswer(id, t), 800); }}
        />
      )}
    </label>
  );
}
