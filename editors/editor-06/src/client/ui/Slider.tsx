import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { cx } from './lib/cx';
import { startDrag } from './lib/drag';
import { pressWithoutFocus } from './lib/focus';
import { useGesture, type Gesture } from './lib/gesture';
import { clamp, decimalsOf, formatNumber, roundTo } from './lib/number';
import { useControlLabel } from './Row';
import css from './Slider.module.css';

export interface SliderProps extends Gesture<number> {
  /** null: several items with different values are selected. */
  value: number | null;
  min: number;
  max: number;
  step?: number;
  /** Where the bar starts. Default `min`; 0 for values that go both ways, which also marks the middle. */
  origin?: number;
  /** Double-click sets this value. Default `origin`. */
  defaultValue?: number;
  /** `log` gives every doubling the same distance, for speed and zoom. Needs min > 0. */
  curve?: 'linear' | 'log';
  /** Values the thumb sticks to for a moment. Default: origin and default value. Shift switches it off. */
  snaps?: number[];
  label?: string;
  /** Text of the bubble and for screen readers. */
  format?(value: number): string;
  /** Shows the value above the thumb while dragging. Default true. */
  bubble?: boolean;
  disabled?: boolean;
  className?: string;
}

const SNAP_PIXELS = 4;
const FINE = 0.1;

/**
 * Drag, or click anywhere on the track. Hold Shift for ten times finer control. Double-click resets.
 * Arrow keys change by one step, with Shift by ten; Page up and Page down by a tenth of the range.
 */
export function Slider(props: SliderProps) {
  const { value, min, max, step = 1, origin = min, defaultValue = origin, curve = 'linear', disabled, bubble = true, className } = props;
  const format = props.format ?? ((v: number) => formatNumber(v, decimalsOf(step)));
  const label = useControlLabel(props.label);
  const gesture = useGesture(value, props);
  const track = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(false);

  const toShare = (v: number) => clamp(curve === 'log' ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min || 1), 0, 1);
  const fromShare = (t: number) => (curve === 'log' ? min * (max / min) ** t : min + t * (max - min));
  const toValue = (v: number) => clamp(roundTo(v, step, min), min, max);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || disabled || !track.current) return;
    const box = track.current.getBoundingClientRect();
    const shareAt = (x: number) => clamp((x - box.left) / box.width, 0, 1);
    const current = value === null ? null : toShare(value);
    const onThumb = current !== null && Math.abs(e.clientX - box.left - current * box.width) <= 8;
    const snaps = (props.snaps ?? [origin, defaultValue]).filter((v) => v >= min && v <= max);

    let from = { x: e.clientX, share: onThumb ? current : shareAt(e.clientX), fine: e.shiftKey };
    const moveTo = (share: number, fine: boolean) => {
      const sticky = fine ? undefined : snaps.find((s) => Math.abs(toShare(s) - share) * box.width <= SNAP_PIXELS);
      gesture.change(sticky ?? toValue(fromShare(clamp(share, 0, 1))));
    };
    let lastX = e.clientX;
    const shareOf = (x: number) => from.share + ((x - from.x) / box.width) * (from.fine ? FINE : 1);

    setActive(true);
    if (!onThumb) moveTo(from.share, e.shiftKey);
    startDrag(e, {
      cursor: 'ew-resize',
      onMove(ev) {
        // Going into or out of fine control continues from here instead of jumping.
        if (ev.shiftKey !== from.fine) from = { x: lastX, share: clamp(shareOf(lastX), 0, 1), fine: ev.shiftKey };
        lastX = ev.clientX;
        moveTo(shareOf(ev.clientX), ev.shiftKey);
      },
      onEnd() { gesture.end(); setActive(false); },
      onCancel() { gesture.cancel(); setActive(false); },
    });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (disabled || e.metaKey || e.ctrlKey || e.altKey) return;
    const at = value ?? defaultValue;
    const big = Math.max(step, (max - min) / 10);
    const by: Record<string, number> = {
      ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step, PageUp: big, PageDown: -big, Home: -Infinity, End: Infinity,
    };
    const delta = by[e.key];
    if (delta === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    const next = at + (e.shiftKey && Math.abs(delta) === step ? delta * 10 : delta);
    gesture.change(Number.isFinite(next) ? toValue(next) : next < 0 ? min : max);
    setActive(true);
  };
  const settle = () => { gesture.end(); setActive(false); };

  const at = value === null ? null : toShare(value) * 100;
  const zero = toShare(origin) * 100;
  /** The rail is a little longer than the way of the thumb; a bar from the start begins where the rail does. */
  const lead = zero === 0 ? 3 : 0;
  return (
    <div
      className={cx(css.slider, className)}
      role="slider"
      tabIndex={disabled ? undefined : 0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value ?? undefined}
      aria-valuetext={value === null ? 'Mixed values' : format(value)}
      aria-disabled={disabled || undefined}
      onPointerDown={onPointerDown}
      onMouseDown={pressWithoutFocus}
      onDoubleClick={() => { if (!disabled) gesture.once(defaultValue); }}
      onKeyDown={onKeyDown}
      onKeyUp={settle}
      onBlur={settle}
    >
      <div ref={track} className={css.track}>
        <div className={css.rail} />
        {origin > min && origin < max && <div className={css.zero} style={{ left: `${zero}%` }} />}
        {at !== null && <div className={css.fill} style={{ left: `calc(${Math.min(zero, at)}% - ${lead}px)`, width: `calc(${Math.abs(at - zero)}% + ${lead}px)` }} />}
        {at !== null && (
          <div className={css.thumb} style={{ left: `${at}%` }}>
            {bubble && active && <output className={css.bubble}>{format(value!)}</output>}
          </div>
        )}
      </div>
    </div>
  );
}
