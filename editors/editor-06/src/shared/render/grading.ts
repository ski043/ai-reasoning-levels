// Colour maths on single values: the adjustment sliders and the blocks looks are made of.
import type { ColorAdjust } from '../types';

export type Rgb = [number, number, number];
export type Point = [x: number, y: number];
/** Works on display-encoded values 0..1. Results outside 0..1 are clipped at the end. */
export type ColorFn = (c: Rgb) => Rgb;

export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const luma = (c: Rgb) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const toLinear = (x: number) => (x <= 0 ? 0 : x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
const toDisplay = (x: number) => (x <= 0 ? 0 : x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055);

// ---------------------------------------------------------------- building blocks

/** Brightness curve that keeps the colour: half added, half multiplied. */
function relight(c: Rgb, from: number, to: number): Rgb {
  const add = to - from, mul = from > 1e-4 ? to / from : 1;
  return c.map((v) => mix(v + add, v * mul, 0.5)) as Rgb;
}

/** S-curve around mid grey for amounts above 0, a flatter line below. */
export function contrast(x: number, amount: number, mid = 0.46): number {
  if (amount <= 0) return mid + (x - mid) * (1 + amount * 0.65);
  const g = 1 + amount * 1.3, v = clamp01(x);
  return v < mid ? mid * (v / mid) ** g : 1 - (1 - mid) * ((1 - v) / (1 - mid)) ** g;
}

/** Smooth curve through the points that never overshoots. */
export function curveThrough(points: readonly Point[]): (x: number) => number {
  const n = points.length, slope: number[] = [], tangent: number[] = [];
  for (let i = 0; i < n - 1; i++) slope.push((points[i + 1][1] - points[i][1]) / (points[i + 1][0] - points[i][0]));
  for (let i = 0; i < n; i++) {
    const a = slope[Math.max(0, i - 1)], b = slope[Math.min(n - 2, i)];
    tangent.push(a * b <= 0 ? 0 : (2 * a * b) / (a + b));
  }
  return (x) => {
    if (x <= points[0][0]) return points[0][1];
    if (x >= points[n - 1][0]) return points[n - 1][1];
    let i = 0;
    while (x > points[i + 1][0]) i++;
    const h = points[i + 1][0] - points[i][0], t = (x - points[i][0]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * points[i][1] + (t3 - 2 * t2 + t) * h * tangent[i] + (3 * t2 - 2 * t3) * points[i + 1][1] + (t3 - t2) * h * tangent[i + 1];
  };
}

const saturate = (c: Rgb, s: number): Rgb => { const l = luma(c); return c.map((v) => l + (v - l) * s) as Rgb; };

/** Turns all hues by an angle in degrees; greys and brightness stay. */
export function rotateHue([r, g, b]: Rgb, degrees: number): Rgb {
  const a = (degrees * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const y = 0.299 * r + 0.587 * g + 0.114 * b, i = 0.596 * r - 0.274 * g - 0.322 * b, q = 0.211 * r - 0.523 * g + 0.312 * b;
  const i2 = i * cos - q * sin, q2 = i * sin + q * cos;
  return [y + 0.956 * i2 + 0.621 * q2, y - 0.272 * i2 - 0.647 * q2, y - 1.106 * i2 + 1.703 * q2];
}

/** Warmth and tint as light: channel gains in linear light that keep a grey card equally bright. */
function balance([r, g, b]: Rgb, warm: number, magenta: number): Rgb {
  const k = [2 ** (warm * 0.42 + magenta * 0.16), 2 ** (-magenta * 0.3), 2 ** (-warm * 0.62 + magenta * 0.16)];
  const n = 1 / (0.2126 * k[0] + 0.7152 * k[1] + 0.0722 * k[2]);
  return [r * k[0] * n, g * k[1] * n, b * k[2] * n];
}

/** Brings values up to `peak` back below 1 with a soft shoulder that starts at `knee`. */
function shoulder(x: number, peak: number, knee = 0.6): number {
  if (peak <= 1 || x <= knee) return x;
  const t = Math.min(1, (x - knee) / (peak - knee));
  return knee + (1 - knee) * (1 - (1 - t) ** ((peak - knee) / (1 - knee)));
}

/** Tone curves: the one for all colours first, then those for red, green and blue. null when none changes anything. */
function toneCurves(curves: ColorAdjust['curves']): ColorFn | null {
  const of = (points: Point[] | undefined) => (points && points.length > 1 && points.some(([x, y]) => x !== y) ? curveThrough(points) : null);
  const all = of(curves?.rgb), each = [of(curves?.r), of(curves?.g), of(curves?.b)];
  if (!all && !each.some((f) => f)) return null;
  return (c) => c.map((v, i) => { const x = all ? all(clamp01(v)) : v; return each[i]?.(clamp01(x)) ?? x; }) as Rgb;
}

/** The adjustment sliders as a function, or null when nothing is changed. */
export function adjustFunction(a: ColorAdjust | undefined): ColorFn | null {
  if (!a) return null;
  const n = (v: number | undefined, limit = 100) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(-limit, Math.min(limit, v)) / 100 : 0);
  const exposure = n(a.exposure), con = n(a.contrast), hi = n(a.highlights), sh = n(a.shadows), wh = n(a.whites), bl = n(a.blacks);
  const warm = n(a.temperature), tint = n(a.tint), sat = n(a.saturation), vib = n(a.vibrance), hue = n(a.hue, 180) * 100, fade = Math.max(0, n(a.fade));
  const wheel = (w: Rgb | undefined): Rgb | null => (w && w.some((v) => v) ? (w.map((v) => Math.max(-1, Math.min(1, v || 0))) as Rgb) : null);
  const lift = wheel(a.lift), gamma = wheel(a.gamma), gain = wheel(a.gain), curves = toneCurves(a.curves);
  if (![exposure, con, hi, sh, wh, bl, warm, tint, sat, vib, hue, fade].some((v) => v) && !lift && !gamma && !gain && !curves) return null;
  const stops = 2 ** (exposure * 2.5);
  return (input) => {
    let c = input;
    if (exposure || warm || tint) {
      let l = c.map((v) => toLinear(v) * stops) as Rgb;
      if (warm || tint) l = balance(l, warm, tint);
      c = l.map((v) => toDisplay(shoulder(v, stops))) as Rgb;
    }
    if (hi || sh || wh || bl) {
      const y = clamp01(luma(c));
      const to = y + sh * 1.9 * y * (1 - y) ** 3 + hi * 1.9 * y ** 3 * (1 - y) + wh * 0.22 * y ** 3 + bl * 0.16 * (1 - y) ** 3;
      c = relight(c, y, to);
    }
    if (con) c = c.map((v) => contrast(v, con)) as Rgb;
    if (curves) c = curves(c);
    if (lift || gamma || gain) {
      c = c.map((v, i) => {
        let x = v * (1 + (gain ? gain[i] * 0.5 : 0));
        if (lift) x += lift[i] * 0.25 * (1 - x);
        if (gamma) x = Math.max(0, x) ** (2 ** (-gamma[i] * 0.8));
        return x;
      }) as Rgb;
    }
    if (hue) c = rotateHue(c, hue);
    if (sat || vib) {
      const top = Math.max(...c), low = Math.min(...c), now = top > 1e-4 ? (top - low) / top : 0;
      c = saturate(c, Math.max(0, (1 + (sat > 0 ? sat * 1.2 : sat)) * (1 + vib * 0.9 * (1 - clamp01(now)))));
    }
    if (fade) c = c.map((v) => mix(v, 0.11 + v * 0.8, fade)) as Rgb;
    return c;
  };
}
