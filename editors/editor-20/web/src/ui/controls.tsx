import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, RotateCcw, X } from 'lucide-react';
import { commit } from '../store/editor.ts';

export function IconButton(props: { title: string; onClick?: (e: React.MouseEvent) => void; active?: boolean; disabled?: boolean; children: ReactNode; className?: string; testId?: string }) {
  return (
    <button type="button" className={`icon-btn ${props.active ? 'active' : ''} ${props.className ?? ''}`} title={props.title} aria-label={props.title} aria-pressed={props.active}
      disabled={props.disabled} onClick={props.onClick} data-testid={props.testId}>
      {props.children}
    </button>
  );
}

export interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  reset?: number;
  /** How the value is shown and typed: factor and unit. */
  scale?: number;
  unit?: string;
  digits?: number;
  onChange: (v: number) => void;
  extra?: ReactNode;
  disabled?: boolean;
}

export function Slider({ label, value, min, max, step = 0.01, reset, scale = 1, unit = '', digits = 0, onChange, extra, disabled }: SliderProps) {
  const [text, setText] = useState<string | null>(null);
  const shown = (value * scale).toFixed(digits);
  const done = () => {
    if (text !== null) {
      // The unit may still be there; it is ignored.
      const v = parseFloat(text.replace(',', '.'));
      if (Number.isFinite(v) && text !== `${shown}${unit}`) { onChange(Math.max(min, Math.min(max, v / scale))); commit(); }
    }
    setText(null);
  };
  return (
    <div className="slider">
      <div className="slider-head">
        <label>{label}</label>
        {extra}
        {reset !== undefined && Math.abs(value - reset) > 1e-4 && (
          <button type="button" className="reset" title={`Reset ${label}`} onClick={() => { onChange(reset); commit(); }}><RotateCcw size={11} /></button>
        )}
        <input className="slider-value" aria-label={`${label} value`} value={text ?? `${shown}${unit}`} disabled={disabled}
          onFocus={(e) => { setText(`${shown}${unit}`); e.target.select(); }}
          onMouseUp={(e) => e.preventDefault()}
          onChange={(e) => setText(e.target.value)} onBlur={done}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setText(null); requestAnimationFrame(() => (e.target as HTMLInputElement).blur()); } }} />
      </div>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value} disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit}
        onDoubleClick={() => { if (reset !== undefined) { onChange(reset); commit(); } }} />
    </div>
  );
}

export function Section({ title, children, open: initial = true, action }: { title: string; children: ReactNode; open?: boolean; action?: ReactNode }) {
  const [open, setOpen] = useState(initial);
  return (
    <section className="section">
      <header>
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />} {title}
        </button>
        {action}
      </header>
      {open && <div className="section-body">{children}</div>}
    </section>
  );
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="toggle">
      <span>{label}</span>
      <input type="checkbox" checked={checked} onChange={(e) => { onChange(e.target.checked); commit(); }} />
      <i />
    </label>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: Array<{ id: T; label: ReactNode; title?: string }>; onChange: (v: T) => void; label?: string }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" title={o.title} className={value === o.id ? 'active' : ''} aria-pressed={value === o.id} onClick={() => { onChange(o.id); commit(); }}>{o.label}</button>
      ))}
    </div>
  );
}

export function Select({ label, value, options, onChange }: { label: string; value: string; options: Array<{ id: string; label: string }>; onChange: (v: string) => void }) {
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={(e) => { onChange(e.target.value); commit(); }}>
        {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
    </label>
  );
}

export function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const swatches = ['#ffffff', '#000000', '#ff6a3d', '#ffd83d', '#4ef0a0', '#43b7ff', '#8b5cff', '#ff5d8f'];
  return (
    <div className="color-field">
      <span>{label}</span>
      <div className="swatches">
        {swatches.map((c) => (
          <button key={c} type="button" title={`${label} ${c}`} className={value.toLowerCase() === c ? 'active' : ''} style={{ background: c }} onClick={() => { onChange(c); commit(); }} />
        ))}
        <input type="color" aria-label={label} value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#ffffff'} onChange={(e) => onChange(e.target.value)} onBlur={commit} />
      </div>
    </div>
  );
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    // Take the focus, unless something inside the window has it already.
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    addEventListener('keydown', key, true);
    return () => { removeEventListener('keydown', key, true); before?.focus?.(); };
  }, []);
  return (
    <div className="modal-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
        <header>
          <h2>{title}</h2>
          <IconButton title="Close" onClick={onClose}><X size={16} /></IconButton>
        </header>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function Menu({ x, y, items, onClose }: { x: number; y: number; items: Array<{ label: string; key?: string; run: () => void; disabled?: boolean; danger?: boolean } | null>; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });
  useEffect(() => {
    const r = ref.current!.getBoundingClientRect();
    setPos({ x: Math.min(x, innerWidth - r.width - 8), y: Math.min(y, innerHeight - r.height - 8) });
    const away = (e: Event) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    addEventListener('pointerdown', away, true);
    addEventListener('keydown', key);
    return () => { removeEventListener('pointerdown', away, true); removeEventListener('keydown', key); };
  }, [x, y]);
  return (
    <div className="menu" ref={ref} style={{ left: pos.x, top: pos.y }} role="menu">
      {items.map((it, i) => it === null ? <hr key={i} /> : (
        <button key={it.label} type="button" role="menuitem" disabled={it.disabled} className={it.danger ? 'danger' : ''} onClick={() => { onClose(); it.run(); }}>
          <span>{it.label}</span>{it.key && <kbd>{it.key}</kbd>}
        </button>
      ))}
    </div>
  );
}

export function timecode(t: number, fps: number): string {
  const whole = Math.max(0, Math.round(t * fps));
  const rate = Math.round(fps);
  const f = whole % rate;
  const s = Math.floor(whole / rate);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}:${two(f)}`;
}

export function shortTime(t: number): string {
  const s = Math.round(t);
  return s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
