// What a place on an item is for: its edges, the cut to its neighbour, fades, the volume line, a keyframe, or the item.
import { itemsOn, type Placed } from '../edit/ops';
import { timeToFrame } from '@shared/timing';
import type { Clip, Keyframe, Project } from '@shared/types';
import { hasFilm, mediaOf, soundOf } from './facts';
import { volumeNow, volumeY } from './draw-item';
import { partsOf, type RowBox } from './layout';

export type Zone =
  | { part: 'body' }
  | { part: 'start' | 'end' }
  /** The cut between this item and the one before; `later` starts there. */
  | { part: 'cut'; later: string }
  | { part: 'fadeIn' | 'fadeOut' }
  | { part: 'volume' }
  | { part: 'volumeKey'; key: Keyframe };

/** Pixels. */
const EDGE = 8, CUT = 3, FADE = 7, LINE = 4, DOT = 6;
/** Fade handles stand this far from the edge at least, so both can be grabbed. */
export const FADE_INSET = 13;

export interface Placing { x: number; y: number; width: number; pps: number }

/** The item that touches this one at its start or end, on the same track. */
export function neighbour(p: Project, x: Placed, side: 'start' | 'end'): Placed | undefined {
  const at = timeToFrame(side === 'start' ? x.start : x.end, p.fps);
  return itemsOn(p, x.track).find((o) => o.id !== x.id && timeToFrame(side === 'start' ? o.end : o.start, p.fps) === at);
}

/** `at`: the pointer in pixels from the item's top left corner. */
export function zoneOf(p: Project, x: Placed, row: Pick<RowBox, 'height'>, at: Placing, joined: { in: boolean; out: boolean } = { in: false, out: false }): Zone {
  const { width, pps } = at, item = x.item as Clip, media = mediaOf(item), sound = soundOf(item, media) === 'on';
  const parts = partsOf(row.height, hasFilm(x.kind, media), sound), wide = width >= 70;
  // The middle of a cut moves the cut; next to it one of the two edges.
  if (at.x <= CUT || at.x >= width - CUT) {
    const side = at.x <= CUT ? 'start' : 'end', other = width >= 6 && neighbour(p, x, side);
    if (other) return { part: 'cut', later: side === 'start' ? x.id : other.id };
  }
  const edge = Math.min(EDGE, width / 4);
  if (wide) {
    const body = parts.film ?? parts.wave, y = (body ? parts.name : 0) + 6, length = width / pps;
    const near = (px: number) => Math.hypot(at.x - px, at.y - y) <= FADE;
    if (!joined.in && near(Math.max(FADE_INSET, item.fadeIn * pps)) && at.x > 5) return { part: 'fadeIn' };
    if (!joined.out && near(Math.min(width - FADE_INSET, (length - item.fadeOut) * pps)) && at.x < width - 5) return { part: 'fadeOut' };
  }
  if (parts.wave) {
    const zone = parts.wave;
    const key = item.keyframes?.volume?.find((k) => Math.hypot(at.x - k.t * pps, at.y - volumeY(zone, k.v)) <= DOT);
    if (key) return { part: 'volumeKey', key };
    if (at.x > edge && at.x < width - edge && width >= 34 && Math.abs(at.y - volumeY(zone, volumeNow(item, at.x / pps))) <= LINE) return { part: 'volume' };
  }
  if (at.x < edge) return { part: 'start' };
  if (at.x > width - edge) return { part: 'end' };
  return { part: 'body' };
}
