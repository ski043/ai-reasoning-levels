// Small building blocks used across the editor.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronRight, RotateCcw, X, type LucideIcon } from 'lucide-react';

export function IconButton({
  icon: Icon,
  label,
  onClick,
  active,
  disabled,
  size = 18,
  className = '',
}: {
  icon: LucideIcon;
  label: string;
  onClick?: (e: React.MouseEvent) => void;
  active?: boolean;
  disabled?: boolean;
  size?: number;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={`icon-button ${active ? 'active' : ''} ${className}`}
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      onMouseDown={(e) => e.preventDefault()}
    >
      <Icon size={size} />
    </button>
  );
}

export function Button({
  children,
  onClick,
  variant = 'secondary',
  icon: Icon,
  disabled,
  title,
  wide,
}: {
  children?: ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  icon?: LucideIcon;
  disabled?: boolean;
  title?: string;
  wide?: boolean;
}) {
  return (
    <button type="button" className={`button ${variant} ${wide ? 'wide' : ''}`} onClick={onClick} disabled={disabled} title={title}>
      {Icon && <Icon size={15} />}
      {children}
    </button>
  );
}

/** A number that can be typed, with arrow keys. Commits on Enter or leaving. */
export function NumberInput({
  value,
  onCommit,
  step = 1,
  min = -Infinity,
  max = Infinity,
  digits = 2,
  suffix,
  label,
  width,
}: {
  value: number;
  onCommit: (v: number) => void;
  step?: number;
  min?: number;
  max?: number;
  digits?: number;
  suffix?: string;
  label: string;
  width?: number;
}) {
  const shown = String(Number(value.toFixed(digits)));
  const [text, setText] = useState(shown);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) setText(shown);
  }, [shown, editing]);
  const commit = (raw: string) => {
    const n = Number(raw.replace(',', '.'));
    if (raw.trim() !== '' && Number.isFinite(n)) onCommit(Math.min(max, Math.max(min, n)));
    else setText(shown);
  };
  return (
    <span className="number-input" style={width ? { width } : undefined}>
      <input
        aria-label={label}
        inputMode="decimal"
        value={text}
        onFocus={(e) => {
          setEditing(true);
          e.target.select();
        }}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          setEditing(false);
          if (text !== shown) commit(text);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          else if (e.key === 'Escape') {
            setText(shown);
            setEditing(false);
            (e.target as HTMLInputElement).blur();
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const n = Math.min(max, Math.max(min, value + (e.key === 'ArrowUp' ? step : -step) * (e.shiftKey ? 10 : 1)));
            setText(String(Number(n.toFixed(digits))));
            onCommit(n);
          }
        }}
      />
      {suffix && <span className="suffix">{suffix}</span>}
    </span>
  );
}

let gestureCounter = 0;

/**
 * A labelled slider with a number field. All changes of one drag carry the same
 * gesture key so they undo as one step.
 */
export function Slider({
  label,
  value,
  min,
  max,
  step = 0.01,
  onChange,
  reset,
  scale = 1,
  digits = 0,
  suffix = '',
  keyframe,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number, gesture: string) => void;
  /** Value of the reset button and double click. */
  reset?: number;
  /** Displayed number = value * scale. */
  scale?: number;
  digits?: number;
  suffix?: string;
  keyframe?: ReactNode;
}) {
  const gesture = useRef('');
  const changed = reset !== undefined && Math.abs(value - reset) > 1e-6;
  const fill = ((Math.min(max, Math.max(min, value)) - min) / (max - min)) * 100;
  const zero = min < 0 && max > 0 ? (-min / (max - min)) * 100 : 0;
  return (
    <div className="field slider-field">
      <div className="field-row">
        <label className="field-label" onDoubleClick={() => reset !== undefined && onChange(reset, `reset-${++gestureCounter}`)}>
          {label}
        </label>
        <span className="field-tools">
          {keyframe}
          {changed && (
            <button type="button" className="reset" title={`Reset ${label.toLowerCase()}`} onClick={() => onChange(reset!, `reset-${++gestureCounter}`)}>
              <RotateCcw size={12} />
            </button>
          )}
          <NumberInput
            label={label}
            value={value * scale}
            digits={digits}
            step={step * scale}
            min={min * scale}
            max={max * scale}
            suffix={suffix}
            onCommit={(v) => onChange(v / scale, `type-${++gestureCounter}`)}
          />
        </span>
      </div>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ '--from': `${Math.min(zero, fill)}%`, '--to': `${Math.max(zero, fill)}%` } as React.CSSProperties}
        onPointerDown={() => (gesture.current = `drag-${++gestureCounter}`)}
        onKeyDown={() => (gesture.current = `key-${label}`)}
        onChange={(e) => onChange(Number(e.target.value), gesture.current || `drag-${++gestureCounter}`)}
        onDoubleClick={() => reset !== undefined && onChange(reset, `reset-${++gestureCounter}`)}
      />
    </div>
  );
}

export function Select<T extends string | number>({
  label,
  value,
  options,
  onChange,
  inline,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  inline?: boolean;
}) {
  return (
    <div className={`field ${inline ? 'inline' : ''}`}>
      <label className="field-label">{label}</label>
      <select
        aria-label={label}
        value={String(value)}
        onChange={(e) => onChange(options.find((o) => String(o.value) === e.target.value)!.value)}
      >
        {options.map((o) => (
          <option key={String(o.value)} value={String(o.value)}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function Segmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label?: string;
  value: T;
  options: { value: T; label: ReactNode; title?: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="field">
      {label && <label className="field-label">{label}</label>}
      <div className="segmented" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button key={String(o.value)} type="button" role="radio" aria-checked={o.value === value} title={o.title} className={o.value === value ? 'on' : ''} onClick={() => onChange(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Toggle({ label, value, onChange, hint }: { label: string; value: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label className="toggle" title={hint}>
      <span>{label}</span>
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
      <span className="switch" aria-hidden />
    </label>
  );
}

const SWATCHES = ['#ffffff', '#000000', '#ff7a45', '#ffd60a', '#3dff8b', '#22d3ee', '#3b82f6', '#8b5cf6', '#ff2bd1', '#ef4444'];

/** Splits a CSS colour into #rrggbb and alpha. */
export function splitColor(color: string): [string, number] {
  const c = color.trim();
  const rgba = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+))?\s*\)$/i.exec(c);
  if (rgba) {
    const hex = [rgba[1], rgba[2], rgba[3]].map((v) => Math.round(Math.min(255, Number(v))).toString(16).padStart(2, '0')).join('');
    return [`#${hex}`, rgba[4] === undefined ? 1 : Number(rgba[4])];
  }
  const hex = /^#([0-9a-f]{3,8})$/i.exec(c)?.[1];
  if (hex) {
    const full = hex.length <= 4 ? [...hex].map((h) => h + h).join('') : hex;
    return [`#${full.slice(0, 6)}`, full.length === 8 ? parseInt(full.slice(6, 8), 16) / 255 : 1];
  }
  const probe = document.createElement('canvas').getContext('2d')!;
  probe.fillStyle = c;
  const out = probe.fillStyle as string;
  return out.startsWith('#') ? [out, 1] : splitColor(out);
}

export function joinColor(hex: string, alpha: number): string {
  if (alpha >= 0.995) return hex;
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Number(alpha.toFixed(2))})`;
}

export function ColorField({
  label,
  value,
  onChange,
  opacity,
}: {
  label: string;
  value: string;
  onChange: (v: string, gesture: string) => void;
  /** Also offer an opacity slider. */
  opacity?: boolean;
}) {
  const [hex, alpha] = splitColor(value);
  const gesture = useRef(`color-${++gestureCounter}`);
  return (
    <div className="field color-field">
      <div className="field-row">
        <label className="field-label">{label}</label>
        <input
          type="color"
          aria-label={label}
          value={hex}
          onFocus={() => (gesture.current = `drag-color-${++gestureCounter}`)}
          onChange={(e) => onChange(joinColor(e.target.value, alpha), gesture.current)}
        />
      </div>
      <div className="swatches">
        {SWATCHES.map((s) => (
          <button key={s} type="button" className={hex.toLowerCase() === s ? 'on' : ''} style={{ background: s }} title={s} aria-label={`${label} ${s}`} onClick={() => onChange(joinColor(s, alpha), `swatch-${++gestureCounter}`)} />
        ))}
      </div>
      {opacity && (
        <input
          type="range"
          aria-label={`${label} opacity`}
          min={0}
          max={1}
          step={0.01}
          value={alpha}
          style={{ '--from': '0%', '--to': `${alpha * 100}%` } as React.CSSProperties}
          onPointerDown={() => (gesture.current = `drag-alpha-${++gestureCounter}`)}
          onChange={(e) => onChange(joinColor(hex, Number(e.target.value)), gesture.current)}
        />
      )}
    </div>
  );
}

export function Section({ title, children, open: initial = true, actions }: { title: string; children: ReactNode; open?: boolean; actions?: ReactNode }) {
  const key = `cutwright:section:${title}`;
  const [open, setOpen] = useState(() => {
    const v = localStorage.getItem(key);
    return v === null ? initial : v === '1';
  });
  return (
    <section className={`section ${open ? 'open' : ''}`}>
      <header>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
            localStorage.setItem(key, open ? '0' : '1');
          }}
        >
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          {title}
        </button>
        {actions}
      </header>
      {open && <div className="section-body">{children}</div>}
    </section>
  );
}

export function Modal({ title, children, onClose, width = 560, footer }: { title: string; children: ReactNode; onClose: () => void; width?: number; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    ref.current?.focus();
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  return createPortal(
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} style={{ width }} tabIndex={-1} ref={ref}>
        <header>
          <h2>{title}</h2>
          <IconButton icon={X} label="Close" onClick={onClose} />
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}

// ---------------------------------------------------------------- menus

export interface MenuItem {
  label: string;
  shortcut?: string;
  icon?: LucideIcon;
  onClick?: () => void;
  disabled?: boolean;
  checked?: boolean;
  danger?: boolean;
  separator?: boolean;
}

let openMenu: ((state: { x: number; y: number; items: MenuItem[] } | null) => void) | null = null;

export function showMenu(x: number, y: number, items: MenuItem[]): void {
  openMenu?.({ x, y, items });
}

export function MenuHost() {
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    openMenu = setMenu;
    return () => {
      openMenu = null;
    };
  }, []);
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return;
      if (e.type === 'pointerdown' && ref.current?.contains(e.target as Node)) return;
      setMenu(null);
    };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', close, true);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('keydown', close, true);
      window.removeEventListener('blur', close);
      window.removeEventListener('resize', close);
    };
  }, [menu]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !menu) return;
    const r = el.getBoundingClientRect();
    el.style.left = `${Math.max(4, Math.min(menu.x, window.innerWidth - r.width - 4))}px`;
    el.style.top = `${Math.max(4, Math.min(menu.y, window.innerHeight - r.height - 4))}px`;
  }, [menu]);
  if (!menu) return null;
  return createPortal(
    <div className="menu" role="menu" ref={ref} style={{ left: menu.x, top: menu.y }}>
      {menu.items.map((item, i) =>
        item.separator ? (
          <hr key={i} />
        ) : (
          <button
            key={i}
            type="button"
            role="menuitem"
            disabled={item.disabled}
            className={item.danger ? 'danger' : ''}
            onClick={() => {
              setMenu(null);
              item.onClick?.();
            }}
          >
            <span className="menu-icon">{item.checked ? '✓' : item.icon ? <item.icon size={14} /> : null}</span>
            <span className="menu-label">{item.label}</span>
            {item.shortcut && <kbd>{item.shortcut}</kbd>}
          </button>
        ),
      )}
    </div>,
    document.body,
  );
}
