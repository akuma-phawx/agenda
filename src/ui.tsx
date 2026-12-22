import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Crown, X } from 'lucide-react';
import { dismissUndo, undoLast, useUndo } from './store';

export function Sheet({ title, onClose, children, left, right }: {
  title: ReactNode; onClose: () => void; children: ReactNode; left?: ReactNode; right?: ReactNode;
}) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', onKey); };
  }, [onClose]);
  // on top of everything (the dock and Nova's orb included), whichever screen opened it
  return createPortal(
    <>
      <div className="scrim" onClick={onClose} />
      <div className="sheet" role="dialog" aria-modal="true">
        <div className="sheet-grip" />
        <div className="sheet-head">
          {left ?? <span style={{ width: 42 }} />}
          <h2>{title}</h2>
          {right ?? <button className="btn icon" onClick={onClose} aria-label="Close"><X className="ic" strokeWidth={1.9} aria-hidden="true" /></button>}
        </div>
        {children}
      </div>
    </>,
    document.body,
  );
}

/** Number input that keeps the raw text while typing (so "72." works) and reports a number or null. */
export function NumInput({ value, onChange, placeholder, step, className = '' }: {
  value: number | null | undefined; onChange: (n: number | null) => void; placeholder?: string; step?: string; className?: string;
}) {
  const [text, setText] = useState(value == null ? '' : String(value));
  useEffect(() => {
    const n = text.trim() === '' ? null : Number(text.replace(',', '.'));
    if (n !== value) setText(value == null ? '' : String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      className={`input num ${className}`}
      inputMode="decimal"
      step={step}
      placeholder={placeholder}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const t = e.target.value.trim().replace(',', '.');
        if (t === '') onChange(null);
        else if (!Number.isNaN(Number(t))) onChange(Number(t));
      }}
    />
  );
}

let toastTimer: number | undefined;
export function useToast() {
  const [msg, setMsg] = useState<string | null>(null);
  const show = (m: string) => {
    setMsg(m);
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => setMsg(null), 2200);
  };
  const node = msg ? createPortal(<div className="toast" role="status">{msg}</div>, document.body) : null;
  return [node, show] as const;
}

/** Horizontal swipe on a container: left = next, right = previous. Ignores mostly-vertical scrolls. */
/** Set when an item row was swiped, so the week swipe underneath doesn't also change the week. */
let lastItemSwipe = 0;
export const noteItemSwipe = () => { lastItemSwipe = Date.now(); };

export function useSwipe(onNext: () => void, onPrev: () => void) {
  const start = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart: (e: React.TouchEvent) => {
      const t = e.touches[0];
      start.current = { x: t.clientX, y: t.clientY };
    },
    onTouchEnd: (e: React.TouchEvent) => {
      if (!start.current) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - start.current.x;
      const dy = t.clientY - start.current.y;
      start.current = null;
      if (Date.now() - lastItemSwipe < 600) return; // that swipe marked an item, not a week change
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) (dx < 0 ? onNext : onPrev)();
    },
  };
}

/** Global "undo" bar shown for 5 s after a discrete action. */
export function UndoBar() {
  const u = useUndo();
  useEffect(() => {
    if (!u) return;
    const t = window.setTimeout(dismissUndo, 5000);
    return () => clearTimeout(t);
  }, [u]);
  if (!u) return null;
  return (
    <div className="undo" role="status" key={u.at}>
      <span className="grow">{u.label}</span>
      <button className="btn sm accent" onClick={undoLast}>undo</button>
      <button className="btn sm icon" style={{ width: 34 }} onClick={dismissUndo} aria-label="Dismiss"><X className="ic" strokeWidth={1.9} aria-hidden="true" /></button>
      <i />
    </div>
  );
}

/** Gold crown (lucide) for days where everything planned got done. */
export const CrownIcon = ({ size = 14, className = '' }: { size?: number; className?: string }) => (
  <Crown size={size} strokeWidth={2.2} fill="currentColor" className={`crown-ico ${className}`} aria-label="all done" />
);

/** True on wide screens (desktop layout). Mobile layout is untouched below this width. */
export const WIDE_QUERY = '(min-width: 900px)';
export function useWide() {
  const [wide, setWide] = useState(() => window.matchMedia(WIDE_QUERY).matches);
  useEffect(() => {
    const m = window.matchMedia(WIDE_QUERY);
    const on = () => setWide(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return wide;
}
