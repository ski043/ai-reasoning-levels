// How high every track is and where it lies. Pure, so dragging, drawing and tests agree.
import { useSyncExternalStore } from 'react';
import type { Overlay, Project, TrackMeta } from '@shared/types';
import { trackRows, type TrackRow } from '../edit/ops';
import { getProject } from '../state/store';
import { stored } from '../ui';

export type RowScale = 's' | 'm' | 'l';
/** `slim`: upper tracks that only carry text, shapes and layers. */
const HEIGHTS: Record<RowScale, { main: number; upper: number; slim: number; sound: number }> = {
  s: { main: 54, upper: 34, slim: 24, sound: 34 },
  m: { main: 74, upper: 46, slim: 28, sound: 50 },
  l: { main: 116, upper: 72, slim: 36, sound: 84 },
};
export const MIN_ROW = 22;
export const MAX_ROW = 240;
/** Free space above the first and below the last track: things dropped there get a new track. */
export const ZONE = 18;
const GAP = 2;

export const rowScale = stored<RowScale>('timeline.tracks', 'm');

/** `number`: counted from the main track, so there are no holes in the names when tracks are empty. */
export interface RowBox { key: string; lane: TrackRow['lane']; number: number; top: number; height: number; /** Only text, shapes and layers: nothing to hear. */ silent: boolean; meta: TrackMeta }
export interface Layout {
  rows: RowBox[];
  main: RowBox;
  /** Of everything, at least as high as the window. */
  height: number;
  /** Numbers for tracks that would be added at the top and at the bottom. */
  nextUpper: number; nextSound: number;
}

const isSlim = (row: TrackRow) => row.lane === 'v' && row.items.length > 0 && row.items.every((x) => x.kind === 'title' || (x.item as Overlay).kind !== 'media');

function heightOf(row: TrackRow, scale: RowScale): number {
  if (row.meta.height) return Math.min(MAX_ROW, Math.max(MIN_ROW, row.meta.height));
  const h = HEIGHTS[scale];
  if (row.lane === 'main') return h.main;
  if (row.lane === 'a') return h.sound;
  return isSlim(row) ? h.slim : h.upper;
}

/**
 * The main track keeps its place in the window as long as the others leave it room, so it does not jump when tracks
 * come and go above and below it.
 */
export function layoutRows(p: Project, scale: RowScale, viewHeight: number): Layout {
  const rows = trackRows(p), heights = rows.map((r) => heightOf(r, scale));
  const at = rows.findIndex((r) => r.lane === 'main');
  const sum = (from: number, to: number) => heights.slice(from, to).reduce((a, b) => a + b + GAP, 0);
  const above = sum(0, at), below = sum(at + 1, rows.length), own = heights[at] + GAP;
  const wanted = Math.round((viewHeight - own) * 0.42);
  const mainTop = Math.max(ZONE + above, Math.min(wanted, viewHeight - ZONE - own - below));
  let top = mainTop - above;
  const boxes = rows.map((r, i): RowBox => {
    const box = boxOf(r, top, heights[i]);
    top += heights[i] + GAP;
    return box;
  });
  return { rows: boxes, main: boxes[at], height: Math.max(viewHeight, top + ZONE), ...nextOf(rows) };
}
const boxOf = (r: TrackRow, top: number, height: number): RowBox => ({ key: r.key, lane: r.lane, number: r.number, top, height, silent: isSlim(r), meta: r.meta });
function nextOf(rows: TrackRow[]): Pick<Layout, 'nextUpper' | 'nextSound'> {
  const highest = (lane: 'v' | 'a') => Math.max(0, ...rows.filter((r) => r.lane === lane).map((r) => Number(r.key.slice(1))));
  return { nextUpper: highest('v') + 1, nextSound: highest('a') + 1 };
}

/**
 * The layout while something is dragged: every row stays exactly where it was in `before`, also when it is empty for the
 * moment, or it would run away from the pointer that is aimed at it. New rows share the free space above and below them.
 */
export function layoutAround(p: Project, scale: RowScale, before: Layout): Layout {
  const rows = trackRows(p), now = new Map(rows.map((r) => [r.key, r])), old = new Set(before.rows.map((r) => r.key)), last = before.rows.at(-1)!;
  const stay = before.rows.map((o) => { const r = now.get(o.key); return r ? { ...boxOf(r, o.top, o.height), number: o.number } : o; });
  /** From the inside to the outside. `edge`: where the free space begins, `room`: how much there is. */
  const fresh = (lane: 'v' | 'a', edge: number, room: number): RowBox[] => {
    const list = rows.filter((r) => r.lane === lane && !old.has(r.key)), count = stay.filter((r) => r.lane === lane).length;
    if (lane === 'v') list.reverse();
    let at = edge;
    return list.map((r, i) => {
      const height = Math.max(1, Math.min(heightOf(r, scale), Math.floor(room / list.length) - GAP));
      if (lane === 'v') at -= height + GAP;
      const box = { ...boxOf(r, at, height), number: count + i + 1 };
      if (lane === 'a') at += height + GAP;
      return box;
    });
  };
  const { top } = before.rows[0], bottom = last.top + last.height + GAP;
  return { rows: [...fresh('v', top, top).reverse(), ...stay, ...fresh('a', bottom, before.height - bottom)], main: stay.find((r) => r.lane === 'main')!, height: before.height, ...nextOf(rows) };
}

const same = (a: Layout, b: Layout) => a.height === b.height && a.rows.length === b.rows.length
  && a.rows.every((r, i) => { const o = b.rows[i]; return r.key === o.key && r.top === o.top && r.height === o.height && r.silent === o.silent && r.meta === o.meta && r.number === o.number; });

let viewHeight = 200;
/** The rows as they were when something began to be dragged. */
let kept: Layout | null = null;
let known: { p: Project; scale: RowScale; version: number; layout: Layout } | null = null;
let version = 0;
const listeners = new Set<() => void>();
const changed = () => { version++; listeners.forEach((f) => f()); };

export function setViewHeight(h: number): void {
  if (h === viewHeight) return;
  viewHeight = h;
  changed();
}
/** Call around a drag from track to track. */
export function keepRows(on: boolean): void {
  kept = on ? currentLayout() : null;
  changed();
}

/** The present layout. The object only changes when something in it does. */
export function layoutOf(p: Project): Layout {
  const scale = rowScale.get();
  if (known && known.p === p && known.scale === scale && known.version === version) return known.layout;
  const next = kept ? layoutAround(p, scale, kept) : layoutRows(p, scale, viewHeight);
  known = { p, scale, version, layout: known && same(known.layout, next) ? known.layout : next };
  return known.layout;
}
export const currentLayout = (): Layout | null => { const p = getProject(); return p ? layoutOf(p) : null; };

export function useLayout(p: Project): Layout {
  rowScale.use();
  useSyncExternalStore((fn) => { listeners.add(fn); return () => listeners.delete(fn); }, () => version);
  return layoutOf(p);
}

/** Row at a height in the content, or the free zone above or below all of them. */
export function rowAt(layout: Layout, y: number): RowBox | 'above' | 'below' {
  for (const r of layout.rows) if (y < r.top + r.height + GAP) return y < r.top && r === layout.rows[0] ? 'above' : r;
  return 'below';
}

const LANES = { v: 'Layer', a: 'Sound' };
export const rowName = (r: Pick<TrackRow, 'lane' | 'number' | 'meta'>): string => r.meta.name || (r.lane === 'main' ? 'Main' : `${LANES[r.lane]} ${r.number}`);

/** What part of an item shows its name, its pictures and its sound, from its top. */
export interface Parts { name: number; film: [number, number] | null; wave: [number, number] | null }
const NAME = 15;
const partsKnown = new Map<string, Parts>();
/** The same sizes always give the same object. */
export function partsOf(height: number, hasFilm: boolean, hasWave: boolean): Parts {
  const key = `${height} ${+hasFilm}${+hasWave}`;
  let parts = partsKnown.get(key);
  if (!parts) partsKnown.set(key, (parts = divide(height, hasFilm, hasWave)));
  return parts;
}
function divide(height: number, hasFilm: boolean, hasWave: boolean): Parts {
  const body = height - NAME;
  if ((!hasFilm && !hasWave) || body < 9) return { name: height, film: null, wave: null };
  if (!hasWave) return { name: NAME, film: [NAME, body], wave: null };
  if (!hasFilm) return { name: NAME, film: null, wave: [NAME, body] };
  if (body < 34) return { name: NAME, film: [NAME, body], wave: null };
  const wave = Math.max(15, Math.round(body * 0.4));
  return { name: NAME, film: [NAME, body - wave], wave: [height - wave, wave] };
}
