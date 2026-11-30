import { useEffect, useRef, useState } from 'react';
import { today } from '../dates';
import { exportState, importState, useApp } from '../store';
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

  const doExport = async () => {
    const blob = new Blob([JSON.stringify(exportState(), null, 1)], { type: 'application/json' });
    const name = `agenda-backup-${today()}.json`;
    const f = new File([blob], name, { type: 'application/json' });
    // iOS: the share sheet lets you "Save to Files" or AirDrop it.
    if (navigator.canShare?.({ files: [f] })) {
      try { await navigator.share({ files: [f], title: name }); localStorage.setItem('lastBackup', today()); return; }
      catch (e) { if ((e as Error).name === 'AbortError') return; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
    localStorage.setItem('lastBackup', today());
  };

  const doImport = async (f: File) => {
    try {
      const raw = JSON.parse(await f.text());
      const n = raw?.days ? Object.keys(raw.days).length : 0;
      if (!confirm(`Replace everything in the app with "${f.name}" (${n} days, ${raw?.goals?.length ?? 0} goals)?`)) return;
      await importState(raw);
      show('imported ✓');
    } catch (e) {
      alert('Could not import: ' + (e as Error).message);
    }
  };

  const days = Object.keys(s.days).sort();
  const last = localStorage.getItem('lastBackup');

  return (
    <>
      <header className="top"><h1><span className="num">05</span>data</h1></header>

      <div className="card stack">
        <span className="label">stored only on this device</span>
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>
          Everything lives in this browser's local database. Nothing is sent anywhere. Export a backup now and then. If the phone is lost or Safari data is cleared, the backup is the only copy.
        </p>
        <div className="mono faint" style={{ fontSize: 12 }}>
          {days.length} days ({days[0] ?? '—'} → {days[days.length - 1] ?? '—'}) · {s.goals.length} goals · {s.transactions.length} money entries
          {usage && ` · ${usage}`}
        </div>
        <div className="mono" style={{ fontSize: 12, color: last ? 'var(--muted)' : 'var(--holiday)' }}>last backup: {last ?? 'never'}</div>
        <div className="row">
          <button className="btn primary" onClick={doExport}>⬇ export backup</button>
          <button className="btn" onClick={() => file.current?.click()}>⬆ import file</button>
          <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) doImport(f); e.target.value = ''; }} />
        </div>
      </div>

      <div className="section-title">status</div>
      <div className="card lines">
        <div className="line"><span className="nm">Installed to home screen</span><span className="amt">{standalone ? '✅' : '—'}</span>
          {!standalone && <span className="nt">Safari → Share → Add to Home Screen. Installed apps keep their data. Plain Safari tabs can be wiped after 7 days unused.</span>}
        </div>
        <div className="line"><span className="nm">Persistent storage</span><span className="amt">{persisted == null ? '?' : persisted ? '✅' : '—'}</span></div>
        <div className="line"><span className="nm">Works offline</span><span className="amt">✅</span></div>
      </div>
    </>
  );
}
