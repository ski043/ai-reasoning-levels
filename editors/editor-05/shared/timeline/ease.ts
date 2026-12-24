import type { EaseId, Keyframe, Keyframes } from '../model/types.ts';

const bounceOut = (t: number): number => {
  const n = 7.5625;
  const d = 2.75;
  if (t < 1 / d) return n * t * t;
  if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
  if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
  return n * (t -= 2.625 / d) * t + 0.984375;
};

export const EASES: Record<EaseId, (t: number) => number> = {
  linear: (t) => t,
  hold: (t) => (t >= 1 ? 1 : 0),
  in: (t) => t * t * t,
  out: (t) => 1 - (1 - t) ** 3,
  inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  back: (t) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2,
  bounce: bounceOut,
  expo: (t) => (t >= 1 ? 1 : 1 - 2 ** (-10 * t)),
};

export function ease(id: EaseId | undefined, t: number): number {
  const x = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return (EASES[id ?? 'inOut'] ?? EASES.inOut)(x);
}

/** Value of a keyframed property. Outside the keyframes the nearest one holds. */
export function keyframeValue(frames: Keyframe[], t: number): number {
  const last = frames.length - 1;
  if (t <= frames[0].t) return frames[0].v;
  if (t >= frames[last].t) return frames[last].v;
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = frames[lo];
  const b = frames[hi];
  const span = b.t - a.t;
  return span <= 0 ? b.v : a.v + (b.v - a.v) * ease(a.e, (t - a.t) / span);
}

export function animated(keys: Keyframes | undefined, prop: string, t: number, fallback: number): number {
  const frames = keys?.[prop];
  return frames && frames.length > 0 ? keyframeValue(frames, t) : fallback;
}
