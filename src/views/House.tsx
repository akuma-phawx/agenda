import { useState } from 'react';
import { eur, mutate, uid, useApp } from '../store';
import type { House, HouseCalc, HouseItem } from '../types';
import { NumInput, Sheet } from '../ui';
import { ArrowDown, ArrowUp, Check, Ic } from '../icons';

/** Starter-exemption threshold (woningwaardegrens): €555k for a 2026 transfer, €615k from 2027. Update for 2028+. */
export const threshold = (year: number) => (year <= 2026 ? 555000 : 615000);

export const calcAmount = (h: House, c: HouseCalc) => {
  switch (c) {
    case 'down': return h.price - h.mortgage;
    case 'deposit': return h.price * 0.1 * 0.01; // bank guarantee fee ~1% of the 10% deposit
    case 'tax': return !h.ownerOccupied ? h.price * 0.08 : h.starter && h.price <= threshold(h.deedYear) ? 0 : h.price * 0.02;
    case 'buffer': return h.price * 0.05;
  }
};

const CALC_NOTE: Record<HouseCalc, string> = {
  down: 'price − mortgage',
  deposit: '1% of the 10% deposit (bank guarantee)',
  tax: '0% with starter exemption under threshold · 2% own home · 8% not main home',
  buffer: '5% of the price',
};

export function HouseView() {
  const s = useApp();
  const h = s.house;
  const [edit, setEdit] = useState<HouseItem | null>(null);
  const set = (fn: (x: House) => void) => mutate((st) => fn(st.house));

  let running = 0;
  const rows = h.items.map((it) => {
    const amt = it.calc ? calcAmount(h, it.calc) : it.amount ?? 0;
    running += amt;
    return { it, amt, running };
  });
  const total = running;
  const gap = total - h.myMoney;
  const ltv = h.price ? (h.mortgage / h.price) * 100 : 0;

  return (
    <>
      <header className="top">
        <h1><span className="num">04</span>house</h1>
        <button className="btn accent" onClick={() => setEdit({ id: '', name: '', note: '', amount: 0 })}>+ cost</button>
      </header>

      <div className="cols-2 house-cols">
        <div>
      <div className="card stack">
        <span className="label">cash needed · €{Math.round(h.price / 1000)}k / €{Math.round(h.mortgage / 1000)}k</span>
        <span className="big">{eur(total, 0)}</span>
        <div className="bar"><i style={{ width: `${total ? Math.min(100, (h.myMoney / total) * 100) : 0}%` }} /></div>
        <div className="spread mono" style={{ fontSize: 12 }}>
          <span className="muted">have {eur(h.myMoney, 0)}</span>
          {gap > 0 ? <span className="tag bad">{eur(gap, 0)} to go</span> : <span className="tag ok"><Ic i={Check} />covered</span>}
        </div>
      </div>

      <div className="section-title">inputs</div>
      <div className="card stack">
        <div className="grid2">
          <label className="field"><span className="label">house price</span><NumInput value={h.price} onChange={(n) => set((x) => { x.price = n ?? 0; })} /></label>
          <label className="field"><span className="label">mortgage</span><NumInput value={h.mortgage} onChange={(n) => set((x) => { x.mortgage = n ?? 0; })} /></label>
          <label className="field"><span className="label">deed year</span><NumInput value={h.deedYear} onChange={(n) => set((x) => { x.deedYear = Math.round(n ?? 2027); })} /></label>
          <label className="field"><span className="label">my money</span><NumInput value={h.myMoney} onChange={(n) => set((x) => { x.myMoney = n ?? 0; })} /></label>
        </div>
        <label className="toggle"><span>Starter exemption (18–34 at transfer, never used)</span>
          <input type="checkbox" checked={h.starter} onChange={(e) => set((x) => { x.starter = e.target.checked; })} /></label>
        <label className="toggle"><span>Owner-occupied (main home)</span>
          <input type="checkbox" checked={h.ownerOccupied} onChange={(e) => set((x) => { x.ownerOccupied = e.target.checked; })} /></label>
        <div className="mono faint" style={{ fontSize: 12 }}>
          starter threshold {eur(threshold(h.deedYear), 0)} · {h.price <= threshold(h.deedYear) ? 'price is under it' : 'price is over it'} · LTV {ltv.toFixed(0)}%
        </div>
      </div>

        </div>
        <div>
      <div className="section-title">costs · running total</div>
      <p className="mono faint" style={{ fontSize: 11, margin: '-4px 0 8px' }}>your money is applied top to bottom · <span style={{ color: 'var(--s-done)' }}>green = already covered</span></p>
      <div className="card lines">
        {rows.map(({ it, amt, running }) => {
          // Money is applied top to bottom: a cost is covered once your money reaches its running total.
          const before = running - amt;
          const cov = h.myMoney >= running ? 'covered' : amt > 0 && h.myMoney > before ? 'partial' : '';
          return (
            <div key={it.id} className={`line house-line ${cov}`}>
              <button className="nm" onClick={() => setEdit(it)}>
                {cov === 'covered' && amt > 0 && <span className="cov-tick"><Ic i={Check} /> </span>}
                {it.name}{it.calc && <span className="faint mono" style={{ fontSize: 10 }}> · auto</span>}
              </button>
              <span className="amt">{eur(amt, 0)}</span>
              <span className="nt">
                Σ {eur(running, 0)} · {cov === 'partial' ? <span className="cov-part">{eur(h.myMoney - before, 0)} covered, {eur(running - h.myMoney, 0)} to go · </span> : null}
                {it.calc ? CALC_NOTE[it.calc] : it.note}
              </span>
              {cov === 'partial' && <div className="bar cov-bar"><i style={{ width: `${((h.myMoney - before) / amt) * 100}%` }} /></div>}
            </div>
          );
        })}
        <div className="line total"><span className="nm">total</span><span className="amt">{eur(total, 0)}</span></div>
      </div>

        </div>
      </div>

      {edit && <HouseItemEditor item={edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function HouseItemEditor({ item, onClose }: { item: HouseItem; onClose: () => void }) {
  const [it, setIt] = useState(item);
  const save = () => {
    if (!it.name.trim()) return onClose();
    mutate((s) => {
      if (!it.id) s.house.items.push({ ...it, id: uid() });
      else s.house.items = s.house.items.map((x) => (x.id === it.id ? it : x));
    });
    onClose();
  };
  const move = (dir: -1 | 1) => {
    mutate((s) => {
      const i = s.house.items.findIndex((x) => x.id === it.id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= s.house.items.length) return;
      [s.house.items[i], s.house.items[j]] = [s.house.items[j], s.house.items[i]];
    });
  };
  const del = () => {
    mutate((s) => { s.house.items = s.house.items.filter((x) => x.id !== it.id); }, `deleted ${it.name}`);
    onClose();
  };
  return (
    <Sheet title={it.id ? 'edit cost' : 'new cost'} onClose={onClose} right={<button className="btn primary sm" onClick={save}>save</button>}>
      <div className="stack">
        <label className="field"><span className="label">name</span><input className="input" value={it.name} onChange={(e) => setIt({ ...it, name: e.target.value })} /></label>
        {it.calc ? (
          <p className="muted mono" style={{ fontSize: 12, margin: 0 }}>calculated: {CALC_NOTE[it.calc]}</p>
        ) : (
          <label className="field"><span className="label">amount €</span><NumInput value={it.amount ?? 0} onChange={(n) => setIt({ ...it, amount: n ?? 0 })} /></label>
        )}
        <label className="field"><span className="label">note</span><textarea className="textarea" value={it.note} onChange={(e) => setIt({ ...it, note: e.target.value })} /></label>
        {item.id && (
          <div className="row">
            <button className="btn" onClick={() => move(-1)}><Ic i={ArrowUp} />up</button>
            <button className="btn" onClick={() => move(1)}><Ic i={ArrowDown} />down</button>
            <button className="btn danger" style={{ marginLeft: 'auto' }} onClick={del}>delete</button>
          </div>
        )}
      </div>
    </Sheet>
  );
}
