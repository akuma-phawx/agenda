/**
 * Apps: how your own apps are doing. Every App Platform app of a connected DigitalOcean account, plus any other
 * address you asked to have watched. The server does the looking (server/apps.mjs); this screen shows what it knows.
 */
import { useEffect, useState } from 'react';
import { CircleCheck, CircleDashed, CircleX, Database, ExternalLink, EyeOff, Eye, FileText, GitCommitHorizontal, LoaderCircle, Rocket } from 'lucide-react';
import { Globe, Ic, Plus, RefreshCw, Sparkles, TriangleAlert } from '../icons';
import { go } from '../nav';
import { openNova } from '../nova/brain';
import { unlockAudio } from '../nova/voice';
import { ago, appDetail, appLogs, appsData, hideApps, took, type AppDetail, type AppInfo, type AppStatus, type Deploy } from '../remote';
import { syncOn } from '../sync';
import { Sheet, useToast } from '../ui';
import { ConnectButton } from './Connections';

const STATUS_WORD: Record<AppStatus, string> = { live: 'live', deploying: 'deploying', down: 'down', failed: 'deploy failed', idle: 'not deployed', checking: 'checking' };
const RANK: Record<AppStatus, number> = { down: 0, failed: 1, deploying: 2, checking: 3, live: 4, idle: 5 };
const host = (url: string) => { try { return new URL(url).host; } catch { return url; } };

/** One sentence for the whole fleet. */
export function fleetLine(apps: AppInfo[]) {
  const shown = apps.filter((a) => !a.hidden);
  const bad = shown.filter((a) => a.status === 'down' || a.status === 'failed');
  const building = shown.filter((a) => a.status === 'deploying');
  if (!shown.length) return 'Nothing is being watched yet.';
  if (bad.length === 1) return bad[0].status === 'down' ? `${bad[0].name} is down.` : `${bad[0].name}’s last deploy failed.`;
  if (bad.length > 1) return `${bad.length} apps need a look.`;
  if (building.length) return building.length === 1 ? `${building[0].name} is deploying.` : `${building.length} apps are deploying.`;
  return shown.length === 1 ? `${shown[0].name} is live.` : `All ${shown.length} are live.`;
}

export function StatusDot({ status }: { status: AppStatus }) {
  return <span className={`sdot s-${status}`} aria-hidden="true" />;
}

/** The last 24 hours as ticks: one per half hour, lit when every check in it passed. */
export function UptimeTicks({ bars }: { bars: AppInfo['bars'] }) {
  if (!bars) return <div className="ticks empty" aria-hidden="true">{Array.from({ length: 48 }, (_, i) => <i key={i} />)}</div>;
  const bad = bars.filter((b) => b === 0).length;
  return (
    <div className="ticks" role="img" aria-label={bad ? `${bad} half-hours with a failed check in the last 24 hours` : 'no failed checks in the last 24 hours'}>
      {bars.map((b, i) => <i key={i} className={b === 1 ? 'ok' : b === 0 ? 'bad' : ''} />)}
    </div>
  );
}

/** A small line chart. */
export function Spark({ values, max, className = '' }: { values: (number | null)[]; max?: number; className?: string }) {
  const pts = values.map((v, i) => [i, v] as const).filter((p): p is readonly [number, number] => p[1] != null);
  if (pts.length < 2) return <svg className={`spark-line ${className}`} viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true" />;
  const top = max ?? Math.max(...pts.map((p) => p[1])) * 1.15;
  const n = values.length - 1;
  const d = pts.map(([i, v], k) => `${k ? 'L' : 'M'}${((i / n) * 100).toFixed(2)} ${(27 - (Math.min(v, top) / (top || 1)) * 26).toFixed(2)}`).join(' ');
  return (
    <svg className={`spark-line ${className}`} viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true">
      <path d={`${d} L100 28 L${((pts[0][0] / n) * 100).toFixed(2)} 28 Z`} className="area" />
      <path d={d} className="line" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

const pct = (n: number | null | undefined) => (n == null ? '—' : n === 100 ? '100%' : `${n.toFixed(n >= 99.95 ? 2 : 1)}%`);

/** What matters most about an app right now, in a line. */
function headline(a: AppInfo): { text: string; tone?: 'bad' | 'warn' } {
  if (a.status === 'down') return { text: a.health?.status ? `Answering with error ${a.health.status} since ${ago(a.downSince)}.` : `Not answering since ${ago(a.downSince)}${a.health?.error ? `: ${a.health.error}` : ''}.`, tone: 'bad' };
  if (a.status === 'deploying' && a.building) return { text: `${a.building.message || a.building.cause || 'A new version'}${a.building.steps ? ` · step ${Math.min(a.building.steps.done + 1, a.building.steps.total)} of ${a.building.steps.total}` : ''}`, tone: 'warn' };
  if (a.status === 'failed' && a.latest) return { text: `${a.latest.message || 'The last deploy'} failed ${ago(a.latest.at)}${a.latest.failedAt ? `: ${a.latest.failedAt}` : ''}. The version before it is still running.`, tone: 'bad' };
  if (a.source === 'monitor') return { text: a.health ? `Answered ${a.health.status} in ${a.health.ms} ms, ${ago(a.health.at)}.` : 'First check on its way.' };
  if (a.active) return { text: `${a.active.message || a.active.cause || 'Live'} · ${ago(a.active.at)}` };
  return { text: 'Never deployed.' };
}

function AppCard({ a, onOpen }: { a: AppInfo; onOpen: () => void }) {
  const h = headline(a);
  const speed = a.speed?.filter((v): v is number => v != null) ?? [];
  const avg = speed.length ? Math.round(speed.reduce((x, y) => x + y, 0) / speed.length) : null;
  return (
    <button className={`appcard s-${a.status}`} onClick={onOpen}>
      <span className="appcard-top">
        <span className="appcard-name">{a.name}</span>
        <span className={`state s-${a.status}`}><StatusDot status={a.status} />{STATUS_WORD[a.status]}</span>
      </span>
      <span className={`appcard-line${h.tone ? ` ${h.tone}` : ''}`}>{h.text}</span>
      {a.url && (
        <span className="appcard-foot">
          <UptimeTicks bars={a.bars} />
          <span className="appcard-nums">
            <span><b>{pct(a.uptime?.d1)}</b> up today</span>
            <span>{avg != null ? <>answers in <b>{avg} ms</b></> : '—'}</span>
          </span>
        </span>
      )}
    </button>
  );
}

const DEPLOY_ICON = { live: CircleCheck, replaced: CircleCheck, failed: CircleX, canceled: CircleDashed } as const;

function DeployRow({ d, current }: { d: Deploy; current: boolean }) {
  const running = !['live', 'replaced', 'failed', 'canceled'].includes(d.phase);
  const I = running ? LoaderCircle : DEPLOY_ICON[d.phase as keyof typeof DEPLOY_ICON] ?? CircleDashed;
  return (
    <li className={`deploy p-${d.phase}${current ? ' current' : ''}`}>
      <Ic i={I} className={running ? 'spin' : ''} />
      <span className="deploy-main">
        <span className="deploy-msg">{d.message || d.cause || 'deploy'}</span>
        <span className="deploy-meta">
          {current ? 'running now' : running ? `${d.phase}${d.steps ? `, step ${Math.min(d.steps.done + 1, d.steps.total)} of ${d.steps.total}` : ''}` : d.phase === 'replaced' ? 'replaced since' : d.phase}
          {d.at && <>, {ago(d.at)}</>}{d.took != null && <>, took {took(d.took)}</>}
        </span>
        {d.failedAt && <span className="deploy-fail">{d.failedAt}</span>}
      </span>
      {d.commit && <code className="sha"><Ic i={GitCommitHorizontal} />{d.commit}</code>}
    </li>
  );
}

function Meter({ label, series }: { label: string; series: AppDetail['cpu'] }) {
  if (!series.length) return null;
  return (
    <div className="meter">
      {series.map((s) => (
        <div key={s.component} className="meter-row">
          <span className="meter-head"><span>{label}{series.length > 1 && <span className="faint"> · {s.component}</span>}</span><span><b>{s.now == null ? '—' : `${Math.round(s.now)}%`}</b><span className="faint"> now, peak {s.peak == null ? '—' : `${Math.round(s.peak)}%`}</span></span></span>
          <Spark values={s.points.map((p) => p[1])} max={100} className={(s.peak ?? 0) > 85 ? 'hot' : ''} />
        </div>
      ))}
    </div>
  );
}

function AppSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const snap = appsData.use();
  const a = snap.data?.apps.find((x) => x.id === id);
  const [d, setD] = useState<AppDetail | null>(null);
  const [err, setErr] = useState('');
  const [log, setLog] = useState<{ type: string; text: string } | null | 'loading'>(null);
  const [toast, show] = useToast();
  useEffect(() => { let live = true; appDetail(id).then((x) => live && setD(x)).catch((e) => live && setErr((e as Error).message)); return () => { live = false; }; }, [id]);
  if (!a) return null;
  const h = headline(a);
  const failed = a.status === 'failed' || d?.deploys[0]?.phase === 'failed';
  const showLog = async (type: string) => {
    setLog('loading');
    try { const l = await appLogs(id, type); setLog({ type, text: l.text || 'That log is empty, or no longer kept.' }); }
    catch (e) { setLog(null); show((e as Error).message); }
  };
  const askNova = () => {
    unlockAudio(); onClose();
    if (a.status === 'down') openNova(`${a.name} is down. Check its status and its run log, and tell me what is going on and what to try first.`, undefined, `${a.name} is down. What’s going on?`);
    else openNova(`Why did the last deploy of ${a.name} fail? Read its build log and tell me the cause and the fix, shortly.`, undefined, `Why did ${a.name}’s last deploy fail?`);
  };
  const speed = a.speed ?? [];
  return (
    <Sheet title={a.name} onClose={onClose}>
      <div className="stack app-sheet">
        <div className={`app-state s-${a.status}`}>
          <span className={`state s-${a.status}`}><StatusDot status={a.status} />{STATUS_WORD[a.status]}</span>
          <p className={h.tone ?? ''}>{h.text}</p>
        </div>

        <div className="row">
          {a.url && <a className="btn" href={a.url} target="_blank" rel="noreferrer"><Ic i={ExternalLink} />{host(a.url)}</a>}
          {a.console && <a className="btn" href={a.console} target="_blank" rel="noreferrer"><Ic i={Rocket} />DigitalOcean</a>}
          {(failed || a.status === 'down') && <button className="btn primary" onClick={askNova}><Ic i={Sparkles} />ask Nova why</button>}
        </div>

        {a.url && (
          <section>
            <h3 className="sub-h">uptime</h3>
            <div className="uptime-nums">
              <span><b>{pct(a.uptime?.d1)}</b>24 hours</span>
              <span><b>{pct(a.uptime?.d7)}</b>7 days</span>
              <span><b>{pct(a.uptime?.d30)}</b>30 days</span>
            </div>
            <UptimeTicks bars={a.bars} />
            <div className="axis"><span>24 h ago</span><span>now</span></div>
            {speed.some((v) => v != null) && (<>
              <h3 className="sub-h">answer time</h3>
              <Spark values={speed} />
              <div className="axis"><span>{Math.min(...speed.filter((v): v is number => v != null))} ms fastest</span><span>{Math.max(...speed.filter((v): v is number => v != null))} ms slowest</span></div>
            </>)}
          </section>
        )}

        {a.source === 'do' && (
          <>
            <section>
              <h3 className="sub-h">deploys</h3>
              {!d ? <p className="hint">{err || 'loading…'}</p> : d.deploys.length ? (
                <ol className="deploys">{d.deploys.map((x) => <DeployRow key={x.id} d={x} current={x.id === a.active?.id} />)}</ol>
              ) : <p className="hint">No deploys yet.</p>}
              <div className="row" style={{ marginTop: 10 }}>
                <button className="btn sm" onClick={() => showLog('build')}><Ic i={FileText} />build log</button>
                <button className="btn sm" onClick={() => showLog('run')}><Ic i={FileText} />live log</button>
              </div>
              {log === 'loading' ? <p className="hint">fetching the log…</p> : log && <pre className="logbox" tabIndex={0} aria-label={`${log.type} log`}>{log.text}</pre>}
            </section>

            {d && (d.cpu.length > 0 || d.memory.length > 0) && (
              <section>
                <h3 className="sub-h">load, last 6 hours</h3>
                <Meter label="cpu" series={d.cpu} />
                <Meter label="memory" series={d.memory} />
              </section>
            )}
            {d?.notes.map((n, i) => <p key={i} className="hint">{n}</p>)}

            <section>
              <h3 className="sub-h">made of</h3>
              <ul className="parts">
                {a.components.map((c) => <li key={c.kind + c.name}><span>{c.name}</span><span className="faint">{c.kind}{c.size && <> · <code>{c.size.replace(/^apps-/, '')}</code></>}{c.count > 1 && ` ×${c.count}`}</span></li>)}
                {a.databases.map((n) => <li key={n}><span>{n}</span><span className="faint">database</span></li>)}
              </ul>
              {(a.repo || a.region) && <p className="hint">{[a.repo && `${a.repo}${a.branch ? ` (${a.branch})` : ''}`, a.region, a.account].filter(Boolean).join(' · ')}</p>}
            </section>
          </>
        )}

        <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={async () => {
          const hidden = (snap.data?.apps ?? []).filter((x) => x.hidden).map((x) => x.id);
          await hideApps(a.hidden ? hidden.filter((x) => x !== a.id) : [...hidden, a.id]).catch((e) => show((e as Error).message));
          onClose();
        }}><Ic i={a.hidden ? Eye : EyeOff} />{a.hidden ? 'show on the overview again' : 'hide from the overview (no alerts)'}</button>
      </div>
      {toast}
    </Sheet>
  );
}

export function Apps() {
  const st = appsData.use(30_000);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const data = st.data;
  const all = data?.apps ?? [];
  const shown = all.filter((a) => !a.hidden).sort((x, y) => RANK[x.status] - RANK[y.status] || x.name.localeCompare(y.name));
  const hidden = all.filter((a) => a.hidden);
  const mine = shown.filter((a) => a.source === 'do'), other = shown.filter((a) => a.source === 'monitor');
  const refresh = async () => { setBusy(true); await appsData.refresh(true); setBusy(false); };

  return (
    <>
      <header className="top">
        <h1>apps</h1>
        {syncOn() && all.length > 0 && <button className="btn icon" onClick={refresh} disabled={busy} aria-label="Look again now"><Ic i={RefreshCw} className={busy || st.loading ? 'spin' : ''} /></button>}
      </header>

      {!syncOn() ? (
        <div className="blank">
          <p className="blank-head">This runs on your server.</p>
          <p>Mission control needs the sync server, which does the watching even when the app is closed.</p>
          <button className="btn primary" onClick={() => go('data')}>set up server sync</button>
        </div>
      ) : !data ? (
        <p className="hint">{st.error ?? 'looking…'}</p>
      ) : !all.length ? (
        <div className="blank">
          <p className="blank-head">Nothing is being watched yet.</p>
          <p>Connect DigitalOcean to see every app in the account: live or not, each deploy, CPU and memory, with a heads-up on your phone when something breaks. Or add any address to check.</p>
          <div className="row">
            <ConnectButton kind="digitalocean"><Ic i={Rocket} />connect DigitalOcean</ConnectButton>
            <ConnectButton kind="monitor" primary={false}><Ic i={Globe} />watch an address</ConnectButton>
          </div>
          {data.accounts.filter((a) => !a.ok).map((a) => <p key={a.id} className="banner bad"><Ic i={TriangleAlert} /><span className="grow">{a.label}: {a.error}</span></p>)}
        </div>
      ) : (
        <>
          <p className={`page-line${shown.some((a) => a.status === 'down' || a.status === 'failed') ? ' bad' : ''}`}>{fleetLine(all)}</p>
          <p className="page-sub">checked {ago(data.at)}{st.error && <> · {st.error}</>}</p>
          {data.accounts.filter((a) => !a.ok).map((a) => <p key={a.id} className="banner bad"><Ic i={TriangleAlert} /><span className="grow">{a.label}: {a.error}</span></p>)}

          <div className="appgrid">{mine.map((a) => <AppCard key={a.id} a={a} onOpen={() => setOpen(a.id)} />)}</div>

          {other.length > 0 && (<>
            <div className="section-title">{mine.length ? 'other addresses' : 'addresses'}</div>
            <div className="appgrid">{other.map((a) => <AppCard key={a.id} a={a} onOpen={() => setOpen(a.id)} />)}</div>
          </>)}

          {data.databases.length > 0 && (<>
            <div className="section-title">databases</div>
            <div className="card lines">
              {data.databases.map((d) => (
                <div key={d.id} className="line">
                  <span className="nm ico-line"><Ic i={Database} />{d.name}</span>
                  <span className="amt"><span className={`state s-${d.status === 'online' ? 'live' : 'checking'}`}><StatusDot status={d.status === 'online' ? 'live' : 'checking'} />{d.status}</span></span>
                  <span className="nt">{d.engine === 'pg' ? 'PostgreSQL' : d.engine} {d.version} · <code>{d.size}</code> · {d.region}</span>
                </div>
              ))}
            </div>
          </>)}

          {data.balance.map((b) => (
            <p key={b.account} className="hint spend">DigitalOcean so far this month{data.balance.length > 1 && ` (${b.account})`}: <b>${b.monthToDate.toFixed(2)}</b></p>
          ))}

          <div className="row add-row">
            <ConnectButton kind="monitor" primary={false}><Ic i={Plus} />watch an address</ConnectButton>
            <ConnectButton kind="digitalocean" primary={false}><Ic i={Plus} />another DigitalOcean account</ConnectButton>
            {hidden.length > 0 && <button className="btn" onClick={() => setShowHidden(!showHidden)}><Ic i={showHidden ? EyeOff : Eye} />{showHidden ? 'hide' : 'show'} {hidden.length} hidden</button>}
          </div>
          {showHidden && <div className="appgrid dim">{hidden.map((a) => <AppCard key={a.id} a={a} onOpen={() => setOpen(a.id)} />)}</div>}
        </>
      )}
      {open && <AppSheet id={open} onClose={() => setOpen(null)} />}
    </>
  );
}

