import type { Grade } from '../../../shared/model/types.ts';

/** Finds a natural exposure, contrast and white balance for a picture. */

const linear = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const gamma = (v: number): number => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** What the grade shader does to a grey of this brightness. */
function tone(l: number, g: Grade): number {
  let c = gamma(linear(l) * 2 ** ((g.exposure ?? 0) * 2));
  const x = Math.min(1, Math.max(0, c));
  const dark = x * (1 - x) ** 3;
  const bright = x ** 3 * (1 - x);
  c *= Math.max(0, x + (g.shadows ?? 0) * 1.9 * dark + (g.highlights ?? 0) * 1.9 * bright) / Math.max(x, 0.004);
  c += (g.whites ?? 0) * 0.26 * x ** 4 + (g.blacks ?? 0) * 0.2 * (1 - x) ** 4;
  const k = Math.min(1, Math.max(0, c));
  c += (k * k * (3 - 2 * k) - c) * Math.max(0, g.contrast ?? 0) * 0.95;
  return Math.min(1, Math.max(0, c));
}

export function balance(image: ImageData): Grade {
  const { data } = image;
  const levels: number[] = [];
  let r = 0;
  let g = 0;
  let b = 0;
  let weight = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const [x, y, z] = [data[i] / 255, data[i + 1] / 255, data[i + 2] / 255];
    const l = 0.2126 * x + 0.7152 * y + 0.0722 * z;
    levels.push(l);
    // Pale, middle-bright areas say most about the colour of the light.
    const w = Math.max(0, 1 - 2.6 * (Math.max(x, y, z) - Math.min(x, y, z))) * Math.max(0, l * (1 - l) * 4 - 0.1);
    r += linear(x) * w; g += linear(y) * w; b += linear(z) * w;
    weight += w;
  }
  if (levels.length < 16) return {};
  levels.sort((p, q) => p - q);
  const at = (q: number) => levels[Math.min(levels.length - 1, Math.floor(q * levels.length))];
  const [black, low, middle, high, white] = [at(0.005), at(0.25), at(0.5), at(0.75), at(0.99)];

  const cost = (x: Grade): number => {
    const t = (v: number) => tone(v, x);
    return 2.2 * (t(black) - 0.03) ** 2 + 2 * (t(white) - 0.95) ** 2 + 0.9 * (t(middle) - 0.45) ** 2 + 0.35 * (t(low) - 0.24) ** 2 + 0.35 * (t(high) - 0.68) ** 2
      + 0.05 * ((x.exposure ?? 0) ** 2 * 2 + (x.contrast ?? 0) ** 2 + (x.shadows ?? 0) ** 2 + (x.highlights ?? 0) ** 2 + (x.whites ?? 0) ** 2 + (x.blacks ?? 0) ** 2);
  };
  const keys = ['exposure', 'contrast', 'shadows', 'highlights', 'whites', 'blacks'] as const;
  let best: Grade = {};
  let least = cost(best);
  for (let step = 0.24; step > 0.012; step /= 1.7) {
    for (let round = 0; round < 6; round++) {
      let moved = false;
      for (const key of keys) for (const by of [step, -step]) {
        const v = (best[key] ?? 0) + by;
        if (v > 0.6 || v < (key === 'contrast' ? 0 : -0.6)) continue;
        const next = { ...best, [key]: v };
        const c = cost(next);
        if (c < least - 1e-7) { best = next; least = c; moved = true; }
      }
      if (!moved) break;
    }
  }

  if (weight > levels.length * 0.02) {
    const wanted = [g / r, g / b];
    let [temperature, tint, off] = [0, 0, Infinity];
    for (let t = -0.5; t <= 0.5; t += 0.02) for (let m = -0.3; m <= 0.3; m += 0.02) {
      const green = 1 - 0.22 * m + 0.02 * t;
      const d = (Math.log((1 + 0.34 * t + 0.1 * m) / green / wanted[0])) ** 2 + (Math.log((1 - 0.42 * t + 0.1 * m) / green / wanted[1])) ** 2 + 0.02 * (t * t + m * m);
      if (d < off) [temperature, tint, off] = [t, m, d];
    }
    // The light of a scene should still be felt, so only a part is corrected.
    best = { ...best, temperature: temperature * 0.65, tint: tint * 0.65 };
  }
  best.vibrance = 0.12;
  return Object.fromEntries(Object.entries(best).filter(([, v]) => Math.abs(v as number) > 0.01).map(([k, v]) => [k, Math.round((v as number) * 100) / 100]));
}
