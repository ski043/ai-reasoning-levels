// A colour wheel for shadows, midtones or highlights: the puck gives them a tint, the slider below makes them lighter.
import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { clamp, hsvToHex, Slider, startDrag, useGesture, type Gesture } from '../../ui';
import css from './Wheel.module.css';

export type Rgb = [number, number, number];
interface Point { x: number; y: number }

/** Red at the top, green and blue clockwise after it. y grows downwards. */
const AXES = [0, 1, 2].map((i) => { const a = (i * 2 * Math.PI) / 3; return { x: Math.sin(a), y: -Math.cos(a) }; });
const round = (v: number) => Math.round(clamp(v, -1, 1) * 1000) / 1000;

export const lightOf = (c: Rgb): number => (c[0] + c[1] + c[2]) / 3;
export const tintOf = (c: Rgb): Point => {
  const l = lightOf(c);
  return AXES.reduce((p, a, i) => ({ x: p.x + (2 / 3) * (c[i] - l) * a.x, y: p.y + (2 / 3) * (c[i] - l) * a.y }), { x: 0, y: 0 });
};
export const wheelValue = (tint: Point, light: number): Rgb => AXES.map((a) => round(light + tint.x * a.x + tint.y * a.y)) as Rgb;

const inCircle = (p: Point): Point => { const r = Math.hypot(p.x, p.y); return r > 1 ? { x: p.x / r, y: p.y / r } : p; };
/** The puck stands still for a moment in the middle. */
const STICKY = 0.05;

interface WheelProps extends Gesture<Rgb> { label: string; value: Rgb | null }

export function Wheel({ label, value, ...handlers }: WheelProps) {
  const gesture = useGesture<Rgb>(value, handlers), disc = useRef<HTMLDivElement>(null);
  const now = value ?? [0, 0, 0], tint = tintOf(now), light = lightOf(now);
  const reach = Math.hypot(tint.x, tint.y), hue = ((Math.atan2(tint.x, -tint.y) * 180) / Math.PI + 360) % 360;

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || !disc.current) return;
    const radius = disc.current.getBoundingClientRect().width / 2;
    let at = tint, x = e.clientX, y = e.clientY;
    startDrag(e, {
      cursor: 'grabbing',
      // The puck moves with the pointer from where it is; it does not jump there.
      onMove(ev) {
        const k = (ev.shiftKey ? 0.2 : 1) / radius;
        at = { x: at.x + (ev.clientX - x) * k, y: at.y + (ev.clientY - y) * k };
        x = ev.clientX; y = ev.clientY;
        const p = inCircle(at);
        gesture.change(wheelValue(!ev.shiftKey && Math.hypot(p.x, p.y) < STICKY ? { x: 0, y: 0 } : p, light));
      },
      onEnd: gesture.end,
      onCancel: gesture.cancel,
    });
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 0.1 : 0.02;
    const by = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, [number, number]>)[e.key];
    if (!by && e.key !== 'Home') return;
    e.preventDefault(); e.stopPropagation();
    gesture.change(wheelValue(by ? inCircle({ x: tint.x + by[0], y: tint.y + by[1] }) : { x: 0, y: 0 }, light));
  };
  const words = value === null ? 'Mixed values' : reach < 0.01 ? 'No tint' : `Hue ${Math.round(hue)} degrees, strength ${Math.round(reach * 100)} percent`;
  return (
    <div className={css.wheel}>
      <div
        ref={disc} className={css.disc} role="slider" tabIndex={0} aria-roledescription="Colour wheel" aria-label={`Tint of the ${label.toLowerCase()}`}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(reach * 100)} aria-valuetext={words}
        onPointerDown={onPointerDown} onMouseDown={(e) => e.preventDefault()} onDoubleClick={() => gesture.once(wheelValue({ x: 0, y: 0 }, light))}
        onKeyDown={onKeyDown} onKeyUp={gesture.end} onBlur={gesture.end}
      >
        <span className={css.puck} style={{ left: `${50 + tint.x * 42}%`, top: `${50 + tint.y * 42}%`, background: reach < 0.01 ? undefined : hsvToHex({ h: hue, s: Math.min(1, reach * 1.2), v: 0.95 }) }} />
      </div>
      <Slider
        label={`Brightness of the ${label.toLowerCase()}`} value={value === null ? null : Math.round(light * 100) / 100} min={-1} max={1} step={0.01} origin={0}
        format={(v) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}`} className={css.light}
        onStart={handlers.onStart} onEnd={handlers.onEnd} onCancel={handlers.onCancel} onChange={(v) => handlers.onChange(wheelValue(tint, v))}
      />
      <span className={css.name}>{label}</span>
    </div>
  );
}
