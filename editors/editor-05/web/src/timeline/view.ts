import { exactFps } from '../../../shared/timeline/time.ts';
import { cursor, projectLength } from '../engine/index.ts';
import { clamp } from '../lib/util.ts';
import { store } from '../state/editor.ts';

/** Which part of the timeline is on screen. */

export const HEADER = 132;
/** Room before the first picture. */
export const LEAD_IN = 14;

export const view = {
  scroller: null as HTMLElement | null,
  /** Moment that stays at its place while the zoom changes, and that place in pixels. */
  anchor: null as { time: number; x: number } | null,
};

export const xOf = (time: number, zoom = store.get().zoom): number => LEAD_IN + time * zoom;
export const timeAt = (clientX: number): number => {
  const el = view.scroller;
  if (!el) return 0;
  const r = el.getBoundingClientRect();
  return Math.max(0, (clientX - r.left - HEADER + el.scrollLeft - LEAD_IN) / store.get().zoom);
};
const innerWidth = (): number => Math.max(100, (view.scroller?.clientWidth ?? 1000) - HEADER);

export const fitZoom = (): number => (innerWidth() - LEAD_IN - 60) / Math.max(2, projectLength());
export const maxZoom = (): number => Math.min(24 * exactFps(store.get().doc.fps), 12_000_000 / Math.max(1, projectLength()));
export const minZoom = (): number => Math.min(20, fitZoom() * 0.6);

/** Changes the scale. The playhead, or the given place, stays where it is. */
export function zoomTo(zoom: number, clientX?: number): void {
  const el = view.scroller;
  const next = clamp(zoom, minZoom(), maxZoom());
  if (!el || Math.abs(next - store.get().zoom) < 1e-6) return;
  const left = el.getBoundingClientRect().left + HEADER;
  let x = clientX === undefined ? xOf(cursor.value) - el.scrollLeft : clientX - left;
  if (clientX === undefined && (x < 0 || x > innerWidth())) x = innerWidth() / 2;
  view.anchor = { time: (x + el.scrollLeft - LEAD_IN) / store.get().zoom, x };
  store.set({ zoom: next });
}
export const zoomBy = (factor: number, clientX?: number): void => zoomTo(store.get().zoom * factor, clientX);

export function zoomToFit(): void {
  view.anchor = { time: 0, x: LEAD_IN };
  store.set({ zoom: clamp(Math.min(fitZoom(), 160), minZoom(), maxZoom()) });
}

/** Scrolls so that a moment can be seen. */
export function reveal(time: number, smooth = false): void {
  const el = view.scroller;
  if (!el) return;
  const x = xOf(time) - el.scrollLeft;
  const width = innerWidth();
  if (x >= 20 && x <= width - 40) return;
  el.scrollTo({ left: Math.max(0, xOf(time) - width * (x > width - 40 ? 0.15 : 0.5)), behavior: smooth ? 'smooth' : 'auto' });
}
