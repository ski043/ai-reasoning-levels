// One drag on the timeline: at most one step per frame, also when only a modifier key changed or when the tracks scroll
// under a resting pointer. Escape puts everything back. Until the button is released nothing else gets in between.
import { useEditor } from '../state/store';
import { isMac, startDrag } from '../ui';
import { clearMarks } from './marks';
import { view } from './view';

export interface Point {
  x: number; y: number;
  /** Seconds on the timeline, may be negative. */
  t: number;
  /** Height in the content. */
  row: number;
  alt: boolean; shift: boolean;
  /** Command on a Mac, Ctrl elsewhere. Turns snapping round while dragging. */
  mod: boolean;
}
type Input = Pick<PointerEvent, 'clientX' | 'clientY' | 'altKey' | 'shiftKey' | 'metaKey' | 'ctrlKey'>;
export const pointOf = (e: Input): Point => ({
  x: e.clientX, y: e.clientY, t: view.timeAt(e.clientX), row: view.yAt(e.clientY), alt: e.altKey, shift: e.shiftKey, mod: isMac ? e.metaKey : e.ctrlKey,
});

export interface Session {
  cursor?: string;
  /** Which ways the tracks scroll when the pointer comes near the edge. */
  scroll?: 'x' | 'both' | 'none';
  /** Pixels before it counts as a drag, default 4. */
  threshold?: number;
  start?(p: Point): void;
  move(p: Point): void;
  /** Only after a real drag. */
  end?(p: Point): void;
  cancel?(): void;
  /** The pointer was released where it was pressed. */
  click?(p: Point): void;
}

let running = false;
export const isDragging = (): boolean => running;

const EDGE = 32;
/** Pixels per second just outside the edge zone and at full speed. */
const SLOW = 120, FAST = 2600;
/** Speed for a place near an edge; negative towards the start. */
export function edgeSpeed(at: number, from: number, to: number, edge = EDGE): number {
  const low = from + edge - at, high = at - (to - edge), d = Math.max(low, high);
  if (d <= 0 || to - from < 4 * edge) return 0;
  return (low > high ? -1 : 1) * (SLOW + (FAST - SLOW) * Math.min(1, d / (edge * 2.5)) ** 2);
}

/** Scrolls while the pointer rests near an edge. `step` is called after each scroll. Returns a function that stops it. */
export function scrollAtEdges(at: () => { x: number; y: number } | null, both: boolean, step: () => void): () => void {
  let frame = 0, last = 0;
  /** A drag that starts at the edge must not run away before the pointer has moved outwards. */
  const begin = at();
  const loop = (now: number) => {
    const p = at(), dt = Math.min(0.05, (now - (last || now)) / 1000), { box, width, height } = view;
    last = now;
    if (p) {
      const x0 = view.clientX(0) - view.xOf(0), y0 = view.clientY(view.top);
      let vx = edgeSpeed(p.x, x0, x0 + width), vy = both && p.y > box.y ? edgeSpeed(p.y, y0, y0 + height, 12) : 0;
      if (begin && Math.sign(vx) !== Math.sign(p.x - begin.x)) vx = 0;
      if (begin && Math.sign(vy) !== Math.sign(p.y - begin.y)) vy = 0;
      const { left, top } = view;
      if (vx || vy) view.scrollBy(vx * dt, Math.round(vy * dt));
      if (view.left !== left || view.top !== top) step();
    }
    frame = requestAnimationFrame(loop);
  };
  frame = requestAnimationFrame(loop);
  return () => cancelAnimationFrame(frame);
}

const MODIFIERS = new Set(['Alt', 'Shift', 'Meta', 'Control', 'CapsLock', 'AltGraph', 'Escape']);
/**
 * While something is held with the pointer, shortcuts, the wheel and the context menu would change the project or the
 * view under it, so they do nothing. `held`: a finger that rests opens the menu, unless it has already moved.
 */
export function keepStill(down: PointerEvent, signal: AbortSignal, held: () => boolean = () => true): void {
  const swallow = (e: Event) => { e.preventDefault(); e.stopPropagation(); };
  const options = { signal, capture: true, passive: false };
  window.addEventListener('keydown', (e) => { if (!MODIFIERS.has(e.key)) swallow(e); }, options);
  window.addEventListener('wheel', swallow, options);
  window.addEventListener('contextmenu', (e) => { if (down.pointerType !== 'touch' || held()) swallow(e); }, options);
}

export function runSession(down: PointerEvent, s: Session): void {
  let input: Input = down, dragging = false, frame = 0, stopScroll = () => {};
  const keys = new AbortController();
  keepStill(down, keys.signal, () => dragging);
  let lost = () => {};
  const step = () => { frame = 0; if (dragging) s.move(pointOf(input)); };
  const soon = () => { frame ||= requestAnimationFrame(step); };
  const onKey = (e: KeyboardEvent) => {
    const { clientX, clientY } = input;
    input = { clientX, clientY, altKey: e.altKey, shiftKey: e.shiftKey, metaKey: e.metaKey, ctrlKey: e.ctrlKey };
    if (dragging) soon();
    // Alt alone would move the focus to the browser's menu on Windows.
    if (e.key === 'Alt') e.preventDefault();
  };
  window.addEventListener('keydown', onKey, { signal: keys.signal });
  window.addEventListener('keyup', onKey, { signal: keys.signal });
  const stop = () => {
    keys.abort();
    lost();
    cancelAnimationFrame(frame);
    stopScroll();
    running = false;
    if (dragging) { clearMarks(); view.letGo(); }
  };
  running = true;
  startDrag(down, {
    cursor: s.cursor,
    threshold: s.threshold ?? 4,
    onMove(e) {
      // With a second button down the browser does not say that the first one was released.
      if (!(e.buttons & 1)) { window.dispatchEvent(new PointerEvent('pointerup', e)); return; }
      input = e;
      if (!dragging) {
        dragging = true;
        view.hold();
        s.start?.(pointOf(down));
        // Something else has finished or replaced the change that is being dragged, for example another tab.
        lost = useEditor.subscribe((now, before) => { if (before.gesture && !now.gesture) window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: down.pointerId })); });
        if (s.scroll !== 'none') stopScroll = scrollAtEdges(() => ({ x: input.clientX, y: input.clientY }), s.scroll === 'both', soon);
        step();
        return;
      }
      soon();
    },
    onEnd(e, moved) {
      if (e) input = e;
      const p = pointOf(input);
      if (moved && dragging) { s.move(p); stop(); s.end?.(p); } else { stop(); s.click?.(p); }
    },
    onCancel() {
      const was = dragging;
      stop();
      if (was) s.cancel?.();
    },
  });
}
