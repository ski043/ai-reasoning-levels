// The window onto the timeline: scale, scroll position and what is in sight. It lives outside React, because it changes
// on every frame while scrolling and zooming. Items are placed with the CSS variable --pps (pixels per second), so a new
// zoom moves all of them without drawing a component again.
import { useSyncExternalStore } from 'react';
import { projectDuration } from '@shared/timing';
import type { Project } from '@shared/types';
import { interfaceScale } from '../app/settings/scale';
import { getProject, MAX_ZOOM, setUi, useEditor } from '../state/store';
import { setViewHeight } from './layout';
import { heldTime } from './peek';

/** Width of the track headers. Larger text and controls need more of it. */
export let HEAD = headWidth();
function headWidth(): number { return Math.round(132 * Math.max(1, interfaceScale.get())); }
interfaceScale.subscribe(() => { HEAD = headWidth(); contentWidth = 0; measure(); });
/** Height of the ruler. */
export const RULER = 40;
/** Upper part of the ruler with the times; markers lie below. */
export const TICKS = 22;
/** Space before second 0, so the first cut can be grabbed. */
export const PAD = 12;
/** Browsers cannot lay out anything much wider. */
const MAX_WIDTH = 30_000_000;

/** Showing everything does not blow up a video of two seconds. */
const FIT_MAX = 240;
/** Everything can be made this small, however short the video is. A long one goes on until the whole of it is in sight. */
const SMALL = 0.5;

/** Seconds from..to that are drawn: what is in sight and a little more. */
export interface Span { from: number; to: number }

/** Scale, second at the left edge, and how far the tracks are scrolled down. */
export interface ViewPlace { zoom: number; t: number; top: number }

interface Parts { scroller: HTMLElement; content: HTMLElement; /** Things placed in seconds live in these. */ origins: HTMLElement[] }

let parts: Parts | null = null;
let pps = useEditor.getState().ui.zoom;
let left = 0, top = 0, width = 800, height = 200;
/** Where the scroller lies in the window. */
let box = { x: 0, y: 0 };
/** Pixels everything is moved to the right: when the start of the first clip is trimmed. */
let lead = 0;
let contentWidth = 0;
/** During a drag the content does not get shorter, or it would jump. */
let keepWidth = 0;
let span: Span = { from: 0, to: 60 };
let anchor: { t: number; x: number } | null = null;

const zoomed = new Set<() => void>(), moved = new Set<(byHand: boolean) => void>(), spans = new Set<() => void>();
const on = <T>(set: Set<T>, fn: T) => { set.add(fn); return () => { set.delete(fn); }; };

export const view = {
  get pps() { return pps; },
  get left() { return left; },
  get top() { return top; },
  /** Size of the part that shows tracks. */
  get width() { return width; },
  get height() { return height; },
  get box() { return box; },
  get element() { return parts?.scroller ?? null; },
  /** Called when the scale changed, before the next frame. */
  onZoom: (fn: () => void) => on(zoomed, fn),
  onScroll: (fn: (byHand: boolean) => void) => on(moved, fn),

  /** Second under a place in the window. */
  timeAt: (clientX: number) => (clientX - box.x - HEAD + left - PAD - lead) / pps,
  /** Place in the visible part (0 is its left edge) of a second. */
  xOf: (t: number) => t * pps + PAD + lead - left,
  clientX: (t: number) => view.xOf(t) + box.x + HEAD,
  /** Height in the content under a place in the window. */
  yAt: (clientY: number) => clientY - box.y - RULER + top,
  clientY: (y: number) => y - top + box.y + RULER,

  scrollTo(x: number, y = top): void {
    const el = parts?.scroller;
    if (!el) return;
    if (Math.abs(x - left) >= 0.5) el.scrollLeft = x;
    if (y !== top) el.scrollTop = y;
    read(false);
  },
  scrollBy: (dx: number, dy = 0): void => view.scrollTo(left + dx, top + dy),
  /** Moves the tracks only as far as needed to show this moment. */
  reveal(t: number, margin = 48): void {
    const x = view.xOf(t);
    if (x < 0 || x > width) view.scrollTo(x < 0 ? left + x - margin : left + x - width + margin);
    else if (x > width - 4) view.scrollBy(margin);
  },
  revealRow(y: number, h: number): void {
    if (y < top) view.scrollTo(left, y); else if (y + h > top + height) view.scrollTo(left, y + h - height);
  },

  /** `clientX`: the moment there stays where it is. Without it the playhead does. */
  zoomTo(next: number, clientX?: number): void {
    const wanted = Math.min(highestZoom(), Math.max(lowestZoom(), next));
    if (clientX !== undefined) anchor = steady(clientX);
    if (wanted !== pps) setUi({ zoom: wanted });
    anchor = null;
  },
  /** Shows everything. `part`: in this share of the width, so there is room for more. */
  fit(part = 1): void {
    const whole = wholeZoom();
    if (!Number.isFinite(whole)) return;
    anchor = { t: 0, x: PAD };
    setUi({ zoom: Math.min(FIT_MAX, whole * part) });
    anchor = null;
    view.scrollTo(0);
  },
  /** Goes back to a place that was left. */
  show({ zoom, t, top: y }: ViewPlace): void {
    anchor = { t: 0, x: PAD };
    setUi({ zoom });
    anchor = null;
    view.scrollTo(Math.max(0, t * pps + PAD), y);
  },
  /** Shows a stretch of time in the whole width. */
  fitSpan(from: number, to: number): void {
    if (to <= from) return;
    view.zoomTo((width - 48) / (to - from));
    view.scrollTo(from * pps + PAD - 24);
  },

  get lead() { return lead; },
  setLead(px: number, glide = false): void {
    lead = px;
    for (const el of parts?.origins ?? []) {
      el.style.transition = glide ? 'transform var(--t-glide) var(--ease)' : '';
      el.style.transform = px ? `translateX(${px}px)` : '';
    }
  },
  /** Call around a drag. */
  hold(): void { keepWidth = contentWidth; },
  letGo(): void { keepWidth = 0; resize(); },
  /** After the scroller has moved in the window. */
  measure,
};

/** Scale at which the video is exactly as wide as the window. Infinity when there is nothing yet. */
function wholeZoom(): number {
  const p = getProject();
  return Math.max(1, width - PAD - 24) / (p ? projectDuration(p) : 0);
}
export const lowestZoom = (): number => Math.min(SMALL, wholeZoom());
function highestZoom(): number {
  const p = getProject();
  return Math.min(MAX_ZOOM, MAX_WIDTH / Math.max(1, p ? projectDuration(p) : 0));
}

/** Zooming step by step around the same place must not drift, so the moment there is worked out only once. */
let last: { x: number; t: number; pps: number; left: number } | null = null;
function steady(clientX: number): { t: number; x: number } {
  const x = clientX - box.x - HEAD;
  const t = last && last.x === clientX && last.pps === pps && last.left === left ? last.t : Math.max(0, view.timeAt(clientX));
  last = { x: clientX, t, pps, left };
  return { t, x };
}

function applyZoom(next: number): void {
  const now = heldTime(), at = view.xOf(now);
  const a = anchor ?? { t: now, x: at >= 0 && at <= width ? at : width / 2 };
  pps = next;
  for (const el of parts?.origins ?? []) el.style.setProperty('--pps', String(pps));
  resize();
  view.scrollTo(Math.max(0, a.t * pps + PAD + lead - a.x));
  if (last && anchor) last = { ...last, pps, left };
  zoomed.forEach((f) => f());
  updateSpan(true);
}

function resize(): void {
  const p = getProject();
  const wanted = Math.max(width, Math.ceil((p ? projectDuration(p) : 0) * pps + width * 0.6));
  const next = Math.max(Math.min(MAX_WIDTH, wanted), keepWidth);
  if (next === contentWidth || !parts) return;
  contentWidth = next;
  parts.content.style.width = `${next + HEAD}px`;
}

/** Takes over where the browser has scrolled to. */
function read(byHand: boolean): void {
  if (!parts) return;
  const x = parts.scroller.scrollLeft, y = parts.scroller.scrollTop;
  if (x === left && y === top) return;
  left = x;
  top = y;
  moved.forEach((f) => f(byHand));
  updateSpan(false);
}

function measure(): void {
  if (!parts) return;
  const r = parts.scroller.getBoundingClientRect();
  box = { x: r.left, y: r.top };
  const w = Math.max(1, parts.scroller.clientWidth - HEAD), h = Math.max(1, parts.scroller.clientHeight - RULER);
  const changed = w !== width || h !== height;
  width = w;
  height = h;
  setViewHeight(h);
  resize();
  if (changed) { updateSpan(true); zoomed.forEach((f) => f()); }
}

const EXTRA = 600;
let late: ReturnType<typeof setTimeout> | undefined;
/** Items appear before they scroll into sight. While that is still the case nothing needs to happen. */
function updateSpan(scale: boolean): void {
  const a = (left - PAD - lead) / pps, b = a + width / pps, extra = Math.min(EXTRA, width) / pps;
  const covered = span.from <= Math.max(0, a - extra * 0.25) && span.to >= b + extra * 0.25;
  const tooMuch = span.to - span.from > 2.5 * (b - a + 2 * extra);
  if (!covered || tooMuch) { setSpan({ from: Math.max(0, a - extra), to: b + extra }); return; }
  // Small items get more details as they grow. That can wait a moment.
  if (scale) { clearTimeout(late); late = setTimeout(() => setSpan({ ...span }), 90); }
}
function setSpan(next: Span): void {
  clearTimeout(late);
  span = next;
  spans.forEach((f) => f());
}
const onSpan = (fn: () => void) => on(spans, fn);
export const getSpan = (): Span => span;
export const useSpan = (): Span => useSyncExternalStore(onSpan, () => span);

/** Connects the view with its elements. Returns a function that lets go of them. */
export function attachView(next: Parts): () => void {
  parts = next;
  contentWidth = 0;
  left = top = lead = 0;
  for (const el of next.origins) el.style.setProperty('--pps', String(pps));
  measure();
  read(false);
  const watch = new ResizeObserver(measure), off = new AbortController();
  watch.observe(next.scroller);
  next.scroller.addEventListener('scroll', () => read(true), { passive: true, signal: off.signal });
  let project: Project | null = getProject();
  const stop = useEditor.subscribe((s) => {
    if (s.ui.zoom !== pps) applyZoom(s.ui.zoom);
    if (s.project === project) return;
    project = s.project;
    resize();
  });
  return () => { stop(); watch.disconnect(); off.abort(); clearTimeout(late); parts = null; };
}
