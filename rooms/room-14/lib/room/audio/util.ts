/* Small helpers shared by the audio modules. */

export type Samples = Float32Array<ArrayBuffer>;

/** [time in seconds, value] */
export type Point = readonly [number, number];

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const rand = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);
export const midiHz = (note: number): number => 440 * Math.pow(2, (note - 69) / 12);

/** Deterministic random numbers in [0, 1) (mulberry32), for repeatable buffers. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Value of a breakpoint envelope at time t, eased with a raised cosine between points. */
export function valueAt(points: readonly Point[], t: number): number {
  if (t <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [t1, v1] = points[i];
    if (t <= t1) {
      const [t0, v0] = points[i - 1];
      const x = (t - t0) / Math.max(1e-6, t1 - t0);
      return v0 + (v1 - v0) * (0.5 - 0.5 * Math.cos(Math.PI * x));
    }
  }
  return points[points.length - 1][1];
}

/** Samples a function of time into a curve for AudioParam.setValueCurveAtTime. */
export function curve(duration: number, fn: (t: number) => number, rate = 60): Samples {
  const n = Math.max(2, Math.ceil(duration * rate));
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = fn((i / (n - 1)) * duration);
  return out;
}
