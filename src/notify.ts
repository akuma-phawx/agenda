/** Notifications, calendar feed and daily email: all served by your sync server (server/features.mjs). */
import { api, syncServer } from './sync';

export type PushPrefs = { items: boolean; lead: number; morning: string | null; evening: string | null; weekly: boolean; apps: boolean; deploys: boolean; mail: boolean; meals: boolean };
export const DEFAULT_PREFS: PushPrefs = { items: true, lead: 10, morning: '07:30', evening: '21:00', weekly: true, apps: true, deploys: true, mail: true, meals: false };
export type Features = {
  push: { publicKey: string; devices: number };
  calendar: boolean;
  tz: string;
  email: { to: string; at: string } | null;
};

export const getFeatures = async (): Promise<Features | null> => {
  try { return await (await api('/features')).json(); } catch { return null; }
};

export const standalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
/** Why notifications can't be turned on here, if they can't. */
export const pushBlocker = (): string | null => {
  if (isIOS() && !standalone()) return 'On iPhone, notifications only work in the app added to your home screen: open it from there.';
  if (!pushSupported()) return 'This browser can’t receive notifications.';
  if (Notification.permission === 'denied') return 'Notifications are blocked for this app. Allow them in your phone’s settings (Settings → Notifications → Agenda), then come back.';
  return null;
};

const keyBytes = (b64: string) => {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

export const savedPrefs = (): PushPrefs => {
  try { return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem('push.prefs') || '{}') }; } catch { return DEFAULT_PREFS; }
};

export async function currentSubscription() {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

/** Ask permission (must come from a tap), subscribe this device and tell the server. */
export async function enablePush(publicKey: string, prefs: PushPrefs) {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error(perm === 'denied' ? 'Notifications were not allowed.' : 'No permission given.');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  await savePrefs(prefs, sub);
  return sub;
}

/** Send this device's notification settings to the server. */
export async function savePrefs(prefs: PushPrefs, sub?: PushSubscription | null) {
  localStorage.setItem('push.prefs', JSON.stringify(prefs));
  sub = sub ?? (await currentSubscription());
  if (!sub) return;
  await api('/push/subscribe', { method: 'POST', body: JSON.stringify({ subscription: sub.toJSON(), prefs }) });
}

export async function disablePush() {
  const sub = await currentSubscription();
  if (!sub) return;
  await api('/push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {});
  await sub.unsubscribe();
}

export async function testPush() {
  const sub = await currentSubscription();
  if (!sub) throw new Error('Notifications are off on this device.');
  await api('/push/test', { method: 'POST', body: JSON.stringify({ endpoint: sub.endpoint }) });
}

/** The private calendar address: https for copying, webcal to open straight in Calendar. */
export async function calendarLink(rotate = false) {
  const { path } = await (await api(rotate ? '/calendar/rotate' : '/calendar/link', rotate ? { method: 'POST' } : {})).json();
  const https = new URL(path, syncServer()).href;
  return { https, webcal: https.replace(/^https?:/, 'webcal:') };
}

export const testEmail = async () => { await api('/email/test', { method: 'POST' }); };
