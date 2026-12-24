import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon } from './icons.tsx';

export function Button(props: { icon?: string; title: string; label?: string; onClick: (e: MouseEvent) => void; active?: boolean; disabled?: boolean; kind?: string; testid?: string }) {
  return (
    <button type="button" class={`btn ${props.kind ?? ''} ${props.active ? 'active' : ''}`} title={props.title} aria-label={props.title} aria-pressed={props.active} disabled={props.disabled} data-testid={props.testid} onClick={(e) => { props.onClick(e); (e.currentTarget as HTMLElement).blur(); }}>
      {props.icon && <Icon name={props.icon} />}
      {props.label && <span>{props.label}</span>}
    </button>
  );
}

export function Section({ title, children, actions, closed }: { title: string; children: ComponentChildren; actions?: ComponentChildren; closed?: boolean }) {
  const [open, set] = useState(!closed);
  return (
    <section class="section">
      <header>
        <button type="button" class="section-title" aria-expanded={open} onClick={() => set(!open)}>
          <span class={`chev ${open ? 'open' : ''}`}><Icon name="forward" size={12} /></span>
          {title}
        </button>
        {actions}
      </header>
      {open && <div class="section-body">{children}</div>}
    </section>
  );
}

export function Row({ label, children }: { label: string; children: ComponentChildren }) {
  return (
    <label class="row">
      <span class="row-label">{label}</span>
      <span class="row-field">{children}</span>
    </label>
  );
}

export function NumberInput({ value, onChange, step = 0.1, min, max, suffix }: { value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; suffix?: string }) {
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? String(Math.round(value * 1000) / 1000);
  const commit = () => {
    if (text === null) return;
    const v = Number(text.replace(',', '.'));
    setText(null);
    if (text.trim() !== '' && Number.isFinite(v)) onChange(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v)));
  };
  return (
    <span class="number">
      <input type="number" value={shown} step={step} min={min} max={max} onInput={(e) => setText(e.currentTarget.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') setText(null); }}
        onChange={commit} />
      {suffix && <i>{suffix}</i>}
    </span>
  );
}

export function Slider({ label, value, min, max, step = 0.01, onChange, format, reset }: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; format?: (v: number) => string; reset?: number }) {
  return (
    <div class="slider">
      <span class="row-label" title={reset !== undefined ? 'Double-click to reset' : undefined} onDblClick={() => reset !== undefined && onChange(reset)}>{label}</span>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value} onInput={(e) => onChange(Number(e.currentTarget.value))} onDblClick={() => reset !== undefined && onChange(reset)} />
      <span class="slider-value">{format ? format(value) : Math.round(value * 100)}</span>
    </div>
  );
}

export function Select<T extends string | number>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label?: string }) {
  return (
    <select aria-label={label} value={String(value)} onChange={(e) => onChange(options.find((o) => String(o[0]) === e.currentTarget.value)![0])}>
      {options.map(([v, l]) => <option value={String(v)}>{l}</option>)}
    </select>
  );
}

export function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label class="toggle">
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.currentTarget.checked)} />
      <span>{label}</span>
    </label>
  );
}

const SWATCHES = ['#ffffff', '#000000', '#ff3b57', '#ff8a3d', '#ffe14d', '#3ddc84', '#2f8cff', '#9a6bff'];

export function ColorInput({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <span class="colors">
      <input type="color" aria-label={label} value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#ffffff'} onInput={(e) => onChange(e.currentTarget.value)} />
      {SWATCHES.map((c) => (
        <button type="button" class={`swatch ${c === value ? 'on' : ''}`} style={{ background: c }} title={c} aria-label={`${label} ${c}`} onClick={() => onChange(c)} />
      ))}
    </span>
  );
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ComponentChildren; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  return (
    <div class="backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div class={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
        <header>
          <h2>{title}</h2>
          <Button icon="close" title="Close" onClick={onClose} />
        </header>
        <div class="modal-body">{children}</div>
      </div>
    </div>
  );
}

export interface MenuItem { label: string; hint?: string; run: () => void; disabled?: boolean; danger?: boolean }

export function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: (MenuItem | null)[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });
  useEffect(() => {
    const el = ref.current!;
    setPos({ x: Math.min(x, window.innerWidth - el.offsetWidth - 8), y: Math.min(y, window.innerHeight - el.offsetHeight - 8) });
    const away = (e: Event) => !el.contains(e.target as Node) && onClose();
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', key);
    };
  }, [x, y]);
  return (
    <div class="menu" ref={ref} style={{ left: pos.x, top: pos.y }} role="menu">
      {items.map((it) => it
        ? <button type="button" role="menuitem" class={it.danger ? 'danger' : ''} disabled={it.disabled} onClick={() => { onClose(); it.run(); }}><span>{it.label}</span><kbd>{it.hint}</kbd></button>
        : <hr />)}
    </div>
  );
}
