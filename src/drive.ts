/**
 * Daily auto-backup to Google Drive. The phone stays the source of truth.
 *
 * - Sign-in uses Google's OAuth 2.0 redirect flow for client-side apps (no server, no SDK):
 *   the app sends you to Google, Google sends you back with a short-lived access token (~1 h).
 * - Scope `drive.file`: the app can only see files it created itself, never the rest of your Drive.
 * - Backups go to a Drive folder "Agenda backups", one file per day, the newest 30 are kept
 *   (older ones are moved to Drive's trash, not deleted).
 */
import { useSyncExternalStore } from 'react';
import { today } from './dates';
import { exportState, flush } from './store';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const FOLDER = 'Agenda backups';
export const KEEP = 30;
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';

const K = {
  client: 'drive.clientId',
  token: 'drive.token',
  exp: 'drive.exp',
  enabled: 'drive.enabled',
  last: 'drive.last', // YYYY-MM-DD of last Drive backup
  lastAt: 'drive.lastAt', // ISO time of last Drive backup
  folder: 'drive.folder',
  state: 'drive.oauthState',
  after: 'drive.after',
};

// ---------- status store ----------
export type DriveStatus = { phase: 'idle' | 'working' | 'ok' | 'error'; msg?: string };
let status: DriveStatus = { phase: 'idle' };
const listeners = new Set<() => void>();
const setStatus = (s: DriveStatus) => { status = s; listeners.forEach((l) => l()); };
export const useDrive = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => status);

// ---------- config ----------
export const clientId = () => localStorage.getItem(K.client) || (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) || '';
export const setClientId = (id: string) => {
  if (id.trim()) localStorage.setItem(K.client, id.trim());
  else localStorage.removeItem(K.client);
  setStatus({ ...status });
};
export const redirectUri = () => location.origin + import.meta.env.BASE_URL;
export const driveEnabled = () => localStorage.getItem(K.enabled) === '1';
export const lastDriveBackup = () => localStorage.getItem(K.lastAt);
export const lastDriveBackupDay = () => localStorage.getItem(K.last);
const token = () => localStorage.getItem(K.token);
export const tokenValid = () => !!token() && Date.now() < Number(localStorage.getItem(K.exp) || 0) - 60_000;
export const driveBackupDue = () => driveEnabled() && lastDriveBackupDay() !== today();

// ---------- sign-in ----------
/** Leave the app for Google's sign-in page. `after` runs once we're back. */
export const connect = async (after: 'backup' | 'none' = 'backup') => {
  const id = clientId();
  if (!id) throw new Error('Add your Google client ID first (see README).');
  await flush(); // make sure nothing unsaved is lost on the page change
  const state = crypto.randomUUID();
  localStorage.setItem(K.state, state);
  localStorage.setItem(K.after, after);
  sessionStorage.setItem('tab', sessionStorage.getItem('tab') || 'today');
  const p = new URLSearchParams({
    client_id: id,
    redirect_uri: redirectUri(),
    response_type: 'token',
    scope: SCOPE,
    include_granted_scopes: 'true',
    state,
  });
  location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${p}`);
};

/** Call once at startup, before rendering. Picks the token out of the URL after Google redirects back. */
export const handleRedirect = (): 'backup' | 'none' | null => {
  if (!location.hash.includes('access_token=') && !location.hash.includes('error=')) return null;
  const p = new URLSearchParams(location.hash.slice(1));
  history.replaceState(null, '', location.pathname + location.search);
  const expected = localStorage.getItem(K.state);
  localStorage.removeItem(K.state);
  const after = (localStorage.getItem(K.after) as 'backup' | 'none' | null) ?? 'none';
  localStorage.removeItem(K.after);
  if (!expected || p.get('state') !== expected) {
    setStatus({ phase: 'error', msg: 'Sign-in response did not match. Try again.' });
    return null;
  }
  if (p.get('error')) {
    setStatus({ phase: 'error', msg: p.get('error') === 'access_denied' ? 'Google access was not granted.' : `Google sign-in failed: ${p.get('error')}` });
    return null;
  }
  if (!(p.get('scope') ?? '').includes(SCOPE)) {
    setStatus({ phase: 'error', msg: 'Drive permission was not granted. Tick the Drive box on the Google screen.' });
    return null;
  }
  localStorage.setItem(K.token, p.get('access_token')!);
  localStorage.setItem(K.exp, String(Date.now() + Number(p.get('expires_in') || 3600) * 1000));
  localStorage.setItem(K.enabled, '1');
  setStatus({ phase: 'idle' });
  return after;
};

export const disconnect = async () => {
  const t = token();
  if (t) {
    // Revoke the token on Google's side; ignore failures (it expires within the hour anyway).
    fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(t)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, mode: 'no-cors',
    }).catch(() => {});
  }
  [K.token, K.exp, K.enabled, K.folder].forEach((k) => localStorage.removeItem(k));
  setStatus({ phase: 'idle' });
};

// ---------- Drive API ----------
class AuthError extends Error {}

const api = async (url: string, init: RequestInit = {}) => {
  const t = token();
  if (!t || !tokenValid()) throw new AuthError('Signed out');
  const res = await fetch(url, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${t}` } });
  if (res.status === 401) {
    localStorage.removeItem(K.token);
    throw new AuthError('Google session expired');
  }
  if (!res.ok) throw new Error(`Drive ${res.status}: ${(await res.text()).slice(0, 160)}`);
  return res;
};

const q = (s: string) => encodeURIComponent(s);

const ensureFolder = async () => {
  const cached = localStorage.getItem(K.folder);
  if (cached) {
    const r = await fetch(`${API}/files/${cached}?fields=id,trashed`, { headers: { Authorization: `Bearer ${token()}` } });
    if (r.ok && !(await r.json()).trashed) return cached;
  }
  const found = await (await api(`${API}/files?q=${q(`name='${FOLDER}' and mimeType='application/vnd.google-apps.folder' and trashed=false`)}&fields=files(id)`)).json();
  let id: string = found.files?.[0]?.id;
  if (!id) {
    const created = await (await api(`${API}/files?fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: FOLDER, mimeType: 'application/vnd.google-apps.folder' }),
    })).json();
    id = created.id;
  }
  localStorage.setItem(K.folder, id);
  return id;
};

export type DriveFile = { id: string; name: string; modifiedTime: string; size?: string };

export const listBackups = async (): Promise<DriveFile[]> => {
  const folder = await ensureFolder();
  const r = await (await api(
    `${API}/files?q=${q(`'${folder}' in parents and trashed=false`)}&orderBy=${q('name desc')}&pageSize=100&fields=files(id,name,modifiedTime,size)`,
  )).json();
  return r.files ?? [];
};

export const downloadBackup = async (id: string) => (await api(`${API}/files/${id}?alt=media`)).json();

/** Upload today's backup (replacing today's file if it exists), then trash anything past the newest KEEP. */
export const backupNow = async () => {
  setStatus({ phase: 'working', msg: 'backing up to Drive…' });
  try {
    const folder = await ensureFolder();
    const data = JSON.stringify(exportState());
    const name = `agenda-backup-${today()}.json`;
    const existing = await listBackups();
    const same = existing.find((f) => f.name === name);
    if (same) {
      await api(`${UPLOAD}/files/${same.id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: data });
    } else {
      const b = 'agenda' + Math.random().toString(36).slice(2);
      const body =
        `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [folder], mimeType: 'application/json' })}\r\n` +
        `--${b}\r\nContent-Type: application/json\r\n\r\n${data}\r\n--${b}--`;
      await api(`${UPLOAD}/files?uploadType=multipart&fields=id`, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${b}` }, body });
    }
    const old = (await listBackups()).sort((a, z) => z.name.localeCompare(a.name)).slice(KEEP);
    for (const f of old) {
      await api(`${API}/files/${f.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) });
    }
    localStorage.setItem(K.last, today());
    localStorage.setItem(K.lastAt, new Date().toISOString());
    setStatus({ phase: 'ok', msg: 'backed up to Drive ✓' });
    return true;
  } catch (e) {
    setStatus(e instanceof AuthError
      ? { phase: 'error', msg: 'Google sign-in expired. Tap to sign in again.' }
      : { phase: 'error', msg: (e as Error).message || 'Drive backup failed' });
    return false;
  }
};

/** Run on app open / return to foreground: back up once a day if we still have a valid token. */
export const autoBackup = () => {
  if (driveBackupDue() && tokenValid() && status.phase !== 'working') backupNow();
};
