import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { cx } from './lib/cx';
import { startDrag } from './lib/drag';
import { pressWithoutFocus } from './lib/focus';
import { useGesture, type Gesture } from './lib/gesture';
import { clamp, decimalsOf, evalMath, formatNumber, roundTo, tidy } from './lib/number';
import { useControlLabel } from './Row';
import css from './NumberField.module.css';

export interface NumberSpec extends Gesture<number> {
  /** null: several items with different values are selected. */
  value: number | null;
  min?: number;
  max?: number;
  /** One arrow key press, and one pixel of dragging unless `perPixel` is set. */
  step?: number;
  perPixel?: number;
  /** Where dragging starts when the value is mixed. */
  defaultValue?: number;
  /** Shown number = value × scale. min, max and step stay in the unit of `value`: opacity 0..1 with scale 100 reads as percent. */
  scale?: number;
  /** Decimals shown and kept. Default: what `step` needs. */
  precision?: number;
  /** For factors: a number typed from here on can only be meant as percent, 150 for 1.5. With a % sign smaller ones are, too. */
  percentFrom?: number;
  disabled?: boolean;
}

function specOf(p: NumberSpec) {
  const { min = -Infinity, max = Infinity, step = 1, scale = 1 } = p;
  const precision = p.precision ?? decimalsOf(step * scale);
  /** The smallest change that can still be seen. */
  const finest = 10 ** -precision / scale;
  return { min, max, step, scale, precision, fine: Math.max(step / 10, finest) };
}

/** Dragging a label or number sideways changes the value: Shift is ten times finer, Alt ten times coarser. */
export function useScrub(props: NumberSpec, onClick?: () => void) {
  const gesture = useGesture(props.value, props);
  return (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || props.disabled) return;
    const { min, max, step, fine } = specOf(props);
    let at = props.value ?? props.defaultValue ?? clamp(0, min, max);
    let x = e.clientX;
    startDrag(e, {
      cursor: 'ew-resize',
      threshold: 3,
      onMove(ev) {
        at = clamp(at + (ev.clientX - x) * (props.perPixel ?? step) * (ev.shiftKey ? 0.1 : ev.altKey ? 10 : 1), min, max);
        x = ev.clientX;
        gesture.change(clamp(roundTo(at, ev.shiftKey ? fine : step, Number.isFinite(min) ? min : 0), min, max));
      },
      onEnd(_, moved) {
        gesture.end();
        if (!moved) onClick?.();
      },
      onCancel: gesture.cancel,
    });
  };
}

export interface NumberFieldProps extends NumberSpec {
  label?: string;
  unit?: string;
  /** Puts a plus in front of positive values. */
  signed?: boolean;
  /** Short text or icon in front, also a handle for dragging: "X", "W". */
  prefix?: ReactNode;
  id?: string;
  width?: CSSProperties['width'];
  /** Shares the free width with its neighbours, for pairs such as X and Y. */
  wide?: boolean;
  className?: string;
}

/** People may type the unit, too, and an x for ×. */
function withoutUnit(text: string, unit = ''): string {
  const plain = text.trim().toLowerCase(), end = unit === '×' && plain.endsWith('x') ? 'x' : unit.toLowerCase();
  return end && plain.endsWith(end) ? plain.slice(0, -end.length) : text;
}

/**
 * Click to type, drag sideways to change. Typing understands simple maths ("100/3", "+10", "*2") and a decimal comma.
 * Enter saves and leaves, Escape goes back to the old value, arrow keys change by one step (Shift 10, Alt 0.1).
 */
export function NumberField(props: NumberFieldProps) {
  const { value, unit, signed, prefix, id, width, wide, disabled, className, percentFrom = Infinity } = props;
  const { min, max, step, scale, precision, fine } = specOf(props);
  const label = useControlLabel(props.label);
  const gesture = useGesture(value, props);
  const input = useRef<HTMLInputElement>(null);
  /** What is being typed; null while the field only shows the value. */
  const [draft, setDraft] = useState<string | null>(null);
  const untouched = useRef('');
  const selectNext = useRef(false);

  const show = (v: number | null, plus = false) => (v === null ? '' : formatNumber(v * scale, precision, plus));
  const read = (text: string) => {
    const asPercent = Number.isFinite(percentFrom) && text.trim().endsWith('%'), bare = withoutUnit(text, asPercent ? '%' : unit);
    const typed = evalMath(bare, (value ?? 0) * scale);
    if (typed === null) return null;
    const n = asPercent || (typed >= percentFrom && /^[\d.,\s]+$/.test(bare)) ? typed / 100 : typed;
    return clamp(tidy(Number(n.toFixed(precision)) / scale), min, max);
  };

  const edit = (text: string) => {
    untouched.current = text;
    selectNext.current = true;
    setDraft(text);
  };
  useLayoutEffect(() => {
    if (!selectNext.current) return;
    selectNext.current = false;
    input.current?.select();
  }, [draft]);

  const save = () => {
    gesture.end();
    if (draft !== null && draft !== untouched.current) {
      const next = read(draft);
      if (next !== null) gesture.once(next);
    }
    setDraft(null);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') { gesture.cancel(); untouched.current = draft ?? ''; }
      e.currentTarget.blur();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      const by = e.shiftKey ? step * 10 : e.altKey ? fine : step;
      const from = (draft !== null && draft !== untouched.current ? read(draft) : value) ?? props.defaultValue ?? clamp(0, min, max);
      const next = clamp(tidy(from + (e.key === 'ArrowUp' ? by : -by)), min, max);
      gesture.change(next);
      edit(show(next));
    }
  };

  const scrub = useScrub(props, () => input.current?.focus());
  const typing = draft !== null, touched = typing && draft !== untouched.current;
  const invalid = touched && draft.trim() !== '' && read(draft) === null;

  return (
    <span
      className={cx(css.field, wide && css.wide, typing && css.typing, invalid && css.invalid, disabled && css.off, className)}
      style={{ width }}
      onPointerDown={typing ? undefined : scrub}
      onMouseDown={typing ? undefined : pressWithoutFocus}
    >
      {prefix && <span className={css.prefix} aria-hidden>{prefix}</span>}
      <input
        ref={input}
        id={id}
        className={css.input}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        role="spinbutton"
        aria-label={label}
        aria-valuemin={Number.isFinite(min) ? tidy(min * scale) : undefined}
        aria-valuemax={Number.isFinite(max) ? tidy(max * scale) : undefined}
        aria-valuenow={value === null ? undefined : tidy(value * scale)}
        aria-valuetext={value === null ? 'Mixed values' : `${show(value)}${unit ? ` ${unit}` : ''}`}
        aria-invalid={invalid || undefined}
        data-holds-escape={touched || undefined}
        disabled={disabled}
        value={draft ?? (value === null ? '-' : show(value, signed))}
        onFocus={() => edit(show(value))}
        onBlur={save}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKeyDown}
        onKeyUp={(e) => { if (e.key.startsWith('Arrow')) gesture.end(); }}
      />
      {unit && <span className={css.unit} aria-hidden>{unit}</span>}
    </span>
  );
}
