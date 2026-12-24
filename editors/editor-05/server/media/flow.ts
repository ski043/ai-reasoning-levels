/**
 * Finds a place of one picture again in the next one (Lucas-Kanade on smaller
 * and smaller copies). Places are counted from the middle of the first pixel.
 */

const HALF = 5;
const SIDE = HALF * 2 + 1;
const AREA = SIDE * SIDE;

export interface Level { w: number; h: number; v: Float32Array; gx: Float32Array; gy: Float32Array }

/** Room for a picture and copies of it, each one half as large as the one before. */
export const newLevels = (width: number, height: number, count: number): Level[] => Array.from({ length: count }, (_, l) => {
  const [w, h] = [Math.max(2, width >> l), Math.max(2, height >> l)];
  return { w, h, v: new Float32Array(w * h), gx: new Float32Array(w * h), gy: new Float32Array(w * h) };
});

export function fillLevels(levels: Level[], gray: Uint8Array): void {
  levels[0].v.set(gray.subarray(0, levels[0].v.length));
  for (let l = 1; l < levels.length; l++) {
    const [big, small] = [levels[l - 1], levels[l]];
    for (let y = 0; y < small.h; y++) {
      let i = y * 2 * big.w;
      for (let x = 0; x < small.w; x++, i += 2) small.v[y * small.w + x] = (big.v[i] + big.v[i + 1] + big.v[i + big.w] + big.v[i + big.w + 1]) / 4;
    }
  }
  for (const level of levels) slopes(level);
}

function slopes({ w, h, v, gx, gy }: Level): void {
  for (let y = 0; y < h; y++) {
    const up = (y > 0 ? y - 1 : y) * w;
    const at = y * w;
    const down = (y < h - 1 ? y + 1 : y) * w;
    for (let x = 0; x < w; x++) {
      const l = x > 0 ? x - 1 : x;
      const r = x < w - 1 ? x + 1 : x;
      gx[at + x] = (3 * (v[up + r] - v[up + l]) + 10 * (v[at + r] - v[at + l]) + 3 * (v[down + r] - v[down + l])) / 32;
      gy[at + x] = (3 * (v[down + l] - v[up + l]) + 10 * (v[down + x] - v[up + x]) + 3 * (v[down + r] - v[up + r])) / 32;
    }
  }
}

/** Reads a small square around a place that need not be a whole number. */
function patch(from: Float32Array, w: number, h: number, cx: number, cy: number, out: Float32Array): void {
  const x0 = Math.floor(cx) - HALF;
  const y0 = Math.floor(cy) - HALF;
  const fx = cx - Math.floor(cx);
  const fy = cy - Math.floor(cy);
  const a = (1 - fx) * (1 - fy);
  const b = fx * (1 - fy);
  const c = (1 - fx) * fy;
  const d = fx * fy;
  let k = 0;
  if (x0 >= 0 && y0 >= 0 && x0 + SIDE < w && y0 + SIDE < h) {
    for (let y = 0; y < SIDE; y++) {
      let i = (y0 + y) * w + x0;
      for (let x = 0; x < SIDE; x++, i++, k++) out[k] = a * from[i] + b * from[i + 1] + c * from[i + w] + d * from[i + w + 1];
    }
    return;
  }
  const within = (v: number, most: number) => (v < 0 ? 0 : v > most ? most : v);
  for (let y = 0; y < SIDE; y++) {
    const top = within(y0 + y, h - 1) * w;
    const bottom = within(y0 + y + 1, h - 1) * w;
    for (let x = 0; x < SIDE; x++, k++) {
      const l = within(x0 + x, w - 1);
      const r = within(x0 + x + 1, w - 1);
      out[k] = a * from[top + l] + b * from[top + r] + c * from[bottom + l] + d * from[bottom + r];
    }
  }
}

/** How well a place can be told from the ones around it, in the direction in which it is seen worst. */
export function detail({ w, gx, gy }: Level, x: number, y: number): number {
  let [a, b, c] = [0, 0, 0];
  for (let j = -2; j <= 2; j++) {
    for (let i = (y + j) * w + x - 2, end = i + 5; i < end; i++) { a += gx[i] * gx[i]; b += gx[i] * gy[i]; c += gy[i] * gy[i]; }
  }
  return (a + c - Math.sqrt((a - c) ** 2 + 4 * b * b)) / 2;
}

export class Flow {
  /** The movement that was found last. */
  vx = 0;
  vy = 0;
  private readonly was = new Float32Array(AREA);
  private readonly sx = new Float32Array(AREA);
  private readonly sy = new Float32Array(AREA);
  private readonly is = new Float32Array(AREA);

  /**
   * Looks for the place (px, py), beginning at the smallest copy `top` and with a movement that is
   * expected. Returns how different it looks there, or Infinity if that cannot be told.
   */
  find(before: readonly Level[], now: readonly Level[], px: number, py: number, top: number, vx = 0, vy = 0): number {
    const { was, sx, sy, is } = this;
    let error = Infinity;
    vx /= 1 << top;
    vy /= 1 << top;
    for (let l = top; l >= 0; l--) {
      const [a, b] = [before[l], now[l]];
      const k = 1 / (1 << l);
      // The middle of a pixel in the small copy lies between two pixels of the big one.
      const [x, y] = [(px + 0.5) * k - 0.5, (py + 0.5) * k - 0.5];
      vx *= l === top ? 1 : 2;
      vy *= l === top ? 1 : 2;
      patch(a.v, a.w, a.h, x, y, was);
      patch(a.gx, a.w, a.h, x, y, sx);
      patch(a.gy, a.w, a.h, x, y, sy);
      let [xx, xy, yy, mx, my] = [0, 0, 0, 0, 0];
      for (let i = 0; i < AREA; i++) { mx += sx[i]; my += sy[i]; }
      mx /= AREA;
      my /= AREA;
      for (let i = 0; i < AREA; i++) { const u = sx[i] - mx; const v = sy[i] - my; xx += u * u; xy += u * v; yy += v * v; }
      const det = xx * yy - xy * xy;
      if (det < 1e-3 * (xx + yy) ** 2 || det < 1) { if (l === 0) error = Infinity; continue; }
      // The small copies only have to come close enough for the next one.
      const near = l > 0 ? 4e-3 : 1e-4;
      for (let turn = 0; turn < 10; turn++) {
        patch(b.v, b.w, b.h, x + vx, y + vy, is);
        let mean = 0;
        for (let i = 0; i < AREA; i++) mean += was[i] - is[i];
        mean /= AREA;
        let [bx, by, sum] = [0, 0, 0];
        for (let i = 0; i < AREA; i++) {
          // A picture that only got brighter has not moved.
          const d = was[i] - is[i] - mean;
          bx += d * sx[i];
          by += d * sy[i];
          sum += d < 0 ? -d : d;
        }
        const mvx = (yy * bx - xy * by) / det;
        const mvy = (xx * by - xy * bx) / det;
        vx += mvx;
        vy += mvy;
        error = sum / AREA;
        if (mvx * mvx + mvy * mvy < near) break;
      }
    }
    this.vx = vx;
    this.vy = vy;
    return error;
  }
}

/** Turn, size and movement: x' = a·x − b·y + tx, y' = b·x + a·y + ty. */
export interface Similar { a: number; b: number; tx: number; ty: number }

/**
 * The turn, zoom and movement that explains most pairs of places (x, y, x', y'). Null if too few
 * agree. With `worth` some pairs count more than others.
 */
export function agree(m: Float64Array, { least, part, spread, bend }: { least: number; part: number; spread: number; bend: number }, worth?: readonly number[]): (Similar & { count: number }) | null {
  const n = m.length / 4;
  if (n < least) return null;
  let best = { a: 1, b: 0, tx: 0, ty: 0, count: 0, value: 0 };
  let seed = 12345;
  const pick = () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  for (let trial = 0; trial < 90; trial++) {
    const [i, j] = [pick() * 4, pick() * 4];
    const [px, py] = [m[j] - m[i], m[j + 1] - m[i + 1]];
    const [qx, qy] = [m[j + 2] - m[i + 2], m[j + 3] - m[i + 3]];
    const len = px * px + py * py;
    if (len < spread * spread) continue;
    const a = (px * qx + py * qy) / len;
    const b = (px * qy - py * qx) / len;
    if (Math.abs(Math.hypot(a, b) - 1) > bend || Math.abs(b) > bend * 1.5) continue;
    const tx = m[i + 2] - a * m[i] + b * m[i + 1];
    const ty = m[i + 3] - b * m[i] - a * m[i + 1];
    let [count, value] = [0, 0];
    for (let k = 0, i = 0; k < m.length; k += 4, i++) {
      const ex = a * m[k] - b * m[k + 1] + tx - m[k + 2];
      const ey = b * m[k] + a * m[k + 1] + ty - m[k + 3];
      if (ex * ex + ey * ey < 1) { count++; value += worth ? worth[i] : 1; }
    }
    if (value > best.value) best = { a, b, tx, ty, count, value };
  }
  if (best.count < least || best.count < n * part) return null;
  let { a, b, tx, ty } = best;
  for (const reach of [1.5, 1, 0.7, 0.5, 0.5]) {
    let [w, px, py, qx, qy] = [0, 0, 0, 0, 0];
    const weight = new Float64Array(n);
    for (let k = 0, i = 0; k < m.length; k += 4, i++) {
      const ex = a * m[k] - b * m[k + 1] + tx - m[k + 2];
      const ey = b * m[k] + a * m[k + 1] + ty - m[k + 3];
      const u = (ex * ex + ey * ey) / (reach * reach);
      if (u >= 1) continue;
      const v = (weight[i] = (1 - u) ** 2);
      w += v; px += v * m[k]; py += v * m[k + 1]; qx += v * m[k + 2]; qy += v * m[k + 3];
    }
    if (w < 4) break;
    px /= w; py /= w; qx /= w; qy /= w;
    let [dot, cross, len] = [0, 0, 0];
    for (let k = 0, i = 0; k < m.length; k += 4, i++) {
      const v = weight[i];
      if (v === 0) continue;
      const [ux, uy, vx, vy] = [m[k] - px, m[k + 1] - py, m[k + 2] - qx, m[k + 3] - qy];
      dot += v * (ux * vx + uy * vy); cross += v * (ux * vy - uy * vx); len += v * (ux * ux + uy * uy);
    }
    if (len < 100) break;
    a = dot / len;
    b = cross / len;
    tx = qx - a * px + b * py;
    ty = qy - b * px - a * py;
  }
  return { a, b, tx, ty, count: best.count };
}
