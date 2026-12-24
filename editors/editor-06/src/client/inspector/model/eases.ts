import { ease } from '@shared/timing';
import type { Ease } from '@shared/types';

/** Ways from one keyframe to the next, with names for people. */
export const EASES: { id: Ease; name: string }[] = [
  { id: 'linear', name: 'Steady' }, { id: 'easeInOut', name: 'Smooth' }, { id: 'easeOut', name: 'Slow end' }, { id: 'easeIn', name: 'Slow start' },
  { id: 'hold', name: 'Jump' }, { id: 'backOut', name: 'Overshoot' }, { id: 'elasticOut', name: 'Spring' }, { id: 'bounceOut', name: 'Bounce' },
];

/** The curve as an SVG path in a box; `y` grows downwards, so 0 is at the bottom. */
export function easePath(kind: Ease | undefined, x: number, y: number, w: number, h: number): string {
  if (kind === 'hold') return `M${x} ${y + h}H${x + w}V${y}`;
  const steps = !kind || kind === 'linear' ? 1 : 24;
  return Array.from({ length: steps + 1 }, (_, i) => `${i ? 'L' : 'M'}${(x + (w * i) / steps).toFixed(2)} ${(y + h * (1 - ease(kind, i / steps))).toFixed(2)}`).join('');
}
