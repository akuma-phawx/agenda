import { useEffect, useRef, useState } from 'react';
import { exportBackup, lastBackup } from '../backup';
import { today } from '../dates';
import { eraseAll, importState, legacyState, novaChat, SECTIONS, sectionsIn, setNovaChat, useApp } from '../store';
import { backupNow, clientId, connect, disconnect, downloadBackup, driveEnabled, KEEP, lastDriveBackup, listBackups, redirectUri, setClientId, tokenValid, useDrive, type DriveFile } from '../drive';
import { Sheet } from '../ui';
import { disconnectSync, syncOn } from '../sync';
import { SyncSection } from './Sync';
import { ServerExtras } from './Extras';
import { TalkSection } from './Talk';
import { ConnectionsSection } from './Connections';
import { Check, ChevronRight, Cloud, Download, Hourglass, Ic, Sparkles, Trash2, TriangleAlert, Upload } from '../icons';
import { Moon } from 'lucide-react';
import { isBlack, palette, setBlack, setPalette, type Palette } from '../theme';

/** yes / no as a pill. */
const OnOff = ({ on, unknown }: { on?: boolean | null; unknown?: boolean }) =>
  unknown || on == null ? <span className="tag">unknown</span> : on ? <span className="tag ok"><Ic i={Check} />on</span> : <span className="tag">off</span>;
import { useToast } from '../ui';

export function Data() {
  const s = useApp();
  const file = useRef<HTMLInputElement>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [usage, setUsage] = useState<string>('');
  const [toast, show] = useToast();
  const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone;

  useEffect(() => {
    navigator.storage?.persisted?.().then(setPersisted).catch(() => {});
    navigator.storage?.estimate?.().then((e) => e.usage != null && setUsage(`${(e.usage / 1024).toFixed(0)} KB used`)).catch(() => {});
  }, []);

  const doExport = async () => { if (await exportBackup()) show('backup saved ✓'); };

  // The pre-simplify agenda (goal / workout / plans A–D) stays on the device under its own key.
  const downloadOld = async () => {
    const old = await legacyState();
    if (!old) return show('no old agenda on this device');
    const blob = new Blob([JSON.stringify(old, null, 1)], { type: 'application/json' });
    const name = `agenda-old-before-simplify-${today()}.json`;
    const f = new File([blob], name, { type: 'application/json' });
    if (navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f], title: name }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  };

  const doImport = async (f: File) => {
    try {
      const raw = JSON.parse(await f.text());
      const parts = sectionsIn(raw);
      if (!parts.length) throw new Error('Not an agenda file');
      const n = raw?.days ? Object.keys(raw.days).length : 0;
      const full = parts.length >= SECTIONS.length - 1;
      const what = parts.map((p) => (p === 'days' ? `agenda (${n} days)` : p === 'marks' ? 'day off / on call / holidays' : p === 'travel' ? `travel (${raw.travel?.trips?.length ?? 0} trips)` : p === 'owed' ? 'money owed to me' : p)).join(', ');
      const old = Object.values(raw?.days ?? {}).some((d: any) => d && 'plans' in d)
        ? '\n\nThis is an old-version file: its agenda items are left out.' : '';
      const msg = full
        ? `Replace everything in the app with "${f.name}"?${old}`
        : `Import "${f.name}"?\n\nReplaces: ${what}.\nKeeps everything else as it is.${old}`;
      if (!confirm(msg)) return;
      await importState(raw);
      show('imported ✓');
    } catch (e) {
      alert('Could not import: ' + (e as Error).message);
    }
  };


  const days = Object.keys(s.days).sort();
  const last = lastBackup();

  return (
    <>
      <header className="top data-page"><h1>settings</h1></header>

      <ConnectionsSection />

      <div className="card stack">
        <div className="data-head">
          <span className="label">your data</span>
          {syncOn() ? <span className="tag ok"><Ic i={Check} />synced to your server</span> : <span className="tag warn"><Ic i={TriangleAlert} />only on this device</span>}
        </div>
        <div className="mono faint" style={{ fontSize: 12 }}>
          {days.length} days · {s.goals.length} goals · {s.travel.trips.length} trips{usage && ` · ${usage}`}
        </div>
        {!syncOn() && (
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>
            Right now everything lives only in this browser. Connect your server below, or export a backup file now and then.
          </p>
        )}
        <div className="row">
          <button className={`btn${syncOn() ? '' : ' primary'}`} onClick={doExport}><Ic i={Download} />export backup</button>
          <button className="btn" onClick={() => file.current?.click()}><Ic i={Upload} />import file</button>
          <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) doImport(f); e.target.value = ''; }} />
        </div>
        {!syncOn() && <span className="mono faint" style={{ fontSize: 11 }}>last file export: {last ?? 'never'}</span>}
      </div>

      <SyncSection />
      <ServerExtras />
      <NovaSection />
      <TalkSection />
      <LookSection />

      <details className="more">
        <summary><Ic i={ChevronRight} />advanced: calendar feed, daily email, Google Drive, device, old agenda, erase</summary>

        <ServerExtras part="advanced" />
        <DriveSection />

        <div className="section-title">this device</div>
        <div className="card lines">
          <div className="line"><span className="nm">Installed to home screen</span><span className="amt"><OnOff on={standalone} /></span>
            {!standalone && <span className="nt">Safari → Share → Add to Home Screen. Installed apps keep their data. Plain Safari tabs can be wiped after 7 days unused.</span>}
          </div>
          <div className="line"><span className="nm">Persistent storage</span><span className="amt"><OnOff on={persisted} /></span></div>
          <div className="line"><span className="nm">Works offline</span><span className="amt"><OnOff on /></span></div>
        </div>

        <div className="section-title">old version</div>
        <div className="card stack">
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>The agenda from before the 5-slot version (goal / workout / plans A–D), if it’s still on this device.</p>
          <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={downloadOld}><Ic i={Download} />download old agenda</button>
        </div>

        <div className="section-title" style={{ color: 'var(--danger)' }}>erase</div>
        <div className="card stack" style={{ borderColor: 'color-mix(in srgb, var(--danger) 40%, var(--line))' }}>
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>
            Deletes everything this app stored on this device. Exported backups, files in Google Drive and the copy on your sync server are not touched (this device stops syncing).
          </p>
          <button className="btn danger" style={{ alignSelf: 'flex-start' }} onClick={async () => {
            const ok = prompt('This deletes ALL app data on this device and cannot be undone.\nExport a backup first if you might need it.\n\nType ERASE to confirm.');
            if (ok?.trim().toUpperCase() !== 'ERASE') return;
            await disconnectSync();
            await eraseAll();
            show('all data erased');
          }}><Ic i={Trash2} />erase all data on this device</button>
        </div>
      </details>
      {toast}
    </>
  );
}

/** Nova's chat in the app, on or off. Synced, so it holds on every device and the server words its notifications to match. */
function NovaSection() {
  const on = novaChat(useApp());
  return (
    <>
      <div className="section-title"><Ic i={Sparkles} />Nova</div>
      <div className="card lines">
        <label className="line toggle-line">
          <span className="nm">Nova’s chat in the app</span>
          <input type="checkbox" checked={on} onChange={(e) => setNovaChat(e.target.checked)} />
          <span className="nt">
            {on
              ? 'The orb on every screen, and the buttons that start a conversation with Nova. Switch it off if you would rather talk to Claude through the connector.'
              : 'Hidden: no orb, and no buttons that start a conversation. The morning briefing, the one-line mail summaries and the reason a deploy failed carry on.'}
            {' '}On all your devices.
          </span>
        </label>
      </div>
    </>
  );
}

/** Colours (cosmic or astral mono) and a pure black background: settings per device. */
function LookSection() {
  const [black, setB] = useState(isBlack());
  const [pal, setP] = useState<Palette>(palette());
  const pick = (p: Palette) => { setPalette(p); setP(p); };
  return (
    <>
      <div className="section-title"><Ic i={Moon} />look</div>
      <div className="card lines">
        <div className="line">
          <span className="nm">Colours</span>
          <div className="seg" role="radiogroup" aria-label="Colours">
            <button role="radio" aria-checked={pal === 'cosmic'} className={pal === 'cosmic' ? 'on' : ''} onClick={() => pick('cosmic')}>🌌 cosmic</button>
            <button role="radio" aria-checked={pal === 'mono'} className={pal === 'mono' ? 'on' : ''} onClick={() => pick('mono')}>🌑 astral mono</button>
          </div>
          <span className="nt">Cosmic is the full console: a green core, violet and ember. Astral mono is the same in black, white and greys. Just for this device.</span>
        </div>
        <label className="line toggle-line">
          <span className="nm">Pure black background</span>
          <input type="checkbox" checked={black} onChange={(e) => { setBlack(e.target.checked); setB(e.target.checked); }} />
          <span className="nt">Deeper blacks on iPhone OLED screens, and a little less battery. Just for this device.</span>
        </label>
      </div>
    </>
  );
}

function DriveSection() {
  const st = useDrive();
  const [id, setId] = useState(clientId());
  const [files, setFiles] = useState<DriveFile[] | null>(null);
  const [toast, show] = useToast();
  const enabled = driveEnabled();
  const last = lastDriveBackup();
  const signIn = (after: 'backup' | 'none') => connect(after).catch((e) => show((e as Error).message));

  const openRestore = async () => {
    if (!tokenValid()) return signIn('none');
    try { setFiles(await listBackups()); } catch (e) { show((e as Error).message); }
  };
  const restore = async (f: DriveFile) => {
    if (!confirm(`Replace everything in the app with ${f.name} from Drive?`)) return;
    try { await importState(await downloadBackup(f.id)); setFiles(null); show('restored ✓'); }
    catch (e) { alert('Could not restore: ' + (e as Error).message); }
  };

  return (
    <>
      <div className="section-title">google drive backup</div>
      <div className="card stack">
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>
          {syncOn() && <>Optional: your server already keeps your data and an hourly history. This adds a copy outside it. </>}
          Once a day, when you open the app, a copy goes to a <b>Agenda backups</b> folder in your Drive. The newest {KEEP} are kept.
          The app can only see files it created, not the rest of your Drive. Your phone stays the main copy.
        </p>

        {!clientId() || !enabled ? (
          <>
            <label className="field">
              <span className="label">google oauth client id</span>
              <input className="input" value={id} onChange={(e) => setId(e.target.value)} placeholder="1234-abc.apps.googleusercontent.com" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
            </label>
            <span className="label">authorised redirect uri + javascript origin</span>
            <div className="code">{redirectUri()}</div>
            <div className="code">{location.origin}</div>
            <div className="row">
              <button className="btn primary" disabled={!id.trim()} onClick={() => { setClientId(id); signIn('backup'); }}>connect google drive</button>
            </div>
            <span className="mono faint" style={{ fontSize: 11 }}>Setup steps are in the repo README under "Google Drive backup".</span>
          </>
        ) : (
          <>
            <div className="lines">
              <div className="line"><span className="nm">Status</span><span className="amt">{st.phase === 'working' ? <span className="tag info"><Ic i={Hourglass} />working</span> : st.phase === 'error' ? <span className="tag bad"><Ic i={TriangleAlert} />error</span> : <span className="tag ok"><Ic i={Check} />on</span>}</span>
                {st.msg && st.phase !== 'idle' && <span className="nt" style={{ color: st.phase === 'error' ? 'var(--danger)' : undefined }}>{st.msg}</span>}
              </div>
              <div className="line"><span className="nm">Last Drive backup</span><span className="amt">{last ? new Date(last).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'never'}</span></div>
              <div className="line"><span className="nm">Google session</span><span className="amt">{tokenValid() ? 'signed in' : 'expired'}</span>
                <span className="nt">Google sign-ins last about an hour. When it has expired, the Today screen asks you to tap once to sign in again.</span>
              </div>
            </div>
            <div className="row">
              <button className="btn primary" disabled={st.phase === 'working'} onClick={() => (tokenValid() ? backupNow() : signIn('backup'))}><Ic i={Cloud} />back up now</button>
              <button className="btn" onClick={openRestore}>restore from drive</button>
              <button className="btn danger" onClick={() => { if (confirm('Stop Drive backups on this phone? Files already in Drive stay there.')) disconnect(); }}>disconnect</button>
            </div>
          </>
        )}
      </div>

      {files && (
        <Sheet title="restore from drive" onClose={() => setFiles(null)}>
          {files.length === 0 ? <p className="empty">no backups in Drive yet.</p> : files.map((f) => (
            <button key={f.id} className="drive-file" onClick={() => restore(f)}>
              <span>{f.name.replace('agenda-backup-', '').replace('.json', '')}</span>
              <span className="faint">{f.size ? `${Math.round(Number(f.size) / 1024)} KB` : ''}</span>
            </button>
          ))}
        </Sheet>
      )}
      {toast}
    </>
  );
}
