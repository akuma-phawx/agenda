/**
 * Apps: how your own apps are doing. Every App Platform app of a connected DigitalOcean account, plus any other
 * address you asked to have watched. The server does the looking (server/apps.mjs); this screen shows what it knows.
 */
import { useCallback, useEffect, useState } from 'react';
import { Ban, CircleCheck, CircleDashed, CircleX, Database, ExternalLink, EyeOff, Eye, FileText, GitCommitHorizontal, History, KeyRound, LoaderCircle, Pin, Rocket, RotateCw, Undo2 } from 'lucide-react';
import { Globe, Ic, Plus, RefreshCw, Sparkles, TriangleAlert } from '../icons';
import { go } from '../nav';
import { openNova } from '../nova/brain';
import { novaChat } from '../store';
import { unlockAudio } from '../nova/voice';
import {
  ago, appAction, appActivity, appDetail, appLogs, appsData, hideApps, rollbackCheck, took, updateConnection,
  type AppActionName, type AppActivity, type AppDetail, type AppInfo, type AppStatus, type Deploy, type RollbackCheck,
} from '../remote';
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

/** "21 Dec, 14:02" */
const stamp = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'earlier');
const usd = (n: number) => `$${n % 1 ? n.toFixed(2) : n}`;

const pct = (n: number | null | undefined) => (n == null ? '—' : n === 100 ? '100%' : `${n.toFixed(n >= 99.95 ? 2 : 1)}%`);

/** What matters most about an app right now, in a line. */
function headline(a: AppInfo, brief = false): { text: string; tone?: 'bad' | 'warn' } {
  if (a.status === 'down') return { text: a.health?.status ? `Answering with error ${a.health.status} since ${ago(a.downSince)}.` : `Not answering since ${ago(a.downSince)}${a.health?.error ? `: ${a.health.error}` : ''}.`, tone: 'bad' };
  if (a.status === 'deploying' && a.building) return { text: `${a.building.message || a.building.cause || 'A new version'}${a.building.steps ? ` · step ${Math.min(a.building.steps.done + 1, a.building.steps.total)} of ${a.building.steps.total}` : ''}`, tone: 'warn' };
  if (a.status === 'failed' && a.latest) {
    const why = brief ? '' : a.why?.cause || a.latest.failedAt || ''; // brief: the reason is shown in full right below
    return { text: `${a.latest.message || 'The last deploy'} failed ${ago(a.latest.at)}${why ? `: ${why.replace(/\.$/, '')}` : ''}. The version before it is still running.`, tone: 'bad' };
  }
  if (a.pinned && !brief) return { text: `Held on an earlier version${a.active?.message ? ` (“${a.active.message}”)` : ''} after a rollback. New deploys wait until you keep or undo it.`, tone: 'warn' };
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
      {a.building?.steps && <span className="progress" role="img" aria-label={`step ${Math.min(a.building.steps.done + 1, a.building.steps.total)} of ${a.building.steps.total}`}><i style={{ width: `${Math.max(6, (a.building.steps.done / a.building.steps.total) * 100)}%` }} /></span>}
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

function DeployRow({ d, current, onBack }: { d: Deploy; current: boolean; onBack?: () => void }) {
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
      <span className="deploy-side">
        {d.commit && <code className="sha"><Ic i={GitCommitHorizontal} />{d.commit}</code>}
        {onBack && <button className="btn sm" onClick={onBack} aria-label={`Roll back to the version from ${stamp(d.at)}`}><Ic i={History} />go back</button>}
      </span>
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

type Act = { action: AppActionName; deployment?: string };

const ACT_TITLE: Record<AppActionName, string> = { redeploy: 'redeploy', restart: 'restart', cancel: 'cancel the deploy', rollback: 'roll back', keep: 'keep this version', undo: 'undo the rollback' };

/** Asks before anything happens: what the action does, in words, then one button to do it. */
function ActSheet({ a, act, lastTook, onClose, onDone }: { a: AppInfo; act: Act; lastTook: number | null; onClose: () => void; onDone: (said: string) => void }) {
  const [fresh, setFresh] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [check, setCheck] = useState<RollbackCheck | null>(null);
  useEffect(() => {
    if (act.action !== 'rollback') return;
    let live = true;
    rollbackCheck(a.id, act.deployment).then((c) => live && setCheck(c)).catch((e) => live && setError((e as Error).message));
    return () => { live = false; };
  }, [a.id, act.action, act.deployment]);
  const branch = a.branch ? `on ${a.branch}` : 'in the repository';
  const waiting = act.action === 'rollback' && !check && !error;
  const blocked = act.action === 'rollback' && check != null && !check.valid;
  const run = async () => {
    setBusy(true); setError('');
    try {
      const r = await appAction(a.id, act.action, { ...(act.action === 'redeploy' && fresh ? { fresh: true } : {}), ...(act.action === 'rollback' && check?.to ? { deployment: check.to.id } : {}) });
      onDone([r.did, ...(r.warnings ?? []).map((w) => `Note: ${w}.`)].join(' '));
    } catch (e) { setError(e instanceof TypeError ? 'Can’t reach your server right now.' : (e as Error).message); setBusy(false); }
  };
  return (
    <Sheet title={`${ACT_TITLE[act.action]}: ${a.name}`} onClose={onClose}>
      <div className="stack act-sheet">
        {act.action === 'redeploy' && (<>
          <p className="lede">Builds the latest commit {branch} again and releases it. The version running now stays up until the new one is ready.</p>
          {lastTook != null && <p className="hint">The last deploy took {took(lastTook)}.</p>}
          <label className="switch-line">
            <span><span className="switch-text">build from scratch</span><span className="hint">Without the build cache. Slower; for when a build acts strangely.</span></span>
            <input type="checkbox" className="switch" checked={fresh} onChange={(e) => setFresh(e.target.checked)} />
          </label>
        </>)}
        {act.action === 'restart' && <p className="lede">Restarts what is running, one instance at a time. Nothing is built, and the same version comes back up. Someone using it right then may notice a short hiccup.</p>}
        {act.action === 'cancel' && <p className="lede">Stops the deploy that is running now. The version before it stays live, and nothing else changes.</p>}
        {act.action === 'rollback' && (<>
          {waiting && <p className="hint">checking that version…</p>}
          {check?.to && (
            <div className={`rb-to${check.valid ? '' : ' no'}`}>
              <span className="rb-when">the version from {stamp(check.to.at)}</span>
              <span className="rb-msg">{check.to.message || check.to.cause || 'deploy'}</span>
              {check.to.commit && <code className="sha"><Ic i={GitCommitHorizontal} />{check.to.commit}</code>}
            </div>
          )}
          {check?.valid && <p className="lede">{a.name} goes back to this version and is held there: new pushes {branch} won’t deploy until you keep the rollback or undo it.</p>}
          {check?.valid && check.warnings.map((w, i) => <p key={i} className="hint">Note: {w}.</p>)}
          {blocked && <p className="banner bad" role="alert"><Ic i={TriangleAlert} /><span className="grow">Can’t go back to it: {check?.error}.</span></p>}
        </>)}
        {act.action === 'keep' && <p className="lede">Makes the rollback permanent. New deploys can go out again, starting with the next push {branch}.</p>}
        {act.action === 'undo' && <p className="lede">Leaves the rollback: the latest version is deployed again, and new deploys go out as before.</p>}
        {error && <p className="banner bad" role="alert"><Ic i={TriangleAlert} /><span className="grow">{error}</span></p>}
        <div className="row act-go">
          <button className={`btn big-btn ${act.action === 'cancel' ? 'danger' : 'primary'}`} disabled={busy || waiting || blocked} onClick={run}>{busy ? 'on it…' : ACT_TITLE[act.action]}</button>
          <button className="btn big-btn" onClick={onClose} disabled={busy}>not now</button>
        </div>
      </div>
    </Sheet>
  );
}

/** Acting is off until it's switched on for the connection: this explains it and flips the switch. */
function TurnOnSheet({ a, onClose, onDone }: { a: AppInfo; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const on = async () => {
    setBusy(true); setError('');
    try { await updateConnection(a.conn, { actions: true }); onDone(); }
    catch (e) { setError(e instanceof TypeError ? 'Can’t reach your server right now.' : (e as Error).message); setBusy(false); }
  };
  const fromEnv = a.conn.startsWith('env-');
  return (
    <Sheet title="let the app act" onClose={onClose}>
      <div className="stack act-sheet">
        <p className="lede">With this on, you can redeploy, restart, cancel a deploy and roll back the apps of {a.account || 'this account'} from here. So can Nova, who shows you a card to approve first.</p>
        <ul className="plain">
          <li>Every action asks before it happens, and is listed afterwards.</li>
          <li>Nothing is ever deleted from here, and settings and sizes are never changed.</li>
          <li>The token has to be allowed to update apps. A read-only one is refused by DigitalOcean.</li>
        </ul>
        {fromEnv && <p className="hint">This connection is set on the server: add DO_ACTIONS=on next to DO_API_TOKEN there.</p>}
        {error && <p className="banner bad" role="alert"><Ic i={TriangleAlert} /><span className="grow">{error}</span></p>}
        {!fromEnv && <button className="btn primary big-btn" disabled={busy} onClick={on}>{busy ? 'switching it on…' : 'switch it on'}</button>}
      </div>
    </Sheet>
  );
}

const VIA: Record<AppActivity['via'], string> = { app: 'you', nova: 'Nova', claude: 'Claude' };

function AppSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const snap = appsData.use();
  const a = snap.data?.apps.find((x) => x.id === id);
  const [d, setD] = useState<AppDetail | null>(null);
  const [done, setDone] = useState<AppActivity[]>([]);
  const [err, setErr] = useState('');
  const [log, setLog] = useState<{ type: string; text: string } | null | 'loading'>(null);
  const [act, setAct] = useState<Act | null>(null);
  const [turnOn, setTurnOn] = useState(false);
  const [toast, show] = useToast();
  const isDo = a?.source === 'do';
  const load = useCallback(() => {
    appDetail(id).then(setD).catch((e) => setErr((e as Error).message));
    if (isDo) appActivity(id).then(setDone).catch(() => { /* the list just stays as it was */ });
  }, [id, isDo]);
  // again whenever the app's state moves (a deploy starts, ends, a rollback is kept)
  const moved = a ? [a.status, a.active?.id, a.building?.id, a.pinned?.id, a.latest?.id].join('|') : '';
  useEffect(() => { load(); }, [load, moved]);
  if (!a) return null;
  const h = headline(a, !!a.why || !!a.pinned);
  const failed = a.status === 'failed' || d?.deploys[0]?.phase === 'failed';
  const canAct = isDo && !!a.canAct;
  const idle = !a.building && !a.pinned;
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
  const certDay = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(new Date(iso).getTime() - Date.now() > 300 * 86400_000 ? { year: 'numeric' } : {}) });
  const certSoon = (iso: string | null) => iso != null && new Date(iso).getTime() - Date.now() < 21 * 86400_000;
  const settings = a.envs ?? [];
  return (
    <Sheet title={a.name} onClose={onClose}>
      <div className="stack app-sheet">
        <div className={`app-state s-${a.status}`}>
          <span className={`state s-${a.status}`}><StatusDot status={a.status} />{STATUS_WORD[a.status]}</span>
          <p className={h.tone ?? ''}>{h.text}</p>
        </div>

        {a.why && a.status === 'failed' && (
          <div className="why">
            <span className="why-h">why it failed</span>
            <p className="why-cause">{a.why.cause}</p>
            {a.why.fix && <p className="why-fix"><b>Fix:</b> {a.why.fix}</p>}
            <span className="why-by">{a.why.by === 'nova' ? 'Nova read the build log.' : a.why.by === 'log' ? 'Taken from the build log.' : 'The log didn’t say more.'}</span>
          </div>
        )}

        {a.pinned && (
          <div className="pin">
            <Ic i={Pin} />
            <span className="grow">
              <b>Held on an earlier version.</b> Pushes {a.branch ? `to ${a.branch} ` : ''}won’t deploy until you decide.
              {canAct && (
                <span className="row pin-acts">
                  <button className="btn sm primary" onClick={() => setAct({ action: 'keep' })}>keep this version</button>
                  <button className="btn sm" onClick={() => setAct({ action: 'undo' })}><Ic i={Undo2} />undo the rollback</button>
                </span>
              )}
            </span>
          </div>
        )}

        {isDo && (canAct ? (
          <div className="row acts">
            {a.building && <button className="btn danger" onClick={() => setAct({ action: 'cancel' })}><Ic i={Ban} />cancel the deploy</button>}
            {idle && <button className={`btn${failed ? ' primary' : ''}`} onClick={() => setAct({ action: 'redeploy' })}><Ic i={Rocket} />redeploy</button>}
            {idle && a.active && <button className="btn" onClick={() => setAct({ action: 'restart' })}><Ic i={RotateCw} />restart</button>}
            {idle && d?.lastGood && <button className="btn" onClick={() => setAct({ action: 'rollback' })}><Ic i={History} />roll back</button>}
          </div>
        ) : (
          <div className="acts-off">
            <span>Redeploy, restart and roll back from here are switched off.</span>
            <button className="btn sm" onClick={() => setTurnOn(true)}>let the app act</button>
          </div>
        ))}

        <div className="row">
          {a.url && <a className="btn" href={a.url} target="_blank" rel="noreferrer"><Ic i={ExternalLink} />{host(a.url)}</a>}
          {a.console && <a className="btn" href={a.console} target="_blank" rel="noreferrer"><Ic i={Rocket} />DigitalOcean</a>}
          {(failed || a.status === 'down') && novaChat() && <button className={`btn${canAct ? '' : ' primary'}`} onClick={askNova}><Ic i={Sparkles} />ask Nova {a.why ? 'more' : 'why'}</button>}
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

        {isDo && (
          <>
            {d && d.running.length > 0 && (
              <section>
                <h3 className="sub-h">running now</h3>
                <ul className="parts running">
                  {d.running.map((r) => (
                    <li key={r.name}>
                      <span className="ico-line"><span className={`sdot s-${r.state === 'healthy' ? 'live' : r.state === 'unhealthy' ? 'down' : 'checking'}`} aria-hidden="true" />{r.name}</span>
                      <span className="faint">
                        {r.state === 'unknown' ? 'no reading yet' : r.state}
                        {r.ready != null && r.desired != null && <> · {r.ready} of {r.desired} up</>}
                        {r.cpu != null && <> · cpu {Math.round(r.cpu)}%</>}
                        {r.memory != null && <> · memory {Math.round(r.memory)}%</>}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section>
              <h3 className="sub-h">deploys</h3>
              {!d ? <p className="hint">{err || 'loading…'}</p> : d.deploys.length ? (
                <ol className="deploys">
                  {d.deploys.map((x) => (
                    <DeployRow key={x.id} d={x} current={x.id === a.active?.id}
                      onBack={canAct && idle && x.phase === 'replaced' && x.id !== a.active?.id ? () => setAct({ action: 'rollback', deployment: x.id }) : undefined} />
                  ))}
                </ol>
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
                {a.components.map((c) => (
                  <li key={c.kind + c.name}>
                    <span>{c.name}</span>
                    <span className="faint">{c.kind}{c.size && <> · <code>{c.size.replace(/^apps-/, '')}</code></>}{c.count > 1 && ` ×${c.count}`}{c.usd != null && <> · {usd(c.usd)} a month</>}</span>
                  </li>
                ))}
                {a.databases.map((n) => <li key={n}><span>{n}</span><span className="faint">database</span></li>)}
              </ul>
              {a.cost != null && <p className="hint">About <b>{usd(a.cost)} a month</b> for these parts. Databases and traffic are billed apart.</p>}
              {(a.repo || a.region) && <p className="hint">{[a.repo && `${a.repo}${a.branch ? ` (${a.branch})` : ''}`, a.region, a.account].filter(Boolean).join(' · ')}</p>}
            </section>

            {(a.domains?.length ?? 0) > 0 && (
              <section>
                <h3 className="sub-h">domains</h3>
                <ul className="parts">
                  {a.domains!.map((x) => (
                    <li key={x.name}>
                      <span>{x.name}</span>
                      <span className={`faint${x.phase === 'error' || certSoon(x.certExpires) ? ' warn' : ''}`}>
                        {x.phase !== 'active' ? (x.phase === 'error' ? 'not working' : 'being set up') : x.certExpires ? `certificate until ${certDay(x.certExpires)}` : 'active'}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {settings.length > 0 && (
              <details className="envs">
                <summary><Ic i={KeyRound} />{settings.length} setting{settings.length === 1 ? '' : 's'} (environment variables)</summary>
                <p className="hint">Only the names are kept here, never a value.</p>
                <ul className="parts">
                  {settings.map((e) => <li key={e.where + e.key}><code>{e.key}</code><span className="faint">{e.where === 'app' ? 'whole app' : e.where}{e.secret && ' · encrypted'}</span></li>)}
                </ul>
              </details>
            )}

            {done.length > 0 && (
              <section>
                <h3 className="sub-h">done from here</h3>
                <ul className="done-list">
                  {done.slice(0, 6).map((x, i) => (
                    <li key={i} className={x.ok ? '' : 'no'}>
                      <span className="done-top"><b>{ACT_TITLE[x.action] ?? x.action}</b><span className="faint">{ago(x.at)} · by {VIA[x.via] ?? x.via}{!x.ok && ' · didn’t happen'}</span></span>
                      <span className="done-msg">{x.message}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}

        <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={async () => {
          const hidden = (snap.data?.apps ?? []).filter((x) => x.hidden).map((x) => x.id);
          await hideApps(a.hidden ? hidden.filter((x) => x !== a.id) : [...hidden, a.id]).catch((e) => show((e as Error).message));
          onClose();
        }}><Ic i={a.hidden ? Eye : EyeOff} />{a.hidden ? 'show on the overview again' : 'hide from the overview (no alerts)'}</button>
      </div>
      {act && <ActSheet a={a} act={act} lastTook={d?.deploys.find((x) => x.took != null)?.took ?? null} onClose={() => setAct(null)} onDone={(said) => { setAct(null); show(said); load(); }} />}
      {turnOn && <TurnOnSheet a={a} onClose={() => setTurnOn(false)} onDone={() => { setTurnOn(false); show('The app can act on these apps now.'); }} />}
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
  // while a deploy runs, look again every few seconds so its progress shows
  const deploying = all.some((a) => a.status === 'deploying');
  useEffect(() => {
    if (!deploying) return;
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') void appsData.refresh(true); }, 12_000);
    return () => clearInterval(t);
  }, [deploying]);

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

          {data.balance.map((b) => {
            const top = Math.max(...(b.products ?? []).map((x) => x.usd), 0.01);
            return (
              <section key={b.account} className="bill">
                <div className="section-title">this month at DigitalOcean{data.balance.length > 1 && ` (${b.account})`}</div>
                <div className="card stack">
                  <div className="bill-nums">
                    <span><b>{usd(b.monthToDate)}</b>so far</span>
                    {b.forecast != null && <span><b>{usd(Math.round(b.forecast))}</b>by month end</span>}
                    {b.lastMonth != null && <span><b>{usd(b.lastMonth)}</b>last month</span>}
                  </div>
                  {(b.products?.length ?? 0) > 0 && (
                    <ul className="bill-bars">
                      {b.products!.map((x) => (
                        <li key={x.name}>
                          <span className="bill-name">{x.name}</span>
                          <span className="bill-bar" aria-hidden="true"><i style={{ width: `${Math.max(2, (x.usd / top) * 100)}%` }} /></span>
                          <span className="bill-usd">{usd(x.usd)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </section>
            );
          })}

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

