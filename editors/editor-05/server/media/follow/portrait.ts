import { copyFor, front, invert, read, WAYS, type Box, type Picture, type Spot } from './picture.ts';

export const PARTS = 4;
export const ALL = PARTS * PARTS;

/** What a comparison found. */
export interface Match {
  spot: Spot;
  /** How much the parts that can be seen look the same, -1..1. */
  like: number;
  /** Parts that look the same, and how much of the thing they are (0..1). */
  parts: Uint8Array;
  open: number;
}

/**
 * One picture of the thing, prepared so that others can be laid over it exactly. It is compared in
 * parts, because something may stand in front of it.
 */
export class Portrait {
  private readonly nx: number;
  private readonly ny: number;
  private readonly box: Box;
  private readonly weight: Float32Array;
  private readonly part: Uint8Array;
  private readonly want: Float32Array;
  private readonly dome: Float32Array;
  /** How every value changes in each of the ways, and the squares of that for every part. */
  private readonly slope: Float32Array;
  private readonly squares = new Float64Array(ALL * WAYS * WAYS);
  /** Sums of weight, value and squared value. */
  private readonly sums = new Float64Array(ALL * 3);
  private readonly spread: number;
  private readonly now: Float32Array;
  /** How far the middle had moved against the edge in the last picture. */
  private bend = [0, 0];

  constructor(picture: Picture, at: Spot, box: Box) {
    this.box = box;
    const shape = Math.sqrt(Math.min(6, Math.max(1 / 6, box.w / box.h)));
    const [nx, ny] = [PARTS * Math.max(3, Math.round((10 * shape))), PARTS * Math.max(3, Math.round(10 / shape))];
    this.nx = nx;
    this.ny = ny;
    const n = nx * ny;
    this.now = new Float32Array(n);
    const want = (this.want = new Float32Array(n));
    this.part = Uint8Array.from({ length: n }, (_, i) => Math.floor((((i / nx) | 0) / ny) * PARTS) * PARTS + Math.floor(((i % nx) / nx) * PARTS));
    const place = (i: number): [number, number] => [(((i % nx) + 0.5) / nx) * 2 - 1, ((((i / nx) | 0) + 0.5) / ny) * 2 - 1];
    this.dome = Float32Array.from({ length: n }, (_, i) => front(...place(i)));
    // The corners of the box mostly show what is behind.
    const weight = (this.weight = Float32Array.from({ length: n }, (_, i) => { const [u, v] = place(i); return Math.max(0, 1 - (u * u + v * v) ** 2); }));
    this.take(picture, at, this.bend, want);
    this.slope = new Float32Array(n * WAYS);
    const [dx, dy] = [box.w / nx, box.h / ny];
    for (let y = 0, i = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++, i++) {
        const gx = (want[y * nx + Math.min(nx - 1, x + 1)] - want[y * nx + Math.max(0, x - 1)]) / (dx * (x > 0 && x < nx - 1 ? 2 : 1));
        const gy = (want[Math.min(ny - 1, y + 1) * nx + x] - want[Math.max(0, y - 1) * nx + x]) / (dy * (y > 0 && y < ny - 1 ? 2 : 1));
        const [px, py] = [(x + 0.5 - nx / 2) * dx, (y + 0.5 - ny / 2) * dy];
        const s = [gx, gy, gx * px + gy * py, gy * px - gx * py, gx * this.dome[i], gy * this.dome[i]];
        const p = this.part[i];
        for (let j = 0; j < WAYS; j++) {
          this.slope[i * WAYS + j] = s[j];
          for (let k = 0; k < WAYS; k++) this.squares[(p * WAYS + j) * WAYS + k] += weight[i] * s[j] * s[k];
        }
        this.sums[p * 3] += weight[i];
        this.sums[p * 3 + 1] += weight[i] * want[i];
        this.sums[p * 3 + 2] += weight[i] * want[i] * want[i];
      }
    }
    this.spread = this.overall(new Uint8Array(ALL).fill(1)).spread;
  }

  private take(picture: Picture, at: Spot, bend: readonly number[], out: Float32Array): void {
    const { nx, ny, box, dome } = this;
    const [dx, dy] = [box.w / nx, box.h / ny];
    const { level, k } = copyFor(picture, at.size * Math.sqrt(dx * dy));
    const [cos, sin] = [Math.cos(at.turn) * at.size * k, Math.sin(at.turn) * at.size * k];
    const [cx, cy] = [(at.x + 0.5) * k - 0.5, (at.y + 0.5) * k - 0.5];
    for (let y = 0, i = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++, i++) {
        const px = (x + 0.5 - nx / 2) * dx + bend[0] * dome[i];
        const py = (y + 0.5 - ny / 2) * dy + bend[1] * dome[i];
        out[i] = read(level, cx + px * cos - py * sin, cy + px * sin + py * cos);
      }
    }
  }

  /** Brightness and contrast of the portrait in some of its parts. */
  private overall(parts: Uint8Array): { sum: number; mean: number; spread: number } {
    let [sum, first, second] = [0, 0, 0];
    for (let p = 0; p < ALL; p++) if (parts[p]) { sum += this.sums[p * 3]; first += this.sums[p * 3 + 1]; second += this.sums[p * 3 + 2]; }
    const mean = first / sum;
    return { sum, mean, spread: Math.sqrt(Math.max(0, second / sum - mean * mean)) };
  }

  /** Moves a spot until it shows the same. `parts` are the ones that could be seen last. */
  match(picture: Picture, from: Spot, parts: Uint8Array, flat: boolean): Match | null {
    if (this.spread < 1.5) return null;
    if (flat) this.bend = [0, 0];
    let use = parts;
    let spot = from;
    for (let pass = 0; ; pass++) {
      const found = this.lay(picture, spot, from, use, flat);
      if (!found) { this.bend = [0, 0]; return null; }
      const more = found.parts.some((v, i) => v !== use[i]);
      if (!more || pass === 2 || found.open < 0.25) return found;
      use = found.parts;
      spot = found.spot;
    }
  }

  private lay(picture: Picture, start: Spot, from: Spot, use: Uint8Array, flat: boolean): Match | null {
    const { slope, squares, want, weight, now, box, part, sums, bend } = this;
    const mine = this.overall(use);
    const h = new Float64Array(WAYS * WAYS);
    for (let p = 0; p < ALL; p++) if (use[p]) for (let k = 0; k < h.length; k++) h[k] += squares[p * h.length + k];
    // It is more likely that something moves than that it turns to the side.
    const stiff = [4, 5].map((k) => h[k * (WAYS + 1)] * (flat ? 1e6 : 0.03));
    h[4 * WAYS + 4] += stiff[0];
    h[5 * WAYS + 5] += stiff[1];
    const inverse = mine.spread < 1 ? null : invert(h, WAYS);
    if (!inverse) return null;
    const spot = { ...start };
    const side = Math.sqrt(box.w * box.h);
    const most = this.spread * 0.8;
    const b = new Float64Array(WAYS);
    const p = new Float64Array(WAYS);
    let [gain, lift] = [1, 0];
    for (let turn = 0; ; turn++) {
      this.take(picture, spot, bend, now);
      // Brightness and contrast do not matter.
      let [first, second] = [0, 0];
      for (let i = 0; i < now.length; i++) if (use[part[i]]) { const v = weight[i] * now[i]; first += v; second += v * now[i]; }
      const mean = first / mine.sum;
      gain = Math.min(4, Math.max(0.25, mine.spread / Math.max(0.1, Math.sqrt(Math.max(0, second / mine.sum - mean * mean)))));
      lift = mine.mean - mean * gain;
      if (turn === 10) break;
      b.fill(0);
      for (let i = 0; i < now.length; i++) {
        if (!use[part[i]]) continue;
        const d = now[i] * gain + lift - want[i];
        const e = weight[i] * (d > most ? most : d < -most ? -most : d);
        for (let k = 0, at = i * WAYS; k < WAYS; k++) b[k] += e * slope[at + k];
      }
      b[4] += stiff[0] * bend[0];
      b[5] += stiff[1] * bend[1];
      for (let j = 0; j < WAYS; j++) { p[j] = 0; for (let k = 0; k < WAYS; k++) p[j] += b[k] * inverse[j * WAYS + k]; }
      const [cos, sin] = [Math.cos(spot.turn) * spot.size, Math.sin(spot.turn) * spot.size];
      spot.x -= p[0] * cos - p[1] * sin;
      spot.y -= p[0] * sin + p[1] * cos;
      spot.size *= Math.exp(-Math.max(-0.1, Math.min(0.1, p[2])));
      spot.turn -= Math.max(-0.1, Math.min(0.1, p[3]));
      bend[0] = Math.max(-side * 0.35, Math.min(side * 0.35, bend[0] - p[4]));
      bend[1] = Math.max(-side * 0.35, Math.min(side * 0.35, bend[1] - p[5]));
      if (Math.hypot(spot.x - from.x, spot.y - from.y) > side * from.size * 0.3) return null;
      if (Math.hypot(p[0], p[1]) + Math.hypot(p[4], p[5]) < 0.02 && Math.abs(p[2]) * side < 0.02 && Math.abs(p[3]) * side < 0.02) turn = 9;
    }
    const errors = new Float64Array(ALL);
    for (let i = 0; i < now.length; i++) errors[part[i]] += weight[i] * (now[i] * gain + lift - want[i]) ** 2;
    const parts = new Uint8Array(ALL);
    let [open, whole, wrong] = [0, 0, 0];
    for (let q = 0; q < ALL; q++) {
      const w = sums[q * 3];
      whole += w;
      if (errors[q] > 0.55 * w * this.spread ** 2) continue;
      parts[q] = 1;
      open += w;
      wrong += errors[q];
    }
    return { spot, parts, open: open / whole, like: open > 0 ? 1 - wrong / (2 * open * this.spread ** 2) : 0 };
  }
}

/** The one of two matches that tells more. */
export const better = (a: Match | null, b: Match | null): Match | null => (!a || (b && b.like * b.open > a.like * a.open + 0.05) ? b : a);
