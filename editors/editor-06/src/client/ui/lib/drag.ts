import type { PointerEvent as ReactPointerEvent } from 'react';

export interface DragHandlers {
  /** dx and dy are pixels since the start. */
  onMove(e: PointerEvent, dx: number, dy: number): void;
  onEnd?(e: PointerEvent | null, moved: boolean): void;
  /** Escape was pressed, or the browser took the pointer away. */
  onCancel?(): void;
  /** Pointer shape that stays while dragging, wherever the pointer is. */
  cursor?: string;
  /** Pixels the pointer has to travel before it counts as a drag. Default 0. */
  threshold?: number;
}

/** Follows the pointer from a pointerdown until it is released, also outside the window. */
export function startDrag(down: ReactPointerEvent | PointerEvent, h: DragHandlers): void {
  const root = document.documentElement;
  const target = down.currentTarget as Element | null;
  const { clientX: x0, clientY: y0, pointerId } = down;
  let moved = !h.threshold;

  const showCursor = () => {
    if (!h.cursor) return;
    root.style.setProperty('--drag-cursor', h.cursor);
    root.setAttribute('data-dragging', '');
  };
  const stop = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', cancel);
    window.removeEventListener('keydown', key, true);
    root.removeAttribute('data-dragging');
    root.style.removeProperty('--drag-cursor');
    if (target?.hasPointerCapture?.(pointerId)) target.releasePointerCapture(pointerId);
  };
  const move = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return;
    const dx = e.clientX - x0, dy = e.clientY - y0;
    if (!moved) {
      if (Math.hypot(dx, dy) < (h.threshold ?? 0)) return;
      moved = true;
      showCursor();
    }
    h.onMove(e, dx, dy);
  };
  const up = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return;
    stop();
    h.onEnd?.(e, moved);
  };
  const cancel = (e?: PointerEvent) => {
    if (e && e.pointerId !== pointerId) return;
    stop();
    if (h.onCancel) h.onCancel();
    else h.onEnd?.(null, moved);
  };
  const key = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    cancel();
  };

  if (moved) showCursor();
  target?.setPointerCapture?.(pointerId);
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', cancel);
  window.addEventListener('keydown', key, true);
}
