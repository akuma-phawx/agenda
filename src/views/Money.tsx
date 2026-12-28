import { useState } from 'react';
import { addMonths, fmtShort, iso, monthKey, parse, today } from '../dates';
import { eur, mutate, uid, useApp } from '../store';
import { breakdown, percents, RULE } from '../rule';
import type { Budget, BudgetGroup, BudgetItem, RuleId } from '../types';
import { NumInput, Sheet } from '../ui';
import { ArrowRight, Briefcase, Check, ChevronRight, Ic, Plus, Settings, Wallet } from '../icons';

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
        <h1>money</h1>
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

      {b.salary > 0 && (
        <>
          <RuleCard b={b} />
        </>
      )}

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
            <span>{gi + 1} · {g.name}{ruleName(g.rule) && <small className="group-rule">{ruleName(g.rule)}</small>}</span>
            <button className="group-edit" onClick={() => setEditGroup(g)} aria-label={`Edit ${g.name}`}><Ic i={Settings} /></button>
          </div>
          <div className="card lines">
            {g.items.map((it) => (
              <div key={it.id} className="line">
                <button className="nm" onClick={() => setEdit({ gid: g.id, item: it })}>{it.name}</button>
                <span className="amt">{eur(it.amount)}</span>
                {(it.note || (it.rule && it.rule !== g.rule)) && <span className="nt">{it.note}{it.rule && it.rule !== g.rule && <span className="tag item-rule">{ruleName(it.rule)}</span>}</span>}
              </div>
            ))}
            <div className="line total"><span className="nm">subtotal</span><span className="amt">{eur(subtotal(g.items))}</span></div>
            <button className="btn sm" style={{ marginTop: 8 }} onClick={() => setEdit({ gid: g.id, item: { id: '', name: '', amount: 0, note: '' } })}><Ic i={Plus} />item</button>
          </div>
        </section>
      ))}

        <button className="btn sm add-group" onClick={() => setEditGroup({ id: '', name: '', items: [] })}><Ic i={Plus} />account / group</button>
      </div>

      {edit && <ItemEditor gid={edit.gid} item={edit.item} onClose={() => setEdit(null)} />}
      {editGroup && <GroupEditor group={editGroup} onClose={() => setEditGroup(null)} />}
    </>
  );
}

const ruleName = (id?: RuleId) => RULE.find((r) => r.id === id)?.name;

/** Pick a part of the rule of thumb. `none` is what no choice means here. */
function RulePick({ value, none, onChange, label }: { value?: RuleId; none: string; onChange: (r: RuleId | undefined) => void; label?: string }) {
  return (
    <select className="select" value={value ?? ''} aria-label={label} onChange={(e) => onChange((e.target.value || undefined) as RuleId | undefined)}>
      <option value="">{none}</option>
      {RULE.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
    </select>
  );
}

const pctText = (n: number) => `${Math.round(n * 10) / 10}%`;

/** How the salary should split against where it really goes. Tap a part to see what is in it. */
function RuleCard({ b }: { b: Budget }) {
  const [open, setOpen] = useState<RuleId | null>(null);
  const [editing, setEditing] = useState(false);
  const { parts, loose } = breakdown(b);
  const assign = (id: string, name: string, rule?: RuleId) => mutate((s) => {
    if (id === 'left') s.budget.leftRule = rule;
    else s.budget.groups = s.budget.groups.map((g) => (g.id === id ? { ...g, rule } : g));
  }, rule ? `${name} counts as ${ruleName(rule)}` : undefined);
  return (
    <>
      <div className="section-title spread">
        <span>rule of thumb</span>
        <button className="btn sm" onClick={() => setEditing(true)}>edit</button>
      </div>
      <div className="card rule-card">
        {parts.map((p) => {
          const diff = Math.round((p.actual - p.target) * 100) / 100;
          // spending more than planned, or investing less, is what needs a look
          const off = p.id === 'living' || p.id === 'free' ? diff > 0 : diff < 0;
          const top = Math.max(p.target, p.actual, 1);
          return (
            <div key={p.id} className="rule-part">
              <button className="rule-row" onClick={() => setOpen(open === p.id ? null : p.id)} aria-expanded={open === p.id}>
                <span className="nm">{p.name}<Ic i={ChevronRight} className="faint" /></span>
                <span className="rule-now">{eur(p.actual, 0)}<small> of {eur(p.target, 0)}</small></span>
                <span className={`rule-bar${off ? ' off' : ''}`} aria-hidden="true"><i style={{ width: `${(p.actual / top) * 100}%` }} /><b style={{ left: `${(p.target / top) * 100}%` }} /></span>
                <span className="nt">{b.salary > 0 ? pctText((p.actual / b.salary) * 100) : '0%'} now, {pctText(p.pct)} planned</span>
                <span className={`nt rule-diff${off ? ' off' : ''}`}>{Math.abs(diff) < 0.5 ? 'on target' : `${eur(Math.abs(diff), 0)} ${diff > 0 ? 'over' : 'under'}`}</span>
              </button>
              {open === p.id && (
                <ul className="rule-lines">
                  {!p.lines.length && <li><span className="faint">nothing counts here yet: {p.note}</span></li>}
                  {p.lines.map((l, i) => <li key={i}><span>{l.name}{l.from && <small>{l.from}</small>}</span><span className="amt">{eur(l.amount)}</span></li>)}
                </ul>
              )}
            </div>
          );
        })}
        {loose.length > 0 && (
          <div className="rule-loose">
            <span className="label">not in a category yet</span>
            {loose.map((l) => (
              <div key={l.id} className="rule-loose-row">
                <span className="nm">{l.name}<small>{eur(l.amount)}</small></span>
                <RulePick none="choose" label={`Category for ${l.name}`} onChange={(r) => assign(l.id, l.name, r)} />
              </div>
            ))}
          </div>
        )}
      </div>
      {editing && <RuleEditor b={b} onClose={() => setEditing(false)} />}
    </>
  );
}

function RuleEditor({ b, onClose }: { b: Budget; onClose: () => void }) {
  const [pct, setPct] = useState(() => percents(b));
  const [left, setLeft] = useState(b.leftRule);
  const total = Math.round(RULE.reduce((a, r) => a + pct[r.id], 0) * 100) / 100;
  const ok = total === 100 && RULE.every((r) => pct[r.id] >= 0);
  const save = () => {
    mutate((s) => { s.budget.rulePct = pct; s.budget.leftRule = left; }, 'rule of thumb changed');
    onClose();
  };
  return (
    <Sheet title="rule of thumb" onClose={onClose} right={<button className="btn primary sm" onClick={save} disabled={!ok}>save</button>}>
      <div className="stack">
        {RULE.map((r) => (
          <label key={r.id} className="rule-ed">
            <span className="nm">{r.name}<small>{eur((b.salary * pct[r.id]) / 100, 0)} a month</small></span>
            <span className="rule-ed-in"><NumInput value={pct[r.id]} onChange={(n) => setPct({ ...pct, [r.id]: n ?? 0 })} />%</span>
          </label>
        ))}
        <p className={`rule-total${ok ? '' : ' off'}`} role="status">{ok ? 'Adds up to 100%.' : total < 100 ? `${pctText(100 - total)} still to give out.` : `${pctText(total - 100)} too much.`}</p>
        <button className="btn" onClick={() => setPct(Object.fromEntries(RULE.map((r) => [r.id, r.pct])) as Record<RuleId, number>)}>back to {RULE.map((r) => r.pct).join(' / ')}</button>
        {!b.groups.some((g) => g.remainder) && (
          <label className="field"><span className="label">left for spending counts as</span><RulePick value={left} none="no category" onChange={setLeft} /></label>
        )}
        <p className="hint">To choose a category for an account, use the gear next to its name. An item inside it can have its own.</p>
      </div>
    </Sheet>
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
        <label className="field"><span className="label">rule of thumb</span>
          <RulePick value={it.rule} none={(() => { const r = ruleName(groups.find((x) => x.id === to)?.rule); return r ? `same as its account (${r})` : 'same as its account'; })()} onChange={(rule) => setIt({ ...it, rule })} />
        </label>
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
        <label className="field"><span className="label">rule of thumb</span>
          <RulePick value={g.rule} none="no category" onChange={(rule) => setG({ ...g, rule })} />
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
