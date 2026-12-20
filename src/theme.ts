/**
 * How the app looks on this device (kept on the device, not synced):
 * - palette: 'cosmic' (violet and orange) or 'mono' (the same starry look in black, white and greys)
 * - black: pure black background for OLED screens
 */
import { useSyncExternalStore } from 'react';

export type Palette = 'cosmic' | 'mono';
const KEY = 'theme.black';
const PKEY = 'theme.palette';
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

export const isBlack = () => read(KEY) === '1';
export const palette = (): Palette => (read(PKEY) === 'mono' ? 'mono' : 'cosmic');

const listeners = new Set<() => void>();
/** The current palette, for canvases (galaxy, stars) that draw their own colours. */
export const usePalette = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, palette);

export function applyTheme() {
  const black = isBlack(), p = palette();
  document.documentElement.dataset.theme = black ? 'black' : '';
  document.documentElement.dataset.palette = p;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', black ? '#000000' : p === 'mono' ? '#050505' : '#020107');
  listeners.forEach((l) => l());
}

export function setBlack(on: boolean) { write(KEY, on ? '1' : '0'); applyTheme(); }
export function setPalette(p: Palette) { write(PKEY, p); applyTheme(); }
