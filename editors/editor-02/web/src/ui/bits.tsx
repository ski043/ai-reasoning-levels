import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { set, use, type MenuItem } from '../store.ts';

export function Btn({ icon, children, onClick, tip, on, off, kind = '', id }: { icon?: ReactNode; children?: ReactNode; onClick?: (e: any) => void; tip?: string; on?: boolean; off?: boolean; kind?: string; id?: string }) {
  return <button id={id} type="button" className={`btn ${kind} ${on ? 'on' : ''} ${children ? '' : 'sq'}`} onClick={onClick} disabled={off} title={tip} aria-label={children ? undefined : tip} aria-pressed={on}>{icon}{children}</button>;
}
const fmt = (v: number, d: number) => String(+v.toFixed(d));
export function Num({ value, onChange, min = -1e9, max = 1e9, step = 1, digits = 2, unit = '', label }: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; digits?: number; unit?: string; label?: string }) {
  const [t, setT] = useState<string | null>(null), d = useRef<{ x: number; v: number; moved: boolean } | null>(null), ref = useRef<HTMLInputElement>(null);
  const done = () => { if (t != null) { const v = parseFloat(t.replace(',', '.')); if (Number.isFinite(v)) onChange(Math.min(max, Math.max(min, v))); setT(null); } };
  return <span className="num"><input ref={ref} aria-label={label} value={t ?? fmt(value, digits)} onChange={(e) => setT(e.target.value)} onBlur={done} onFocus={(e) => { setT(fmt(value, digits)); e.target.select(); }}
    onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setT(null); requestAnimationFrame(() => ref.current?.blur()); } if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const v = Math.min(max, Math.max(min, value + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1))); onChange(v); setT(fmt(v, digits)); } }}
    onPointerDown={(e) => { if (document.activeElement === ref.current) return; e.preventDefault(); d.current = { x: e.clientX, v: value, moved: false }; e.currentTarget.setPointerCapture(e.pointerId); }}
    onPointerMove={(e) => { const q = d.current; if (!q) return; if (Math.abs(e.clientX - q.x) > 3) q.moved = true; if (q.moved) onChange(Math.min(max, Math.max(min, +(q.v + Math.round((e.clientX - q.x) / 2) * step).toFixed(6)))); }}
    onPointerUp={() => { const q = d.current; d.current = null; if (q && !q.moved) ref.current?.focus(); }} />{unit && <i>{unit}</i>}</span>;
}
export function Slide({ label, value, onChange, min = 0, max = 1, step = 0.01, def = 0, scale = 1, unit = '', digits, extra }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; def?: number; scale?: number; unit?: string; digits?: number; extra?: ReactNode }) {
  const p = (x: number) => ((Math.min(max, Math.max(min, x)) - min) / (max - min)) * 100, a = p(value), z = p(Math.min(max, Math.max(min, min < 0 ? 0 : min)));
  return <div className="slide"><label onDoubleClick={() => onChange(def)} title="Double-click to reset">{label}</label>
    <input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} onDoubleClick={() => onChange(def)} style={{ '--a': Math.min(a, z) + '%', '--b': Math.max(a, z) + '%' } as any} />
    <Num label={`${label} value`} value={value * scale} onChange={(v) => onChange(v / scale)} min={min * scale} max={max * scale} step={step * scale} digits={digits ?? (scale >= 10 ? 0 : 2)} unit={unit} />{extra}</div>;
}
export function Pick({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: Record<string, string> | [string, string][] }) {
  const o = Array.isArray(options) ? options : Object.entries(options);
  return <div className="row"><label>{label}</label><span className="select"><select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>{o.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select><ChevronDown size={13} /></span></div>;
}
export function Check({ label, value, onChange, tip }: { label: string; value: boolean; onChange: (v: boolean) => void; tip?: string }) {
  return <label className="check" title={tip}><span>{label}</span><input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} /><i /></label>;
}
const SWATCHES = ['#ffffff', '#f4ecd8', '#ffd23f', '#ff6a3d', '#e5383b', '#ff5fa2', '#8f5bd8', '#2d7dd2', '#28b8a5', '#5fbf4a', '#1b1d1c', '#000000'];
export function Tint({ label, value, onChange, none }: { label: string; value?: string; onChange: (v: string | undefined) => void; none?: boolean }) {
  const [open, setOpen] = useState(false);
  return <div className="tint"><div className="row"><label>{label}</label><button className="chip" type="button" onClick={() => setOpen(!open)} aria-label={`${label}: ${value ?? 'none'}`}><b style={{ background: value ?? 'repeating-linear-gradient(45deg,#555 0 4px,#333 4px 8px)' }} />{value ?? 'None'}</button></div>
    {open && <div className="swatches">{none && <button type="button" className="none" onClick={() => onChange(undefined)} aria-label="None"><X size={12} /></button>}{SWATCHES.map((c) => <button key={c} type="button" style={{ background: c }} className={c === value ? 'on' : ''} onClick={() => onChange(c)} aria-label={c} />)}<input type="color" aria-label={`${label}, any colour`} value={/^#[0-9a-f]{6}$/i.test(value ?? '') ? value : '#ffffff'} onChange={(e) => onChange(e.target.value)} /></div>}</div>;
}
export function Section({ title, children, right, closed }: { title: string; children: ReactNode; right?: ReactNode; closed?: boolean }) {
  const [open, setOpen] = useState(!closed);
  return <section className={`section ${open ? 'open' : ''}`}><header><button type="button" onClick={() => setOpen(!open)} aria-expanded={open}><ChevronDown size={13} />{title}</button>{right}</header>{open && <div className="body">{children}</div>}</section>;
}
export function Modal({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  const r = useRef<HTMLDialogElement>(null); useEffect(() => { const d = r.current!; d.showModal(); return () => d.close(); }, []);
  return <dialog ref={r} className={wide ? 'wide' : ''} onCancel={(e) => { e.preventDefault(); onClose(); }} onKeyDown={(e) => e.stopPropagation()} onPointerDown={(e) => { if (e.target === r.current) onClose(); }}><div className="sheet"><header><h2>{title}</h2><Btn icon={<X size={16} />} tip="Close" onClick={onClose} /></header>{children}</div></dialog>;
}
export function Menu() {
  const m = use((s) => s.menu), r = useRef<HTMLDivElement>(null); const [pos, setPos] = useState({ x: 0, y: 0 });
  useEffect(() => { if (!m) return; const b = r.current!.getBoundingClientRect(); setPos({ x: Math.max(6, Math.min(m.x, innerWidth - b.width - 6)), y: Math.max(6, Math.min(m.y, innerHeight - b.height - 6)) }); const close = (e: Event) => { if (!r.current?.contains(e.target as Node)) set({ menu: null }); }, esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); set({ menu: null }); } }; addEventListener('pointerdown', close, true); addEventListener('keydown', esc, true); addEventListener('blur', close); return () => { removeEventListener('pointerdown', close, true); removeEventListener('keydown', esc, true); removeEventListener('blur', close); }; }, [m]);
  if (!m) return null; return <div className="menu" ref={r} role="menu" style={{ left: pos.x, top: pos.y }}>{m.items.map((i: MenuItem, n) => i ? <button key={n} role="menuitem" type="button" disabled={i.off} className={i.bad ? 'bad' : ''} onClick={() => { set({ menu: null }); i.run?.(); }}><span>{i.label}</span>{i.key && <kbd>{i.key}</kbd>}</button> : <hr key={n} />)}</div>;
}
export function menuAt(e: { clientX: number; clientY: number; preventDefault(): void }, items: MenuItem[]) { e.preventDefault(); set({ menu: { x: e.clientX, y: e.clientY, items } }); }
export const clock = (s: number) => { s = Math.max(0, s); const m = Math.floor(s / 60), h = Math.floor(m / 60); return `${h ? h + ':' : ''}${h ? String(m % 60).padStart(2, '0') : m}:${String(Math.floor(s % 60)).padStart(2, '0')}`; };
export const bytes = (n: number) => (n > 1e9 ? (n / 1e9).toFixed(2) + ' GB' : n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.ceil(n / 1e3) + ' KB');
export const isMac = /mac/i.test(navigator.platform); export const mod = isMac ? '⌘' : 'Ctrl+';
