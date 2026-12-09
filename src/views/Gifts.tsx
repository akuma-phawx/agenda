import { useState } from 'react';
import { parse, today } from '../dates';
import { mutate, uid, useApp } from '../store';
import type { Gift, GiftKind } from '../types';
import { Sheet } from '../ui';
import { Check, Gift as GiftI, Handshake, Ic, PartyPopper, Plus, TreePine } from '../icons';
import type { LucideIcon } from 'lucide-react';

const KIND: Record<GiftKind, { ico: LucideIcon; label: string }> = {
  main: { ico: GiftI, label: 'main gift' },
  fun: { ico: PartyPopper, label: 'fun gift' },
  shared: { ico: Handshake, label: 'common gift' },
  gift: { ico: GiftI, label: 'gift' },
};
const KIND_ORDER: GiftKind[] = ['main', 'fun', 'shared', 'gift'];

/** Christmas of the current season: Dec 25 this year (or next year once it's past). */
export const xmasOccasion = () => {
  const t = today();
  const y = Number(t.slice(0, 4));
  return t > `${y}-12-26` ? `Christmas ${y + 1}` : `Christmas ${y}`;
};

/**
 * One line per gift, numbering optional:
 *   "Stelios 1" → main gift, "Stelios 2" → fun gift,
 *   "Stelios & Chrysanthi common gift" / "Georgia & Phillip" → common gift, "George" → gift.
 */
export const parseGiftList = (text: string, occasion: string): Gift[] =>
  text.split('\n')
    .map((l) => l.replace(/^\s*(\d+[.)]|[-*•])\s*/, '').trim())
    .filter(Boolean)
    .map((line) => {
      let who = line, kind: GiftKind = 'gift';
      const m = /^(.*?)\s+([12])$/.exec(line);
      if (m) { who = m[1]; kind = m[2] === '1' ? 'main' : 'fun'; }
      else if (/&|\band\b|\+/.test(line)) { who = line.replace(/\s*common gift\s*$/i, ''); kind = 'shared'; }
      return { id: uid(), occasion, who: who.trim(), kind, note: '', bought: false };
    });

export function Gifts() {
  const s = useApp();
  const occasions = [...new Set(s.gifts.map((g) => g.occasion))];
  const occasion = occasions.includes(xmasOccasion()) ? xmasOccasion() : occasions[occasions.length - 1] ?? xmasOccasion();
  const list = s.gifts.filter((g) => g.occasion === occasion);
  const [filter, setFilter] = useState<'all' | 'todo'>('all');
  const [edit, setEdit] = useState<Gift | null>(null);

  // Group by person, keeping the order people were added in.
  const people: string[] = [];
  list.forEach((g) => people.includes(g.who) || people.push(g.who));
  const bought = list.filter((g) => g.bought).length;
  const yr = /\d{4}/.exec(occasion)?.[0];
  const daysLeft = yr ? Math.round((parse(`${yr}-12-25`).getTime() - parse(today()).getTime()) / 86400000) : null;

  if (!list.length) return <Setup occasion={occasion} />;

  return (
    <>
      <div className="card stack">
        <div className="spread">
          <span className="label"><Ic i={TreePine} />{occasion}</span>
          {daysLeft != null && daysLeft >= 0 && <span className={`tag ${daysLeft <= 7 ? 'bad' : 'warn'}`}>{daysLeft === 0 ? 'today' : `${daysLeft} days to go`}</span>}
        </div>
        <span className="big">{bought}<span className="faint">/{list.length}</span> <span className="mono faint" style={{ fontSize: 13 }}>bought</span></span>
        <div className="bar"><i style={{ width: `${(bought / list.length) * 100}%` }} /></div>
      </div>

      <div className="spread" style={{ margin: '14px 0 4px' }}>
        <div className="seg">
          <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>all</button>
          <button className={filter === 'todo' ? 'on' : ''} onClick={() => setFilter('todo')}>to buy · {list.length - bought}</button>
        </div>
        <button className="btn sm accent" onClick={() => setEdit({ id: '', occasion, who: '', kind: 'gift', note: '', bought: false })}><Ic i={Plus} />gift</button>
      </div>

      <div className="stack gift-grid" style={{ marginTop: 10 }}>
        {people.map((who) => {
          const gs = list.filter((g) => g.who === who).sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
          const shown = filter === 'todo' ? gs.filter((g) => !g.bought) : gs;
          if (!shown.length) return null;
          const all = gs.every((g) => g.bought);
          return (
            <div key={who} className={`card gift-person${all ? ' all' : ''}`}>
              <div className="spread">
                <span className="gift-who">{who}</span>
                {all ? <span className="tag ok"><Ic i={Check} />all done</span> : <span className="mono faint" style={{ fontSize: 11 }}>{gs.filter((g) => g.bought).length}/{gs.length}</span>}
              </div>
              {shown.map((g) => <GiftRow key={g.id} g={g} onEdit={() => setEdit(g)} />)}
            </div>
          );
        })}
      </div>

      {edit && <GiftEditor gift={edit} people={people} onClose={() => setEdit(null)} />}
    </>
  );
}

function GiftRow({ g, onEdit }: { g: Gift; onEdit: () => void }) {
  return (
    <div className={`gift-row${g.bought ? ' bought' : ''}`}>
      <button
        className="gift-check"
        aria-label={g.bought ? 'Mark not bought' : 'Mark bought'}
        onClick={() => mutate((s) => { const x = s.gifts.find((y) => y.id === g.id); if (x) x.bought = !x.bought; }, `${g.who} ${KIND[g.kind].label} ${g.bought ? 'not bought' : 'bought ✓'}`)}
      >{g.bought && <Ic i={Check} />}</button>
      <button className="gift-body" onClick={onEdit}>
        <span className="gift-kind"><Ic i={KIND[g.kind].ico} /> {KIND[g.kind].label}</span>
        <span className={`gift-note${g.note ? '' : ' empty'}`}>{g.note || 'what is it? tap to add'}</span>
      </button>
    </div>
  );
}

function GiftEditor({ gift, people, onClose }: { gift: Gift; people: string[]; onClose: () => void }) {
  const [g, setG] = useState(gift);
  const isNew = !gift.id;
  const save = () => {
    if (!g.who.trim()) return onClose();
    mutate((s) => {
      if (isNew) s.gifts.push({ ...g, who: g.who.trim(), id: uid() });
      else s.gifts = s.gifts.map((x) => (x.id === g.id ? { ...g, who: g.who.trim() } : x));
    });
    onClose();
  };
  const del = () => {
    mutate((s) => { s.gifts = s.gifts.filter((x) => x.id !== g.id); }, `deleted ${g.who} ${KIND[g.kind].label}`);
    onClose();
  };
  return (
    <Sheet title={isNew ? 'new gift' : g.who} onClose={onClose} right={<button className="btn primary sm" onClick={save}>save</button>}>
      <div className="stack">
        <label className="field"><span className="label">what is it?</span>
          <input className="input" autoFocus={!isNew} value={g.note} onChange={(e) => setG({ ...g, note: e.target.value })} placeholder="e.g. 🎧 AirPods, 🧦 funny socks" onKeyDown={(e) => e.key === 'Enter' && save()} />
        </label>
        <label className="toggle"><span className="ico-line"><Ic i={Check} />bought</span>
          <input type="checkbox" checked={g.bought} onChange={(e) => setG({ ...g, bought: e.target.checked })} />
        </label>
        <label className="field"><span className="label">for</span>
          <input className="input" list="gift-people" autoFocus={isNew} value={g.who} onChange={(e) => setG({ ...g, who: e.target.value })} placeholder="name" />
          <datalist id="gift-people">{people.map((p) => <option key={p} value={p} />)}</datalist>
        </label>
        <div className="field"><span className="label">type</span>
          <div className="row">
            {KIND_ORDER.map((k) => (
              <button key={k} className={`chip${g.kind === k ? ' on' : ''}`} onClick={() => setG({ ...g, kind: k })}><Ic i={KIND[k].ico} />{KIND[k].label}</button>
            ))}
          </div>
        </div>
        {!isNew && <button className="btn danger" onClick={del}>delete gift</button>}
      </div>
    </Sheet>
  );
}

function Setup({ occasion }: { occasion: string }) {
  const [text, setText] = useState('');
  const parsed = parseGiftList(text, occasion);
  return (
    <div className="card stack">
      <span className="label"><Ic i={TreePine} />{occasion} · new gift list</span>
      <p className="muted" style={{ margin: 0, fontSize: 14 }}>
        Paste one gift per line. <span className="mono">Name 1</span> = main gift, <span className="mono">Name 2</span> = fun gift,
        <span className="mono"> A &amp; B</span> = common gift, a name alone = one gift.
      </p>
      <textarea className="textarea" style={{ minHeight: 200 }} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Anna 1\nAnna 2\nAnna & Nick common gift\nNick'} />
      {parsed.length > 0 && <span className="mono faint" style={{ fontSize: 12 }}>{parsed.length} gifts for {new Set(parsed.map((p) => p.who)).size} people</span>}
      <div className="row">
        <button className="btn primary" disabled={!parsed.length} onClick={() => mutate((s) => { s.gifts.push(...parsed); }, `created ${occasion} list`)}>create list</button>
        <button className="btn" onClick={() => mutate((s) => { s.gifts.push({ id: uid(), occasion, who: 'Someone', kind: 'gift', note: '', bought: false }); })}>start empty</button>
      </div>
    </div>
  );
}
