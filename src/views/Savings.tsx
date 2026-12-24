/**
 * The savings plan: how much by when, what that asks of every month, and whether the plan gets there.
 * The sums are in ../savings.ts. A plan line can be switched off to see what the rest does without it.
 */
import { useMemo, useState } from 'react';
import { fmtMonth, fmtMonthShort, fmtShort, today } from '../dates';
import { Check, Ic, Plus } from '../icons';
import { balances, byMonth, latest, MAX_LINES, MAX_TARGETS, planIn, projection, shiftMonth, targetViews, type TargetView } from '../savings';
import { eur, mutate, uid, useApp } from '../store';
import type { SavingsLine, SavingsTarget, State } from '../types';
import { NumInput, Sheet } from '../ui';

const e0 = (n: number) => eur(n, 0);
/** €300k, €1.2m: for the chart, where there is no room for the whole number. */
export const short = (n: number) => {
  const a = Math.abs(n), sign = n < 0 ? '−' : '';
  const cut = (x: number) => String(Math.round(x * 10) / 10);
  return `${sign}€${a >= 999_950 ? `${cut(a / 1e6)}m` : a >= 1000 ? `${a >= 100_000 ? Math.round(a / 1000) : cut(a / 1000)}k` : Math.round(a)}`;
};
const daysSince = (d: string, t: string) => Math.round((Date.parse(t) - Date.parse(d)) / 86400000);

/** The target to look at first: the next one not reached yet. */
export const nextTarget = (s: State, t = today()): TargetView | null => targetViews(s.savings, t, s.budget.payday).find((v) => v.state !== 'reached') ?? null;

export function SavingsView() {
  const s = useApp();
  const t = today();
  const sv = s.savings, payday = s.budget.payday;
  const [sheet, setSheet] = useState<'balance' | null>(null);
  const [target, setTarget] = useState<SavingsTarget | null>(null);
  const [line, setLine] = useState<SavingsLine | null>(null);

  const now = latest(sv, t);
  const have = now?.amount ?? 0;
  const views = targetViews(sv, t, payday);
  const next = views.find((v) => v.state !== 'reached') ?? null;
  const stale = now ? daysSince(now.date, t) > 35 : false;
  const nextMonth = shiftMonth(t.slice(0, 7), 1);
  const history = balances(sv).reverse();

  const newTarget = () => {
    const last = byMonth(sv.targets).pop();
    setTarget({ id: '', amount: 0, by: last ? shiftMonth(last.by, 12) : `${Number(t.slice(0, 4)) + 1}-12`, note: '' });
  };
  const newLine = () => setLine({ id: '', name: '', kind: 'monthly', amount: 0, from: '', until: '', note: '' });

  return (
    <>
      <header className="top">
        <h1>savings plan</h1>
        {sv.targets.length > 0 && <button className="btn accent" onClick={() => setSheet('balance')}>{now ? 'update balance' : 'add balance'}</button>}
      </header>

      {!sv.targets.length ? (
        <div className="sv-empty">
          <p className="page-line">How much, and by when?</p>
          <p className="lede">Set a target. This page then works out what every month has to bring in, and shows whether your plan gets there.</p>
          <button className="btn primary big-btn" onClick={newTarget}><Ic i={Plus} />set a target</button>
        </div>
      ) : (
        <>
          <div className="sv-hero">
            <div className="sv-now">{now ? e0(have) : '€–'}</div>
            <p className="sv-of">{now
              ? next ? <>saved, of {e0(next.target.amount)} by the end of {fmtMonth(next.target.by)}</> : 'saved. Every target is reached.'
              : <>Your target is {e0((next ?? views[0]).target.amount)} by the end of {fmtMonth((next ?? views[0]).target.by)}.</>}</p>
            {now && next && <div className="bar sv-bar"><i style={{ width: `${Math.max(0, Math.min(100, (have / next.target.amount) * 100))}%` }} /></div>}
            {!now && <button className="sv-ask" onClick={() => setSheet('balance')}>What do you have saved today? Until you say, this counts from zero.</button>}
            {stale && now && <button className="sv-ask" onClick={() => setSheet('balance')}>This balance is from {fmtShort(now.date)}. What is it today?</button>}
          </div>

          <div className="cols-2 sv-cols">
            <div>
              {next && <Verdict v={next} lines={sv.lines.length} />}
              <Climb s={s} t={t} />
              <div className="section-title spread">targets
                <button className="btn sm" disabled={sv.targets.length >= MAX_TARGETS} onClick={newTarget}><Ic i={Plus} />target</button></div>
              <div className="card lines linklist">
                {views.map((v) => (
                  <button className="line" key={v.target.id} onClick={() => setTarget(v.target)}>
                    <span className="nm sv-target">{e0(v.target.amount)}</span>
                    <span className="amt">{fmtMonthShort(v.target.by)}</span>
                    <span className="nt">{targetText(v)}{v.target.note && ` · ${v.target.note}`}</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="section-title spread">the plan
                <button className="btn sm" disabled={sv.lines.length >= MAX_LINES} onClick={newLine}><Ic i={Plus} />add to the plan</button></div>
              {sv.lines.length ? (
                <>
                  <p className="hint sv-hint">Switch something off to see where the rest gets you.</p>
                  <div className="card lines">
                    {sv.lines.map((l) => (
                      <div className={`line sv-line${l.off ? ' off' : ''}`} key={l.id}>
                        <button className="sv-open" onClick={() => setLine(l)}>
                          <span className="nm">{l.name}</span>
                          <span className="nt">{lineText(l)}{l.note && ` · ${l.note}`}</span>
                        </button>
                        <span className="amt">{l.amount < 0 ? '−' : ''}{e0(Math.abs(l.amount))}</span>
                        <input type="checkbox" className="switch" checked={!l.off} aria-label={`count ${l.name}`}
                          onChange={(e) => { const on = e.target.checked; mutate((x) => { const y = x.savings.lines.find((z) => z.id === l.id); if (y) { if (on) delete y.off; else y.off = true; } }); }} />
                      </div>
                    ))}
                    <div className="line total"><span className="nm">in {fmtMonth(nextMonth)}</span><span className="amt">{e0(planIn(sv, nextMonth))}</span></div>
                  </div>
                </>
              ) : (
                <p className="lede">Nothing in the plan yet. Add what will bring the money in: part of your salary, freelance work, a bonus. You can also work it out with Claude in a chat and let it fill this in.</p>
              )}
              <div className="sv-rate">
                <span>Growth a year, in %<small>interest or investments. An assumption, not a promise.</small></span>
                <NumInput value={sv.rate} onChange={(n) => mutate((x) => { x.savings.rate = Math.max(-50, Math.min(50, n ?? 0)); })} />
              </div>

              {history.length > 0 && (
                <>
                  <div className="section-title">balance so far</div>
                  <div className="card lines">
                    {history.slice(0, 12).map((h, i) => {
                      const prev = history[i + 1];
                      const d = prev ? h.amount - prev.amount : null;
                      return (
                        <div className="line" key={h.date}>
                          <span className="nm">{e0(h.amount)}</span>
                          <span className="amt muted">{fmtShort(h.date)} {h.date.slice(0, 4)}</span>
                          {d != null && <span className="nt">{d === 0 ? 'no change' : `${d > 0 ? '+' : '−'}${e0(Math.abs(d))} since ${fmtShort(prev.date)}`}</span>}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </div>
        </>
      )}

      {sheet === 'balance' && <BalanceSheet onClose={() => setSheet(null)} />}
      {target && <TargetSheet item={target} onClose={() => setTarget(null)} />}
      {line && <LineSheet item={line} onClose={() => setLine(null)} />}
    </>
  );
}

const targetText = (v: TargetView) =>
  v.state === 'reached' ? 'reached'
    : v.state === 'late' ? 'the date has passed'
      : v.perMonth == null ? 'no month left to save in'
        : `${e0(v.perMonth)} a month for ${v.months} month${v.months === 1 ? '' : 's'}, from ${fmtMonthShort(v.from)}`;

const lineText = (l: SavingsLine) =>
  l.kind === 'once' ? `once, ${fmtMonthShort(l.from)}`
    : `every month${l.from ? ` from ${fmtMonthShort(l.from)}` : ''}${l.until ? ` until ${fmtMonthShort(l.until)}` : ''}`;

/** The two things to know: what a month has to bring in, and whether the plan gets there. */
function Verdict({ v, lines }: { v: TargetView; lines: number }) {
  if (v.state === 'late') return <p className="page-line bad">{e0(v.target.amount)} was due in {fmtMonth(v.target.by)}. Pick a new date.</p>;
  if (v.perMonth == null) return null;
  return (
    <div className="sv-verdict">
      <p className="page-line"><b>{e0(v.perMonth)}</b> a month gets you there</p>
      {!lines ? <p className="page-sub">for {v.months} month{v.months === 1 ? '' : 's'}, starting {fmtMonth(v.from)}</p>
        : v.diff >= 0 ? <p className="page-sub"><span className="tag ok"><Ic i={Check} />on course</span> Your plan has {e0(v.planned)} by then.</p>
          : <p className="page-sub"><span className="tag warn">{e0(-v.diff)} short</span> Your plan has {e0(v.planned)} by then.</p>}
    </div>
  );
}

// ---------------------------------------------------------------- the chart

const W = 360, H = 230, L = 10, R = 12, T = 30, B = 26;
const when = (d: string) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1 + (Number(d.slice(8, 10)) - 1) / 31;
const monthEnd = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7));

/** What you had (solid), where the plan goes (dashed), and the straight way to each target. Drag across it to read a month. */
function Climb({ s, t }: { s: State; t: string }) {
  const [at, setAt] = useState<number | null>(null);
  const m = useMemo(() => {
    const sv = s.savings, targets = byMonth(sv.targets);
    const end = targets[targets.length - 1].by;
    const past = balances(sv).filter((x) => x.date <= t).map((x) => ({ x: when(x.date), y: x.amount }));
    const start = past[past.length - 1] ?? { x: when(t), y: 0 };
    const plan = [start, ...projection(sv, t, s.budget.payday, end).map((p) => ({ x: monthEnd(p.month), y: p.total }))];
    const way = [start];
    for (const g of targets) if (monthEnd(g.by) > way[way.length - 1].x && g.amount > way[way.length - 1].y) way.push({ x: monthEnd(g.by), y: g.amount });
    const all = [...past, ...plan, ...targets.map((g) => ({ x: monthEnd(g.by), y: g.amount }))];
    const x0 = Math.min(...all.map((p) => p.x)), x1 = Math.max(...all.map((p) => p.x), x0 + 1);
    const y0 = Math.min(0, ...all.map((p) => p.y)), y1 = Math.max(...all.map((p) => p.y), 1);
    return { targets, past, plan, way, start, x0, x1, y0, y1, planned: sv.lines.length > 0 || sv.rate !== 0 };
  }, [s, t]);

  const X = (x: number) => L + ((x - m.x0) / (m.x1 - m.x0)) * (W - L - R);
  const Y = (y: number) => H - B - ((y - m.y0) / (m.y1 - m.y0)) * (H - T - B);
  const path = (ps: { x: number; y: number }[]) => ps.map((p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)} ${Y(p.y).toFixed(1)}`).join('');
  const on = (ps: { x: number; y: number }[], x: number) => {
    const i = ps.findIndex((p) => p.x >= x);
    if (i <= 0) return i === 0 ? ps[0].y : ps[ps.length - 1].y;
    const a = ps[i - 1], b = ps[i];
    return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x || 1);
  };
  const years: number[] = [];
  for (let y = Math.ceil(m.x0 / 12); y * 12 <= m.x1; y++) years.push(y);
  const first = Math.min(Math.ceil(m.start.x), Math.floor(m.x1));
  const pick = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = m.x0 + ((((e.clientX - box.left) / box.width) * W - L) / (W - L - R)) * (m.x1 - m.x0);
    setAt(Math.max(first, Math.min(Math.floor(m.x1), Math.round(x))));
  };
  const read = at == null ? null : { month: shiftMonth('0001-01', at - 13), plan: on(m.plan, at), way: on(m.way, at) };

  return (
    <figure className="sv-chart">
      <figcaption aria-live="polite">{read
        ? <><b>End of {fmtMonth(read.month)}</b>{m.planned && <> · plan {e0(read.plan)}</>} · needed {e0(read.way)}</>
        : 'Drag across the chart to read a month.'}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Savings over time. Now ${e0(m.start.y)}. ${m.targets.map((g) => `Target ${e0(g.amount)} by ${fmtMonth(g.by)}`).join('. ')}.`}
        onPointerDown={pick} onPointerMove={(e) => (e.pointerType === 'mouse' || e.buttons) && pick(e)} onPointerLeave={() => setAt(null)}>
        <line className="base" x1={L} x2={W - R} y1={Y(0)} y2={Y(0)} />
        {years.map((y) => <g key={y}><line className="tick" x1={X(y * 12)} x2={X(y * 12)} y1={T - 8} y2={H - B} />{X(y * 12) < W - 34 && <text x={X(y * 12) + 4} y={H - 8}>{y}</text>}</g>)}
        <path className="way" d={path(m.way)} />
        {m.planned && <path className="plan" d={path(m.plan)} />}
        {m.past.length > 1 && <path className="had" d={path(m.past)} />}
        {m.targets.map((g) => (
          <g key={g.id}>
            <circle className="goal" cx={X(monthEnd(g.by))} cy={Y(g.amount)} r="5" />
            <text className="goal-t" x={X(monthEnd(g.by)) - 9} y={Y(g.amount) - 8} textAnchor="end">{short(g.amount)}</text>
          </g>
        ))}
        <circle className="here" cx={X(m.start.x)} cy={Y(m.start.y)} r="4.5" />
        {at != null && read && (
          <g>
            <line className="cross" x1={X(at)} x2={X(at)} y1={T - 8} y2={H - B} />
            <circle className="dot-way" cx={X(at)} cy={Y(read.way)} r="4" />
            {m.planned && <circle className="here" cx={X(at)} cy={Y(read.plan)} r="4" />}
          </g>
        )}
      </svg>
      <div className="sv-key">
        {m.past.length > 1 && <span><i className="k-had" />saved</span>}
        {m.planned && <span><i className="k-plan" />your plan</span>}
        <span><i className="k-way" />needed</span>
      </div>
    </figure>
  );
}

// ---------------------------------------------------------------- the sheets

function BalanceSheet({ onClose }: { onClose: () => void }) {
  const s = useApp();
  const t = today();
  const [date, setDate] = useState(t);
  const [amount, setAmount] = useState<number | null>(s.savings.log[t] ?? null);
  const pickDate = (d: string) => { setDate(d); if (s.savings.log[d] != null) setAmount(s.savings.log[d]); };
  const ok = amount != null && /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= t;
  const save = () => { if (!ok) return; mutate((x) => { x.savings.log[date] = amount!; }, `balance ${e0(amount!)} saved`); onClose(); };
  return (
    <Sheet title="balance" onClose={onClose} right={<button className="btn primary sm" disabled={!ok} onClick={save}>save</button>}>
      <div className="stack">
        <label className="field"><span className="label">everything you have saved, in €</span><NumInput value={amount} onChange={setAmount} placeholder="0" /></label>
        <label className="field"><span className="label">on</span><input className="input" type="date" value={date} max={t} onChange={(e) => pickDate(e.target.value)} /></label>
        <p className="hint">Count all the money these targets are about: savings accounts, investments. Update it once a month, after payday.</p>
        {s.savings.log[date] != null && <button className="btn danger" onClick={() => { mutate((x) => { delete x.savings.log[date]; }, `balance of ${fmtShort(date)} deleted`); onClose(); }}>delete this balance</button>}
      </div>
    </Sheet>
  );
}

function TargetSheet({ item, onClose }: { item: SavingsTarget; onClose: () => void }) {
  const [it, setIt] = useState(item);
  const ok = it.amount > 0 && /^\d{4}-\d{2}$/.test(it.by);
  const save = () => {
    if (!ok) return;
    mutate((s) => {
      if (!it.id) s.savings.targets.push({ ...it, id: uid() });
      else s.savings.targets = s.savings.targets.map((x) => (x.id === it.id ? it : x));
    });
    onClose();
  };
  return (
    <Sheet title={it.id ? 'edit target' : 'new target'} onClose={onClose} right={<button className="btn primary sm" disabled={!ok} onClick={save}>save</button>}>
      <div className="stack">
        <label className="field"><span className="label">amount €</span><NumInput value={it.amount || null} placeholder="300000" onChange={(n) => setIt({ ...it, amount: n ?? 0 })} /></label>
        <label className="field"><span className="label">by the end of</span><input className="input" type="month" value={it.by} placeholder="2027-12" onChange={(e) => setIt({ ...it, by: e.target.value })} /></label>
        <label className="field"><span className="label">note</span><input className="input" value={it.note} onChange={(e) => setIt({ ...it, note: e.target.value })} /></label>
        {it.id && <button className="btn danger" onClick={() => { mutate((s) => { s.savings.targets = s.savings.targets.filter((x) => x.id !== it.id); }, `target ${e0(it.amount)} deleted`); onClose(); }}>delete</button>}
      </div>
    </Sheet>
  );
}

function LineSheet({ item, onClose }: { item: SavingsLine; onClose: () => void }) {
  const [it, setIt] = useState({ ...item, amount: Math.abs(item.amount) });
  const [out, setOut] = useState(item.amount < 0);
  const once = it.kind === 'once';
  const month = /^\d{4}-\d{2}$/;
  const ok = !!it.name.trim() && it.amount > 0 && (once ? month.test(it.from) : (!it.from || month.test(it.from)) && (!it.until || (month.test(it.until) && it.until >= it.from)));
  const save = () => {
    if (!ok) return;
    const next = { ...it, name: it.name.trim(), amount: out ? -it.amount : it.amount, until: once ? '' : it.until };
    mutate((s) => {
      if (!it.id) s.savings.lines.push({ ...next, id: uid() });
      else s.savings.lines = s.savings.lines.map((x) => (x.id === it.id ? next : x));
    });
    onClose();
  };
  return (
    <Sheet title={it.id ? 'edit' : 'add to the plan'} onClose={onClose} right={<button className="btn primary sm" disabled={!ok} onClick={save}>save</button>}>
      <div className="stack">
        <label className="field"><span className="label">what is it</span><input className="input" value={it.name} placeholder="part of my salary" onChange={(e) => setIt({ ...it, name: e.target.value })} /></label>
        <div className="seg wide">
          <button className={once ? '' : 'on'} aria-pressed={!once} onClick={() => setIt({ ...it, kind: 'monthly' })}>every month</button>
          <button className={once ? 'on' : ''} aria-pressed={once} onClick={() => setIt({ ...it, kind: 'once', from: it.from || shiftMonth(today().slice(0, 7), 1) })}>once</button>
        </div>
        <div className="seg wide">
          <button className={out ? '' : 'on'} aria-pressed={!out} onClick={() => setOut(false)}>comes in</button>
          <button className={out ? 'on' : ''} aria-pressed={out} onClick={() => setOut(true)}>goes out</button>
        </div>
        <label className="field"><span className="label">{once ? 'amount €' : 'amount € a month'}</span><NumInput value={it.amount || null} placeholder="0" onChange={(n) => setIt({ ...it, amount: Math.abs(n ?? 0) })} /></label>
        {once ? (
          <label className="field"><span className="label">in</span><input className="input" type="month" value={it.from} placeholder="2027-05" onChange={(e) => setIt({ ...it, from: e.target.value })} /></label>
        ) : (
          <div className="grid2">
            <label className="field"><span className="label">from (or empty)</span><input className="input" type="month" value={it.from} placeholder="2027-01" onChange={(e) => setIt({ ...it, from: e.target.value })} /></label>
            <label className="field"><span className="label">until (or empty)</span><input className="input" type="month" value={it.until} placeholder="2027-12" onChange={(e) => setIt({ ...it, until: e.target.value })} /></label>
          </div>
        )}
        <label className="field"><span className="label">note</span><textarea className="textarea" value={it.note} onChange={(e) => setIt({ ...it, note: e.target.value })} /></label>
        {it.id && <button className="btn danger" onClick={() => { mutate((s) => { s.savings.lines = s.savings.lines.filter((x) => x.id !== it.id); }, `deleted ${it.name}`); onClose(); }}>delete</button>}
      </div>
    </Sheet>
  );
}
