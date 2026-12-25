// The transitions of shared/plan.ts between two finished frames (A = from, B = to).
import { hash3 } from '../../../shared/plan.ts';
import type { TransitionType } from '../../../shared/types.ts';
import { easeInOutCubic, whipBox } from '../../../web/src/engine/gl/geometry.ts';
import { mix } from './draw.ts';
import { blurPicture, FULL, nextPictureId } from './picture.ts';
import type { Picture } from './picture.ts';

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

const wordsOf = (data: Uint8Array) => new Uint32Array(data.buffer, data.byteOffset, data.byteLength >> 2);

/** bilinear sample of a picture as words at texel coordinates, clamped, as one packed word */
function fetch(src: Uint32Array, w: number, h: number, tx: number, ty: number): number {
  tx = tx < 0 ? 0 : tx > w - 1 ? w - 1 : tx;
  ty = ty < 0 ? 0 : ty > h - 1 ? h - 1 : ty;
  const ix = tx | 0, iy = ty | 0;
  const fx = ((tx - ix) * 256 + 0.5) | 0, fy = ((ty - iy) * 256 + 0.5) | 0;
  const p = iy * w + ix;
  const right = ix + 1 < w ? 1 : 0;
  const down = iy + 1 < h ? w : 0;
  return mix(mix(src[p], src[p + right], fx), mix(src[p + down], src[p + down + right], fx), fy);
}

/** a position outside 0..size reflected back in, as often as it takes */
function mirror(v: number, size: number): number {
  if (v >= 0) {
    if (v <= size) return v;
    if (v <= 2 * size) return 2 * size - v;
  } else if (v >= -size) return -v;
  let t = v % (2 * size);
  if (t < 0) t += 2 * size;
  return t > size ? 2 * size - t : t;
}

/**
 * One picture scaled along both axes: the texel and weight of every column and row are
 * worked out once, and rows are blended vertically once before the columns are picked.
 */
class Scaled {
  private i: Int32Array;
  private f: Int32Array;
  private row: Int32Array;
  private src: Uint32Array;
  private w: number;
  private h: number;
  private ty: (y: number) => number;

  constructor(data: Uint8Array, w: number, h: number, columns: number, tx: (x: number) => number, ty: (y: number) => number) {
    this.src = wordsOf(data);
    this.w = w;
    this.h = h;
    this.ty = ty;
    this.i = new Int32Array(columns);
    this.f = new Int32Array(columns);
    this.row = new Int32Array(w + 1);
    for (let x = 0; x < columns; x++) {
      let t = tx(x);
      t = t < 0 ? 0 : t > w - 1 ? w - 1 : t;
      this.i[x] = t | 0;
      this.f[x] = ((t - (t | 0)) * 256 + 0.5) | 0;
    }
  }

  line(y: number, out: Int32Array): void {
    const { src, w, row, i, f } = this;
    let t = this.ty(y);
    t = t < 0 ? 0 : t > this.h - 1 ? this.h - 1 : t;
    const j = t | 0;
    const fy = ((t - j) * 256 + 0.5) | 0;
    const upper = j * w, lower = j + 1 < this.h ? upper + w : upper;
    for (let x = 0; x < w; x++) row[x] = mix(src[upper + x], src[lower + x], fy);
    row[w] = row[w - 1];
    for (let x = 0; x < out.length; x++) out[x] = mix(row[i[x]], row[i[x] + 1], f[x]);
  }
}

/** mixes two scaled pictures, B with weight `m` */
function blendScaled(a: Scaled, b: Scaled, m: number, out: Uint8Array, W: number, H: number): void {
  const words = wordsOf(out);
  const la = new Int32Array(W), lb = new Int32Array(W);
  const f = (m * 256 + 0.5) | 0;
  for (let y = 0; y < H; y++) {
    a.line(y, la);
    b.line(y, lb);
    for (let x = 0; x < W; x++) words[y * W + x] = mix(la[x], lb[x], f) | 0xff000000;
  }
}

function crossfade(a: Uint8Array, b: Uint8Array, out: Uint8Array, p: number): void {
  const q = 1 - p;
  for (let i = 0; i < out.length; i += 4) {
    out[i] = a[i] * q + b[i] * p + 0.5;
    out[i + 1] = a[i + 1] * q + b[i + 1] * p + 0.5;
    out[i + 2] = a[i + 2] * q + b[i + 2] * p + 0.5;
    out[i + 3] = 255;
  }
}

/** every colour byte through a table */
function table(src: Uint8Array, out: Uint8Array, scale: number, add: number): void {
  const t = new Uint8Array(256);
  for (let v = 0; v < 256; v++) t[v] = v * scale + add + 0.5;
  for (let i = 0; i < out.length; i += 4) {
    out[i] = t[src[i]];
    out[i + 1] = t[src[i + 1]];
    out[i + 2] = t[src[i + 2]];
    out[i + 3] = 255;
  }
}

function copyRow(src: Uint8Array, out: Uint8Array, offset: number, count: number): void {
  if (count > 0) out.set(src.subarray(offset, offset + count * 4), offset);
}

/** A slides out, B slides in; `dir` is the direction the pictures move */
function slide(a: Uint8Array, b: Uint8Array, out: Uint8Array, W: number, H: number, p: number, dir: 'left' | 'right' | 'up' | 'down'): void {
  const horizontal = dir === 'left' || dir === 'right';
  const n = horizontal ? W : H;
  // per column (or row): which picture, and the two texels and weight to mix
  const from: Uint8Array[] = [];
  const i0 = new Int32Array(n), i1 = new Int32Array(n);
  const frac = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n;
    let pic: Uint8Array, s: number;
    if (dir === 'left' || dir === 'up') {
      if (u < 1 - p) { pic = a; s = u + p; } else { pic = b; s = u - 1 + p; }
    } else if (u > p) { pic = a; s = u - p; } else { pic = b; s = u + 1 - p; }
    let t = s * n - 0.5;
    t = t < 0 ? 0 : t > n - 1 ? n - 1 : t;
    from.push(pic);
    i0[i] = t | 0;
    i1[i] = Math.min(n - 1, i0[i] + 1);
    frac[i] = t - i0[i];
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const k = horizontal ? x : y;
      const pic = from[k];
      const f = frac[k];
      const p0 = horizontal ? (y * W + i0[k]) * 4 : (i0[k] * W + x) * 4;
      const p1 = horizontal ? (y * W + i1[k]) * 4 : (i1[k] * W + x) * 4;
      const o = (y * W + x) * 4;
      out[o] = pic[p0] + (pic[p1] - pic[p0]) * f + 0.5;
      out[o + 1] = pic[p0 + 1] + (pic[p1 + 1] - pic[p0 + 1]) * f + 0.5;
      out[o + 2] = pic[p0 + 2] + (pic[p1 + 2] - pic[p0 + 2]) * f + 0.5;
      out[o + 3] = 255;
    }
  }
}

/** one pass of the whip blur: the mean of `taps` samples, `gap` pixels apart, centred */
function boxPass(src: Uint8Array, out: Uint8Array, W: number, H: number, taps: number, gap: number): void {
  const start = -((taps - 1) * gap) / 2;
  const whole = Math.floor(start);
  // a half pixel position is the mean of its two neighbours, so sum both
  const next = start === whole ? 0 : 3;
  const scale = 1 / (taps * 2);
  // columns beyond the edges repeat the edge pixel
  const reach = (taps - 1) * gap + Math.abs(whole) + 2;
  const row = new Uint8Array((W + 2 * reach) * 3);
  const words = wordsOf(out);
  for (let y = 0; y < H; y++) {
    const base = y * W * 4;
    for (let x = -reach; x < W + reach; x++) {
      const s = base + (x < 0 ? 0 : x >= W ? W - 1 : x) * 4;
      const o = (x + reach) * 3;
      row[o] = src[s];
      row[o + 1] = src[s + 1];
      row[o + 2] = src[s + 2];
    }
    // x and x + gap share all but one sample, so keep one running sum per residue
    for (let first = 0; first < Math.min(gap, W); first++) {
      let r = 0, g = 0, b = 0;
      for (let k = 0; k < taps; k++) {
        const o = (first + whole + k * gap + reach) * 3;
        r += row[o] + row[o + next];
        g += row[o + 1] + row[o + next + 1];
        b += row[o + 2] + row[o + next + 2];
      }
      for (let x = first; x < W; x += gap) {
        words[y * W + x] = 0xff000000 | (((b * scale + 0.5) | 0) << 16) | (((g * scale + 0.5) | 0) << 8) | ((r * scale + 0.5) | 0);
        if (x + gap >= W) break;
        const drop = (x + whole + reach) * 3;
        const add = (x + whole + taps * gap + reach) * 3;
        r += row[add] + row[add + next] - row[drop] - row[drop + next];
        g += row[add + 1] + row[add + next + 1] - row[drop + 1] - row[drop + next + 1];
        b += row[add + 2] + row[add + next + 2] - row[drop + 2] - row[drop + next + 2];
      }
    }
  }
}

function asPicture(data: Uint8Array, width: number, height: number): Picture {
  return { data, width, height, region: FULL, opaque: true, graded: true, id: nextPictureId() };
}

export function applyTransition(type: TransitionType, p: number, a: Uint8Array, b: Uint8Array, out: Uint8Array, W: number, H: number): void {
  switch (type) {
    case 'dissolve':
      crossfade(a, b, out, p);
      return;
    case 'fadeBlack':
      if (p < 0.5) table(a, out, 1 - 2 * p, 0);
      else table(b, out, 2 * p - 1, 0);
      return;
    case 'fadeWhite':
      if (p < 0.5) table(a, out, 1 - 2 * p, 255 * 2 * p);
      else table(b, out, 2 * p - 1, 255 * (2 - 2 * p));
      return;
    case 'wipeLeft':
    case 'wipeRight': {
      // columns [split, W) come from the right picture
      let split = 0;
      while (split < W && !(type === 'wipeLeft' ? (split + 0.5) / W > 1 - p : (split + 0.5) / W >= p)) split++;
      const left = type === 'wipeLeft' ? a : b;
      const right = type === 'wipeLeft' ? b : a;
      for (let y = 0; y < H; y++) {
        copyRow(left, out, y * W * 4, split);
        copyRow(right, out, (y * W + split) * 4, W - split);
      }
      return;
    }
    case 'wipeUp':
    case 'wipeDown':
      for (let y = 0; y < H; y++) {
        const v = (y + 0.5) / H;
        const src = (type === 'wipeUp' ? v > 1 - p : v < p) ? b : a;
        copyRow(src, out, y * W * 4, W);
      }
      return;
    case 'slideLeft': slide(a, b, out, W, H, p, 'left'); return;
    case 'slideRight': slide(a, b, out, W, H, p, 'right'); return;
    case 'slideUp': slide(a, b, out, W, H, p, 'up'); return;
    case 'slideDown': slide(a, b, out, W, H, p, 'down'); return;
    case 'whip': {
      slide(a, b, out, W, H, easeInOutCubic(p), 'left');
      const box = whipBox(p, W);
      if (!box) return;
      const mid = new Uint8Array(out.length);
      boxPass(out, mid, W, H, box.k, 1);
      boxPass(mid, out, W, H, box.m, box.k);
      return;
    }
    case 'zoom': {
      const sa = 1 + 0.6 * p, sb = 1.6 - 0.6 * p;
      const scaled = (data: Uint8Array, s: number) => new Scaled(data, W, H, W,
        (x) => (((x + 0.5) / W - 0.5) / s + 0.5) * W - 0.5,
        (y) => (((y + 0.5) / H - 0.5) / s + 0.5) * H - 0.5);
      blendScaled(scaled(a, sa), scaled(b, sb), smoothstep(0.2, 0.8, p), out, W, H);
      return;
    }
    case 'circle': {
      const r = (p * Math.hypot(W, H)) / 2;
      for (let y = 0; y < H; y++) {
        const dy = y + 0.5 - H / 2;
        const row = y * W * 4;
        // outside `far` it is all A, inside `near` all B; only the rim is mixed
        const far = (r + 0.5) ** 2 - dy * dy;
        const near = r > 0.5 ? (r - 0.5) ** 2 - dy * dy : -1;
        const fx = far > 0 ? Math.sqrt(far) : 0;
        const nx = near > 0 ? Math.sqrt(near) : 0;
        const x0 = Math.max(0, Math.floor(W / 2 - fx - 0.5)), x3 = Math.min(W, Math.ceil(W / 2 + fx + 0.5));
        const x1 = near > 0 ? Math.max(x0, Math.ceil(W / 2 - nx - 0.5)) : x3;
        const x2 = near > 0 ? Math.max(x1, Math.min(x3, Math.floor(W / 2 + nx - 0.5))) : x3;
        copyRow(a, out, row, x0);
        copyRow(a, out, row + x3 * 4, W - x3);
        copyRow(b, out, row + x1 * 4, x2 - x1);
        for (let x = x0; x < x3; x++) {
          if (x === x1 && x2 > x1) x = x2;
          if (x >= x3) break;
          const m = clamp01(r - Math.hypot(x + 0.5 - W / 2, dy) + 0.5);
          const o = row + x * 4;
          out[o] = a[o] + (b[o] - a[o]) * m + 0.5;
          out[o + 1] = a[o + 1] + (b[o + 1] - a[o + 1]) * m + 0.5;
          out[o + 2] = a[o + 2] + (b[o + 2] - a[o + 2]) * m + 0.5;
          out[o + 3] = 255;
        }
      }
      return;
    }
    case 'blur': {
      // bilinear sampling of the (possibly reduced) blurred pictures, then mix
      const scaled = (data: Uint8Array, sigma: number) => {
        const pic = blurPicture(asPicture(data, W, H), sigma, false);
        const sx = pic.width / pic.region.w, sy = pic.height / pic.region.h;
        return new Scaled(pic.data, pic.width, pic.height, W,
          (x) => ((x + 0.5) / W) * sx - 0.5, (y) => ((y + 0.5) / H) * sy - 0.5);
      };
      blendScaled(scaled(a, p * 0.03 * H), scaled(b, (1 - p) * 0.03 * H), p, out, W, H);
      return;
    }
    case 'spin': {
      const angleA = (p * Math.PI) / 2, angleB = ((p - 1) * Math.PI) / 2;
      const ca = Math.cos(angleA), sa = Math.sin(angleA), cb = Math.cos(angleB), sb = Math.sin(angleB);
      const za = 1 + p, zb = 2 - p;
      const m = (smoothstep(0, 1, p) * 256 + 0.5) | 0;
      const wa = wordsOf(a), wb = wordsOf(b), words = wordsOf(out);
      const ia = 1 / za, ib = 1 / zb;
      for (let y = 0; y < H; y++) {
        const dy = y + 0.5 - H / 2;
        const ax = W / 2 + dy * sa * ia, ay = H / 2 + dy * ca * ia;
        const bx = W / 2 + dy * sb * ib, by = H / 2 + dy * cb * ib;
        for (let x = 0; x < W; x++) {
          const dx = x + 0.5 - W / 2;
          const from = fetch(wa, W, H, mirror(ax + dx * ca * ia, W) - 0.5, mirror(ay - dx * sa * ia, H) - 0.5);
          const to = fetch(wb, W, H, mirror(bx + dx * cb * ib, W) - 0.5, mirror(by - dx * sb * ib, H) - 0.5);
          words[y * W + x] = mix(from, to, m) | 0xff000000;
        }
      }
      return;
    }
    case 'glitch': {
      const step = Math.floor(p * 12);
      const amp = 1 - Math.abs(2 * p - 1);
      const d = 0.02 * amp;
      // red, green and blue each read the row at their own position
      const at = [new Int32Array(W), new Int32Array(W), new Int32Array(W)];
      const weight = [new Float64Array(W), new Float64Array(W), new Float64Array(W)];
      const offsets = [d, 0, -d];
      let jumped = NaN;
      for (let y = 0; y < H; y++) {
        const band = Math.floor(((y + 0.5) / H) * 24 + 1e-4);
        const src = hash3(band, step, 3) < p ? b : a;
        const jump = (hash3(band, step, 5) - 0.5) * 0.2 * amp;
        if (jump !== jumped) {
          jumped = jump;
          for (let c = 0; c < 3; c++) {
            for (let x = 0; x < W; x++) {
              let t = clamp01((x + 0.5) / W + jump + offsets[c]) * W - 0.5;
              t = t < 0 ? 0 : t > W - 1 ? W - 1 : t;
              at[c][x] = t | 0;
              weight[c][x] = t - (t | 0);
            }
          }
        }
        const row = y * W * 4;
        for (let c = 0; c < 3; c++) {
          const index = at[c], frac = weight[c];
          for (let x = 0; x < W; x++) {
            const i = row + index[x] * 4 + c;
            const j = index[x] + 1 < W ? i + 4 : i;
            out[row + x * 4 + c] = src[i] + (src[j] - src[i]) * frac[x] + 0.5;
          }
        }
        for (let x = 0; x < W; x++) out[row + x * 4 + 3] = 255;
      }
      return;
    }
    default:
      crossfade(a, b, out, p);
  }
}
