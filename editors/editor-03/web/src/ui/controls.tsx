import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronRight, Diamond, RotateCcw } from 'lucide-react';

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ');

export function Slider({ value, min, max, step = 1, onChange, onDone, neutral, label }: { value: number; min: number; max: number; step?: number; onChange: (v: number) => void; onDone?: () => void; neutral?: number; label?: string }) {
  const pc = (v: number) => ((Math.max(min, Math.min(max, v)) - min) / (max - min)) * 100, n = pc(neutral ?? min), v = pc(value);
  return <input type="range" className="slider" aria-label={label} min={min} max={max} step={step} value={value} style={{ '--a': `${Math.min(n, v)}%`, '--b': `${Math.max(n, v)}%` } as CSSProperties}
    onChange={(e) => onChange(+e.target.value)} onPointerUp={onDone} onDoubleClick={() => neutral !== undefined && onChange(neutral)} onKeyDown={(e) => e.stopPropagation()} />;
}

/** A number that can be typed, dragged sideways, or changed with the arrow keys. */
export function Num({ value, onChange, min = -Infinity, max = Infinity, step = 1, unit = '', digits, width, label }: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; unit?: string; digits?: number; width?: number; label?: string }) {
  const d = digits ?? (step >= 1 ? 0 : step >= 0.1 ? 1 : 2), fmt = (v: number) => (Number.isFinite(v) ? String(+v.toFixed(d)) : '0');
  const [text, setText] = useState<string | null>(null), ref = useRef<HTMLInputElement>(null), drag = useRef<{ x: number; v: number; moved: boolean } | null>(null);
  const put = (v: number) => { if (Number.isFinite(v)) onChange(Math.max(min, Math.min(max, v))); };
  return <span className="num" style={{ width }}>
    <input ref={ref} aria-label={label} inputMode="decimal" value={text ?? fmt(value) + unit} spellCheck={false}
      onFocus={(e) => { setText(fmt(value)); const el = e.target; requestAnimationFrame(() => { if (document.activeElement === el) el.select(); }); }}
      onChange={(e) => setText(e.target.value)} onBlur={() => { if (text !== null) { const v = parseFloat(text.replace(',', '.')); if (Number.isFinite(v) && fmt(v) !== fmt(value)) put(v); setText(null); } }}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') ref.current?.blur(); if (e.key === 'Escape') { setText(null); setTimeout(() => ref.current?.blur()); } if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const v = value + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1); put(v); setText(fmt(Math.max(min, Math.min(max, v)))); } }}
      onPointerDown={(e) => { if (document.activeElement === ref.current) return; e.preventDefault(); drag.current = { x: e.clientX, v: value, moved: false }; e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => { const s = drag.current; if (!s) return; const dx = e.clientX - s.x; if (Math.abs(dx) > 3) s.moved = true; if (s.moved) put(s.v + Math.round(dx / 2) * step * (e.shiftKey ? 5 : 1)); }}
      onPointerUp={() => { const s = drag.current; drag.current = null; if (s && !s.moved) ref.current?.focus(); }} />
  </span>;
}

export function Color({ value, onChange, label }: { value: string; onChange: (v: string) => void; label?: string }) {
  const v = /^#[0-9a-f]{6}/i.test(value) ? value.slice(0, 7) : '#ffffff', [t, setT] = useState<string | null>(null);
  return <span className="color"><label style={{ background: v }}><input type="color" aria-label={label ?? 'Color'} value={v} onChange={(e) => onChange(e.target.value)} /></label>
    <input className="hex" aria-label={`${label ?? 'Color'} hex`} value={t ?? v} onFocus={() => setT(v)} onChange={(e) => { setT(e.target.value); if (/^#[0-9a-f]{6}$/i.test(e.target.value)) onChange(e.target.value.toLowerCase()); }} onBlur={() => setT(null)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); }} spellCheck={false} /></span>;
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: readonly (readonly [T, ReactNode, string?])[]; onChange: (v: T) => void; label?: string }) {
  return <div className="seg" role="radiogroup" aria-label={label}>{options.map(([v, l, tip]) => <button key={v} role="radio" aria-checked={v === value} className={cx(v === value && 'on')} title={tip} onClick={() => onChange(v)}>{l}</button>)}</div>;
}
export function Pick({ value, options, onChange, label }: { value: string; options: readonly (readonly [string, string])[]; onChange: (v: string) => void; label?: string }) {
  return <span className="pick"><select aria-label={label} value={value} onChange={(e) => { onChange(e.target.value); e.target.blur(); }} onKeyDown={(e) => e.stopPropagation()}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select><ChevronDown size={12} /></span>;
}
export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) { return <button role="switch" aria-checked={on} aria-label={label} className={cx('switch', on && 'on')} onClick={() => onChange(!on)}><i /></button>; }
export function Btn({ children, onClick, title, on, kind = '', disabled, className }: { children: ReactNode; onClick?: (e: React.MouseEvent) => void; title?: string; on?: boolean; kind?: '' | 'main' | 'quiet' | 'danger'; disabled?: boolean; className?: string }) { return <button className={cx('btn', kind, on && 'on', className)} title={title} aria-label={typeof children === 'string' ? undefined : title} aria-pressed={on} disabled={disabled} onClick={onClick}>{children}</button>; }

export interface KeyApi { on: boolean; here: boolean; toggle: () => void }
export function Row({ label, children, onReset, keys, tip }: { label: string; children: ReactNode; onReset?: () => void; keys?: KeyApi; tip?: string }) {
  return <div className="row" title={tip}><span className="lab">{label}{onReset && <button className="mini" title={`Reset ${label.toLowerCase()}`} onClick={onReset}><RotateCcw size={11} /></button>}</span><div className="val">{children}</div>
    {keys && <button className={cx('mini key', keys.on && 'has', keys.here && 'here')} title={keys.here ? 'Remove keyframe' : 'Add keyframe at the playhead'} onClick={keys.toggle}><Diamond size={11} fill={keys.here ? 'currentColor' : 'none'} /></button>}</div>;
}
/** Label, slider and number in one line. */
export function Slide({ label, value, min, max, step = 1, unit, neutral = 0, onChange, keys, tip, digits }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; neutral?: number; onChange: (v: number) => void; keys?: KeyApi; tip?: string; digits?: number }) {
  return <Row label={label} tip={tip} keys={keys} onReset={Math.abs(value - neutral) > 1e-6 ? () => onChange(neutral) : undefined}><Slider label={label} value={value} min={min} max={max} step={step} neutral={neutral} onChange={onChange} /><Num label={`${label} value`} value={value} min={min} max={max} step={step} unit={unit} digits={digits} width={54} onChange={onChange} /></Row>;
}

const closed = new Set<string>();
export function Section({ title, children, right, start = true }: { title: string; children: ReactNode; right?: ReactNode; start?: boolean }) {
  const [open, setOpen] = useState(() => !closed.has(title) && (start || closed.has('+' + title)));
  return <section className={cx('section', open && 'open')}><header><button onClick={() => { setOpen(!open); if (open) { closed.add(title); closed.delete('+' + title); } else { closed.delete(title); closed.add('+' + title); } }} aria-expanded={open}>{open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}{title}</button>{right}</header>{open && <div className="body">{children}</div>}</section>;
}

export interface MenuItem { label?: string; run?: () => void; keys?: string; off?: boolean; danger?: boolean; on?: boolean; line?: boolean }
let openMenuFn: ((m: { x: number; y: number; items: MenuItem[] } | null) => void) | null = null;
export const openMenu = (x: number, y: number, items: MenuItem[]) => openMenuFn?.({ x, y, items });
export function MenuHost() {
  const [m, setM] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null), ref = useRef<HTMLDivElement>(null), [pos, setPos] = useState({ x: 0, y: 0 }); openMenuFn = setM;
  useLayoutEffect(() => { if (!m || !ref.current) return; const r = ref.current.getBoundingClientRect(); setPos({ x: Math.min(m.x, innerWidth - r.width - 8), y: Math.min(m.y, innerHeight - r.height - 8) }); ref.current.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true }); }, [m]);
  useEffect(() => { if (!m) return; const off = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setM(null); }, key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setM(null); } if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); const b = [...ref.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')], i = b.indexOf(document.activeElement as any); b[(i + (e.key === 'ArrowDown' ? 1 : b.length - 1)) % b.length]?.focus(); } }; addEventListener('pointerdown', off, true); addEventListener('keydown', key, true); addEventListener('blur', off); return () => { removeEventListener('pointerdown', off, true); removeEventListener('keydown', key, true); removeEventListener('blur', off); }; }, [m]);
  if (!m) return null;
  return createPortal(<div ref={ref} className="menu" role="menu" style={{ left: pos.x, top: pos.y }}>{m.items.map((i, k) => (i.line ? <hr key={k} /> : <button key={k} role="menuitem" disabled={i.off} className={cx(i.danger && 'danger')} onClick={() => { setM(null); i.run?.(); }}><span>{i.on !== undefined && <b>{i.on ? '✓' : ''}</b>}{i.label}</span>{i.keys && <kbd>{i.keys}</kbd>}</button>))}</div>, document.body);
}

export function Dialog({ title, onClose, children, wide, foot }: { title: string; onClose?: () => void; children: ReactNode; wide?: boolean; foot?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { const prev = document.activeElement as HTMLElement | null; ref.current?.focus(); const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && onClose) { e.stopPropagation(); onClose(); } if (e.key === 'Tab') { const f = [...ref.current!.querySelectorAll<HTMLElement>('button:not(:disabled),input,select,textarea,a[href]')]; if (!f.length) return; const i = f.indexOf(document.activeElement as HTMLElement); if (e.shiftKey ? i <= 0 : i === f.length - 1) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); } } }; addEventListener('keydown', k, true); return () => { removeEventListener('keydown', k, true); prev?.focus?.(); }; }, []);
  return createPortal(<div className="shade" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}><div ref={ref} tabIndex={-1} className={cx('dialog', wide && 'wide')} role="dialog" aria-modal="true" aria-label={title}><header><h2>{title}</h2>{onClose && <button className="btn quiet" aria-label="Close" onClick={onClose}>✕</button>}</header><div className="content">{children}</div>{foot && <footer>{foot}</footer>}</div></div>, document.body);
}

export function timecode(t: number, fps: number, frames = true): string {
  const f = Math.round(fps), n = Math.max(0, Math.floor(t * fps + 1e-3)), s = Math.floor(n / f), z = (v: number) => String(v).padStart(2, '0'); const h = Math.floor(s / 3600);
  return `${h ? h + ':' : ''}${z(Math.floor(s / 60) % 60)}:${z(s % 60)}${frames ? ':' + z(n % f) : ''}`;
}
export const short = (t: number) => { const s = Math.round(t); return t < 10 ? `${t.toFixed(1)}s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
export const bytes = (n: number) => (n > 1e9 ? `${(n / 1e9).toFixed(2)} GB` : n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.ceil(n / 1e3)} KB`);
export function useSize<T extends HTMLElement>(): [React.RefObject<T | null>, { w: number; h: number }] { const r = useRef<T>(null), [s, set] = useState({ w: 0, h: 0 }); useLayoutEffect(() => { const o = new ResizeObserver(([e]) => set({ w: e.contentRect.width, h: e.contentRect.height })); o.observe(r.current!); return () => o.disconnect(); }, []); return [r, s]; }
