// Following the pointer over the picture.
import { player } from '../engine/player';
import { begin, cancel, end } from '../state/store';
import { startDrag } from '../ui';
import type { Point } from './geometry';
import { show } from './live';
import { pictureRect, setViewer, toPicture } from './view';

export interface Step {
  /** Pointer in the picture, now and at the start, and the way between them. Project pixels. */
  at: Point; from: Point; dx: number; dy: number;
  /** Pointer on the stage. */
  stage: Point;
  shift: boolean; alt: boolean;
  /** Command or Ctrl is held: nothing snaps. */
  loose: boolean;
}

export interface Pull {
  /** Everything until the pointer is released is one step in the undo list with this name. Without it the project stays alone. */
  label?: string;
  cursor?: string;
  onStart?(): void;
  onMove(s: Step): void;
  onEnd?(): void;
  onCancel?(): void;
  /** Released without having moved. */
  onClick?(e: PointerEvent): void;
}

/** Less than this is a click. */
const THRESHOLD = 3;
const MODIFIERS = new Set(['Shift', 'Alt', 'Meta', 'Control']);
type Keys = Pick<PointerEvent | KeyboardEvent, 'shiftKey' | 'altKey' | 'metaKey' | 'ctrlKey'>;

/** `down` comes from the stage. */
export function pull(down: PointerEvent, o: Pull): void {
  const edge = (down.currentTarget as HTMLElement).getBoundingClientRect(), rect = pictureRect();
  const from = toPicture(rect, { x: down.clientX - edge.left, y: down.clientY - edge.top });
  let running = false, last: Point | null = null;
  const move = (client: Point, keys: Keys) => {
    last = client;
    const stage = { x: client.x - edge.left, y: client.y - edge.top }, at = toPicture(rect, stage);
    o.onMove({ at, from, dx: at.x - from.x, dy: at.y - from.y, stage, shift: keys.shiftKey, alt: keys.altKey, loose: keys.metaKey || keys.ctrlKey });
  };
  // A key that is pressed while the pointer rests counts at once.
  const key = (e: KeyboardEvent) => { if (last && MODIFIERS.has(e.key)) { e.preventDefault(); move(last, e); } };
  const stop = () => {
    window.removeEventListener('keydown', key);
    window.removeEventListener('keyup', key);
    show({ guides: [], readout: null, wrap: null });
    setViewer({ dragging: false });
  };
  startDrag(down, {
    threshold: THRESHOLD, cursor: o.cursor,
    onMove(e) {
      if (!running) {
        running = true;
        player.pause();
        if (o.label) begin(o.label);
        setViewer({ dragging: true });
        window.addEventListener('keydown', key);
        window.addEventListener('keyup', key);
        o.onStart?.();
      }
      move({ x: e.clientX, y: e.clientY }, e);
    },
    onEnd(e) {
      if (!running) { if (e) o.onClick?.(e); return; }
      stop();
      if (o.label) end();
      o.onEnd?.();
    },
    onCancel() {
      if (!running) return;
      stop();
      if (o.label) cancel();
      o.onCancel?.();
    },
  });
}
