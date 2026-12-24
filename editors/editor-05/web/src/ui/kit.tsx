import { useEffect, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from 'react';
import { ChevronDown, Diamond, Pipette, RotateCcw, Search, X } from 'lucide-react';
import { hexOf } from '../../../shared/model/colors.ts';
import { clamp, cx, round } from '../lib/util.ts';
import { anchorOf, Popover, type Anchor } from './float.tsx';

/** Controls everything else is built from. */

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement>;

export function Button({ kind, small, wide, className, ...rest }: ButtonProps & { kind?: 'main' | 'danger' | 'plain'; small?: boolean; wide?: boolean }) {
  return <button type="button" {...rest} className={cx('btn', kind, small && 'small', wide && 'wide', className)} />;
}

export function IconButton({ label, keys, on, small, className, ...rest }: ButtonProps & { label: string; keys?: string; on?: boolean; small?: boolean }) {
  return <button type="button" {...rest} aria-label={label} aria-pressed={on} data-tip={label} data-keys={keys} className={cx('icon', on && 'on', small && 'small', className)} />;
}

export function Switch({ value, onChange, label }: { value: boolean; onChange: (value: boolean) => void; label: string }) {
  return <button type="button" role="switch" className="switch" aria-checked={value} aria-label={label} onClick={() => onChange(!value)} />;
}

export function Segmented<T extends string>({ value, options, onChange, label }: {
  value: T | null; options: readonly { id: T; label?: string; icon?: ReactNode; tip?: string }[]; onChange: (value: T) => void; label: string;
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={o.id === value} aria-label={o.tip ?? o.label} data-tip={o.tip} onClick={() => onChange(o.id)}>{o.icon}{o.label}</button>
      ))}
    </div>
  );
}

export function SearchField({ value, onChange, placeholder, autoFocus }: { value: string; onChange: (value: string) => void; placeholder: string; autoFocus?: boolean }) {
  return (
    <div className="search">
      <Search size={14} />
      <input className="field" type="search" value={value} placeholder={placeholder} aria-label={placeholder} autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export function Spinner() {
  return <span className="spin" role="progressbar" aria-label="Working" />;
}

export function Progress({ value }: { value: number }) {
  return <div className="bar" role="progressbar" aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${clamp(value, 0, 1) * 100}%` }} /></div>;
}

// ---- numbers ---------------------------------------------------------------------------

interface NumberProps {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  /** Shown value = value × scale. */
  scale?: number;
  digits?: number;
  unit?: string;
  label: string;
  mixed?: boolean;
  width?: number;
  onChange: (value: number) => void;
}

export function NumberField({ value, min = -Infinity, max = Infinity, step = 1, scale = 1, digits = 0, unit, label, mixed, width, onChange }: NumberProps) {
  const [text, setText] = useState<string | null>(null);
  const shown = mixed ? '–' : String(round(value * scale, digits));
  const commit = (input: string) => {
    setText(null);
    const v = Number(input.replace(',', '.').replace(/[^\d.+-]/g, ''));
    if (input.trim() === '' || !Number.isFinite(v)) return;
    const next = clamp(v / scale, min, max);
    if (mixed || Math.abs(next - value) > 1e-9) onChange(next);
  };
  const nudge = (by: number) => {
    setText(null);
    onChange(clamp(round(value * scale + by, Math.max(digits, 3)) / scale, min, max));
  };
  return (
    <span className={cx('num', unit && 'unit')} style={width ? { width } : undefined}>
      <input
        type="text" inputMode="decimal" aria-label={label} value={text ?? shown}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setText(e.target.value)}
        onBlur={(e) => { if (text !== null) commit(e.target.value); }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { commit(e.currentTarget.value); e.currentTarget.blur(); }
          else if (e.key === 'Escape') { setText(null); e.currentTarget.blur(); e.stopPropagation(); }
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            nudge((e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1));
          }
        }}
      />
      {unit && <i>{unit}</i>}
    </span>
  );
}

/** Lets a label be dragged left and right to change its number. */
function useScrub(value: number, perPixel: number, change: (value: number) => void) {
  const start = useRef<{ x: number; value: number } | null>(null);
  return {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      start.current = { x: e.clientX, value };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (!start.current) return;
      const by = e.clientX - start.current.x;
      if (Math.abs(by) > 2 || start.current.value !== value) change(start.current.value + by * perPixel * (e.shiftKey ? 5 : 1));
    },
    onPointerUp: () => { start.current = null; },
    onPointerCancel: () => { start.current = null; },
  };
}

export interface KeyState {
  /** There are keyframes, and one is right here. */
  some: boolean;
  here: boolean;
  toggle: () => void;
  previous?: () => void;
  next?: () => void;
}

export function KeyButton({ state, label }: { state: KeyState; label: string }) {
  return (
    <span className={cx('keys', state.some && 'some')}>
      {state.some && <button type="button" aria-label={`Previous keyframe of ${label}`} disabled={!state.previous} onClick={state.previous}>‹</button>}
      <button type="button" className={cx('key', state.here && 'here')} aria-label={`${state.here ? 'Remove' : 'Add'} keyframe for ${label}`} data-tip={state.here ? 'Remove keyframe' : 'Add keyframe here'} onClick={state.toggle}>
        <Diamond size={11} fill={state.here ? 'currentColor' : 'none'} />
      </button>
      {state.some && <button type="button" aria-label={`Next keyframe of ${label}`} disabled={!state.next} onClick={state.next}>›</button>}
    </span>
  );
}

export interface ParamProps extends NumberProps {
  /** Resting value: double click on the slider returns to it. */
  base?: number;
  /** Where the coloured part of the track starts. */
  origin?: number;
  tint?: string;
  keys?: KeyState;
  icon?: ReactNode;
  /** The slider moves in even factors instead of even steps. */
  log?: boolean;
  tip?: string;
}

/** A labelled slider with a number next to it. */
export function Param(p: ParamProps) {
  const { value, min = 0, max = 1, scale = 1, base, label, log } = p;
  const toSlider = (v: number) => (log ? Math.log(Math.max(min, v)) : v);
  const fromSlider = (v: number) => (log ? Math.exp(v) : v);
  const lo = toSlider(min);
  const hi = toSlider(max);
  const part = (v: number) => clamp((toSlider(v) - lo) / (hi - lo), 0, 1) * 100;
  const zero = part(p.origin ?? (min < 0 ? 0 : min));
  const at = part(value);
  const step = p.step ?? (max - min) / 200;
  const snap = (v: number) => {
    // Sliders come to rest at their resting value.
    if (base !== undefined && Math.abs(toSlider(v) - toSlider(base)) < (hi - lo) * 0.012) return base;
    return round(clamp(v, min, max), 6);
  };
  const scrub = useScrub(value, (max - min) / 240, (v) => p.onChange(snap(v)));
  return (
    <div className={cx('param', base !== undefined && Math.abs(value - base) > 1e-6 && 'changed')}>
      <span className="name" {...scrub} data-tip={p.tip ?? (base !== undefined ? 'Drag to change, double-click to reset' : undefined)} onDoubleClick={() => base !== undefined && p.onChange(base)}>{p.icon}{label}</span>
      <input
        type="range" className={cx('range', p.tint && 'tinted')} aria-label={label} min={lo} max={hi} step={log ? (hi - lo) / 400 : step} value={toSlider(value)}
        style={{ '--from': `${Math.min(zero, at)}%`, '--to': `${Math.max(zero, at)}%`, ...(p.tint ? { '--tint': p.tint } : {}) } as CSSProperties}
        onChange={(e) => p.onChange(snap(fromSlider(Number(e.target.value))))}
        onDoubleClick={() => base !== undefined && p.onChange(base)}
      />
      <NumberField value={value} min={min} max={max} step={p.step ? p.step * scale : 1} scale={scale} digits={p.digits} unit={p.unit} label={`${label} value`} mixed={p.mixed} width={p.width} onChange={p.onChange} />
      {p.keys && <KeyButton state={p.keys} label={label} />}
    </div>
  );
}

export function Row({ label, children, keys, tip }: { label: string; children: ReactNode; keys?: KeyState; tip?: string }) {
  return <div className="param row"><span className="name still" data-tip={tip}>{label}</span><div className="grow control">{children}</div>{keys && <KeyButton state={keys} label={label} />}</div>;
}

/** A group of controls that can be folded away. Remembers whether it was open. */
export function Section({ title, id, children, onReset, open: first = true, extra }: { title: string; id: string; children: ReactNode; onReset?: () => void; open?: boolean; extra?: ReactNode }) {
  const [open, setOpen] = useState(() => { try { return (localStorage.getItem(`kerf:open:${id}`) ?? (first ? '1' : '0')) === '1'; } catch { return first; } });
  // Something came into it from elsewhere, for example the area around a face that is followed.
  const [before, setBefore] = useState(first);
  if (first !== before) { setBefore(first); if (first) setOpen(true); }
  const toggle = () => { setOpen(!open); try { localStorage.setItem(`kerf:open:${id}`, open ? '0' : '1'); } catch { /* private window */ } };
  return (
    <section className={cx('section', open && 'open')} data-section={id}>
      <header>
        <button type="button" aria-expanded={open} onClick={toggle}><ChevronDown size={13} />{title}</button>
        {extra}
        {onReset && <IconButton small label={`Reset ${title.toLowerCase()}`} onClick={onReset}><RotateCcw size={12} /></IconButton>}
      </header>
      {open && <div className="inside">{children}</div>}
    </section>
  );
}

// ---- colour ------------------------------------------------------------------------------

const PALETTE = ['#ffffff', '#ece9e2', '#b8b4aa', '#6f6c65', '#26282b', '#000000', '#ffb224', '#ff7a1a', '#f2412e', '#e8347c', '#a24cf0', '#5a5ef0', '#2a8cf5', '#1ab8d4', '#17b890', '#59c135', '#c9d82b', '#ffe14d'];

const toHsv = (hex: string): [number, number, number] => {
  const [r, g, b] = [0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const h = d === 0 ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, max === 0 ? 0 : d / max, max];
};
const fromHsv = (h: number, s: number, v: number): string => {
  const f = (n: number) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return `#${[f(5), f(3), f(1)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('')}`;
};

interface EyeDropperLike { open(): Promise<{ sRGBHex: string }> }

export function ColorPicker({ value, onChange, onClear }: { value: string; onChange: (color: string) => void; onClear?: () => void }) {
  const hex = (hexOf(value) ?? 'ffffff').slice(0, 6);
  const [hsv, setHsv] = useState(() => toHsv(hex));
  const last = useRef(`#${hex}`);
  useEffect(() => {
    if (`#${hex}` === last.current) return;
    last.current = `#${hex}`;
    setHsv(toHsv(hex));
  }, [hex]);
  const [text, setText] = useState<string | null>(null);
  const field = useRef<HTMLDivElement>(null);
  const set = (h: number, s: number, v: number) => {
    setHsv([h, s, v]);
    last.current = fromHsv(h, s, v);
    onChange(last.current);
  };
  const pick = (e: React.PointerEvent) => {
    const r = field.current!.getBoundingClientRect();
    set(hsv[0], clamp((e.clientX - r.left) / r.width, 0, 1), 1 - clamp((e.clientY - r.top) / r.height, 0, 1));
  };
  const Eye = (window as unknown as { EyeDropper?: new () => EyeDropperLike }).EyeDropper;
  return (
    <div className="picker">
      <div
        ref={field} className="plane" style={{ background: `linear-gradient(0deg, #000, transparent), linear-gradient(90deg, #fff, hsl(${hsv[0]} 100% 50%))` }}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); pick(e); }} onPointerMove={(e) => { if (e.buttons & 1) pick(e); }}
      ><i style={{ left: `${hsv[1] * 100}%`, top: `${(1 - hsv[2]) * 100}%`, background: `#${hex}` }} /></div>
      <input type="range" className="range tinted" aria-label="Hue" min={0} max={359} value={hsv[0]} style={{ '--tint': 'linear-gradient(90deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)' } as CSSProperties} onChange={(e) => set(Number(e.target.value), Math.max(hsv[1], 0.02), Math.max(hsv[2], 0.02))} />
      <div className="hex">
        <input className="field mono" aria-label="Colour as hex number" value={text ?? `#${hex}`} onChange={(e) => { setText(e.target.value); const h = hexOf(e.target.value.trim()); if (h && e.target.value.trim().length >= 4) onChange(`#${h.slice(0, 6)}`); }} onBlur={() => setText(null)} />
        {Eye && <IconButton label="Pick a colour from the screen" onClick={() => { void new Eye().open().then((r) => onChange(r.sRGBHex), () => undefined); }}><Pipette size={14} /></IconButton>}
        {onClear && <IconButton label="No colour" onClick={onClear}><X size={14} /></IconButton>}
      </div>
      <div className="palette">{PALETTE.map((c) => <button key={c} type="button" className="swatch" aria-label={`Colour ${c}`} style={{ '--c': c } as CSSProperties} onClick={() => onChange(c)} />)}</div>
    </div>
  );
}

export function ColorField({ value, onChange, label, onClear }: { value: string | null | undefined; onChange: (color: string) => void; label: string; onClear?: () => void }) {
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  return (
    <>
      <button type="button" className="colorfield" aria-label={label} aria-expanded={!!anchor} onClick={(e) => setAnchor(anchor ? null : anchorOf(e.currentTarget))}>
        <span className={cx('swatch', !value && 'none')} style={{ '--c': value ?? undefined } as CSSProperties} />
        <span className="mono">{value ? `#${(hexOf(value) ?? 'ffffff').slice(0, 6)}` : 'None'}</span>
      </button>
      {anchor && <Popover anchor={anchor} align="end" onClose={() => setAnchor(null)} label={label}><ColorPicker value={value ?? '#ffffff'} onChange={onChange} onClear={onClear && (() => { onClear(); setAnchor(null); })} /></Popover>}
    </>
  );
}

// ---- windows ------------------------------------------------------------------------------

export function Sheet({ title, width, onClose, children, footer, extra, className }: {
  title: ReactNode; width?: number; onClose: () => void; children: ReactNode; footer?: ReactNode; extra?: ReactNode; className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const el = ref.current!;
    if (!el.contains(document.activeElement)) el.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); close.current(); }
      if (e.key !== 'Tab') return;
      const all = [...el.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select, textarea, a[href], [tabindex="0"]')].filter((x) => x.offsetParent !== null);
      if (all.length === 0) return;
      const first = all[0];
      const last = all[all.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === el)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('keydown', key); before?.focus?.({ preventScroll: true }); };
  }, []);
  return (
    <div className="veil" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} className={cx('sheet', className)} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined} tabIndex={-1} style={width ? { width: `min(${width}px, 100%)` } : undefined}>
        <header><h2 className="grow cutoff">{title}</h2>{extra}<IconButton label="Close" onClick={onClose}><X size={16} /></IconButton></header>
        <div className="body scroll">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </div>
  );
}
