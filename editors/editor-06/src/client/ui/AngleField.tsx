import { useRef, type PointerEvent } from 'react';
import { cx } from './lib/cx';
import { startDrag } from './lib/drag';
import { pressWithoutFocus } from './lib/focus';
import { useGesture } from './lib/gesture';
import { clamp, decimalsOf, roundTo } from './lib/number';
import { NumberField, type NumberFieldProps } from './NumberField';
import css from './AngleField.module.css';

export type AngleFieldProps = Omit<NumberFieldProps, 'unit' | 'scale' | 'prefix'>;

const SNAP_EVERY = 45;
const SNAP_WITHIN = 4;

/**
 * Degrees, clockwise, 0 is up. Turn the dial or type. The dial stops for a moment every 45°; with Shift it does not and
 * turns ten times finer. Going round more than once keeps counting. Double-click resets.
 */
export function AngleField(props: AngleFieldProps) {
  const { value, min = -Infinity, max = Infinity, step = 1, defaultValue = 0, disabled, className } = props;
  const gesture = useGesture(value, props);
  const dial = useRef<HTMLSpanElement>(null);

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || disabled || !dial.current) return;
    const r = dial.current.getBoundingClientRect();
    const cx0 = r.left + r.width / 2, cy0 = r.top + r.height / 2;
    const angleAt = (ev: { clientX: number; clientY: number }) => (Math.atan2(ev.clientY - cy0, ev.clientX - cx0) * 180) / Math.PI + 90;
    let last = angleAt(e);
    let turned = value ?? defaultValue;
    startDrag(e, {
      cursor: 'grabbing',
      threshold: 2,
      onMove(ev) {
        const now = angleAt(ev);
        const delta = ((((now - last + 180) % 360) + 360) % 360) - 180;
        last = now;
        turned = clamp(turned + delta * (ev.shiftKey ? 0.1 : 1), min, max);
        const near = Math.round(turned / SNAP_EVERY) * SNAP_EVERY;
        const snap = !ev.shiftKey && Math.abs(turned - near) <= SNAP_WITHIN;
        gesture.change(clamp(snap ? near : roundTo(turned, step), min, max));
      },
      onEnd: gesture.end,
      onCancel: gesture.cancel,
    });
  };

  return (
    <span className={cx(css.angle, disabled && css.off, className)}>
      <span ref={dial} className={css.dial} onPointerDown={onPointerDown} onMouseDown={pressWithoutFocus} onDoubleClick={() => { if (!disabled) gesture.once(defaultValue); }} aria-hidden>
        <span className={css.face}>{value !== null && <span className={css.hand} style={{ transform: `rotate(${value}deg)` }} />}</span>
      </span>
      <NumberField {...props} className={undefined} step={step} precision={props.precision ?? decimalsOf(step)} unit="°" />
    </span>
  );
}
