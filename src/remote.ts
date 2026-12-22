/**
 * Things that live on your server rather than in the synced agenda data: the mailbox, your apps' status, the
 * connections behind them. Each is fetched when a screen needs it, kept in memory and (where it helps) on the
 * device, so a screen shows what it knew at once and then catches up.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { api, syncOn } from './sync';

// ---------------------------------------------------------------- shapes (see server/apps.mjs, mail.mjs, vault.mjs)

export type Deploy = {
  id: string; phase: string; cause: string; message: string; author: string; commit: string;
  at: string | null; endedAt: string | null; took: number | null;
  steps: { done: number; total: number; now: string | null } | null; failedAt: string | null;
};
export type AppStatus = 'live' | 'deploying' | 'down' | 'failed' | 'idle' | 'checking';
export type AppInfo = {
  id: string; source: 'do' | 'monitor'; conn: string; account: string; name: string; url: string; domain?: string; region?: string;
  repo?: string; branch?: string; console?: string;
  components: { name: string; kind: string; size: string; count: number; usd?: number }[]; databases: string[];
  tier?: string; domains?: { name: string; phase: string; certExpires: string | null }[]; envs?: { key: string; where: string; secret: boolean }[];
  /** May the app act on it (redeploy, restart, roll back)? Switched on per connection. */
  canAct?: boolean;
  /** Set while the app is held on an earlier version after a rollback. */
  pinned?: Deploy | null;
  /** What its parts cost a month, in dollars (databases and traffic are billed apart). */
  cost?: number | null;
  /** Why the last deploy failed, read from its log. */
  why?: { cause: string; fix: string; by: 'nova' | 'log' | 'step' } | null;
  active: Deploy | null; building: Deploy | null; latest: Deploy | null;
  status: AppStatus; health: { ok: boolean; status: number; ms: number; error: string | null; at: string } | null;
  downSince: string | null; uptime: { d1: number | null; d7: number | null; d30: number | null; checks: number } | null;
  bars: (0 | 1 | null)[] | null; speed: (number | null)[] | null; hidden: boolean;
};
export type AppsSnap = {
  at: string | null; apps: AppInfo[];
  accounts: { id: string; label: string; ok: boolean; apps?: number; error?: string }[];
  databases: { id: string; account: string; name: string; engine: string; version: string; status: string; size: string; region: string; nodes: number }[];
  balance: { account: string; monthToDate: number; at: string | null; forecast?: number | null; lastMonth?: number | null; products?: { name: string; usd: number }[] }[];
};
export type AppDetail = {
  app: AppInfo; deploys: Deploy[]; notes: string[];
  cpu: { component: string; points: [number, number][]; now: number | null; peak: number | null }[];
  memory: { component: string; points: [number, number][]; now: number | null; peak: number | null }[];
  checks: { at: string; ok: boolean; status: number; ms: number }[];
  /** How each part is running right now. */
  running: { name: string; state: string; cpu: number | null; memory: number | null; ready: number | null; desired: number | null }[];
  /** The newest earlier version that was live once: where a rollback goes unless another is picked. */
  lastGood: string | null;
};
export type AppActionName = 'redeploy' | 'restart' | 'cancel' | 'rollback' | 'keep' | 'undo';
export type AppActionResult = { ok: true; app: string; action: AppActionName; did: string; deployment?: Deploy; warnings?: string[] };
export type RollbackCheck = { valid: boolean; to: Deploy | null; error: string; warnings: string[] };
export type AppActivity = { at: string; app: string; name: string; action: AppActionName; ok: boolean; message: string; via: 'app' | 'nova' | 'claude' };

export type Triage = { cat: string; pri: 1 | 2 | 3; sum: string; todo?: string; when?: string; time?: string };
export type MailItem = {
  id: string; account: string; mailbox: string; from: string; fromAddr: string; subject: string; date: string;
  unread: boolean; starred: boolean; answered: boolean; handled: boolean; attach: boolean; snippet: string;
  triage: Triage | null; needs: boolean; thread: string | null; count: number;
};
export type MailBox = {
  connected: boolean;
  accounts: { id: string; label: string; address: string; ai: boolean; at: string | null; ok: boolean; error: string | null }[];
  messages: MailItem[]; counts: { needs: number; unread: number; total: number };
};
export type MailMessage = {
  id: string; account: string; mailbox: string; me: string; from: string; fromAddr: string; replyTo: string;
  to: { name: string; address: string }[]; cc: { name: string; address: string }[];
  subject: string; date: string; unread: boolean; msgid: string; text: string; cut: boolean; attachments: { name: string; type: string; size: number }[];
};

export type Pulse = {
  mail: { needs: number; unread: number; total: number; problem: string | null; top: { id: string; from: string; subject: string; sum: string; cat: string; todo: string; when: string }[] } | null;
  apps: { total: number; live: number; issues: { name: string; status: string; detail: string }[]; deploying: string[]; recent: { name: string; message: string; at: string }[] } | null;
};

export type Field = { key: string; label: string; secret?: boolean; type?: 'text' | 'toggle'; placeholder?: string; help?: string; optional?: boolean; def?: unknown };
export type Kind = { kind: string; title: string; about: string; fields: Field[]; steps: string[]; link: { label: string; url: string } | null };
export type Connection = { id: string; kind: string; label: string; config: Record<string, unknown>; status: { ok: boolean; detail: string; at: string | null } | null; locked: boolean; env: boolean };
export type Connections = { catalog: Kind[]; items: Connection[] };

// ---------------------------------------------------------------- a fetched thing

type Entry<T> = { data: T | null; at: number; error: string | null; loading: boolean };

function resource<T>(key: string, path: string, keep: boolean) {
  const LS = `remote.${key}`;
  let saved: T | null = null;
  if (keep) { try { saved = JSON.parse(localStorage.getItem(LS) || 'null'); } catch { /* damaged: fetch again */ } }
  let state: Entry<T> = { data: saved, at: 0, error: null, loading: false };
  const listeners = new Set<() => void>();
  const set = (patch: Partial<Entry<T>>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
  let running: Promise<void> | null = null;

  /** Fetch it now. fresh: ask the server to look again too (the mail server, DigitalOcean), not just hand over what it has. */
  const refresh = (fresh = false): Promise<void> => {
    if (!syncOn()) { set({ data: null, error: null, loading: false }); return Promise.resolve(); }
    if (running) return running;
    set({ loading: true });
    running = (async () => {
      try {
        const data = (await (await api(`${path}${fresh ? '?fresh=1' : ''}`)).json()) as T;
        set({ data, at: Date.now(), error: null, loading: false });
        if (keep) { try { localStorage.setItem(LS, JSON.stringify(data)); } catch { /* storage full or private mode */ } }
      } catch (e) {
        set({ error: e instanceof TypeError ? 'can’t reach your server right now' : (e as Error).message, loading: false });
      } finally { running = null; }
    })();
    return running;
  };

  /** Use it in a screen: fetched on first use, again when the app comes back to the front, and every `every` ms while visible. */
  const use = (every = 60_000) => {
    const s = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state);
    useEffect(() => {
      if (Date.now() - state.at > 15_000) void refresh();
      const onShow = () => { if (document.visibilityState === 'visible' && Date.now() - state.at > 30_000) void refresh(); };
      const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void refresh(); }, every);
      document.addEventListener('visibilitychange', onShow);
      return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onShow); };
    }, [every]);
    return s;
  };

  return {
    use, refresh,
    get: () => state.data,
    /** Change what's shown straight away (before the server confirms). */
    patch: (fn: (d: T) => T) => { if (state.data) set({ data: fn(state.data) }); },
    forget: () => { set({ data: null, at: 0 }); try { localStorage.removeItem(LS); } catch { /* private mode */ } },
  };
}

export const pulse = resource<Pulse>('pulse', '/pulse', true);
export const appsData = resource<AppsSnap>('apps', '/apps', true);
export const mailData = resource<MailBox>('mail', '/mail', true);
export const connectionsData = resource<Connections>('connections', '/connections', false);

/** After connecting or removing something: everything that depends on it looks again. */
export const refreshAll = () => Promise.all([connectionsData.refresh(), appsData.refresh(true), mailData.refresh(true)]).then(() => pulse.refresh());

/** Forget everything kept on this device (on disconnect / erase). */
export const forgetRemote = () => { pulse.forget(); appsData.forget(); mailData.forget(); connectionsData.forget(); };

// ---------------------------------------------------------------- calls

async function call<T>(path: string, method: string, body?: unknown): Promise<T> {
  const r = await api(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return (await r.json()) as T;
}

export const addConnection = (kind: string, config: Record<string, unknown>, secret: Record<string, string>) =>
  call<{ item: Connection }>('/connections', 'POST', { kind, config, secret }).then(async (r) => { await refreshAll(); return r.item; });
export const removeConnection = (id: string) => call(`/connections/${id}`, 'DELETE').then(refreshAll);
/** Change a connection's switches (its token stays as it is). It's checked again before it's saved. */
export const updateConnection = (id: string, config: Record<string, unknown>) =>
  call<{ item: Connection }>(`/connections/${id}`, 'PUT', { config }).then(async (r) => { await refreshAll(); return r.item; });
export const testConnection = (id: string) => call<{ item: Connection }>(`/connections/${id}/test`, 'POST').then(async (r) => { await connectionsData.refresh(); return r.item; });

export const appDetail = (id: string) => call<AppDetail>(`/apps/${encodeURIComponent(id)}`, 'GET');
export const appLogs = (id: string, type: string) => call<{ app: string; type: string; deployment: string; text: string }>(`/apps/${encodeURIComponent(id)}/logs?type=${type}`, 'GET');
/** Act on an app. The server refuses unless acting is switched on for its connection. */
export const appAction = (id: string, action: AppActionName, opts: { fresh?: boolean; deployment?: string } = {}) =>
  call<AppActionResult>(`/apps/${encodeURIComponent(id)}/action`, 'POST', { action, ...opts }).then((r) => {
    // the server looks again right after; so does the screen, a few times while the change settles
    for (const ms of [1500, 6000, 15000]) window.setTimeout(() => void appsData.refresh(true).then(() => pulse.refresh()), ms);
    return r;
  });
export const rollbackCheck = (id: string, to = '') => call<RollbackCheck>(`/apps/${encodeURIComponent(id)}/rollback${to ? `?to=${encodeURIComponent(to)}` : ''}`, 'GET');
export const appActivity = (id = '') => call<{ items: AppActivity[] }>(`/apps/activity${id ? `?app=${encodeURIComponent(id)}` : ''}`, 'GET').then((r) => r.items);
export const hideApps = (hidden: string[]) => call('/apps/prefs', 'PUT', { hidden }).then(() => appsData.refresh());

export const readMail = (id: string) => call<MailMessage>(`/mail/m/${encodeURIComponent(id)}`, 'GET');
export type MailAction = 'read' | 'unread' | 'star' | 'unstar' | 'done' | 'undone' | 'archive' | 'trash';
export const mailAction = (id: string, what: MailAction) => call<{ done: string }>(`/mail/m/${encodeURIComponent(id)}/action`, 'POST', { do: what });
export const draftReply = (id: string, text: string) => call<{ saved: string; to: string; subject: string }>(`/mail/m/${encodeURIComponent(id)}/draft`, 'POST', { text });
export const draftNew = (to: string, subject: string, text: string) => call<{ saved: string; to: string; subject: string }>('/mail/draft', 'POST', { to, subject, text });
export const searchMail = (q: string) => call<{ messages: Pick<MailItem, 'id' | 'account' | 'mailbox' | 'from' | 'fromAddr' | 'subject' | 'date' | 'unread'>[] }>(`/mail/search?q=${encodeURIComponent(q)}`, 'GET');

// ---------------------------------------------------------------- words for times and durations

/** "3 min ago", "2 h ago", "yesterday", "5 days ago". */
export function ago(iso: string | null | undefined, now = Date.now()) {
  if (!iso) return '';
  const m = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 24 * 60) return `${Math.round(m / 60)} h ago`;
  const d = Math.round(m / 1440);
  return d === 1 ? 'yesterday' : d < 60 ? `${d} days ago` : `${Math.round(d / 30)} months ago`;
}

/** "45 s", "3 min", "1.5 h". */
export const took = (s: number | null | undefined) => (s == null ? '' : s < 90 ? `${s} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`);

/** A mail date the way an inbox shows it: the time today, the weekday this week, else the date. */
export function mailWhen(iso: string, now = new Date()) {
  const d = new Date(iso);
  const days = Math.floor((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86400000);
  if (days <= 0) return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (days === 1) return 'yesterday';
  if (days < 7) return d.toLocaleDateString('en-GB', { weekday: 'short' }).toLowerCase();
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }).toLowerCase();
}
