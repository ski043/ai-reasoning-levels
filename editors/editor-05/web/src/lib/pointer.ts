/** One way of dragging for the timeline, the viewer and the library. */

export interface Move {
  x: number;
  y: number;
  /** Distance from where the button was pressed. */
  dx: number;
  dy: number;
  shift: boolean;
  alt: boolean;
  /** ⌘ or Ctrl. */
  mod: boolean;
}

export interface TrackOptions {
  /** Pixels the pointer has to move before it counts as dragging. */
  threshold?: number;
  cursor?: string;
  /** Called when dragging begins. With `true` another gesture takes over, for example because of the direction. */
  yield?: (m: Move) => boolean;
  start?: () => void;
  move: (m: Move) => void;
  end?: (m: Move) => void;
  /** The button was released without dragging. */
  click?: (m: Move) => void;
  cancel?: () => void;
  /** Called with every screen refresh while dragging, for scrolling at the edges. */
  tick?: (m: Move) => boolean;
}

export function trackPointer(e: { clientX: number; clientY: number; pointerId: number; button: number }, o: TrackOptions): void {
  const x0 = e.clientX;
  const y0 = e.clientY;
  let last: Move = { x: x0, y: y0, dx: 0, dy: 0, shift: false, alt: false, mod: false };
  let active = false;
  let dirty = false;
  let request = 0;

  const read = (ev: PointerEvent | KeyboardEvent): void => {
    const place = 'clientX' in ev ? { x: ev.clientX, y: ev.clientY } : { x: last.x, y: last.y };
    last = { ...place, dx: place.x - x0, dy: place.y - y0, shift: ev.shiftKey, alt: ev.altKey, mod: ev.metaKey || ev.ctrlKey };
  };
  const frame = (): void => {
    if (o.tick?.(last)) dirty = true;
    if (dirty) { dirty = false; o.move(last); }
    request = requestAnimationFrame(frame);
  };
  const onMove = (ev: PointerEvent): void => {
    if (ev.pointerId !== e.pointerId) return;
    read(ev);
    if (!active) {
      if (Math.hypot(last.dx, last.dy) < (o.threshold ?? 3)) return;
      if (o.yield?.(last)) { stop(); return; }
      active = true;
      document.documentElement.classList.add('dragging');
      if (o.cursor) document.documentElement.style.setProperty('--drag-cursor', o.cursor);
      o.start?.();
      request = requestAnimationFrame(frame);
    }
    dirty = true;
  };
  const stop = (): void => {
    cancelAnimationFrame(request);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('kerf:stop-drag', onCancel);
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('keyup', onKey);
    document.documentElement.classList.remove('dragging');
    document.documentElement.style.removeProperty('--drag-cursor');
  };
  const onUp = (ev: PointerEvent): void => {
    if (ev.pointerId !== e.pointerId) return;
    read(ev);
    stop();
    if (active) { o.move(last); o.end?.(last); } else o.click?.(last);
  };
  const onCancel = (): void => { stop(); if (active) o.cancel?.(); };
  // Pressing ⌥ or ⇧ in the middle of a drag counts at once.
  const onKey = (ev: KeyboardEvent): void => { read(ev); dirty = true; };

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  window.addEventListener('kerf:stop-drag', onCancel);
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKey);
}
