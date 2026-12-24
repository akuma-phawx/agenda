/**
 * Where you are in the app, kept outside React so any screen (or Nova) can send you somewhere.
 *
 * The dock holds the five places you visit daily. Everything else lives under "life" (habits, goals, money, savings, travel, house…)
 * and behaves as a page inside it.
 */
import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

export type Tab = 'today' | 'cal' | 'inbox' | 'apps' | 'life' | 'habits' | 'goals' | 'money' | 'savings' | 'plans' | 'me' | 'data';
export const DOCK: Tab[] = ['today', 'cal', 'inbox', 'apps', 'life'];
/** Pages that open from "life". */
export const UNDER_LIFE: Tab[] = ['habits', 'goals', 'money', 'savings', 'plans', 'me', 'data'];
const ORDER: Tab[] = ['today', 'cal', 'inbox', 'apps', 'life', 'habits', 'goals', 'money', 'savings', 'plans', 'me', 'data'];

const read = (): Tab => {
  let t: string | null = null;
  try { t = sessionStorage.getItem('tab'); } catch { /* private mode */ }
  if (t === 'house' || t === 'travel') { try { sessionStorage.setItem('plans', t); } catch { /* private mode */ } return 'plans'; } // the old tabs live under plans
  return ORDER.includes(t as Tab) ? (t as Tab) : 'today';
};

let tab: Tab = read();
const listeners = new Set<() => void>();
export const useTab = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => tab);
export const currentTab = () => tab;
/** The dock entry that is lit for a tab (pages under life light "life"). */
export const dockOf = (t: Tab): Tab => (UNDER_LIFE.includes(t) ? 'life' : t);

/** Go to a tab, sliding in the direction you're moving where the browser can (View Transitions). */
export function go(t: Tab) {
  if (t === tab) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  const swap = () => {
    tab = t;
    try { sessionStorage.setItem('tab', t); } catch { /* private mode */ }
    listeners.forEach((l) => l());
    window.scrollTo(0, 0);
  };
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  if (!doc.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return swap();
  document.documentElement.dataset.vt = ORDER.indexOf(t) > ORDER.indexOf(tab) ? 'fwd' : 'back';
  doc.startViewTransition(() => flushSync(swap));
}

/** Open a part of a page that has several (plans: travel / house, goals: goals / birthdays, settings: a section). */
export function goTo(t: Tab, part?: string) {
  try {
    if (t === 'plans' && part) sessionStorage.setItem('plans', part);
    if (t === 'goals' && part) localStorage.setItem('goalsView', part);
    if (t === 'data' && part) sessionStorage.setItem('data.focus', part);
  } catch { /* private mode */ }
  if (t === tab) { listeners.forEach((l) => l()); dispatchEvent(new CustomEvent('nav-part', { detail: { tab: t, part } })); }
  go(t);
}
