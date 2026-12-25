// The one slider of the app: drag it, drag its label, type a value, or double-click to reset.
import { useRef, useState } from 'react';
import type { ReactNode } from 'react';

export interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** value restored by double-click */
  def: number;
  onChange(v: number): void;
  /** end of a drag or an edit: close the undo step */
  onEnd?(): void;
  format?(v: number): string;
  parse?(text: string): number | null;
  /** typed values may go beyond the slider's ends */
  typedMin?: number;
  typedMax?: number;
  /** the coloured fill starts here (0 for two-sided sliders) */
  origin?: number;
  /** logarithmic travel, for speeds */
  log?: boolean;
  /** several selected items disagree */
  mixed?: boolean;
  disabled?: boolean;
  /** extra control at the end of the row (keyframe button) */
  extra?: ReactNode;
  tip?: string;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function Slider(props: SliderProps) {
  const { label, value, min, max, def, onChange, onEnd, disabled, mixed, extra, log, tip } = props;
  const step = props.step ?? 0.01;
  const format = props.format ?? ((v: number) => String(Math.round(v * 100) / 100));
  const parse = props.parse ?? ((s: string) => (Number.isFinite(parseFloat(s.replace(',', '.'))) ? parseFloat(s.replace(',', '.')) : null));
  const [text, setText] = useState<string | null>(null);
  const drag = useRef<{ x: number; pos: number; width: number; relative: boolean } | null>(null);
  const cancelled = useRef(false);

  const toPos = (v: number) => clamp(log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min), 0, 1);
  const fromPos = (p: number) => (log ? min * (max / min) ** p : min + p * (max - min));
  const snap = (v: number) => {
    const s = Math.round(v / step) * step;
    return Math.round(s * 1e6) / 1e6;
  };
  const send = (v: number) => {
    if (disabled || !Number.isFinite(v)) return;
    onChange(v);
  };
  const reset = () => {
    send(def);
    onEnd?.();
  };
  const nudge = (dir: number, big: boolean) => {
    send(clamp(snap(value + dir * step * (big ? 10 : 1)), props.typedMin ?? min, props.typedMax ?? max));
  };

  const pointerDown = (e: React.PointerEvent<HTMLElement>, relative: boolean) => {
    if (e.button !== 0 || disabled) return;
    e.preventDefault();
    const track = e.currentTarget.parentElement!.querySelector<HTMLElement>('.slider-track')!;
    const rect = track.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    if (!relative) {
      track.focus({ preventScroll: true });
      const pos = clamp((e.clientX - rect.left) / rect.width, 0, 1);
      drag.current = { x: e.clientX, pos, width: rect.width, relative: false };
      send(clamp(snap(fromPos(pos)), min, max));
    } else drag.current = { x: e.clientX, pos: toPos(value), width: rect.width, relative: true };
  };
  const pointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (d.relative && Math.abs(dx) < 2) return;
    const pos = clamp(d.pos + (dx / d.width) * (e.shiftKey ? 0.2 : 1), 0, 1);
    send(clamp(snap(fromPos(pos)), min, max));
  };
  const pointerUp = () => {
    if (!drag.current) return;
    drag.current = null;
    onEnd?.();
  };
  const commit = (raw: string) => {
    const v = parse(raw);
    if (v !== null) send(clamp(v, props.typedMin ?? min, props.typedMax ?? max));
    onEnd?.();
  };

  const p = toPos(value);
  const o = toPos(props.origin ?? min);
  return (
    <div className={`slider-row${disabled ? ' disabled' : ''}${mixed ? ' mixed' : ''}`}>
      <span
        className="slider-label"
        data-tip={tip ?? 'Drag to change, double-click to reset'}
        onPointerDown={(e) => pointerDown(e, true)}
        onPointerMove={pointerMove}
        onLostPointerCapture={pointerUp}
        onDoubleClick={reset}
      >
        {label}
      </span>
      <div
        className="slider-track"
        role="slider"
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={format(value)}
        aria-disabled={disabled}
        tabIndex={disabled ? -1 : 0}
        onPointerDown={(e) => pointerDown(e, false)}
        onPointerMove={pointerMove}
        onLostPointerCapture={pointerUp}
        onDoubleClick={reset}
        onKeyDown={(e) => {
          const dir = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0;
          if (!dir) return;
          e.preventDefault();
          e.stopPropagation();
          nudge(dir, e.shiftKey);
        }}
        onKeyUp={(e) => e.key.startsWith('Arrow') && onEnd?.()}
      >
        <i className="slider-rail" />
        <i className="slider-fill" style={{ left: `${Math.min(p, o) * 100}%`, width: `${Math.abs(p - o) * 100}%` }} />
        <i className="slider-thumb" style={{ left: `${p * 100}%` }} />
      </div>
      <input
        className="slider-value"
        aria-label={`${label} value`}
        disabled={disabled}
        value={text ?? (mixed ? '—' : format(value))}
        onFocus={(e) => {
          cancelled.current = false;
          setText(mixed ? '' : format(value));
          const input = e.currentTarget;
          requestAnimationFrame(() => input.select());
        }}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          if (text !== null && !cancelled.current && text !== format(value) && text !== '') commit(text);
          setText(null);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') e.currentTarget.blur();
          else if (e.key === 'Escape') {
            cancelled.current = true;
            e.currentTarget.blur();
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            setText(null);
            nudge(e.key === 'ArrowUp' ? 1 : -1, e.shiftKey);
          }
        }}
      />
      {extra !== undefined && <span className="slider-extra">{extra}</span>}
    </div>
  );
}

// ---- common formats -----------------------------------------------------------
const num = (s: string) => {
  const v = parseFloat(s.replace(',', '.').replace('−', '-'));
  return Number.isFinite(v) ? v : null;
};
export const percent = {
  format: (v: number) => `${Math.round(v * 100)}%`,
  parse: (s: string) => (num(s) === null ? null : num(s)! / 100),
};
export const signed = {
  format: (v: number) => (Math.round(v * 100) > 0 ? '+' : '') + Math.round(v * 100),
  parse: (s: string) => (num(s) === null ? null : num(s)! / 100),
};
export const degrees = { format: (v: number) => `${Math.round(v * 10) / 10}°`, parse: num };
export const secs = { format: (v: number) => `${Math.round(v * 100) / 100} s`, parse: num };
export const times = { format: (v: number) => `${Math.round(v * 100) / 100}×`, parse: num };
export const decibels = { format: (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 10) / 10} dB`, parse: num };
export const pixels = { format: (v: number) => `${Math.round(v)} px`, parse: num };
