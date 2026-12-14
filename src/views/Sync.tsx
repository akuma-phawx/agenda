import { useEffect, useState } from 'react';
import { importState } from '../store';
import {
  connect, disconnectSync, finishConnect, getSnapshot, listSnapshots, sameOriginServer, syncNow, syncOn, syncServer, useSync,
  type ConnectResult, type Snapshot,
} from '../sync';
import { Sheet, useToast } from '../ui';
import { ChevronRight, Check, CloudOff, History, Ic, RefreshCw, TriangleAlert, Unplug } from '../icons';
import type { SyncPhase } from '../sync';

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'never';

/** Sync state as a pill. */
export const SyncPill = ({ phase }: { phase: SyncPhase }) =>
  phase === 'synced' ? <span className="tag ok"><Ic i={Check} />synced</span>
  : phase === 'syncing' ? <span className="tag info"><Ic i={RefreshCw} className="spin" />syncing</span>
  : phase === 'offline' ? <span className="tag warn"><Ic i={CloudOff} />offline</span>
  : phase === 'error' ? <span className="tag bad"><Ic i={TriangleAlert} />error</span>
  : <span className="tag">off</span>;

/** "server sync" section of the data page. */
export function SyncSection() {
  const st = useSync();
  const on = syncOn();
  const [here, setHere] = useState<boolean | null>(null); // is the sync server at this same address?
  const [url, setUrl] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [choose, setChoose] = useState<Extract<ConnectResult, { kind: 'choose' }> | null>(null);
  const [snaps, setSnaps] = useState<Snapshot[] | null>(null);
  const [toast, show] = useToast();

  useEffect(() => { if (!on) sameOriginServer().then(setHere); }, [on]);

  const doConnect = async () => {
    setBusy(true);
    try {
      const r = await connect(here ? location.origin : url, key);
      if (r.kind === 'choose') setChoose(r);
      else show(r.took === 'server' ? 'connected: loaded the data from the server ✓' : 'connected: uploaded this device’s data ✓');
    } catch (e) {
      show(e instanceof TypeError ? "can't reach that server" : (e as Error).message);
    } finally { setBusy(false); }
  };

  const pick = async (keep: 'server' | 'device') => {
    if (!choose) return;
    if (keep === 'device' && !confirm('Replace the data on the server with this device’s data?\n\nThe server keeps an hourly history, so the old copy can still be downloaded from "history".')) return;
    const v = choose.serverVersion;
    setChoose(null);
    setBusy(true);
    try { await finishConnect(keep, v); show('connected ✓'); } catch (e) { show((e as Error).message); } finally { setBusy(false); }
  };

  const openHistory = async () => {
    try { setSnaps(await listSnapshots()); } catch (e) { show((e as Error).message); }
  };
  const restore = async (sn: Snapshot) => {
    if (!confirm(`Replace everything in the app with the server copy from ${when(sn.savedAt)}?\n\nIt syncs to your other devices too. Today’s copy stays in the history.`)) return;
    try { await importState((await getSnapshot(sn.id)).state); setSnaps(null); show('restored ✓'); }
    catch (e) { show((e as Error).message); }
  };

  return (
    <>
      <div className="section-title">server sync</div>
      <div className="card stack">
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>
          {on ? 'Your data is kept in your own database, and Nova runs through it.' : <>Keeps a copy in your own database on DigitalOcean, so your phone and laptop show the same agenda and nothing is lost if a device is. Nova needs it too.
          The app still works offline: changes sync when you're back online.</>}
        </p>

        {!on ? (
          <>
            {here === false && (
              <label className="field">
                <span className="label">server address</span>
                <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://agenda-xxxxx.ondigitalocean.app"
                  inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
              </label>
            )}
            {here && <span className="mono faint" style={{ fontSize: 12 }}>server: this address ({location.host})</span>}
            <label className="field">
              <span className="label">sync key</span>
              <input className="input" type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="SYNC_TOKEN from DigitalOcean"
                autoCapitalize="off" autoCorrect="off" spellCheck={false} onKeyDown={(e) => e.key === 'Enter' && key.trim() && doConnect()} />
            </label>
            <div className="row">
              <button className="btn primary" disabled={busy || key.trim().length < 16 || (here === false && !url.trim())} onClick={doConnect}>
                <Ic i={RefreshCw} className={busy ? 'spin' : ''} />{busy ? 'connecting…' : 'connect'}
              </button>
            </div>
            <span className="mono faint" style={{ fontSize: 11 }}>Setup steps are in the repo README under "DigitalOcean app + database".</span>
          </>
        ) : (
          <>
            <div className="lines">
              <div className="line"><span className="nm">Status</span><span className="amt"><SyncPill phase={st.phase} /></span>
                {st.msg && st.phase !== 'synced' && <span className="nt" style={{ color: st.phase === 'error' ? 'var(--danger)' : undefined }}>{st.msg}</span>}
              </div>
              <div className="line"><span className="nm">Last sync</span><span className="amt">{when(st.at)}</span></div>
            </div>
            <div className="row">
              <button className="btn primary" disabled={st.phase === 'syncing'} onClick={() => syncNow()}><Ic i={RefreshCw} />sync now</button>
            </div>
            <details className="more inline">
              <summary><Ic i={ChevronRight} />advanced: server, history, disconnect</summary>
              <div className="lines">
                <div className="line"><span className="nm">Server</span><span className="amt mono" style={{ fontSize: 12 }}>{new URL(syncServer()).host}</span></div>
              </div>
              <div className="row">
                <button className="btn" onClick={openHistory}><Ic i={History} />history</button>
                <button className="btn danger" onClick={() => { if (confirm('Stop syncing on this device?\n\nThe data stays on this device and on the server.')) disconnectSync(); }}><Ic i={Unplug} />disconnect</button>
              </div>
            </details>
          </>
        )}
      </div>

      {choose && (
        <Sheet title="both have data" onClose={() => setChoose(null)}>
          <p className="muted" style={{ marginTop: 0, fontSize: 14 }}>The server and this device both have an agenda. Which one should this device use from now on?</p>
          <div className="lines">
            <div className="line"><span className="nm">Server</span><span className="amt mono" style={{ fontSize: 12 }}>{choose.server.days} days · {choose.server.goals} goals · {choose.server.trips} trips</span>
              <span className="nt">last saved {when(choose.serverAt)}</span></div>
            <div className="line"><span className="nm">This device</span><span className="amt mono" style={{ fontSize: 12 }}>{choose.device.days} days · {choose.device.goals} goals · {choose.device.trips} trips</span></div>
          </div>
          <div className="stack" style={{ marginTop: 14 }}>
            <button className="btn primary" onClick={() => pick('server')}>use the server’s data here</button>
            <button className="btn" onClick={() => pick('device')}>replace the server’s data with this device’s</button>
            <span className="mono faint" style={{ fontSize: 11 }}>Connecting a second device? Use the server’s data.</span>
          </div>
        </Sheet>
      )}

      {snaps && (
        <Sheet title="server history" onClose={() => setSnaps(null)}>
          <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>An hourly copy of everything, kept for about a month of use. Tap one to restore it.</p>
          {snaps.length === 0 ? <p className="empty">no history yet.</p> : snaps.map((sn) => (
            <button key={sn.id} className="drive-file" onClick={() => restore(sn)}>
              <span>{when(sn.savedAt)}</span>
              <span className="faint">{Math.round(sn.bytes / 1024)} KB</span>
            </button>
          ))}
        </Sheet>
      )}
      {toast}
    </>
  );
}
