/**
 * Sync with your own server (server/ in this repo, hosted on DigitalOcean with a Postgres database).
 *
 * The app stays offline-first: everything is saved on the device as before. When a sync key is set,
 * changes are pushed to the server a moment after you make them, and the server copy is pulled when the app
 * opens, comes back to the foreground, goes online, and every 30 s while it's open.
 * If two devices changed things in between, both sets of changes are merged (see merge.ts).
 */
import { useSyncExternalStore } from 'react';
import { del, get, set } from 'idb-keyval';
import { applyRemote, getState, normalize, onLocalChange } from './store';
import { equal, merge3 } from './merge';
import { keepDurs } from '../server/times.mjs';
import type { State } from './types';

const META_KEY = 'agenda-sync'; // IndexedDB: { version, base } = the last copy this device and the server agreed on
const LS_URL = 'sync.url';
const LS_KEY = 'sync.key';
const LS_AT = 'sync.lastAt';

/**
 * Parts of the data that versions before this one dropped from everything they loaded. Kept with the record of the
 * last sync, it says whether this device's copy can be trusted to have them. Sent along with a save, it tells the
 * server the same. ('dur' alone, which the versions of 29 December 2026 sent, didn't mean that: they could still be
 * holding a copy from before.)
 */
const KNOWS = ['dur', 'lengths'];

type Meta = { version: number; base: State | null; knows?: string[] };
type ServerCopy = { version: number; updatedAt: string | null; state: State | null };

export type SyncPhase = 'off' | 'syncing' | 'synced' | 'offline' | 'error';
type Status = { phase: SyncPhase; msg: string; at: string | null };

let meta: Meta = { version: 0, base: null };
let status: Status = { phase: syncOn() ? 'synced' : 'off', msg: '', at: localStorage.getItem(LS_AT) };
const listeners = new Set<() => void>();
const setStatus = (phase: SyncPhase, msg = '') => {
  status = { phase, msg, at: localStorage.getItem(LS_AT) };
  listeners.forEach((l) => l());
};
export const useSync = () =>
  useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => status);

export function syncOn() { return !!localStorage.getItem(LS_KEY); }
export const syncServer = () => localStorage.getItem(LS_URL) || location.origin;
export const lastSyncDay = () => localStorage.getItem(LS_AT)?.slice(0, 10) ?? null;

const saveMeta = () => set(META_KEY, meta);
/** Is this device's copy sure to have everything this version knows? (Without a last sync there is nothing to catch up on.) */
const caughtUp = () => !meta.base || KNOWS.every((k) => meta.knows?.includes(k));

// ---------- talking to the server ----------

class HttpError extends Error { constructor(public status: number, msg: string) { super(msg); } }

const cleanUrl = (u: string) => u.trim().replace(/\/+$/, '').replace(/\/api$/, '');

export async function api(path: string, init: RequestInit = {}, server = syncServer(), key = localStorage.getItem(LS_KEY) ?? '') {
  const r = await fetch(`${cleanUrl(server)}/api${path}`, {
    ...init,
    cache: 'no-store',
    headers: { Authorization: `Bearer ${key}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
  });
  if (r.ok || r.status === 409 || r.status === 204) return r;
  let msg = `server error ${r.status}`;
  try { msg = (await r.json()).error ?? msg; } catch { /* not json */ }
  if (r.status === 401) msg = 'wrong sync key';
  throw new HttpError(r.status, msg);
}

const isOffline = (e: unknown) => e instanceof TypeError; // fetch() rejects with TypeError when there's no connection

// ---------- the sync cycle ----------

/** Take the server's copy in, merging changes made here since the last sync. */
function absorb(srv: ServerCopy) {
  if (!srv.state) { meta = { version: srv.version, base: null, knows: KNOWS }; return; } // empty server: our copy gets pushed
  const remote = normalize(srv.state);
  const here = getState();
  let { base } = meta, local = here;
  if (base && !caughtUp()) { // an older version loaded this copy and dropped the lengths: that is not a change made here
    base = keepDurs(structuredClone(base), remote);
    local = keepDurs(structuredClone(local), remote);
  }
  const next = !base || equal(local, base)
    ? remote // nothing changed here: just take the server's
    : normalize(merge3(base, local, remote) as State);
  meta = { version: srv.version, base: remote, knows: KNOWS };
  if (!equal(next, here)) applyRemote(next);
}

async function cycle() {
  if (!navigator.onLine) return setStatus('offline', 'offline: changes are saved here and sync when you are back online');
  setStatus('syncing');
  try {
    // the first time on a new version the whole copy is fetched, even when it is one this device has seen (see absorb)
    const r = await api(caughtUp() ? `/state?since=${meta.version}` : '/state');
    if (r.status === 200) absorb(await r.json());
    // Push until the server has what's on this device (another device may save in between → merge, retry).
    for (let i = 0; i < 5; i++) {
      const local = getState();
      if (meta.base && equal(local, meta.base)) break;
      const p = await api('/state', { method: 'PUT', body: JSON.stringify({ base: meta.version, state: local, knows: meta.knows ?? [] }) });
      if (p.status === 409) { absorb(await p.json()); continue; }
      const { version } = await p.json();
      meta = { version, base: local, knows: meta.knows }; // not caught up yet? then the next sync fetches what the server put back
    }
    await saveMeta();
    localStorage.setItem(LS_AT, new Date().toISOString());
    setStatus('synced');
  } catch (e) {
    await saveMeta().catch(() => {});
    if (isOffline(e)) setStatus('offline', "can't reach the server: changes are saved here and sync later");
    else setStatus('error', (e as Error).message);
  }
}

let running: Promise<void> | null = null;
let again = false;
/** Sync now (or right after the sync that's already running). */
export function syncNow(): Promise<void> {
  if (!syncOn()) return Promise.resolve();
  if (running) { again = true; return running; }
  running = (async () => {
    try { do { again = false; await cycle(); } while (again && syncOn()); }
    finally { running = null; }
  })();
  return running;
}

let pushTimer: number | undefined;
let started = false;
/** Call once after the store has loaded. */
export async function startSync() {
  const saved = await get<Meta>(META_KEY);
  // The last copy this device and the server agreed on is read the way this version reads any data. What a newer
  // version fills in by itself (a standard meal window, an empty list) is then in that copy too, so it can't be
  // mistaken for a change made on this device and win over what another device really chose.
  meta = saved ? { version: saved.version, base: saved.base ? normalize(saved.base) : null, knows: saved.knows } : { version: 0, base: null };
  if (started) return;
  started = true;
  onLocalChange(() => {
    if (!syncOn()) return;
    clearTimeout(pushTimer);
    pushTimer = window.setTimeout(syncNow, 1500);
  });
  document.addEventListener('visibilitychange', () => syncNow()); // back in front: pull; going away: push
  window.addEventListener('online', () => syncNow());
  window.addEventListener('offline', () => syncOn() && setStatus('offline', 'offline: changes are saved here and sync when you are back online'));
  setInterval(() => { if (document.visibilityState === 'visible') syncNow(); }, 30_000);
  syncNow();
}

// ---------- connecting / disconnecting ----------

const counts = (s: State | null) => ({
  days: s ? Object.values(s.days ?? {}).filter((d) => d.slots?.some((sl) => sl.text) || d.loc || d.kg != null).length : 0,
  goals: s?.goals?.length ?? 0,
  trips: s?.travel?.trips?.length ?? 0,
  birthdays: s?.birthdays?.length ?? 0,
});
export type Counts = ReturnType<typeof counts>;
const isEmpty = (c: Counts) => !c.days && !c.goals && !c.trips && !c.birthdays;

/** Is there a sync server at this same address? (true when the app is served by the DigitalOcean app) */
export async function sameOriginServer() {
  try { return (await fetch(`${location.origin}/api/health`, { cache: 'no-store' })).ok; } catch { return false; }
}

export type ConnectResult =
  | { kind: 'done'; took: 'server' | 'device' }
  | { kind: 'choose'; server: Counts; serverAt: string | null; device: Counts; serverVersion: number };

/**
 * Check the key against the server. If only one side has data, use that one.
 * If both have data, the caller asks which to keep and calls finishConnect().
 */
export async function connect(server: string, key: string): Promise<ConnectResult> {
  server = cleanUrl(server) || location.origin;
  const r = await api('/state', {}, server, key.trim());
  const srv: ServerCopy = await r.json();
  localStorage.setItem(LS_URL, server === location.origin ? '' : server);
  const sc = counts(srv.state), dc = counts(getState());
  if (srv.state && !isEmpty(sc) && !isEmpty(dc) && !equal(normalize(srv.state), getState())) {
    pendingKey = key.trim();
    return { kind: 'choose', server: sc, serverAt: srv.updatedAt, device: dc, serverVersion: srv.version };
  }
  await finishConnect(srv.state && !isEmpty(sc) ? 'server' : 'device', srv.version, key.trim());
  return { kind: 'done', took: srv.state && !isEmpty(sc) ? 'server' : 'device' };
}
let pendingKey = '';

/** keep = 'server': this device takes the server's data. keep = 'device': this device's data replaces the server's. */
export async function finishConnect(keep: 'server' | 'device', serverVersion: number, key = pendingKey) {
  localStorage.setItem(LS_KEY, key);
  pendingKey = '';
  if (keep === 'device') { // the server may have moved on while you were choosing
    try { serverVersion = ((await (await api('/state')).json()) as ServerCopy).version; } catch { /* use the one we have */ }
  }
  // base = null means "no common ancestor": pulling takes the server copy as is, pushing overwrites it.
  meta = keep === 'server' ? { version: 0, base: null } : { version: serverVersion, base: null };
  await saveMeta();
  setStatus('syncing');
  await syncNow();
}

/** Stop syncing on this device. The server copy and the data on this device both stay. */
export async function disconnectSync() {
  clearTimeout(pushTimer);
  localStorage.removeItem(LS_KEY);
  localStorage.removeItem(LS_AT);
  meta = { version: 0, base: null };
  await del(META_KEY);
  setStatus('off');
}

// ---------- history (hourly snapshots kept on the server) ----------

export type Snapshot = { id: number; version: number; savedAt: string; bytes: number };
export const listSnapshots = async (): Promise<Snapshot[]> => (await api('/snapshots')).json();
export const getSnapshot = async (id: number): Promise<{ version: number; savedAt: string; state: State }> =>
  (await api(`/snapshots/${id}`)).json();
