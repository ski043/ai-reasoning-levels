import { copyFor, read, type Box, type Picture, type Spot } from './picture.ts';

const CELLS = 32;
const CELL = 4;
const GRID = CELLS * CELL;
const BINS = 9;
const CHANNELS = BINS + 3;
const COUNT = CELLS * CELLS;

/** Fourier transform of a square with 32 × 32 values, in place. */
const transform = (() => {
  const bits = Math.log2(CELLS);
  const order = Uint8Array.from({ length: CELLS }, (_, i) => { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); return r; });
  const cos = Float64Array.from({ length: CELLS / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / CELLS));
  const sin = Float64Array.from({ length: CELLS / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / CELLS));
  const [lr, li] = [new Float64Array(CELLS), new Float64Array(CELLS)];
  const line = (re: Float64Array, im: Float64Array, at: number, step: number, sign: number) => {
    for (let i = 0; i < CELLS; i++) { lr[order[i]] = re[at + i * step]; li[order[i]] = im[at + i * step]; }
    for (let size = 2; size <= CELLS; size *= 2) {
      const half = size / 2;
      const jump = CELLS / size;
      for (let from = 0; from < CELLS; from += size) {
        for (let k = 0; k < half; k++) {
          const c = cos[k * jump];
          const s = sign * sin[k * jump];
          const [p, q] = [from + k, from + k + half];
          const tr = lr[q] * c - li[q] * s;
          const ti = lr[q] * s + li[q] * c;
          lr[q] = lr[p] - tr; li[q] = li[p] - ti;
          lr[p] += tr; li[p] += ti;
        }
      }
    }
    for (let i = 0; i < CELLS; i++) { re[at + i * step] = lr[i]; im[at + i * step] = li[i]; }
  };
  return (re: Float64Array, im: Float64Array, back = false): void => {
    const sign = back ? 1 : -1;
    for (let y = 0; y < CELLS; y++) line(re, im, y * CELLS, 1, sign);
    for (let x = 0; x < CELLS; x++) line(re, im, x, CELLS, sign);
    if (back) for (let i = 0; i < COUNT; i++) { re[i] /= COUNT; im[i] /= COUNT; }
  };
})();

interface Wave { re: Float64Array; im: Float64Array }
const wave = (): Wave => ({ re: new Float64Array(COUNT), im: new Float64Array(COUNT) });

/** Soft edge, so that the border of the area does not count as a feature. */
const HANN = Float64Array.from({ length: COUNT }, (_, i) => {
  const at = (k: number) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (k + 0.5)) / CELLS);
  return at(i % CELLS) * at((i / CELLS) | 0);
});

interface Memory { known: Wave[]; power: Float64Array; floor: number }
const memory = (): Memory => ({ known: Array.from({ length: CHANNELS }, wave), power: new Float64Array(COUNT), floor: 0 });

/**
 * How a thing and its surroundings look: directions of edges, brightness and colour. This finds it
 * again after a quick movement, and tells when it cannot be seen.
 */
export class Appearance {
  /** Pixels per cell while the size is 1. */
  private readonly cell: number;
  /** Size of the thing in cells. */
  private readonly extent: number;
  private readonly aim = wave();
  /** What it looked like lately, and what it looked like in the beginning. */
  private readonly lately = memory();
  private readonly first = memory();
  private readonly seen = Array.from({ length: CHANNELS }, wave);
  private readonly gray = new Float32Array((GRID + 2) * (GRID + 2));
  private readonly bins = new Float64Array(COUNT * BINS);
  private readonly energy = new Float64Array(COUNT);
  private readonly answer = wave();
  private last = '';

  constructor(box: Box) {
    const side = Math.sqrt(box.w * box.h);
    const reach = Math.max(2.3 * side, 1.35 * Math.max(box.w, box.h));
    this.cell = reach / CELLS;
    this.extent = side / this.cell;
    const sigma = Math.max(0.8, this.extent * 0.085);
    for (let i = 0; i < COUNT; i++) this.aim.re[i] = Math.exp(-(((i % CELLS) - CELLS / 2) ** 2 + (((i / CELLS) | 0) - CELLS / 2) ** 2) / (2 * sigma * sigma));
    transform(this.aim.re, this.aim.im);
  }

  /** Directions of edges, brightness and colour in every cell, as waves. */
  private look(picture: Picture, at: Spot): void {
    const { gray, bins, energy, seen } = this;
    const key = `${picture.number} ${at.x} ${at.y} ${at.size} ${at.turn}`;
    if (key === this.last) return;
    this.last = key;
    const step = (this.cell * at.size) / CELL;
    const side = GRID + 2;
    const { level, k: small } = copyFor(picture, step);
    const [cos, sin] = [Math.cos(at.turn) * step * small, Math.sin(at.turn) * step * small];
    for (let y = 0, i = 0; y < side; y++) {
      let px = (at.x + 0.5) * small - 0.5 - (cos + sin * (2 * y - side + 1) / (side - 1)) * (side - 1) / 2;
      let py = (at.y + 0.5) * small - 0.5 - (sin - cos * (2 * y - side + 1) / (side - 1)) * (side - 1) / 2;
      for (let x = 0; x < side; x++, i++, px += cos, py += sin) gray[i] = read(level, px, py);
    }
    bins.fill(0);
    for (let y = 0; y < GRID; y++) {
      const fy = (y + 0.5) / CELL - 0.5;
      const cy = Math.floor(fy);
      const wy = fy - cy;
      for (let x = 0; x < GRID; x++) {
        const i = (y + 1) * side + x + 1;
        const gx = gray[i + 1] - gray[i - 1];
        const gy = gray[i + side] - gray[i - side];
        const strength = Math.sqrt(gx * gx + gy * gy);
        if (strength < 0.5) continue;
        let angle = Math.atan2(gy, gx);
        if (angle < 0) angle += Math.PI;
        const f = (angle / Math.PI) * BINS;
        const b0 = Math.floor(f) % BINS;
        const b1 = (b0 + 1) % BINS;
        const wb = f - Math.floor(f);
        const fx = (x + 0.5) / CELL - 0.5;
        const cx = Math.floor(fx);
        const wx = fx - cx;
        for (let j = 0; j < 2; j++) {
          const row = cy + j;
          if (row < 0 || row >= CELLS) continue;
          const vy = strength * (j ? wy : 1 - wy);
          for (let k = 0; k < 2; k++) {
            const column = cx + k;
            if (column < 0 || column >= CELLS) continue;
            const v = vy * (k ? wx : 1 - wx);
            const at0 = (row * CELLS + column) * BINS;
            bins[at0 + b0] += v * (1 - wb);
            bins[at0 + b1] += v * wb;
          }
        }
      }
    }
    for (let i = 0; i < COUNT; i++) { let e = 0; for (let b = 0; b < BINS; b++) e += bins[i * BINS + b] ** 2; energy[i] = e; }
    const e = (x: number, y: number) => energy[Math.min(CELLS - 1, Math.max(0, y)) * CELLS + Math.min(CELLS - 1, Math.max(0, x))];
    let mean = 0;
    for (let i = 0; i < gray.length; i++) mean += gray[i];
    mean /= gray.length;
    const wide = this.cell * at.size;
    const [ax, ay] = [Math.cos(at.turn) * wide, Math.sin(at.turn) * wide];
    const colour = { w: picture.width >> 1, h: picture.height >> 1, v: picture.u };
    for (let y = 0, i = 0; y < CELLS; y++) {
      for (let x = 0; x < CELLS; x++, i++) {
        // Compared with the cells around it, so that light and shadow count less.
        const block = (dx: number, dy: number) => 1 / Math.sqrt(e(x, y) + e(x + dx, y) + e(x, y + dy) + e(x + dx, y + dy) + 400);
        const n = [block(-1, -1), block(1, -1), block(-1, 1), block(1, 1)];
        const soft = HANN[i];
        for (let b = 0; b < BINS; b++) {
          const v = bins[i * BINS + b];
          seen[b].re[i] = 0.5 * (Math.min(0.2, v * n[0]) + Math.min(0.2, v * n[1]) + Math.min(0.2, v * n[2]) + Math.min(0.2, v * n[3])) * soft;
        }
        let light = 0;
        for (let j = 0; j < CELL; j++) for (let k = 0; k < CELL; k++) light += gray[(y * CELL + j + 1) * side + x * CELL + k + 1];
        seen[BINS].re[i] = ((light / (CELL * CELL) - mean) / 255) * 0.8 * soft;
        const [ox, oy] = [x - CELLS / 2 + 0.5, y - CELLS / 2 + 0.5];
        const [px, py] = [(at.x + ax * ox - ay * oy + 0.5) / 2 - 0.5, (at.y + ay * ox + ax * oy + 0.5) / 2 - 0.5];
        colour.v = picture.u;
        seen[BINS + 1].re[i] = ((read(colour, px, py) - 128) / 128) * soft;
        colour.v = picture.v;
        seen[BINS + 2].re[i] = ((read(colour, px, py) - 128) / 128) * soft;
      }
    }
    // Two real pictures fit into one complex transform.
    for (let c = 0; c < CHANNELS; c += 2) {
      const [p, q] = [seen[c], seen[c + 1]];
      p.im.set(q.re);
      transform(p.re, p.im);
      for (let y = 0; y < CELLS; y++) {
        for (let x = 0; x < CELLS; x++) {
          const i = y * CELLS + x;
          const j = ((CELLS - y) % CELLS) * CELLS + ((CELLS - x) % CELLS);
          if (j < i) continue;
          const [ar, ai, br, bi] = [p.re[i], p.im[i], p.re[j], p.im[j]];
          p.re[i] = (ar + br) / 2; p.im[i] = (ai - bi) / 2;
          p.re[j] = p.re[i]; p.im[j] = -p.im[i];
          q.re[i] = (ai + bi) / 2; q.im[i] = (br - ar) / 2;
          q.re[j] = q.re[i]; q.im[j] = -q.im[i];
        }
      }
    }
  }

  /** Remembers how it looks at this spot. */
  learn(picture: Picture, at: Spot, rate: number, slow = rate): void {
    this.look(picture, at);
    const { aim, seen } = this;
    for (const [m, r] of [[this.lately, rate], [this.first, slow]] as const) {
      const { known, power } = m;
      for (let i = 0; i < COUNT; i++) power[i] *= 1 - r;
      for (let c = 0; c < CHANNELS; c++) {
        const [k, s] = [known[c], seen[c]];
        for (let i = 0; i < COUNT; i++) {
          k.re[i] = (1 - r) * k.re[i] + r * (aim.re[i] * s.re[i] + aim.im[i] * s.im[i]);
          k.im[i] = (1 - r) * k.im[i] + r * (aim.re[i] * s.im[i] - aim.im[i] * s.re[i]);
          power[i] += r * (s.re[i] ** 2 + s.im[i] ** 2);
        }
      }
      let sum = 0;
      for (let i = 0; i < COUNT; i++) sum += power[i];
      m.floor = (sum / COUNT) * 0.06;
    }
  }

  /**
   * Corrects size and turn of a spot with the first look of the thing. This is not exact, but it
   * never drifts away, whatever the thing does.
   */
  anchor(picture: Picture, at: Spot): Spot {
    const middle = this.find(picture, at, this.first).like;
    const best = (way: (by: number) => Spot, step: number): number => {
      const [l, r] = [this.find(picture, way(-step), this.first).like, this.find(picture, way(step), this.first).like];
      const top = Math.max(l, middle, r);
      if (top < 0.12) return 0;
      const d = l + r - 2 * middle;
      return d < -0.01 * top ? Math.max(-1, Math.min(1, (l - r) / (2 * d))) * step : l > r ? -step : step;
    };
    const turn = best((by) => ({ ...at, turn: at.turn + by }), 0.12);
    const size = best((by) => ({ ...at, size: at.size * Math.exp(by) }), 0.08);
    return { ...at, turn: at.turn + turn * 0.2, size: at.size * Math.exp(size * 0.12) };
  }

  /** The place around a spot that looks most like it, and how much (0..1). */
  find(picture: Picture, at: Spot, from = this.lately): { x: number; y: number; like: number } {
    this.look(picture, at);
    const { seen, answer } = this;
    const { known, power, floor } = from;
    answer.re.fill(0);
    answer.im.fill(0);
    for (let c = 0; c < CHANNELS; c++) {
      const [k, s] = [known[c], seen[c]];
      for (let i = 0; i < COUNT; i++) {
        answer.re[i] += k.re[i] * s.re[i] + k.im[i] * s.im[i];
        answer.im[i] += k.re[i] * s.im[i] - k.im[i] * s.re[i];
      }
    }
    for (let i = 0; i < COUNT; i++) { const n = 1 / (power[i] + floor); answer.re[i] *= n; answer.im[i] *= n; }
    transform(answer.re, answer.im, true);
    let best = 0;
    for (let i = 1; i < COUNT; i++) if (answer.re[i] > answer.re[best]) best = i;
    const [bx, by] = [best % CELLS, (best / CELLS) | 0];
    const top = answer.re[best];
    const between = (l: number, r: number) => { const d = l + r - 2 * top; return d < -1e-9 ? Math.max(-0.5, Math.min(0.5, (l - r) / (2 * d))) : 0; };
    const value = (x: number, y: number) => answer.re[((y + CELLS) % CELLS) * CELLS + ((x + CELLS) % CELLS)];
    const ox = (bx + between(value(bx - 1, by), value(bx + 1, by)) - CELLS / 2) * this.cell * at.size;
    const oy = (by + between(value(bx, by - 1), value(bx, by + 1)) - CELLS / 2) * this.cell * at.size;
    const [cos, sin] = [Math.cos(at.turn), Math.sin(at.turn)];
    return { x: at.x + ox * cos - oy * sin, y: at.y + ox * sin + oy * cos, like: top };
  }
}
