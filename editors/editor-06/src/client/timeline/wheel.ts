// The mouse wheel and the trackpad: sideways through time, up and down through many tracks, zooming around the pointer.
import { view } from './view';

/** A pinch comes in many small steps, a wheel in few large ones. */
const zoomStep = (dy: number) => Math.exp(-dy * (Math.abs(dy) >= 40 ? 0.0024 : 0.011));
const pixels = (v: number, mode: number) => (mode === 1 ? v * 16 : mode === 2 ? v * 400 : v);

let factor = 1, x = 0, frame = 0;
function zoom(): void {
  frame = 0;
  view.zoomTo(view.pps * factor, x);
  factor = 1;
}

export function onWheel(e: WheelEvent): void {
  const dx = pixels(e.deltaX, e.deltaMode), dy = pixels(e.deltaY, e.deltaMode), el = view.element;
  if (!el) return;
  // Browsers report a pinch as a wheel with Ctrl.
  if (e.ctrlKey || e.metaKey) {
    e.preventDefault();
    factor *= zoomStep(dy);
    x = e.clientX;
    frame ||= requestAnimationFrame(zoom);
    return;
  }
  const steep = Math.abs(dy) > Math.abs(dx);
  // With nothing to scroll up and down, an ordinary wheel goes through time as well.
  if (steep && (e.shiftKey || el.scrollHeight <= el.clientHeight)) { e.preventDefault(); el.scrollLeft += dy; }
}
