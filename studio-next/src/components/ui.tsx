import { useEffect, useRef, useState, type ReactNode } from 'react';
import { create } from 'zustand';
import { Check } from 'lucide-react';

// ---------- context menu (one at a time) ----------
export interface MenuItem { label?: string; icon?: ReactNode; keys?: string; danger?: boolean; sep?: boolean; run?: () => void }
const useMenu = create<{ x: number; y: number; items: MenuItem[] | null }>(() => ({ x: 0, y: 0, items: null }));
export const showMenu = (x: number, y: number, items: MenuItem[]) => useMenu.setState({ x, y, items });
export const hideMenu = () => useMenu.setState({ items: null });

export function ContextMenu() {
  const { x, y, items } = useMenu();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });
  useEffect(() => {
    if (!items) return;
    // a press inside the menu must not close it: the click that follows is what runs the item
    const close = (e?: Event) => { if (e && e.target instanceof Node && ref.current?.contains(e.target)) return; hideMenu(); };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('mousedown', close, true);
    const blur = () => hideMenu();
    window.addEventListener('blur', blur);
    window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('mousedown', close, true); window.removeEventListener('blur', blur); window.removeEventListener('keydown', esc); };
  }, [items]);
  useEffect(() => {
    const r = ref.current?.getBoundingClientRect();
    setPos({ x: Math.min(x, window.innerWidth - (r?.width ?? 220) - 8), y: Math.min(y, window.innerHeight - (r?.height ?? 200) - 8) });
  }, [x, y, items]);
  if (!items) return null;
  return (
    <div className="ctx" ref={ref} style={{ left: pos.x, top: pos.y }} onMouseDown={(e) => e.stopPropagation()} onContextMenu={(e) => e.preventDefault()}>
      {items.map((it, i) => it.sep ? <div key={i} className="ctx-sep" /> : (
        <div key={i} className={`ctx-item${it.danger ? ' danger' : ''}`} onClick={() => { hideMenu(); it.run?.(); }}>
          {it.icon}<span>{it.label}</span>{it.keys && <span className="k">{it.keys}</span>}
        </div>
      ))}
    </div>
  );
}

export function Switch({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return <div role="switch" aria-checked={on} tabIndex={0} className={`switch${on ? ' on' : ''}`} onClick={() => onChange(!on)} onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && onChange(!on)} />;
}

export function Seg<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return <div className="seg">{options.map(([v, l]) => <button key={v} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>{l}</button>)}</div>;
}

export function Check2({ on }: { on: boolean }) { return on ? <Check size={14} /> : <span style={{ width: 14 }} />; }

/** Highlights the characters of `q` found (in order) in `text`. */
export function Hl({ text, q }: { text: string; q: string }) {
  if (!q) return <>{text}</>;
  const out: ReactNode[] = [];
  let qi = 0;
  const ql = q.toLowerCase();
  for (let i = 0; i < text.length; i++) {
    if (qi < ql.length && text[i].toLowerCase() === ql[qi]) { out.push(<mark key={i}>{text[i]}</mark>); qi++; } else out.push(text[i]);
  }
  return <>{out}</>;
}

/** A drag handle that reports movement along one axis. */
export function useDrag(onMove: (dx: number, dy: number) => void) {
  const [drag, setDrag] = useState(false);
  const start = (e: React.MouseEvent) => {
    e.preventDefault();
    const sx = e.clientX, sy = e.clientY;
    setDrag(true);
    const mv = (m: MouseEvent) => onMove(m.clientX - sx, m.clientY - sy);
    const up = () => { setDrag(false); window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); };
    window.addEventListener('mousemove', mv);
    window.addEventListener('mouseup', up);
  };
  return { drag, start };
}

/** Fuzzy score: higher is better, -1 = no match. Prefers consecutive and start-of-word matches. */
export function fuzzy(text: string, q: string): number {
  if (!q) return 0;
  const t = text.toLowerCase(), s = q.toLowerCase();
  let ti = 0, score = 0, run = 0;
  for (const ch of s) {
    const i = t.indexOf(ch, ti);
    if (i < 0) return -1;
    run = i === ti ? run + 1 : 0;
    score += 1 + run * 2 + (i === 0 || /[\s/._-]/.test(t[i - 1]) ? 4 : 0);
    ti = i + 1;
  }
  return score - t.length * 0.02;
}
