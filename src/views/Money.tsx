import { useMemo, useState } from 'react';
import { addMonths, fmtMonth, fmtShort, iso, monthKey, parse, today } from '../dates';
import { eur, mutate, uid, useApp } from '../store';
import type { Budget, BudgetItem, Tx } from '../types';
import { NumInput, Sheet, useToast } from '../ui';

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
  const [tab, setTab] = useState<'flow' | 'log'>(() => (localStorage.getItem('moneyTab') as 'flow' | 'log') || 'flow');
  const set = (t: 'flow' | 'log') => { setTab(t); localStorage.setItem('moneyTab', t); };
  return (
    <>
      <header className="top">
        <h1><span className="num">03</span>money</h1>
        <div className="seg">
          <button className={tab === 'flow' ? 'on' : ''} onClick={() => set('flow')}>flow</button>
          <button className={tab === 'log' ? 'on' : ''} onClick={() => set('log')}>log</button>
        </div>
      </header>
      {tab === 'flow' ? <Flow /> : <Log />}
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

const EXTRA_CATS = ['🛒 Groceries', '🍽️ Eating out', '✈️ Travel', '🛍️ Shopping', '🎁 Gifts', '💆 Wellness', '🖋️ Tattoos', '💰 Side income', '↩️ Refund', '📦 Other'];

function Log() {
  const s = useApp();
  const [mkey, setMkey] = useState(monthKey(today()));
  const [edit, setEdit] = useState<Tx | null>(null);
  const [toast, show] = useToast();

  const txs = s.transactions.filter((t) => t.date.startsWith(mkey)).sort((a, b) => b.date.localeCompare(a.date));
  const inc = txs.filter((t) => t.kind === 'in').reduce((a, t) => a + t.amount, 0);
  const out = txs.filter((t) => t.kind === 'out').reduce((a, t) => a + t.amount, 0);
  const tr = transfers(s.budget);
  const plannedFixed = tr.reduce((a, x) => a + x.sub, 0);
  const spendingBudget = tr.filter((x) => x.g.remainder).reduce((a, x) => a + x.transfer - x.sub, 0);
  const plannedOut = plannedFixed + spendingBudget;

  const fixedNames = new Set(s.budget.groups.flatMap((g) => g.items.map((i) => i.name)));
  const variableOut = txs.filter((t) => t.kind === 'out' && !fixedNames.has(t.category)).reduce((a, t) => a + t.amount, 0);

  const cats = useMemo(() => {
    const m = new Map<string, number>();
    txs.filter((t) => t.kind === 'out').forEach((t) => m.set(t.category || '📦 Other', (m.get(t.category || '📦 Other') ?? 0) + t.amount));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [txs]);
  const maxCat = cats[0]?.[1] ?? 1;

  const allCats = [...new Set([...s.budget.groups.flatMap((g) => g.items.map((i) => i.name)), ...EXTRA_CATS, ...s.transactions.map((t) => t.category)])].filter(Boolean);

  const logFixed = () => {
    const pd = payDate(mkey, s.budget.payday);
    let added = 0;
    mutate((st) => {
      const has = (cat: string, kind: 'in' | 'out') => st.transactions.some((t) => t.date.startsWith(mkey) && t.category === cat && t.kind === kind && t.note === 'auto');
      if (!has('💼 Salary', 'in')) { st.transactions.push({ id: uid(), date: pd, kind: 'in', amount: st.budget.salary, category: '💼 Salary', note: 'auto' }); added++; }
      for (const g of st.budget.groups) for (const it of g.items) {
        if (it.amount > 0 && !has(it.name, 'out')) { st.transactions.push({ id: uid(), date: pd, kind: 'out', amount: it.amount, category: it.name, note: 'auto' }); added++; }
      }
    }, 'logged salary + fixed costs');
    show(added ? `logged ${added} entries` : 'already logged for this month');
  };

  return (
    <>
      <div className="cal-toolbar">
        <span className="cal-range">{fmtMonth(mkey)}</span>
        <div className="cal-nav">
          <button className="btn" onClick={() => setMkey(addMonths(mkey, -1))}>← prev</button>
          <button className="btn accent" onClick={() => setMkey(monthKey(today()))}>this month</button>
          <button className="btn" onClick={() => setMkey(addMonths(mkey, 1))}>next →</button>
        </div>
      </div>

      <div className="grid3">
        <div className="stat"><div className="v" style={{ fontSize: 16, color: 'var(--accent)' }}>{eur(inc, 0)}</div><div className="k">income</div></div>
        <div className="stat"><div className="v" style={{ fontSize: 16 }}>{eur(out, 0)}</div><div className="k">outcome</div></div>
        <div className="stat"><div className="v" style={{ fontSize: 16, color: inc - out >= 0 ? 'var(--accent)' : 'var(--danger)' }}>{eur(inc - out, 0)}</div><div className="k">net</div></div>
      </div>

      <div className="card stack" style={{ marginTop: 8 }}>
        <div className="spread"><span className="label">vs plan</span><span className="mono faint" style={{ fontSize: 12 }}>planned out {eur(plannedOut, 0)}</span></div>
        <div className="catbar">
          <span>fixed costs</span><span className="mono">{eur(out - variableOut, 0)} / {eur(plannedFixed, 0)}</span>
          <div className="bar"><i style={{ width: `${Math.min(100, ((out - variableOut) / (plannedFixed || 1)) * 100)}%` }} /></div>
        </div>
        <div className="catbar">
          <span>spending (Revolut)</span><span className="mono" style={{ color: variableOut > spendingBudget ? 'var(--danger)' : undefined }}>{eur(variableOut, 0)} / {eur(spendingBudget, 0)}</span>
          <div className="bar"><i style={{ width: `${Math.min(100, (variableOut / (spendingBudget || 1)) * 100)}%`, background: variableOut > spendingBudget ? 'var(--danger)' : undefined }} /></div>
        </div>
        <div className="row">
          <button className="btn primary" style={{ flex: 1 }} onClick={() => setEdit({ id: '', date: mkey === monthKey(today()) ? today() : mkey + '-01', kind: 'out', amount: 0, category: '', note: '' })}>+ entry</button>
          <button className="btn" onClick={logFixed}>log salary + fixed</button>
        </div>
      </div>

      {cats.length > 0 && (
        <>
          <div className="section-title">where it went</div>
          <div className="card stack">
            {cats.slice(0, 8).map(([c, v]) => (
              <div key={c} className="catbar">
                <span>{c}</span><span className="mono">{eur(v, 0)}</span>
                <div className="bar"><i style={{ width: `${(v / maxCat) * 100}%`, background: fixedNames.has(c) ? 'var(--line-2)' : undefined }} /></div>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="section-title">entries</div>
      {txs.length === 0 ? <p className="empty">no entries this month.</p> : (
        <div className="card lines">
          {txs.map((t) => (
            <div key={t.id} className="line">
              <button className="nm" onClick={() => setEdit(t)}>{t.category || '📦 Other'}</button>
              <span className={`amt ${t.kind}`}>{t.kind === 'in' ? '+' : '−'}{eur(t.amount)}</span>
              <span className="nt">{fmtShort(t.date)}{t.note && t.note !== 'auto' ? ` · ${t.note}` : t.note === 'auto' ? ' · from plan' : ''}</span>
            </div>
          ))}
        </div>
      )}

      {edit && <TxEditor tx={edit} cats={allCats} onClose={() => setEdit(null)} />}
      {toast}
    </>
  );
}

function TxEditor({ tx, cats, onClose }: { tx: Tx; cats: string[]; onClose: () => void }) {
  const [t, setT] = useState(tx);
  const save = () => {
    if (!t.amount) return onClose();
    mutate((s) => {
      if (!t.id) s.transactions.push({ ...t, id: uid() });
      else s.transactions = s.transactions.map((x) => (x.id === t.id ? t : x));
    });
    onClose();
  };
  const del = () => {
    mutate((s) => { s.transactions = s.transactions.filter((x) => x.id !== t.id); }, `deleted ${t.category || 'entry'} ${eur(t.amount)}`);
    onClose();
  };
  return (
    <Sheet title={t.id ? 'edit entry' : 'new entry'} onClose={onClose} right={<button className="btn primary sm" onClick={save}>save</button>}>
      <div className="stack">
        <div className="seg" style={{ alignSelf: 'flex-start' }}>
          <button className={t.kind === 'out' ? 'on' : ''} onClick={() => setT({ ...t, kind: 'out' })}>− outcome</button>
          <button className={t.kind === 'in' ? 'on' : ''} onClick={() => setT({ ...t, kind: 'in' })}>+ income</button>
        </div>
        <div className="grid2">
          <label className="field"><span className="label">amount €</span><NumInput value={t.amount || null} onChange={(n) => setT({ ...t, amount: n ?? 0 })} placeholder="0.00" /></label>
          <label className="field"><span className="label">date</span><input className="input" type="date" value={t.date} onChange={(e) => setT({ ...t, date: e.target.value })} /></label>
        </div>
        <label className="field"><span className="label">category</span>
          <input className="input" list="tx-cats" value={t.category} onChange={(e) => setT({ ...t, category: e.target.value })} placeholder="🛒 Groceries" />
          <datalist id="tx-cats">{cats.map((c) => <option key={c} value={c} />)}</datalist>
        </label>
        <div className="row">
          {EXTRA_CATS.slice(0, 8).map((c) => (
            <button key={c} className={`chip${t.category === c ? ' on' : ''}`} onClick={() => setT({ ...t, category: c })}>{c}</button>
          ))}
        </div>
        <label className="field"><span className="label">note</span><input className="input" value={t.note === 'auto' ? '' : t.note} onChange={(e) => setT({ ...t, note: e.target.value })} /></label>
        {tx.id && <button className="btn danger" onClick={del}>delete entry</button>}
      </div>
    </Sheet>
  );
}
