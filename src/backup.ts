import { parse, today } from './dates';
import { exportState } from './store';
import { lastDriveBackupDay } from './drive';
import { lastSyncDay } from './sync';

const KEY = 'lastBackup';

export const lastBackup = () => localStorage.getItem(KEY);

/** Days since the last backup (file export, Drive or server sync), or null if never. */
export const backupAge = () => {
  const l = [lastBackup(), lastDriveBackupDay(), lastSyncDay()].filter((x): x is string => !!x).sort().pop();
  if (!l) return null;
  return Math.round((parse(today()).getTime() - parse(l).getTime()) / 86400000);
};

export const BACKUP_EVERY = 14;

/** Export everything as JSON. On iPhone this opens the share sheet (Save to Files / AirDrop). */
export const exportBackup = async () => {
  const blob = new Blob([JSON.stringify(exportState(), null, 1)], { type: 'application/json' });
  const name = `agenda-backup-${today()}.json`;
  const f = new File([blob], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [f] })) {
    try {
      await navigator.share({ files: [f], title: name });
      localStorage.setItem(KEY, today());
      return true;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return false;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  localStorage.setItem(KEY, today());
  return true;
};
