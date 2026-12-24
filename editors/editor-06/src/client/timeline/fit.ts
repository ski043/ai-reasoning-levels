import { itemsOn } from '../edit/ops';
import type { Project } from '@shared/types';

/** Pixels that something may be moved aside. More, and it would not be where it was dropped. */
export const NEAR = 12;
/**
 * The nearest free place on a track within `reach` seconds, for something that was let go a little over its neighbour.
 * Without one the time stays as it is, and the item goes to a track where it fits.
 */
export function fitInto(p: Project, track: string, without: ReadonlySet<string>, time: number, length: number, reach: number): number {
  const others = itemsOn(p, track).filter((x) => !without.has(x.id));
  let best = time, distance = reach + 1e-6, from = 0;
  for (const to of [...others.map((x) => x.start), Infinity]) {
    if (to - from >= length - 1e-6) {
      const at = Math.min(Math.max(time, from), to - length), d = Math.abs(at - time);
      if (d < distance) { best = at; distance = d; }
    }
    from = others.find((x) => x.start === to)?.end ?? from;
  }
  return best;
}
