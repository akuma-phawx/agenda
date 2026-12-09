import { useState } from 'react';
import { addMonths, fmtShort, iso, monthKey, parse, today } from '../dates';
import { eur, mutate, uid, useApp } from '../store';
import type { Budget, BudgetItem } from '../types';
import { NumInput, Sheet } from '../ui';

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
  const tr = transfers(b);
  const allocated = tr.reduce((a, x) => a + x.transfer, 0);
  const fixedTotal = tr.reduce((a, x) => a + x.sub, 0);

  const t = today();
  let next = payDate(monthKey(t), b.payday);
  if (next < t) next = payDate(addMonths(monthKey(t), 1), b.payday);
  const inDays = Math.round((parse(next).getTime() - parse(t).getTime()) / 86400000);

  return (
    <>
      <div className="cols-2 money-top">
        <div>
      <div className="card stack">
        <span className="label">💼 net salary</span>
        <div className="grid2">
          <label className="field"><span className="label">amount</span>
            <NumInput value={b.salary} onChange={(n) => mutate((st) => { st.budget.salary = n ?? 0; })} />
          </label>
          <label className="field"><span className="label">payday</span>
            <NumInput value={b.payday} onChange={(n) => mutate((st) => { st.budget.payday = Math.min(28, Math.max(1, Math.round(n ?? 25))); })} />
          </label>
        </div>
        <span className="mono faint" style={{ fontSize: 12 }}>
          next salary {fmtShort(next)} · {inDays === 0 ? 'today 🎉' : `in ${inDays}d`} · moves to Fri/Mon on weekends
        </span>
      </div>

        </div>
        <div>
      <div className="section-title">monthly transfers</div>
      <div className="card lines">
        {tr.map(({ g, transfer }) => (
          <div key={g.id} className="line">
            <span className="nm">→ {g.name}</span>
            <span className="amt">{eur(transfer)}</span>
            {g.remainder && <span className="nt">fixed {eur(subtotal(g.items))} + {eur(transfer - subtotal(g.items))} for spending</span>}
            {g.roundUp && <span className="nt">rounded up to next €100</span>}
          </div>
        ))}
        <div className={`line total`}>
          <span className="nm">total allocated</span>
          <span className="amt" style={{ color: Math.abs(allocated - b.salary) < 0.01 ? undefined : 'var(--danger)' }}>{eur(allocated)}</span>
          <span className="nt">fixed costs {eur(fixedTotal)} · {Math.abs(allocated - b.salary) < 0.01 ? 'equals salary ✓' : 'does not equal salary'}</span>
        </div>
      </div>

        </div>
      </div>

      <div className="masonry">
      {b.groups.map((g, gi) => (
        <section key={g.id}>
          <div className="section-title">{gi + 1} · {g.name}</div>
          <div className="card lines">
            {g.items.map((it) => (
              <div key={it.id} className="line">
                <button className="nm" onClick={() => setEdit({ gid: g.id, item: it })}>{it.name}</button>
                <span className="amt">{eur(it.amount)}</span>
                {it.note && <span className="nt">{it.note}</span>}
              </div>
            ))}
            <div className="line total"><span className="nm">subtotal</span><span className="amt">{eur(subtotal(g.items))}</span></div>
            <button className="btn sm" style={{ marginTop: 8 }} onClick={() => setEdit({ gid: g.id, item: { id: '', name: '', amount: 0, note: '' } })}>+ item</button>
          </div>
        </section>
      ))}

      </div>

      {edit && <ItemEditor gid={edit.gid} item={edit.item} onClose={() => setEdit(null)} />}
    </>
  );
}

function ItemEditor({ gid, item, onClose }: { gid: string; item: BudgetItem; onClose: () => void }) {
  const [it, setIt] = useState(item);
  const save = () => {
    if (!it.name.trim()) return onClose();
    mutate((s) => {
      const g = s.budget.groups.find((x) => x.id === gid)!;
      if (!it.id) g.items.push({ ...it, id: uid() });
      else g.items = g.items.map((x) => (x.id === it.id ? it : x));
    });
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
        {item.id && <button className="btn danger" onClick={del}>delete item</button>}
      </div>
    </Sheet>
  );
}
