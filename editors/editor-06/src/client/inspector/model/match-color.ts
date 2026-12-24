// Brings the colours of one shot close to those of another one: how light, how contrasty, how warm and how colourful it is.
import { adjustFunction, type ColorFn, type Rgb } from '@shared/render/grading';
import type { ColorAdjust } from '@shared/types';

type Key = 'exposure' | 'contrast' | 'temperature' | 'tint' | 'saturation';
/** The sliders that are set, and how far they may go. More than that is another scene, not another camera. */
const SLIDERS: readonly [Key, most: number][] = [['exposure', 60], ['contrast', 60], ['temperature', 100], ['tint', 45], ['saturation', 50]];
/** One number per slider, -1..1. */
type Setting = readonly number[];
const patchOf = (x: Setting): Partial<Record<Key, number>> => Object.fromEntries(SLIDERS.map(([key], i) => [key, x[i] * 100]));

// ---------------------------------------------------------------- what is compared

const linear = (v: number) => (v <= 0 ? 0 : v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
/** Oklab, where equal distances look equally different: lightness, green to red, blue to yellow. */
function lab([r, g, b]: Rgb): Rgb {
  const R = linear(r), G = linear(g), B = linear(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B), m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B), s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

/** So many colours of each shot are compared. */
const COUNT = 220;
const evenly = <T,>(list: readonly T[], n: number): T[] => (list.length <= n ? [...list] : Array.from({ length: n }, (_, i) => list[Math.floor(((i + 0.5) * list.length) / n)]));
/** The lightness that this share of a picture stays below. */
const SHARES = [0.05, 0.2, 0.4, 0.6, 0.8, 0.95];
const spread = (colors: readonly Rgb[]): number[] => { const all = colors.map((c) => c[0]).sort((a, b) => a - b); return SHARES.map((s) => all[Math.floor(s * all.length)]); };

/** Lightness says less about whether two colours belong together than their tint does. */
const LIGHTNESS = 0.5;
const apart = (p: Rgb, q: Rgb) => (LIGHTNESS * (p[0] - q[0])) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
interface Partner { at: number; apart: number }
const partners = (from: readonly Rgb[], among: readonly Rgb[]): Partner[] => from.map((p) => {
  const best = { at: 0, apart: Infinity };
  among.forEach((q, at) => { const d = apart(p, q); if (d < best.apart) { best.at = at; best.apart = d; } });
  return best;
});
/** Colours further apart than this hardly count: what is only in one of the shots says nothing about its camera. */
const NEAR = 0.05 ** 2;
/** What the partners, the spread of the lightness and leaving the sliders alone count for. */
const PARTNERS = Math.sqrt(150 / COUNT), SPREAD = 0.3, REST = 0.05;
/** Up to here a difference in the spread counts fully, beyond less: a bright sky is no reason to darken a face. */
const PLAIN = 0.03;
const eased = (d: number) => (Math.abs(d) <= PLAIN ? d : Math.sign(d) * Math.sqrt(PLAIN * (2 * Math.abs(d) - PLAIN)));

const dot = (a: readonly number[], b: readonly number[]) => { let sum = 0; for (let i = 0; i < a.length; i++) sum += a[i] * b[i]; return sum; };

// ---------------------------------------------------------------- finding the setting

/**
 * Exposure, contrast, warmth, tint and saturation with which `own` looks most like `other`: every colour looks for the
 * most similar one in the other shot and is pulled towards it. Both are colours from a few pictures of a shot, red, green
 * and blue 0..1. `other` is what is seen; `own` still goes through what else is set for it (`now`) and its look (`after`).
 */
export function matchColor(own: readonly Rgb[], other: readonly Rgb[], now: ColorAdjust = {}, after: ColorFn = (c) => c): Pick<ColorAdjust, Key> {
  const mine = evenly(own, COUNT), goal = evenly(other, COUNT).map(lab), aim = spread(goal);
  const seen = (x: Setting): Rgb[] => { const f = adjustFunction({ ...now, ...patchOf(x) }); return mine.map((c) => lab(after(f ? f(c) : c))); };
  const basic = (is: readonly Rgb[], x: Setting) => [...spread(is).map((v, i) => eased(v - aim[i]) * SPREAD), ...x.map((v) => v * REST)];
  const pairs = (is: readonly Rgb[]) => [...partners(is, goal).map((p, i) => ({ mine: i, goal: p.at, apart: p.apart })), ...partners(goal, is).map((p, i) => ({ mine: p.at, goal: i, apart: p.apart }))];

  /** Everything that is wrong with a setting, in one number. */
  const wrong = (x: Setting, paired: boolean) => {
    const is = seen(x), r = basic(is, x);
    return dot(r, r) + (paired ? PARTNERS ** 2 * NEAR * pairs(is).reduce((sum, { apart: d }) => sum + d / (d + NEAR), 0) : 0);
  };
  /** Goes downhill from `x` (Levenberg-Marquardt). With new colours come new partners, so they are looked for at every step. */
  const settle = (x: Setting, paired: boolean): Setting => {
    let left = wrong(x, paired), careful = 0.01;
    for (let turn = 0; turn < 16; turn++) {
      const is = seen(x), held = paired ? pairs(is).map((p) => ({ ...p, pull: (PARTNERS * NEAR) / (p.apart + NEAR) })) : [];
      const parts = (now: readonly Rgb[], y: Setting) => {
        const out = basic(now, y);
        for (const p of held) for (let i = 0; i < 3; i++) out.push(p.pull * (i ? 1 : LIGHTNESS) * (now[p.mine][i] - goal[p.goal][i]));
        return out;
      };
      const r = parts(is, x), slopes = x.map((v, i) => { const y = x.with(i, v + STEP); return parts(seen(y), y).map((m, k) => (m - r[k]) / STEP); });
      const square = slopes.map((a) => slopes.map((b) => dot(a, b))), down = slopes.map((a) => -dot(a, r)), before = left;
      for (; careful < 1000; careful *= 6) {
        const step = solve(square.map((row, i) => row.with(i, row[i] * (1 + careful))), down);
        const next = x.map((v, i) => Math.max(-SLIDERS[i][1], Math.min(SLIDERS[i][1], (v + step[i]) * 100)) / 100), now = wrong(next, paired);
        if (now < left) { x = next; left = now; careful /= 5; break; }
      }
      if (before - left < 1e-6) break;
    }
    return x;
  };
  // A shot that is much darker finds the wrong partners, so its light is brought near first. Where the lightness only
  // differs because something else is in the picture, the way from the untouched shot ends better.
  const zero = SLIDERS.map(() => 0), [a, b] = [settle(zero, true), settle(settle(zero, false), true)];
  const best = patchOf(wrong(a, true) <= wrong(b, true) ? a : b);
  return Object.fromEntries(Object.entries(best).map(([key, v]) => [key, Math.round(v) || undefined]));
}
const STEP = 0.02;

/** Solves a small set of linear equations with a symmetric positive matrix. */
function solve(matrix: readonly number[][], right: readonly number[]): number[] {
  const n = right.length, m = matrix.map((row, i) => [...row, right[i]]), x = Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const f = m[j][i] / m[i][i]; for (let k = i; k <= n; k++) m[j][k] -= f * m[i][k]; }
  for (let i = n - 1; i >= 0; i--) x[i] = (m[i][n] - x.reduce((sum, v, k) => (k > i ? sum + v * m[i][k] : sum), 0)) / m[i][i];
  return x;
}
