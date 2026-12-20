/** The app's background: drifting purple/orange nebula (CSS) and a twinkling starfield with the odd shooting star. */
import { useEffect, useRef } from 'react';
import { usePalette } from '../theme';

export function Cosmos() {
  const ref = useRef<HTMLCanvasElement>(null);
  const pal = usePalette();

  useEffect(() => {
    const cv = ref.current!;
    const ctx = cv.getContext('2d')!;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let w = 0, h = 0, raf = 0, last = 0;
    let stars: { x: number; y: number; r: number; p: number; s: number; c: string }[] = [];
    let shoot: { x: number; y: number; l: number } | null = null;

    const size = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = innerWidth; h = innerHeight;
      cv.width = w * dpr; cv.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      stars = Array.from({ length: Math.min(560, Math.round((w * h) / 2300)) }, () => ({
        x: Math.random() * w, y: Math.random() * h, r: Math.random() < 0.92 ? Math.random() * 0.8 + 0.2 : Math.random() * 1.1 + 0.9,
        p: Math.random() * 6.3, s: Math.random() * 0.03 + 0.005,
        c: pal === 'mono' ? (Math.random() < 0.3 ? '190,190,196' : '255,255,255') : Math.random() < 0.06 ? '255,200,160' : Math.random() < 0.14 ? '200,190,255' : '255,255,255',
      }));
      draw(performance.now());
    };

    const draw = (now: number) => {
      const dt = last ? Math.min(60, now - last) : 16;
      last = now;
      ctx.clearRect(0, 0, w, h);
      for (const s of stars) {
        s.p += s.s * dt * 0.06;
        ctx.globalAlpha = 0.3 + 0.7 * Math.abs(Math.sin(s.p));
        ctx.fillStyle = `rgb(${s.c})`;
        ctx.fillRect(s.x, s.y, s.r * 1.4, s.r * 1.4);
      }
      if (!still) {
        if (!shoot && Math.random() < 0.0015) shoot = { x: Math.random() * w * 0.8, y: Math.random() * h * 0.4, l: 0 };
        if (shoot) {
          shoot.l += dt * 0.9;
          const g = ctx.createLinearGradient(shoot.x, shoot.y, shoot.x + shoot.l, shoot.y + shoot.l * 0.4);
          g.addColorStop(0, pal === 'mono' ? 'rgba(255,255,255,0)' : 'rgba(255,170,100,0)');
          g.addColorStop(1, pal === 'mono' ? 'rgba(255,255,255,.9)' : 'rgba(255,232,210,.9)');
          ctx.globalAlpha = 1; ctx.strokeStyle = g; ctx.lineWidth = 1.4;
          ctx.beginPath(); ctx.moveTo(shoot.x, shoot.y); ctx.lineTo(shoot.x + shoot.l, shoot.y + shoot.l * 0.4); ctx.stroke();
          if (shoot.l > 260) shoot = null;
        }
      }
      ctx.globalAlpha = 1;
    };

    // ~30 frames a second is plenty for twinkling and kind to the battery
    let prev = 0;
    const loop = (now: number) => {
      if (now - prev > 33) { prev = now; draw(now); }
      if (document.visibilityState === 'visible') raf = requestAnimationFrame(loop);
    };
    size();
    if (!still) raf = requestAnimationFrame(loop);
    const onVis = () => { cancelAnimationFrame(raf); if (!still && document.visibilityState === 'visible') { last = 0; raf = requestAnimationFrame(loop); } };
    addEventListener('resize', size);
    document.addEventListener('visibilitychange', onVis);
    return () => { cancelAnimationFrame(raf); removeEventListener('resize', size); document.removeEventListener('visibilitychange', onVis); };
  }, [pal]);

  return (
    <div className="cosmos" aria-hidden="true">
      <div className="nebula" />
      <canvas ref={ref} />
    </div>
  );
}
