// Where things that belong to the clips of the main track go when those come together from two versions: a title stays
// over the picture it was put over, wherever that picture is now.
import { itemLength, localOf, rateValue, sourceAt, speedAt } from '@shared/timing';
import type { Clip, Project } from '@shared/types';
import { usedPart } from './pieces';

/** Seconds that may be lost by rounding to frames. */
const NEAR = 1e-3;

export type Place =
  /** Over (or linked to) a clip, at this second of its file. */
  | { at: 'clip'; id: string; mediaId: string; moment: number; linked: boolean; /** Seconds a change of speed may have rounded away, in the file. */ slack: number; speed: number }
  /** In an empty stretch, `by` seconds after the end of a clip or the beginning. */
  | { at: 'gap'; after: string | null; by: number; /** Length of that clip and of the empty stretch. */ length: number; empty: number; /** The clip behind the stretch, and how far away. */ next?: { id: string; by: number } }
  | { at: 'time'; time: number };

/** The clip of the common version that a clip was cut from, or its own id. */
export type Root = (id: string) => string;
export interface Thing { id: string; start: number; group?: string; pinned?: boolean }

const endOf = (c: Clip) => c.start + itemLength(c);
/** Whether `b` is what is left of `a` after a cut that nobody moved anything into. */
export const goesOn = (a: Clip, b: Clip) => a.mediaId === b.mediaId && Math.abs(b.start - endOf(a)) < NEAR && Math.abs(b.reverse ? usedPart(a)[0] - usedPart(b)[1] : usedPart(b)[0] - usedPart(a)[1]) < NEAR;

/** The main track of one version, for finding out what lies over what. */
export class Ground {
  private readonly clips: Clip[];
  private readonly byGroup = new Map<string, Clip[]>();
  private readonly frame: number;
  constructor(p: Pick<Project, 'clips' | 'fps'>, private readonly root: Root) {
    this.clips = [...p.clips].sort((a, b) => a.start - b.start);
    this.frame = 1 / rateValue(p.fps);
    for (const c of this.clips) if (c.group) this.byGroup.set(c.group, [...(this.byGroup.get(c.group) ?? []), c]);
  }

  /** The last clip that starts at `t` or before. */
  private before(t: number): number {
    let lo = 0, hi = this.clips.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.clips[m].start <= t + NEAR) lo = m + 1; else hi = m; }
    return lo - 1;
  }

  placeOf(x: Thing): Place {
    const end = this.clips.length ? endOf(this.clips[this.clips.length - 1]) : 0;
    const linked = x.group ? this.byGroup.get(x.group)?.reduce((a, b) => (Math.abs(b.start - x.start) < Math.abs(a.start - x.start) ? b : a)) : undefined;
    if (!linked && (x.pinned || x.start >= end - NEAR)) return { at: 'time', time: x.start };
    const i = this.before(x.start), under = this.clips[i], clip = linked && !(under?.group === x.group && endOf(under) > x.start + NEAR) ? linked : under;
    if (!clip || (clip !== linked && endOf(clip) <= x.start + NEAR)) {
      const by = x.start - (clip ? endOf(clip) : 0), next = this.clips[i + 1];
      return { at: 'gap', after: clip?.id ?? null, by, length: clip ? itemLength(clip) : 0, empty: next ? this.gapBefore(next.id) : 0, ...(next ? { next: { id: next.id, by: next.start - x.start } } : {}) };
    }
    const local = x.start - clip.start, speed = speedAt(clip, local);
    return { at: 'clip', id: clip.id, mediaId: clip.mediaId, moment: sourceAt(clip, local), linked: clip === linked, slack: this.frame * speed, speed };
  }

  /** The time of a place, or null when what it refers to is not there any more. `near`: about where it is expected. */
  timeOf(place: Place, near: number): number | null {
    if (place.at === 'time') return place.time;
    const own = this.clips.find((c) => c.id === (place.at === 'clip' ? place.id : place.after));
    if (place.at === 'gap') return place.after === null ? place.by : own ? this.inGap(own, place) : null;
    const root = this.root(place.id), shows = (c: Clip) => (c === own || this.root(c.id) === root) && c.mediaId === place.mediaId && place.moment >= c.in - NEAR && place.moment <= c.out + NEAR;
    const at = (c: Clip) => c.start + localOf(c, place.moment);
    if (own && (place.linked || shows(own))) return at(own);
    const found = this.clips.filter(shows).map(at).sort((a, b) => Math.abs(a - near) - Math.abs(b - near));
    return found[0] ?? null;
  }

  /** Where something goes whose clip or whose moment is not there any more: it stays, but what was removed before it is closed up. */
  beside(x: Thing, now: Ground): number {
    const there = new Map(now.clips.map((c) => [c.id, c])), i = this.before(x.start);
    let k = i;
    while (k >= 0 && !there.has(this.clips[k].id)) k--;
    const from = this.clips[k], next = this.clips.slice(i + 1).find((c) => there.has(c.id));
    if (from && endOf(from) > x.start + NEAR) return there.get(from.id)!.start + x.start - from.start;
    let at = x.start - (from ? endOf(from) : 0), open = next ? now.gapBefore(next.id) - this.gapBefore(next.id) : 0;
    for (const c of this.clips.slice(k + 1, i + 1)) {
      const length = itemLength(c);
      if (endOf(c) > x.start + NEAR) break;
      if (open > length / 2) open -= length; else at -= length;
    }
    return (from ? endOf(now.lastPiece(there.get(from.id)!)) : 0) + Math.max(0, at);
  }
  private lastPiece(c: Clip): Clip {
    let i = this.clips.indexOf(c);
    while (i + 1 < this.clips.length && this.root(this.clips[i + 1].id) === this.root(c.id)) i++;
    return this.clips[i];
  }
  private inGap(own: Clip, place: Place & { at: 'gap' }): number {
    const last = this.lastPiece(own), next = this.clips[this.clips.indexOf(last) + 1], old = place.next && this.clips.find((c) => c.id === place.next!.id);
    // Something was put into the stretch.
    if (old && next !== old && old.start > own.start) return Math.max(endOf(last), old.start - place.next!.by);
    const less = place.length - (endOf(last) - own.start), wider = next ? this.gapBefore(next.id) - place.empty : 0;
    // An edge moved into or out of the stretch, and nothing else moved: this did not either.
    return endOf(last) + Math.max(0, place.by + (less * wider > 0 && Math.abs(wider) >= Math.abs(less) - NEAR ? less : 0));
  }
  private gapBefore(id: string): number {
    const i = this.clips.findIndex((c) => c.id === id);
    return this.clips[i].start - (i ? endOf(this.clips[i - 1]) : 0);
  }
}

/** Whether somebody put it elsewhere, not counting that its clip moved. `steady`: frames that rounding may have moved it over a clip at the same speed. */
export function isSamePlace(a: Place, b: Place, root: Root, steady = 0.3): boolean {
  if (a.at === 'clip' && b.at === 'clip') {
    const slack = Math.abs(a.speed - b.speed) < 1e-6 ? steady : 0.9;
    return root(a.id) === root(b.id) && a.mediaId === b.mediaId && Math.abs(a.moment - b.moment) <= slack * Math.max(a.slack, b.slack);
  }
  if (a.at === 'gap' && b.at === 'gap') return a.after === b.after && Math.abs(a.by - b.by) < NEAR;
  return a.at === 'time' && b.at === 'time' && Math.abs(a.time - b.time) < NEAR;
}
