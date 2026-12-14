/**
 * Nova's face: a small spiral galaxy that spins faster while thinking and pulses while listening or speaking.
 * It also lives with your day (mood): brighter and bigger as you tick things off, gold-edged when the day is
 * complete, warmer in the evening and slower and dimmer at night.
 */
import { useEffect, useRef } from 'react';
import type { Phase } from './brain';
import { usePalette, type Palette } from '../theme';

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// cosmic: white-hot core → violet arms → orange rim · mono: white core → silver → grey
const COLOURS: Record<Palette, number[][]> = {
  cosmic: [[255, 244, 255], [170, 120, 255], [255, 140, 66]],
  mono: [[255, 255, 255], [196, 196, 200], [120, 120, 126]],
};
const mix = (t: number, pal: Palette) => {
  const [C1, C2, C3] = COLOURS[pal];
  const [a, b, k] = t < 0.45 ? [C1, C2, t / 0.45] : [C2, C3, (t - 0.45) / 0.55];
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(',')})`;
};

export type Mood = { progress: number; complete: boolean; part: 'morning' | 'afternoon' | 'evening' | 'night' };
const NEUTRAL: Mood = { progress: 1, complete: false, part: 'afternoon' };

// the glow around the core, by time of day (cosmic only; mono stays silver)
const GLOW: Record<Mood['part'], string> = {
  morning: 'rgba(205,170,255,.55)', afternoon: 'rgba(190,140,255,.55)', evening: 'rgba(255,150,90,.55)', night: 'rgba(120,120,255,.45)',
};

export function Galaxy({ phase, size, particles = 700, mood = NEUTRAL }: { phase: Phase; size: number; particles?: number; mood?: Mood }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const moodRef = useRef(mood);
  moodRef.current = mood;
  const pal = usePalette();

  useEffect(() => {
    const cv = ref.current!;
    const ctx = cv.getContext('2d')!;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = cv.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const R = size * 0.46, c = size / 2;
    const pts = Array.from({ length: particles }, (_, i) => {
      const t = Math.pow(Math.random(), 0.65);
      return { t, r: t * R, a: (i % 3) * 2.094 + t * 5.2 + (Math.random() - 0.5) * (0.9 - t * 0.4), z: Math.random() * (size > 120 ? 1.5 : 1.1) + 0.3, col: mix(t, pal), al: (1 - t * 0.6) * 0.85 };
    });
    let spin = 0, last = performance.now(), raf = 0;
    const frame = (now: number) => {
      const dt = Math.min(50, now - last);
      last = now;
      const p = phaseRef.current, m = moodRef.current;
      const calm = m.part === 'night' ? 0.6 : 1;
      spin += (p === 'thinking' ? 0.0018 : p === 'listening' ? 0.001 : p === 'speaking' ? 0.0008 : 0.0003 * calm) * dt;
      const grow = 0.86 + 0.14 * m.progress; // a quiet day starts a little smaller, and fills out as you tick things off
      const pulse = (p === 'speaking' ? 1 + 0.07 * Math.sin(now / 90) : p === 'listening' ? 1 + 0.05 * Math.sin(now / 150) : 1) * grow;
      const bright = (0.55 + 0.45 * m.progress) * (m.part === 'night' ? 0.8 : 1);
      ctx.clearRect(0, 0, size, size);
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(c, c, 0, c, c, size * 0.32 * pulse);
      g.addColorStop(0, 'rgba(255,246,255,.95)');
      g.addColorStop(0.25, pal === 'mono' ? (p === 'listening' ? 'rgba(255,255,255,.7)' : 'rgba(220,220,226,.45)') : p === 'listening' ? 'rgba(255,170,100,.6)' : GLOW[m.part]);
      g.addColorStop(0.6, m.complete ? (pal === 'mono' ? 'rgba(255,255,255,.22)' : 'rgba(255,205,90,.28)') : pal === 'mono' ? 'rgba(160,160,166,.1)' : 'rgba(255,120,60,.12)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(c, c, size * 0.32 * pulse, 0, 6.283); ctx.fill();
      for (const q of pts) {
        const a = q.a + spin * (1.6 - q.t), r = q.r * pulse;
        ctx.globalAlpha = q.al * bright;
        ctx.fillStyle = q.col;
        ctx.fillRect(c + Math.cos(a) * r, c + Math.sin(a) * r * 0.62, q.z, q.z);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      if (!still() && document.visibilityState === 'visible') raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    const wake = () => { cancelAnimationFrame(raf); last = performance.now(); raf = requestAnimationFrame(frame); };
    document.addEventListener('visibilitychange', wake);
    return () => { cancelAnimationFrame(raf); document.removeEventListener('visibilitychange', wake); };
  }, [size, particles, pal]);

  return <canvas ref={ref} className="galaxy" style={{ width: size, height: size }} aria-hidden="true" />;
}
