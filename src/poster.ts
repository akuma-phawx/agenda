/**
 * A shareable image of a whole year: one row per month, one square per day, coloured by how the day went,
 * gold for perfect days. 1080 × 1350 (fits Instagram / Photos nicely).
 */
import { addDays, daysInMonth, START, today } from './dates';
import { getDay, isDone, planned } from './store';
import type { State } from './types';

const BG = '#0b0d10', SURFACE = '#151a20', MINT = '#7cf0c5', GOLD = '#f7d774', RED = '#f0475a', TEXT = '#e8ecf1', FAINT = '#6b7480';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Mix two hex colours: p = share of a. */
const mix = (a: string, b: string, p: number) => {
  const ch = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  return '#' + [0, 1, 2].map((i) => Math.round(ch(a, i) * p + ch(b, i) * (1 - p)).toString(16).padStart(2, '0')).join('');
};

function colourOf(s: State, d: string, t: string): string | null {
  const items = planned(getDay(s, d));
  if (d > t) return items.length ? 'planned' : null;
  if (!items.length) return null;
  const r = items.filter(isDone).length / items.length;
  if (r === 1) return GOLD;
  if (r === 0) return items.some((x) => x.status === 'missed') ? mix(RED, SURFACE, 0.55) : '#2a313b';
  return mix(MINT, SURFACE, r < 0.5 ? 0.25 : r < 0.8 ? 0.5 : 0.75);
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}

export async function yearPoster(s: State, year: number): Promise<Blob> {
  const W = 1080, H = 1350;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  await Promise.all([document.fonts.load('600 120px "Space Grotesk"'), document.fonts.load('24px "JetBrains Mono"')]).catch(() => {});
  const t = today();
  const sans = '"Space Grotesk", system-ui, sans-serif', mono = '"JetBrains Mono", ui-monospace, monospace';

  // background with a soft mint glow
  g.fillStyle = BG; g.fillRect(0, 0, W, H);
  const glow = g.createRadialGradient(W * 0.8, 120, 0, W * 0.8, 120, 700);
  glow.addColorStop(0, 'rgba(124,240,197,0.10)'); glow.addColorStop(1, 'rgba(124,240,197,0)');
  g.fillStyle = glow; g.fillRect(0, 0, W, H);

  // title
  g.fillStyle = MINT; g.font = `500 28px ${mono}`; g.fillText('~/agenda', 80, 120);
  g.fillStyle = TEXT; g.font = `600 150px ${sans}`; g.fillText(String(year), 72, 260);

  // stats for the year
  let done = 0, total = 0, crowns = 0, best = 0, run = 0;
  for (let d = `${year}-01-01`; d <= `${year}-12-31` && d <= t; d = addDays(d, 1)) {
    if (d < START) continue;
    const items = planned(getDay(s, d));
    if (!items.length) continue;
    const n = items.filter(isDone).length;
    done += n; total += items.length;
    if (n === items.length) { crowns++; best = Math.max(best, ++run); } else run = 0;
  }
  // countries you were in this year (trips that started this year, up to today)
  const countries = new Set(s.travel.trips.filter((x) => x.from.startsWith(String(year)) && x.from <= t).map((x) => x.country)).size;

  // grid: one row per month
  const x0 = 170, y0 = 330, cell = 22, gap = 4.8, rowH = 58; // 31 days fit between x0 and W - 80
  for (let m = 0; m < 12; m++) {
    const mk = `${year}-${String(m + 1).padStart(2, '0')}`;
    const y = y0 + m * rowH;
    g.fillStyle = FAINT; g.font = `22px ${mono}`; g.fillText(MONTHS[m], 80, y + 19);
    for (let k = 1; k <= 31; k++) {
      const x = x0 + (k - 1) * (cell + gap);
      if (k > daysInMonth(mk)) continue;
      const d = `${mk}-${String(k).padStart(2, '0')}`;
      const col = d < START ? null : colourOf(s, d, t);
      g.globalAlpha = d < START ? 0.45 : 1; // before the app existed
      roundRect(g, x, y, cell, cell, 6);
      if (col === 'planned') { g.strokeStyle = '#3a424e'; g.lineWidth = 2; g.stroke(); }
      else { g.fillStyle = col ?? SURFACE; g.fill(); }
      g.globalAlpha = 1;
      if (d === t) { roundRect(g, x - 3, y - 3, cell + 6, cell + 6, 8); g.strokeStyle = TEXT; g.lineWidth = 2; g.stroke(); }
    }
  }

  // footer stats
  const fy = y0 + 12 * rowH + 60;
  const stat = (x: number, v: string, k: string, col = TEXT) => {
    g.fillStyle = col; g.font = `600 64px ${sans}`; g.fillText(v, x, fy);
    g.fillStyle = FAINT; g.font = `22px ${mono}`; g.fillText(k, x, fy + 40);
  };
  stat(80, total ? `${Math.round((done / total) * 100)}%` : '—', `${done} things done`, MINT);
  stat(380, String(crowns), 'perfect days', GOLD);
  stat(640, String(best), 'best run');
  stat(860, String(countries), 'countries');

  // legend
  const ly = H - 70;
  g.font = `20px ${mono}`; g.fillStyle = FAINT; g.fillText('less', 80, ly + 17);
  [mix(MINT, SURFACE, 0.25), mix(MINT, SURFACE, 0.5), mix(MINT, SURFACE, 0.75)].forEach((col, i) => {
    roundRect(g, 140 + i * 30, ly, 22, 22, 5); g.fillStyle = col; g.fill();
  });
  g.fillStyle = FAINT; g.fillText('more', 240, ly + 17);
  roundRect(g, 330, ly, 22, 22, 5); g.fillStyle = GOLD; g.fill();
  g.fillStyle = FAINT; g.fillText('all done', 362, ly + 17);

  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('could not draw the poster'))), 'image/png'));
}

/** Share the image (iPhone: save to Photos, send…) or download it where sharing files isn't supported. */
export async function shareImage(blob: Blob, name: string) {
  const file = new File([blob], name, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return 'shared'; }
    catch (e) { if ((e as Error).name === 'AbortError') return 'cancelled'; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return 'downloaded';
}
