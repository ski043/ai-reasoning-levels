// Tone curves: how bright each brightness becomes, for all colours together or for red, green and blue alone.
import { useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import { curveThrough } from '@shared/render';
import { undo } from '../../state/store';
import { clamp, cx, focusFromKeys, Segmented, startDrag, stored, useGesture, type Gesture } from '../../ui';
import { MIXED, useLens, useShared } from '../model/shared';
import { addPoint, curveLens, movePoint, removePoint, samePoints, STRAIGHT, type Channel, type Point } from '../model/tone-curve';
import { Part } from '../parts/Part';
import { Block, Note } from '../parts/rows';
import css from './Curves.module.css';

const CHANNELS: { value: Channel; label: string; name: string }[] = [
  { value: 'rgb', label: 'All', name: 'all colours' }, { value: 'r', label: 'Red', name: 'red' }, { value: 'g', label: 'Green', name: 'green' }, { value: 'b', label: 'Blue', name: 'blue' },
];
const LENS = { rgb: curveLens('rgb'), r: curveLens('r'), g: curveLens('g'), b: curveLens('b') };
const LENSES = Object.values(LENS);
const shownChannel = stored<Channel>('inspector.curve', 'rgb');

export function CurvesPart() {
  const channel = shownChannel.use(), now = CHANNELS.find((c) => c.value === channel)!;
  const { value, onStart, onChange, onEnd, onCancel } = useLens(LENS[channel], `curve of ${now.name}`);
  return (
    <Part
      id="curves" title="Curves" defaultOpen={false} lenses={LENSES}
      hint="From left to right: dark to bright parts. Click the line to add a point, then drag it up for brighter or down for darker. Double-click a point to remove it, or beside it to make the line straight again. With the keyboard: arrows move a point, Enter adds one after it, Delete removes it."
    >
      <Block><Segmented<Channel> wide label="Curve of" value={channel} options={CHANNELS} onChange={shownChannel.set} /></Block>
      <ToneCurve key={channel} channel={channel} name={now.name} value={value} onStart={onStart} onChange={onChange} onEnd={onEnd} onCancel={onCancel} />
      {value === null && <Note>The selected clips have different curves. A change here gives all of them the same.</Note>}
    </Part>
  );
}

/** The other curves, thin behind the one that is worked on. */
function OtherCurves({ channel }: { channel: Channel }) {
  return CHANNELS.filter((c) => c.value !== channel).map((c) => <OtherCurve key={c.value} channel={c.value} />);
}
function OtherCurve({ channel }: { channel: Channel }) {
  const value = useShared(LENS[channel].get);
  return value !== MIXED && !samePoints(value, STRAIGHT) ? <path d={pathOf(value)} className={css.other} data-channel={channel} /> : null;
}

/** In a box of 100 x 100, y down. */
function pathOf(points: readonly Point[]): string {
  const f = curveThrough(points), steps = 96;
  return Array.from({ length: steps + 1 }, (_, i) => `${i ? 'L' : 'M'}${((i / steps) * 100).toFixed(2)} ${((1 - f(i / steps)) * 100).toFixed(2)}`).join('');
}

const pointAt = (e: { target: EventTarget }): number | null => { const el = (e.target as Element).closest<HTMLElement>('[data-point]'); return el && Number(el.dataset.point); };

/** So far outside a point is let go of. */
const OUTSIDE = 28;
const percent = (v: number) => Math.round(v * 100);

function ToneCurve({ channel, name, value, ...handlers }: Gesture<Point[]> & { channel: Channel; name: string; value: Point[] | null }) {
  const points = value ?? STRAIGHT, gesture = useGesture<Point[]>(value, handlers), box = useRef<HTMLDivElement>(null);
  const [chosen, choose] = useState<number | null>(null), [ring, setRing] = useState(false), held = useRef(false), path = useMemo(() => pathOf(points), [points]);
  /** The last press, and the points from before it if it added one. For the second press of a double click. */
  const press = useRef<{ at: number; before: Point[] | null }>({ at: 0, before: null });
  const put = (next: Point[]) => { if (!samePoints(next, points)) gesture.once(next); };

  /** A point that is held takes Delete, so that it does not mean the whole clip. Waits until the page shows new points. */
  const focus = (i: number) => requestAnimationFrame(() => box.current?.querySelector<HTMLElement>(`[data-point="${i}"]`)?.focus({ preventScroll: true }));
  const drag = (e: PointerEvent, from: readonly Point[], i: number) => {
    const r = box.current!.getBoundingClientRect(), [x0, y0] = from[i], ends = i === 0 || i === from.length - 1;
    let x = x0, y = y0, last = { x: e.clientX, y: e.clientY };
    choose(i);
    focus(i);
    held.current = true;
    startDrag(e, {
      cursor: 'grabbing',
      onMove(ev) {
        const k = ev.shiftKey ? 0.2 : 1;
        x += ((ev.clientX - last.x) * k) / r.width; y -= ((ev.clientY - last.y) * k) / r.height;
        last = { x: ev.clientX, y: ev.clientY };
        press.current.before = null;
        const away = Math.max(r.left - ev.clientX, ev.clientX - r.right, r.top - ev.clientY, ev.clientY - r.bottom) > OUTSIDE;
        const gone = away && !ends;
        choose(gone ? null : i);
        gesture.change(gone ? removePoint(from, i) : movePoint(from, i, x, y));
      },
      onEnd: () => { held.current = false; gesture.end(); },
      onCancel: () => { held.current = false; gesture.cancel(); },
    });
  };
  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const r = box.current!.getBoundingClientRect(), hit = pointAt(e), again = e.timeStamp - press.current.at < 500;
    press.current = { at: e.timeStamp, before: hit !== null && again ? press.current.before : null };
    if (hit !== null) return drag(e, points, hit);
    const next = addPoint(points, clamp((e.clientX - r.left) / r.width, 0, 1), curveThrough(points));
    if (!next) return;
    gesture.change(next.points);
    drag(e, next.points, next.index);
    press.current.before = points;
  };
  const onDoubleClick = (e: MouseEvent) => {
    const hit = pointAt(e), { before } = press.current;
    choose(null);
    if (!before) { if (hit !== null) put(removePoint(points, hit)); return; }
    // The first of the two clicks added a point that nobody wanted.
    undo();
    if (!samePoints(before, STRAIGHT)) gesture.once(STRAIGHT);
  };

  const onKeyDown = (e: KeyboardEvent, i: number) => {
    const step = e.shiftKey ? 0.05 : 0.01, [x, y] = points[i];
    // After a click the arrow keys move the playhead, as everywhere.
    const by = focusFromKeys() && ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] } as Record<string, Point>)[e.key];
    if (by) gesture.change(movePoint(points, i, x + by[0], y + by[1]));
    else if (e.key === 'Delete' || e.key === 'Backspace') { put(removePoint(points, i)); focus(Math.max(0, i - (i === points.length - 1 ? 0 : 1))); }
    else if (e.key === 'Enter' && focusFromKeys()) {
      const j = Math.min(i, points.length - 2), next = addPoint(points, (points[j][0] + points[j + 1][0]) / 2, curveThrough(points));
      if (next) { gesture.once(next.points); focus(next.index); }
    } else return;
    e.preventDefault(); e.stopPropagation();
  };
  const shown = chosen !== null ? points[chosen] : undefined;

  return (
    <div className={css.wrap}>
      <div ref={box} className={css.box} data-channel={channel} role="group" aria-label={`Curve of ${name}`} onPointerDown={onPointerDown} onMouseDown={(e) => e.preventDefault()} onDoubleClick={onDoubleClick}>
        <svg className={css.lines} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <path d="M25 0V100M50 0V100M75 0V100M0 25H100M0 50H100M0 75H100" className={css.grid} />
          <path d="M0 100L100 0" className={css.grid} />
          <OtherCurves channel={channel} />
          <path d={path} className={cx(css.curve, value === null && css.mixed)} />
        </svg>
        {points.map(([x, y], i) => (
          <span
            key={i} data-point={i} className={cx(css.point, chosen === i && css.chosen, chosen === i && ring && css.ring)} style={{ left: `${x * 100}%`, top: `${(1 - y) * 100}%` }}
            role="slider" tabIndex={0} aria-roledescription="Point" aria-label={`Point ${i + 1} of ${points.length}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent(y)}
            aria-valuetext={`${percent(x)} percent becomes ${percent(y)} percent`} aria-orientation="vertical"
            onFocus={() => { choose(i); setRing(focusFromKeys()); }} onBlur={() => { if (held.current) return; gesture.end(); choose(null); }} onKeyDown={(e) => onKeyDown(e, i)} onKeyUp={gesture.end}
          />
        ))}
      </div>
      <p className={css.says}><span>Dark</span><span className={css.value}>{shown ? `${percent(shown[0])} % becomes ${percent(shown[1])} %` : ''}</span><span>Bright</span></p>
    </div>
  );
}
