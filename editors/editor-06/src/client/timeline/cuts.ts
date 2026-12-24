// The cuts of the main track and the transitions on them.
import { itemEnd, itemLength, transitionLength } from '@shared/timing';
import type { Clip, Project, Transition } from '@shared/types';

export interface Cut {
  /** The clip that starts here. */ id: string;
  /** Seconds. */ at: number;
  /** null: the clip starts from black. */ from: Clip | null;
  to: Clip;
  transition: Transition | null;
  /** What the transition covers. */ start: number; end: number;
}

const known = new WeakMap<Clip[], Cut[]>();
/** Starts of clips where a transition is or can be, from left to right. */
export function cutsOf(p: Project): Cut[] {
  const hit = known.get(p.clips);
  if (hit) return hit;
  const sorted = [...p.clips].sort((a, b) => a.start - b.start), out: Cut[] = [];
  sorted.forEach((to, i) => {
    const before = sorted[i - 1], from = before && Math.abs(itemEnd(before) - to.start) < 0.5 / p.fps ? before : null;
    if (!from && !to.transition) return;
    const length = to.transition ? transitionLength(to.transition, from, to) : 0;
    const start = from ? to.start - length / 2 : to.start;
    out.push({ id: to.id, at: to.start, from, to, transition: to.transition ?? null, start, end: start + length });
  });
  known.set(p.clips, out);
  return out;
}

/** Longest transition that fits at a cut. */
export const longestAt = (c: Cut): number => transitionLength({ type: '', duration: Infinity }, c.from, c.to);

/** What only blends the sound: there can be one at every cut, so it stays as small as it is short. */
export const SOUND_ONLY = 'sound';
/** The tile of a transition is at least this wide. Between clips that are not much wider themselves it is only a thin mark. */
export const TILE = 14;
const MARK = 3, NARROW = 44;
/** Part of the main track's height that the tile covers. Below it the edges of the clips can still be reached. */
export const TILE_HEIGHT = 0.6;
export function tileOf(c: Cut, pps: number): { width: number; thin: boolean } {
  const shorter = Math.min(itemLength(c.to), c.from ? itemLength(c.from) : Infinity) * pps, long = (c.end - c.start) * pps;
  const thin = shorter < NARROW || (c.transition?.type === SOUND_ONLY && long < TILE);
  return { width: thin ? MARK : Math.max(TILE, long), thin };
}
/** What a place on the tile does, `x` pixels from its middle: its ends change the length, all between them is the cut. */
export function tileZone(c: Cut, pps: number, x: number): 'start' | 'end' | 'cut' {
  const { width, thin } = tileOf(c, pps), end = Math.min(9, width / 4);
  if (thin || Math.abs(x) < width / 2 - end) return 'cut';
  // From black it always begins with the clip.
  return x > 0 ? 'end' : c.from ? 'start' : 'cut';
}
