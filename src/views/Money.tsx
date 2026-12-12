import { useState } from 'react';
import { addMonths, fmtShort, iso, monthKey, parse, today } from '../dates';
import { eur, mutate, uid, useApp } from '../store';
import type { Budget, BudgetGroup, BudgetItem, Owed } from '../types';
import { NumInput, Sheet } from '../ui';
import { ArrowRight, Briefcase, Check, HandCoins, Ic, Plus, Settings, Wallet } from '../icons';

const subtotal = (items: BudgetItem[]) => items.reduce((a, i) => a + (i.amount || 0), 0);

export const transfers = (b: Budget) => {
  const fixed = b.groups.map((g) => {
    const sub = subtotal(g.items);
    return { g, sub, transfer: g.remainder ? 0 : g.roundUp ? Math.ceil(sub / 100) * 100 : sub };
  });
  const others = fixed.filter((x) => !x.g.remainder).reduce((a, x) => a + x.transfer, 0);
  return fixed.map((x) => (x.g.remainder ? { ...x, transfer: b.salary - others } : x));
};

/** Salary date for a month: payday, moved to Fri if Saturday, Mon if Sunday. */
export const payDate = (mkey: string, payday: number) => {
  const d = parse(`${mkey}-${String(payday).padStart(2, '0')}`);
  if (d.getDay() === 6) d.setDate(d.getDate() - 1);
  if (d.getDay() === 0) d.setDate(d.getDate() + 1);
  return iso(d);
};

export function Money() {
  return (
    <>
      <header className="top">
        <h1><span className="num">03</span>money</h1>
      </header>
      <Flow />
    </>
  );
}

function Flow() {
  const s = useApp();
  const b = s.budget;
  const [edit, setEdit] = useState<{ gid: string; item: BudgetItem } | null>(null);
  const [editGroup, setEditGroup] = useState<BudgetGroup | null>(null);
  const tr = transfers(b);
  const transferred = tr.reduce((a, x) => a + x.transfer, 0);
  const fixedTotal = tr.reduce((a, x) => a + x.sub, 0);
  // With no group taking "the rest", what's left of the salary is simply spending money.
  const hasRest = b.groups.some((g) => g.remainder);
  const left = b.salary - transferred;
  const allocated = hasRest ? transferred : b.salary;

  const t = today();
  let next = payDate(monthKey(t), b.payday);
  if (next < t) next = payDate(addMonths(monthKey(t), 1), b.payday);
  const inDays = Math.round((parse(next).getTime() - parse(t).getTime()) / 86400000);

  return (
    <>
      <div className="cols-2 money-top">
        <div>
      <div className="card stack">
        <span className="label"><Ic i={Briefcase} />net salary</span>
        <div className="grid2">
          <label className="field"><span className="label">amount</span>
            <NumInput value={b.salary} onChange={(n) => mutate((st) => { st.budget.salary = n ?? 0; })} />
          </label>
          <label className="field"><span className="label">payday</span>
            <NumInput value={b.payday} onChange={(n) => mutate((st) => { st.budget.payday = Math.min(28, Math.max(1, Math.round(n ?? 25))); })} />
          </label>
        </div>
        <span className="mono faint" style={{ fontSize: 12 }}>
          next salary {fmtShort(next)} · {inDays === 0 ? 'today' : `in ${inDays}d`} · moves to Fri/Mon on weekends
        </span>
      </div>

        </div>
        <div>
      <div className="section-title">monthly transfers</div>
      <div className="card lines">
        {tr.map(({ g, transfer }) => (
          <div key={g.id} className="line">
            <span className="nm ico-line"><Ic i={ArrowRight} />{g.name}</span>
            <span className="amt">{eur(transfer)}</span>
            {g.remainder && <span className="nt">fixed {eur(subtotal(g.items))} + {eur(transfer - subtotal(g.items))} for spending</span>}
            {g.roundUp && <span className="nt">rounded up to next €100</span>}
          </div>
        ))}
        {!hasRest && (
          <div className="line left-line">
            <span className="nm ico-line"><Ic i={Wallet} />left for spending</span>
            <span className="amt" style={{ color: left < 0 ? 'var(--danger)' : undefined }}>{eur(left)}</span>
            <span className="nt">{left < 0 ? `the transfers are ${eur(-left)} more than the salary` : 'salary minus the transfers above'}</span>
          </div>
        )}
        {hasRest ? (
          <div className="line total">
            <span className="nm">total allocated</span>
            <span className="amt" style={{ color: Math.abs(allocated - b.salary) < 0.01 ? undefined : 'var(--danger)' }}>{eur(allocated)}</span>
            <span className="nt ico-line">fixed costs {eur(fixedTotal)} {Math.abs(allocated - b.salary) < 0.01 ? <span className="tag ok"><Ic i={Check} />equals salary</span> : <span className="tag bad">does not equal salary</span>}</span>
          </div>
        ) : (
          <div className="line total">
            <span className="nm">transfers</span>
            <span className="amt">{eur(transferred)}</span>
            <span className="nt ico-line">fixed costs {eur(fixedTotal)} {left >= 0 ? <span className="tag ok"><Ic i={Check} />fits the salary</span> : <span className="tag bad">more than the salary</span>}</span>
          </div>
        )}
      </div>

        </div>
      </div>

      <div className="masonry">
      {b.groups.map((g, gi) => (
        <section key={g.id}>
          <div className="section-title spread group-title">
            <span>{gi + 1} · {g.name}</span>
            <button className="group-edit" onClick={() => setEditGroup(g)} aria-label={`Edit ${g.name}`}><Ic i={Settings} /></button>
          </div>
          <div className="card lines">
            {g.items.map((it) => (
              <div key={it.id} className="line">
                <button className="nm" onClick={() => setEdit({ gid: g.id, item: it })}>{it.name}</button>
                <span className="amt">{eur(it.amount)}</span>
                {it.note && <span className="nt">{it.note}</span>}
              </div>
            ))}
            <div className="line total"><span className="nm">subtotal</span><span className="amt">{eur(subtotal(g.items))}</span></div>
            <button className="btn sm" style={{ marginTop: 8 }} onClick={() => setEdit({ gid: g.id, item: { id: '', name: '', amount: 0, note: '' } })}><Ic i={Plus} />item</button>
          </div>
        </section>
      ))}

        <button className="btn sm add-group" onClick={() => setEditGroup({ id: '', name: '', items: [] })}><Ic i={Plus} />account / group</button>
        <OwedSection />
      </div>

      {edit && <ItemEditor gid={edit.gid} item={edit.item} onClose={() => setEdit(null)} />}
      {editGroup && <GroupEditor group={editGroup} onClose={() => setEditGroup(null)} />}
    </>
  );
}

function ItemEditor({ gid, item, onClose }: { gid: string; item: BudgetItem; onClose: () => void }) {
  const groups = useApp().budget.groups;
  const [it, setIt] = useState(item);
  const [to, setTo] = useState(gid);
  const save = () => {
    if (!it.name.trim()) return onClose();
    const moved = to !== gid && groups.find((x) => x.id === to);
    mutate((s) => {
      const g = s.budget.groups.find((x) => x.id === gid)!;
      const target = s.budget.groups.find((x) => x.id === to) ?? g;
      if (!it.id) { target.items.push({ ...it, id: uid() }); return; }
      if (target === g) g.items = g.items.map((x) => (x.id === it.id ? it : x));
      else { g.items = g.items.filter((x) => x.id !== it.id); target.items.push(it); }
    }, moved ? `moved ${it.name} to ${moved.name}` : undefined);
    onClose();
  };
  const del = () => {
    mutate((s) => { const g = s.budget.groups.find((x) => x.id === gid)!; g.items = g.items.filter((x) => x.id !== it.id); }, `deleted ${it.name}`);
    onClose();
  };
  return (
    <Sheet title={it.id ? 'edit item' : 'new item'} onClose={onClose} right={<button className="btn primary sm" onClick={save}>save</button>}>
      <div className="stack">
        <label className="field"><span className="label">name</span><input className="input" value={it.name} onChange={(e) => setIt({ ...it, name: e.target.value })} placeholder="🎧 Spotify" /></label>
        <label className="field"><span className="label">amount / month</span><NumInput value={it.amount} onChange={(n) => setIt({ ...it, amount: n ?? 0 })} /></label>
        <label className="field"><span className="label">note</span><input className="input" value={it.note} onChange={(e) => setIt({ ...it, note: e.target.value })} /></label>
        {groups.length > 1 && (
          <label className="field"><span className="label">paid from</span>
            <select className="select" value={to} onChange={(e) => setTo(e.target.value)}>
              {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          </label>
        )}
        {item.id && <button className="btn danger" onClick={del}>delete item</button>}
      </div>
    </Sheet>
  );
}

/** One account / group: rename it, how its transfer is worked out, merge it into another, or remove it. */
function GroupEditor({ group, onClose }: { group: BudgetGroup; onClose: () => void }) {
  const groups = useApp().budget.groups;
  const [g, setG] = useState(group);
  const others = groups.filter((x) => x.id !== group.id);
  const [into, setInto] = useState(others.find((x) => /payment/i.test(x.name))?.id ?? others[0]?.id ?? '');
  const isNew = !group.id;
  const n = group.items.length;

  const save = () => {
    const name = g.name.trim();
    if (!name) return onClose();
    mutate((s) => {
      const b = s.budget;
      if (g.remainder) b.groups.forEach((x) => { x.remainder = false; });
      const next = { ...g, name, roundUp: !!g.roundUp && !g.remainder, remainder: !!g.remainder };
      if (isNew) b.groups.push({ ...next, id: uid(), items: [] });
      else b.groups = b.groups.map((x) => (x.id === g.id ? { ...next, items: x.items } : x));
    });
    onClose();
  };

  const mergeInto = () => {
    const target = groups.find((x) => x.id === into);
    if (!target) return;
    const keeps = group.remainder ? `\n\n${group.name}'s transfer goes away. What's left of the salary shows as "left for spending".` : '';
    if (!confirm(`Move ${n} ${n === 1 ? 'item' : 'items'} to ${target.name} and remove ${group.name}?${keeps}`)) return;
    mutate((s) => {
      const b = s.budget;
      const from = b.groups.find((x) => x.id === group.id), to = b.groups.find((x) => x.id === into);
      if (!from || !to) return;
      to.items.push(...from.items);
      b.groups = b.groups.filter((x) => x.id !== from.id);
    }, `${group.name} moved into ${target.name}`);
    onClose();
  };

  const remove = () => {
    mutate((s) => { s.budget.groups = s.budget.groups.filter((x) => x.id !== group.id); }, `removed ${group.name}`);
    onClose();
  };

  return (
    <Sheet title={isNew ? 'new account / group' : 'edit group'} onClose={onClose} right={<button className="btn primary sm" onClick={save}>save</button>}>
      <div className="stack">
        <label className="field"><span className="label">name</span>
          <input className="input" value={g.name} onChange={(e) => setG({ ...g, name: e.target.value })} placeholder="To ABN Payments" autoFocus={isNew} />
        </label>
        <div className="card lines">
          {group.remainder && (
            <label className="line toggle-line">
              <span className="nm">Gets the rest of the salary</span>
              <input type="checkbox" checked={!!g.remainder} onChange={(e) => setG({ ...g, remainder: e.target.checked })} />
              <span className="nt">Turn off to transfer only this group's items; what's left of the salary then shows as "left for spending".</span>
            </label>
          )}
          <label className="line toggle-line">
            <span className="nm">Round up to the next €100</span>
            <input type="checkbox" checked={!!g.roundUp && !g.remainder} disabled={!!g.remainder} onChange={(e) => setG({ ...g, roundUp: e.target.checked })} />
          </label>
        </div>
        {!isNew && others.length > 0 && n > 0 && (
          <div className="card stack">
            <span className="label">move everything to another group</span>
            <select className="select" value={into} onChange={(e) => setInto(e.target.value)}>
              {others.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
            <button className="btn danger wrap" onClick={mergeInto}>
              move {n} {n === 1 ? 'item' : 'items'} there and remove this group
            </button>
          </div>
        )}
        {!isNew && n === 0 && <button className="btn danger wrap" onClick={remove}>remove this group</button>}
      </div>
    </Sheet>
  );
}

const daysAgo = (d: string) => Math.round((parse(today()).getTime() - parse(d).getTime()) / 86400000);
const ago = (d: string) => { const n = daysAgo(d); return n <= 0 ? 'today' : n === 1 ? 'yesterday' : n < 60 ? `${n}d ago` : `${Math.round(n / 30)} months ago`; };

/** Money someone owes me: open items first (oldest on top), paid ones tucked away. */
function OwedSection() {
  const s = useApp();
  const [edit, setEdit] = useState<Owed | null>(null);
  const [showPaid, setShowPaid] = useState(false);
  const open = s.owed.filter((o) => !o.paid).sort((a, b) => a.since.localeCompare(b.since));
  const paid = s.owed.filter((o) => o.paid).sort((a, b) => (b.paid ?? '').localeCompare(a.paid ?? ''));
  const total = open.reduce((a, o) => a + (o.amount || 0), 0);
  const people = new Set(open.map((o) => o.who.trim().toLowerCase())).size;
  const blank = (): Owed => ({ id: '', who: '', amount: 0, note: '', since: today(), paid: null });

  return (
    <section>
      <div className="section-title"><Ic i={HandCoins} />owed to me</div>
      <div className="card stack">
        <div className="spread">
          <span className="big">{eur(total)}</span>
          <span className="mono faint" style={{ fontSize: 12 }}>
            {open.length ? `${open.length} open · ${people} ${people === 1 ? 'person' : 'people'}` : 'nobody owes you anything ✓'}
          </span>
        </div>
        {open.map((o) => <OwedRow key={o.id} o={o} onEdit={() => setEdit(o)} />)}
        {showPaid && paid.map((o) => <OwedRow key={o.id} o={o} onEdit={() => setEdit(o)} />)}
        <div className="row">
          <button className="btn sm accent" onClick={() => setEdit(blank())}><Ic i={Plus} />someone owes me</button>
          {paid.length > 0 && (
            <button className="btn sm" onClick={() => setShowPaid(!showPaid)}>{showPaid ? 'hide paid' : `show paid · ${paid.length}`}</button>
          )}
        </div>
      </div>
      {edit && <OwedEditor item={edit} people={[...new Set(s.owed.map((o) => o.who.trim()))]} onClose={() => setEdit(null)} />}
    </section>
  );
}

function OwedRow({ o, onEdit }: { o: Owed; onEdit: () => void }) {
  const toggle = () =>
    mutate((s) => { const x = s.owed.find((y) => y.id === o.id); if (x) x.paid = x.paid ? null : today(); },
      o.paid ? `${o.who}: open again` : `${o.who} paid ${eur(o.amount)} ✓`);
  return (
    <div className={`gift-row owed-row${o.paid ? ' bought' : ''}`}>
      <button className="gift-check" aria-label={o.paid ? 'Mark not paid' : 'Mark paid back'} onClick={toggle}>{o.paid && <Ic i={Check} />}</button>
      <button className="gift-body" onClick={onEdit}>
        <span className="gift-kind">{o.who}{o.note ? ` · ${o.note}` : ''}</span>
        <span className="gift-note owed-meta">{o.paid ? `paid back ${fmtShort(o.paid)}` : <>since {fmtShort(o.since)} <span className={`tag ${daysAgo(o.since) > 60 ? 'bad' : daysAgo(o.since) > 21 ? 'warn' : ''}`}>{ago(o.since)}</span></>}</span>
      </button>
      <span className="owed-amt">{eur(o.amount)}</span>
    </div>
  );
}

function OwedEditor({ item, people, onClose }: { item: Owed; people: string[]; onClose: () => void }) {
  const [o, setO] = useState(item);
  const save = () => {
    if (!o.who.trim() || !o.amount) return onClose();
    const clean = { ...o, who: o.who.trim(), note: o.note.trim() };
    mutate((s) => {
      if (!clean.id) s.owed.push({ ...clean, id: uid() });
      else s.owed = s.owed.map((x) => (x.id === clean.id ? clean : x));
    });
    onClose();
  };
  const del = () => {
    mutate((s) => { s.owed = s.owed.filter((x) => x.id !== o.id); }, `deleted ${o.who} ${eur(o.amount)}`);
    onClose();
  };
  return (
    <Sheet title={o.id ? 'edit' : 'someone owes me'} onClose={onClose} right={<button className="btn primary sm" onClick={save}>save</button>}>
      <div className="stack">
        <label className="field"><span className="label">who</span>
          <input className="input" value={o.who} onChange={(e) => setO({ ...o, who: e.target.value })} placeholder="name" list="owed-people" autoFocus={!o.id} />
          <datalist id="owed-people">{people.map((p) => <option key={p} value={p} />)}</datalist>
        </label>
        <div className="grid2">
          <label className="field"><span className="label">amount €</span><NumInput value={o.amount || null} onChange={(n) => setO({ ...o, amount: n ?? 0 })} /></label>
          <label className="field"><span className="label">since</span><input className="input" type="date" value={o.since} onChange={(e) => setO({ ...o, since: e.target.value || today() })} /></label>
        </div>
        <label className="field"><span className="label">what for (optional)</span>
          <input className="input" value={o.note} onChange={(e) => setO({ ...o, note: e.target.value })} placeholder="🍕 dinner, concert tickets…" />
        </label>
        {o.id && (
          <button className="btn" onClick={() => setO({ ...o, paid: o.paid ? null : today() })}>
            {o.paid ? `paid back ${fmtShort(o.paid)}: mark open again` : <><Ic i={Check} />mark paid back today</>}
          </button>
        )}
        {o.id && <button className="btn danger" onClick={del}>delete</button>}
      </div>
    </Sheet>
  );
}
