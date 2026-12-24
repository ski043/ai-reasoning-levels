import type { Adjustment, Project, Zoom } from '../../../shared/model/types.ts';
import { LARGEST_ZOOM } from '../../../shared/model/schema.ts';
import { clipLength } from '../../../shared/timeline/clip.ts';
import { roundTime } from '../../../shared/timeline/time.ts';
import { newId } from '../lib/id.ts';
import { clamp, round } from '../lib/util.ts';
import { entries, entryOf, isLocked, isUpper, lastEnd, mapItems, onGrid, tidy, type Entry, type Item } from './model.ts';
import { addItem, insertLane, splitItems, type Added } from './ops.ts';
import { withoutKeys } from './ties.ts';

/**
 * Zooms on the timeline. For a while, the camera comes closer to a part of the
 * picture. Zooms that touch each other are one movement from part to part.
 */

/** The part that is wanted: its middle, and its size if it was drawn. In parts of the whole picture. */
export interface Target { x: number; y: number; w?: number; h?: number }
/** What is seen in the picture, with its place there. */
export interface Seen { id: string; cx: number; cy: number; w: number; h: number }

/** Seconds for coming closer and for going back. */
export const COMES = 0.7;
const STAYS = 3.3;
const USUAL = 2;
const EPS = 1e-4;

/** How much larger something is, in words. */
export const timesOf = (by: number): string => `${by >= 9.95 ? by.toFixed(0) : Number(by.toFixed(1))}×`;

export const zoomIn = (e: Entry | undefined): Zoom | undefined => (e?.list === 'adjustments' ? (e.item as Adjustment).zoom : undefined);
const zoomsOf = (p: Project): Entry[] => entries(p).filter((e) => zoomIn(e)).sort((a, b) => a.start - b.start);

/** All of a drawn part can be seen then. */
export function closeUp({ x, y, w, h }: Target): Pick<Zoom, 'x' | 'y' | 'by'> {
  const by = w && h ? clamp(Math.min(1 / w, 1 / h), 1.05, LARGEST_ZOOM) : USUAL;
  const half = 0.5 / by;
  return { x: round(clamp(x, half, 1 - half), 4), y: round(clamp(y, half, 1 - half), 4), by: round(by, 3) };
}

/** The main clip at a time, or everything if there is none. */
function shotAround(p: Project, t: number): { from: number; to: number } {
  const clip = p.clips.find((c) => c.start <= t + EPS && c.start + clipLength(c) > t + EPS);
  return clip ? { from: clip.start, to: onGrid(p, clip.start + clipLength(clip)) } : { from: 0, to: Math.max(lastEnd(p), t + 1) };
}

/**
 * How far up the wanted part reaches: to the highest thing that lies in it or that it lies in. A camera
 * picture in the corner, or a line at the bottom, stays as it is when something else gets closer. What
 * hides or changes a place in the picture has to go along.
 */
function laneBelow(p: Project, seen: readonly Seen[], t: number, { x, y, w = 1 / USUAL, h = 1 / USUAL }: Target): number {
  let top = 0;
  for (const { id, cx, cy, ...box } of seen) {
    const e = entryOf(p, id);
    if (!e || !isUpper(e.row) || e.list === 'adjustments') continue;
    const [dx, dy] = [Math.abs(cx - x), Math.abs(cy - y)];
    if ((dx < box.w / 2 && dy < box.h / 2) || (dx < w / 2 && dy < h / 2)) top = Math.max(top, e.lane);
  }
  for (const e of entries(p)) {
    if (e.list !== 'adjustments' || zoomIn(e) || e.start > t + EPS || e.end <= t + EPS) continue;
    const { region, effects } = e.item as Adjustment;
    if (region || effects?.some((f) => f.area)) top = Math.max(top, e.lane);
  }
  return top;
}

/**
 * The camera is close to a part of the picture at a time. It is on its way there just before,
 * so that everything is large when it matters. If it is close to something else already, it goes
 * on from there. A zoom that has only just begun gets the new part instead.
 */
export function zoomOn(p: Project, seen: readonly Seen[], time: number, target: Target): Added {
  const t = onGrid(p, time);
  const zoom = closeUp(target);
  const shot = shotAround(p, t);
  const all = zoomsOf(p);
  const now = all.filter((e) => e.start <= t + EPS && e.end > t + EPS).at(-1);
  if (now) {
    const { fadeIn = 0, fadeOut } = now.item as Adjustment;
    const aimed = (e: Entry, more: Partial<Adjustment> = {}): Item => {
      const { follow: _follow, ...rest } = withoutKeys(e.item, ['zoom:x', 'zoom:y', 'zoom:by']) as Adjustment;
      return tidy({ ...rest, ...more, zoom: { ...rest.zoom!, ...zoom } });
    };
    if (t < now.start + fadeIn + 0.3) return { project: mapItems(p, new Set([now.id]), (e) => aimed(e)), ids: [now.id] };
    const from = Math.max(onGrid(p, t - COMES), onGrid(p, now.start + fadeIn));
    const { project, ids } = splitItems(p, from, new Set([now.id]));
    // It stays for a while, also if the old one would have ended soon.
    const room = Math.min(shot.to, ...entries(p).filter((e) => e.row === now.row && e.start >= now.end - EPS).map((e) => e.start));
    const end = Math.max(now.end, Math.min(room, onGrid(p, t + STAYS + COMES)));
    return { project: mapItems(project, new Set(ids), (e) => aimed(e, { end, fadeIn: roundTime(t - from), fadeOut: end > now.end + EPS && end < shot.to - EPS ? COMES : fadeOut })), ids };
  }

  // Right after a cut nobody wants to see a movement. The picture is large at once.
  const start = t - shot.from < 0.1 ? shot.from : Math.max(shot.from, onGrid(p, t - COMES));
  let end = onGrid(p, t + STAYS + COMES);
  if (end > shot.to - 1) end = shot.to;
  const add = (q: Project, lane: number, from: number, to: number): Added => {
    const item: Adjustment = { id: newId('j'), start: from, end: to, fadeIn: roundTime(t - from), fadeOut: to > shot.to - EPS ? 0 : COMES, zoom };
    return addItem(q, 'adjustments', item, lane);
  };
  const free = (q: Project, lane: number, from: number, to: number): boolean => !isLocked(q, `v${lane}`) && !entries(q).some((e) => isUpper(e.row) && e.lane === lane && e.start < to - EPS && from < e.end - EPS);

  // Zooms stay together on one track, if nothing lies between them and what they enlarge.
  const below = laneBelow(p, seen, t, target);
  const between = (lane: number): boolean => seen.some(({ id }) => { const e = entryOf(p, id); return !!e && isUpper(e.row) && e.lane > below && e.lane < lane; });
  const nearest = [...all].sort((a, b) => Math.abs(a.start - t) - Math.abs(b.start - t));
  for (const lane of new Set(nearest.map((e) => e.lane))) {
    if (lane <= below || between(lane)) continue;
    const mine = all.filter((e) => e.lane === lane && e.start > shot.from - EPS && e.start < shot.to - EPS);
    const last = mine.filter((e) => e.end <= t + EPS).at(-1);
    const next = mine.find((e) => e.start > t);
    // From a part that was shown just before, the camera goes straight on. And from here to one that is shown soon.
    const straight = last && last.end > start - 1 && last.start + ((last.item as Adjustment).fadeIn ?? 0) + 0.3 < start;
    const q = straight ? mapItems(p, new Set([last.id]), (e) => ({ ...e.item, end: start }) as Item) : p;
    const from = Math.max(start, straight ? 0 : last?.end ?? 0);
    const to = next && next.start < end + 1 ? next.start : end;
    if (free(q, lane, from, to)) return add(q, lane, from, to);
  }
  return add(free(p, below + 1, start, end) ? p : insertLane(p, below + 1), below + 1, start, end);
}
