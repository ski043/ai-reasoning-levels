import type { Visual } from '../../../shared/types.ts';
import { placementAt } from '../../../shared/timeline.ts';

/**
 * Sets position, scale and so on. If the item is animated, the value goes into a
 * keyframe at the current moment; otherwise it applies to the whole item.
 */
export function setPlacement(it: Visual, local: number, values: Record<string, number>, fps: number) {
  if (!it.keyframes?.length) {
    Object.assign(it, values);
    return;
  }
  const near = it.keyframes.find((k) => Math.abs(k.t - local) < 1 / fps);
  if (near) Object.assign(near, values);
  else {
    it.keyframes.push({ t: local, ...placementAt(it, local), ...values });
    it.keyframes.sort((a, b) => a.t - b.t);
  }
}
