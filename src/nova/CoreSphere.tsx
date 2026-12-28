/**
 * The core: a few thousand points on a breathing sphere, drawn on the graphics chip (plain WebGL, no library).
 * Its colour says how things are: green when all is well, ember points for what needs you, red when an app is in
 * trouble, gold on a perfect day. Ticking something off sends a violet wave through it. It assembles itself once
 * when the app opens, turns under a finger, and rests when it is off screen, hidden, or motion is reduced.
 */
import { useEffect, useRef, useState } from 'react';
import { usePalette } from '../theme';

export type CoreState = {
  tone: 'clear' | 'trouble' | 'complete';
  /** How much of it glows ember, 0 to 1. */
  warm: number;
  /** How much of the day is done, 0 to 1: the core burns brighter as it fills. */
  progress: number;
};

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let assembled = false; // the opening plays once per launch, not on every visit to Today

const VERT = `
attribute vec3 p; attribute vec4 s;
uniform float t, grow, spin, tilt, wave, px, scale, aspect, warm, lift;
uniform mediump float lines;
uniform vec3 cBase, cWarm, cWave;
varying vec4 col;
void main() {
  float g = clamp(grow * 1.6 - s.x * 0.6, 0.0, 1.0);
  g = 1.0 - pow(1.0 - g, 3.0);
  float r = length(p);
  vec3 q = p * (1.0 + 0.022 * sin(t * 0.8 + p.x * 4.0 + p.y * 2.0) + 0.018 * sin(p.y * 7.0 - t * 1.1 + p.z * 3.0));
  float w = wave < 0.0 ? 0.0 : (1.0 - smoothstep(0.0, 0.3, abs(r - wave))) * (1.0 - smoothstep(0.9, 1.7, wave));
  q *= mix(2.2 + s.w * 1.6, 1.0, g) + 0.16 * w;
  float a = spin + (1.0 - g) * 2.6;
  q = vec3(q.x * cos(a) + q.z * sin(a), q.y, q.z * cos(a) - q.x * sin(a));
  q = vec3(q.x, q.y * cos(tilt) - q.z * sin(tilt), q.y * sin(tilt) + q.z * cos(tilt));
  float f = 3.4 / (3.4 - q.z);
  gl_Position = vec4(q.x * f * scale / aspect, q.y * f * scale, 0.0, 1.0);
  float near = clamp(q.z * 0.5 + 0.5, 0.0, 1.0);
  float rim = smoothstep(0.78, 1.0, length(q.xy)) * step(0.8, r); // the edge gathers light
  float twinkle = 0.75 + 0.25 * sin(t * (0.6 + s.w) + s.x * 40.0);
  vec3 c = mix(cBase, cWarm, step(1.0 - warm, s.z));
  c = mix(c, vec3(1.0), (1.0 - smoothstep(0.0, 0.7, r)) * 0.6 + step(0.95, s.w) * 0.5);
  c = mix(c, cWave, w * 0.85);
  float b = (mix(0.24, 1.15, near * near) + rim * 0.4) * twinkle * mix(0.85, 1.2, lift) * mix(0.35, 1.0, g) + w * 0.5;
  col = vec4(c, lines > 0.5 ? b * 0.34 * g : b);
  gl_PointSize = max(1.5, s.y * px * f * (1.0 + 0.5 * w));
}`;
const FRAG = `
precision mediump float;
uniform float lines;
varying vec4 col;
void main() {
  float a = 1.0;
  if (lines < 0.5) {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    a = (1.0 - smoothstep(0.14, 0.38, d)) + 0.5 * pow(max(0.0, 1.0 - d), 2.0);
  }
  a *= col.a;
  gl_FragColor = vec4(col.rgb * a, a);
}`;

/** The points, and which of them are joined by a line. Made once: the same sphere every time. */
function build(n: number) {
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const pts: number[][] = [];
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n, a = i * 2.399963 + rnd() * 0.9, k = Math.sqrt(1 - y * y);
    const shell = rnd() < 0.68;
    const r = shell ? 0.92 + rnd() * 0.1 : 0.12 + 0.8 * rnd();
    const big = rnd();
    pts.push([Math.cos(a) * k * r, y * r, Math.sin(a) * k * r, rnd(), big > 0.975 ? 16 : big > 0.78 ? 8.5 : 3.4 + rnd() * 2.6, rnd(), rnd()]);
  }
  const joined: number[] = [];
  const some = pts.filter((_, i) => i % 4 === 0);
  some.forEach((a, i) => {
    let made = 0;
    for (let j = i + 1; j < some.length && made < 3; j++) {
      const b = some[j];
      if ((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2 < 0.035) { joined.push(...a, ...b); made++; }
    }
  });
  return { points: new Float32Array(pts.flat()), n, joined: new Float32Array(joined), m: joined.length / 7 };
}

/** A CSS colour as three numbers from 0 to 1. */
const rgb = (name: string): [number, number, number] => {
  const c = document.createElement('canvas'); c.width = c.height = 1;
  const x = c.getContext('2d', { willReadFrequently: true })!;
  x.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#5fe3a8';
  x.fillRect(0, 0, 1, 1);
  const d = x.getImageData(0, 0, 1, 1).data;
  return [d[0] / 255, d[1] / 255, d[2] / 255];
};

/** It fills about two thirds of the box it stands in. `beat`: raise it by one to send a wave through. */
export function CoreSphere({ state, beat }: { state: CoreState; beat: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const live = useRef(state);
  live.current = state;
  const kick = useRef<{ wave: () => void; redraw: () => void } | null>(null);
  const pal = usePalette();
  const [lost, setLost] = useState(0);
  const [flat, setFlat] = useState(false);

  useEffect(() => {
    const cv = ref.current!;
    const gl = cv.getContext('webgl', { alpha: true, antialias: false, depth: false, premultipliedAlpha: true, powerPreference: 'low-power' });
    if (!gl) { setFlat(true); return; } // no WebGL: the glow behind it stands in
    if (gl.isContextLost()) return;
    const shader = (type: number, src: string) => { const x = gl.createShader(type)!; gl.shaderSource(x, src); gl.compileShader(x); return x; };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.error('core:', gl.getProgramInfoLog(prog)); setFlat(true); return; }
    setFlat(false);
    gl.useProgram(prog);
    const u = Object.fromEntries(['t', 'grow', 'spin', 'tilt', 'wave', 'px', 'scale', 'aspect', 'lines', 'warm', 'lift', 'cBase', 'cWarm', 'cWave'].map((k) => [k, gl.getUniformLocation(prog, k)]));
    const cloud = build(innerWidth >= 900 ? 5200 : 3400);
    const buffer = (data: Float32Array) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; };
    const dots = buffer(cloud.points), web = buffer(cloud.joined);
    const ap = gl.getAttribLocation(prog, 'p'), as = gl.getAttribLocation(prog, 's');
    gl.enableVertexAttribArray(ap); gl.enableVertexAttribArray(as);
    const bind = (b: WebGLBuffer | null) => { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.vertexAttribPointer(ap, 3, gl.FLOAT, false, 28, 0); gl.vertexAttribPointer(as, 4, gl.FLOAT, false, 28, 12); };
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.clearColor(0, 0, 0, 0);

    const colours = { clear: rgb('--ok'), trouble: rgb('--danger'), complete: rgb('--gold'), warm: rgb('--accent-2'), wave: rgb('--accent') };
    const calm = still();
    let raf = 0, last = 0, t = 20, spin = 0.4, push = 0, tilt = 0.32, tiltTo = 0.32, wave = -1, seen = true;
    let grow = assembled || calm ? 1 : 0;
    let base = [...colours[live.current.tone]], warm = live.current.warm;

    const draw = (now: number) => {
      const dt = last ? Math.min(60, now - last) / 1000 : 0.016;
      last = now;
      const want = live.current, k = calm ? 1 : Math.min(1, dt * 2.5);
      base = base.map((v, i) => v + (colours[want.tone][i] - v) * k);
      warm += (want.warm - warm) * k;
      if (!calm) {
        t += dt; push *= Math.pow(0.12, dt); spin += dt * 0.12 + push * dt; tilt += (tiltTo - tilt) * Math.min(1, dt * 4);
        if (grow < 1) { grow = Math.min(1, grow + dt / 1.9); if (grow === 1) assembled = true; }
        if (wave >= 0) { wave += dt * 1.25; if (wave > 1.7) wave = -1; }
      }
      const dpr = Math.min(2, devicePixelRatio || 1), w = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr);
      if (!w || !h) return;
      const radius = cv.parentElement!.clientWidth * 0.327; // measured, so every layout gets the right size
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      gl.viewport(0, 0, w, h); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(u.t, t); gl.uniform1f(u.grow, grow); gl.uniform1f(u.spin, spin); gl.uniform1f(u.tilt, tilt); gl.uniform1f(u.wave, wave);
      gl.uniform1f(u.px, dpr * (radius / 120)); gl.uniform1f(u.scale, (radius * 0.93) / (cv.clientHeight / 2)); gl.uniform1f(u.aspect, w / h);
      gl.uniform1f(u.warm, warm); gl.uniform1f(u.lift, want.progress);
      gl.uniform3fv(u.cBase, base); gl.uniform3fv(u.cWarm, colours.warm); gl.uniform3fv(u.cWave, colours.wave);
      bind(web); gl.uniform1f(u.lines, 1); gl.drawArrays(gl.LINES, 0, cloud.m);
      bind(dots); gl.uniform1f(u.lines, 0); gl.drawArrays(gl.POINTS, 0, cloud.n);
    };
    // full speed only while something is happening; otherwise 30 frames a second, kind to the battery
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (grow < 1 || wave >= 0 || Math.abs(push) > 0.3 || now - last > 31) draw(now);
    };
    const run = () => { cancelAnimationFrame(raf); last = 0; if (calm) raf = requestAnimationFrame(draw); else if (seen && document.visibilityState === 'visible') raf = requestAnimationFrame(loop); };
    kick.current = { wave: () => { if (!calm) { wave = 0; run(); } }, redraw: () => { if (calm) run(); } };

    // a sideways drag turns it; a mouse passing over tips it a little
    const host = cv.parentElement!;
    let from: number | null = null, moved = 0;
    const down = (e: PointerEvent) => { from = e.clientX; moved = 0; };
    const move = (e: PointerEvent) => {
      if (calm) return;
      if (from != null) { const d = e.clientX - from; from = e.clientX; moved += Math.abs(d); spin += d * 0.008; push = Math.max(-5, Math.min(5, d * 0.35)); }
      else if (e.pointerType === 'mouse') { const r = host.getBoundingClientRect(); tiltTo = 0.32 + ((e.clientY - r.top) / r.height - 0.5) * 0.7; }
    };
    const up = () => { from = null; };
    const click = (e: MouseEvent) => { if (moved > 8) { e.preventDefault(); e.stopPropagation(); } moved = 0; }; // that was a spin, not a tap
    const gone = (e: Event) => { e.preventDefault(); cancelAnimationFrame(raf); };
    const back = () => setLost((n) => n + 1);
    host.addEventListener('pointerdown', down); addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
    host.addEventListener('click', click, true);
    cv.addEventListener('webglcontextlost', gone); cv.addEventListener('webglcontextrestored', back);
    document.addEventListener('visibilitychange', run);
    const eye = new IntersectionObserver(([e]) => { seen = e.isIntersecting; run(); });
    eye.observe(cv);
    const size = new ResizeObserver(() => { if (calm) run(); });
    size.observe(cv);
    run();
    return () => {
      cancelAnimationFrame(raf); eye.disconnect(); size.disconnect(); kick.current = null;
      host.removeEventListener('pointerdown', down); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      host.removeEventListener('click', click, true);
      cv.removeEventListener('webglcontextlost', gone); cv.removeEventListener('webglcontextrestored', back);
      document.removeEventListener('visibilitychange', run);
      gl.deleteBuffer(dots); gl.deleteBuffer(web); gl.deleteProgram(prog);
    };
  }, [pal, lost]);

  useEffect(() => { if (beat) kick.current?.wave(); }, [beat]);
  useEffect(() => { kick.current?.redraw(); }, [state.tone, state.warm, state.progress]);

  return <canvas ref={ref} className={`core-canvas${flat ? ' flat' : ''}`} aria-hidden="true" />;
}
