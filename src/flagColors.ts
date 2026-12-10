/**
 * The two main colours of a country's flag, read from its SVG once and remembered
 * (used to tint trip cards). Works offline after the first time.
 */
import { useEffect, useState } from 'react';
import { flagUrl } from './flags';

export type FlagColors = [string, string];
const KEY = 'flag-colors-v1';
let cache: Record<string, FlagColors> = {};
try { cache = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { /* private mode */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch { /* full */ } };

const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

async function sample(code: string): Promise<FlagColors | null> {
  const url = flagUrl(code);
  if (!url) return null;
  const img = new Image();
  img.src = url;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = 48; c.height = 36;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  g.drawImage(img, 0, 0, 48, 36);
  const px = g.getImageData(0, 0, 48, 36).data;
  // Count colours in coarse buckets, remember the average colour of each bucket.
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 128) continue;
    const k = ((px[i] >> 5) << 6) | ((px[i + 1] >> 5) << 3) | (px[i + 2] >> 5);
    const x = buckets.get(k) ?? { n: 0, r: 0, g: 0, b: 0 };
    x.n++; x.r += px[i]; x.g += px[i + 1]; x.b += px[i + 2];
    buckets.set(k, x);
  }
  const ranked = [...buckets.values()].sort((a, b) => b.n - a.n).map((x) => [x.r / x.n, x.g / x.n, x.b / x.n].map(Math.round));
  // White and black read as "no colour" on a dark card: prefer real colours.
  const colourful = ranked.filter(([r, g2, b]) => Math.min(r, g2, b) < 215 && Math.max(r, g2, b) > 45);
  const pick = colourful.length ? colourful : ranked;
  const first = pick[0];
  const second = pick.find((x) => dist(x, first) > 90) ?? first;
  return [hex(...(first as [number, number, number])), hex(...(second as [number, number, number]))];
}

const pending = new Map<string, Promise<FlagColors | null>>();
export function useFlagColors(code?: string): FlagColors | null {
  const [c, setC] = useState<FlagColors | null>(code ? cache[code] ?? null : null);
  useEffect(() => {
    if (!code || cache[code]) { setC(code ? cache[code] ?? null : null); return; }
    let alive = true;
    if (!pending.has(code)) pending.set(code, sample(code).catch(() => null));
    pending.get(code)!.then((r) => {
      if (r) { cache[code] = r; save(); }
      if (alive) setC(r);
    });
    return () => { alive = false; };
  }, [code]);
  return c;
}
