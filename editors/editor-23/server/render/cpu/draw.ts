// Draws one layer into an RGBA frame on the CPU, following the specification at the top of
// shared/plan.ts. The WebGL shader in web/src/engine/gl is the same program.
import { hash3 } from '../../../shared/plan.ts';
import type { ChromaParams } from '../../../shared/plan.ts';
import type { BlendMode } from '../../../shared/types.ts';
import { LUT_SIZE } from '../../../shared/color.ts';
import { BLEND_INDEX, isMasked, layerBox, rotationBasis, shadowSoftness, sourceMap } from '../../../web/src/engine/gl/geometry.ts';
import type { Basis, Box, SourceMap } from '../../../web/src/engine/gl/geometry.ts';
import type { Picture } from './picture.ts';

export interface DrawOp {
  pic: Picture;
  src: { x: number; y: number; w: number; h: number };
  cx: number; cy: number; w: number; h: number;
  rotation: number;
  flipH: boolean; flipV: boolean;
  opacity: number;
  blend: BlendMode;
  reveal: number;
  mirror: boolean;
  pixelate: number;
  glitch: number;
  chromatic: number;
  sharpen: number;
  /** distance of the sharpened neighbours in output px */
  sharpenStep: number;
  chroma: ChromaParams | null;
  lut: Float32Array | null;
  vignette: number;
  grain: number;
  cornerRadius: number;
  ellipse: boolean;
  feather: number;
  border: { width: number; color: [number, number, number] } | null;
  shadow: { blur: number; dx: number; dy: number; color: [number, number, number]; opacity: number } | null;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

/** signed distance (px, negative inside) to the layer's outline */
function outlineDistance(x: number, y: number, hw: number, hh: number, radius: number, ellipse: boolean): number {
  if (ellipse) {
    const k0 = Math.hypot(x / hw, y / hh);
    const k1 = Math.hypot(x / (hw * hw), y / (hh * hh));
    return k1 < 1e-9 ? -Math.min(hw, hh) : (k0 * (k0 - 1)) / k1;
  }
  const qx = Math.abs(x) - (hw - radius);
  const qy = Math.abs(y) - (hh - radius);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
}

export function drawOp(dst: Uint8Array, W: number, H: number, op: DrawOp, frame: number, hole: Box | null = null): void {
  if (!(op.opacity > 0) || !(op.w > 0) || !(op.h > 0)) return;
  const basis = rotationBasis(op.rotation);
  const upright = basis.cos === 1 && basis.sin === 0;
  if (op.shadow) drawShadow(dst, W, H, op, basis, upright ? solidInterior(op) : null);
  const effects = op.blend !== 'normal' || !!op.chroma || !!op.lut || op.sharpen > 0 || op.vignette > 0 ||
    op.grain > 0 || op.glitch > 0 || !!op.border || isMasked(op);
  // the fast loops below compute the same as drawFull, which handles every combination
  if (!(op.chromatic > 0)) {
    if (upright && !effects) return drawPlain(dst, W, H, op, hole);
    // the row loops take whole neighbouring columns for sharpen
    const besides = op.sharpen > 0 && (op.mirror || op.pixelate > 0 || op.glitch > 0 || Math.abs(op.sharpenStep - 1) > 1e-6);
    if (upright && !besides) return drawRows(dst, W, H, op, frame, hole);
    if (!effects && !op.mirror && !(op.pixelate > 0)) return drawTurned(dst, W, H, op, basis, hole);
  }
  drawFull(dst, W, H, op, basis, frame, hole);
}

/** pixels this layer is certain to replace completely: its shadow need not be drawn there */
function solidInterior(op: DrawOp): Box | null {
  if (!op.pic.opaque || op.opacity < 1 || op.blend !== 'normal' || op.reveal < 1 || op.chroma || op.ellipse) return null;
  const inset = Math.max(op.cornerRadius, op.feather) + 1;
  const box = {
    x0: Math.ceil(op.cx - op.w / 2 + inset), x1: Math.floor(op.cx + op.w / 2 - inset),
    y0: Math.ceil(op.cy - op.h / 2 + inset), y1: Math.floor(op.cy + op.h / 2 - inset),
  };
  return box.x1 > box.x0 && box.y1 > box.y0 ? box : null;
}

function drawShadow(dst: Uint8Array, W: number, H: number, op: DrawOp, basis: Basis, hidden: Box | null): void {
  const sh = op.shadow!;
  const soft = shadowSoftness(sh.blur);
  const box = layerBox(op.cx + sh.dx, op.cy + sh.dy, op.w, op.h, basis, W, H, soft + 1);
  const hw = op.w / 2, hh = op.h / 2;
  const radius = Math.min(op.cornerRadius, hw, hh);
  const [cr, cg, cb] = sh.color;
  const strength = sh.opacity * op.opacity;
  for (let y = box.y0; y < box.y1; y++) {
    const dy = y + 0.5 - sh.dy - op.cy;
    const covered = hidden !== null && y >= hidden.y0 && y < hidden.y1;
    for (let x = box.x0; x < box.x1; x++) {
      if (covered && x === hidden!.x0) {
        x = hidden!.x1 - 1;
        continue;
      }
      const dx = x + 0.5 - sh.dx - op.cx;
      const lx = dx * basis.cos + dy * basis.sin;
      const ly = -dx * basis.sin + dy * basis.cos;
      if (op.reveal < 1 && lx / op.w + 0.5 > op.reveal) continue;
      const sd = outlineDistance(lx, ly, hw, hh, radius, op.ellipse);
      if (sd >= soft) continue;
      const a = strength * (1 - smoothstep(-soft, soft, sd));
      const o = (y * W + x) * 4;
      dst[o] = dst[o] + (cr - dst[o]) * a + 0.5;
      dst[o + 1] = dst[o + 1] + (cg - dst[o + 1]) * a + 0.5;
      dst[o + 2] = dst[o + 2] + (cb - dst[o + 2]) * a + 0.5;
    }
  }
}

/** flips, mirroring and pixelation of the layer coordinate, in the order of the spec */
function mapAxis(l: number, flip: boolean, mirror: boolean, pixelate: number, size: number): number {
  if (flip) l = 1 - l;
  if (mirror && l > 0.5) l = 1 - l;
  // a pixel centre exactly on a block edge must go the same way here and on the graphics card
  if (pixelate > 0) l = ((Math.floor((l * size) / pixelate + 1e-3) + 0.5) * pixelate) / size;
  return l;
}

// ---------------------------------------------------------------- upright layers

/** the picture's pixels as little-endian 0xAABBGGRR words */
function pixelsOf(pic: Picture): Uint32Array {
  const data = pic.data;
  // every picture made here starts on a word boundary; anything else is copied
  if (data.byteOffset % 4 === 0) return new Uint32Array(data.buffer, data.byteOffset, data.byteLength >> 2);
  return new Uint32Array(data.slice().buffer);
}

/**
 * (a*(256-f) + b*f) / 256, rounded, for all four bytes of two words at once (f = 0..256).
 * Math.imul keeps everything in 32 bit integers, which is several times faster.
 */
export function mix(a: number, b: number, f: number): number {
  const g = 256 - f;
  const rb = ((Math.imul(a & 0x00ff00ff, g) + Math.imul(b & 0x00ff00ff, f) + 0x00800080) | 0) >>> 8;
  const ag = (Math.imul((a >>> 8) & 0x00ff00ff, g) + Math.imul((b >>> 8) & 0x00ff00ff, f) + 0x00800080) | 0;
  return (ag & 0xff00ff00) | (rb & 0x00ff00ff);
}

/**
 * Bilinear samples of one output row at a time. The column positions are set up once,
 * and each source row is filtered horizontally only once however often it is used.
 */
class RowSampler {
  private at = new Int32Array(0);
  private next = new Int32Array(0);
  private fraction = new Int32Array(0);
  private cache = [new Uint32Array(0), new Uint32Array(0), new Uint32Array(0), new Uint32Array(0)];
  private rows = [-1, -1, -1, -1];
  private turn = 0;
  private src: Uint32Array = new Uint32Array(0);
  private pic!: Picture;
  private map!: SourceMap;
  count = 0;
  /** every column is a whole texel, one after the other */
  exact = true;

  start(pic: Picture, map: SourceMap, count: number): void {
    if (this.at.length < count) {
      this.at = new Int32Array(count);
      this.next = new Int32Array(count);
      this.fraction = new Int32Array(count);
      for (let i = 0; i < this.cache.length; i++) this.cache[i] = new Uint32Array(count);
    }
    this.pic = pic;
    this.map = map;
    this.src = pixelsOf(pic);
    this.count = count;
    this.exact = true;
    this.rows.fill(-1);
  }

  /** column k of the row samples the picture at layer coordinate u */
  column(k: number, u: number): void {
    const map = this.map;
    let t = u * map.ax + map.bx;
    t = t < map.minX ? map.minX : t > map.maxX ? map.maxX : t;
    let i = Math.floor(t);
    let f = Math.round((t - i) * 256);
    if (f === 256) { i++; f = 0; }
    this.at[k] = i;
    this.next[k] = i + 1 < this.pic.width ? i + 1 : i;
    this.fraction[k] = f;
    if (f !== 0 || (k > 0 && i !== this.at[k - 1] + 1)) this.exact = false;
  }

  /** forget filtered rows after columns have changed */
  changed(): void {
    this.rows.fill(-1);
  }

  texel(k: number): number {
    return this.at[k];
  }

  private filtered(j: number, keep: Uint32Array | null): Uint32Array {
    for (let s = 0; s < 4; s++) if (this.rows[s] === j) return this.cache[s];
    let s = this.turn;
    if (this.cache[s] === keep) s = (s + 1) & 3;
    this.turn = (s + 1) & 3;
    const out = this.cache[s];
    const { src, at, next, fraction, count } = this;
    const row = j * this.pic.width;
    for (let k = 0; k < count; k++) {
      const f = fraction[k];
      out[k] = f === 0 ? src[row + at[k]] : mix(src[row + at[k]], src[row + next[k]], f);
    }
    this.rows[s] = j;
    return out;
  }

  /** premultiplied words of the row at layer coordinate v, into out[from + k] */
  sample(v: number, out: Uint32Array, from: number, a: number, b: number): void {
    const map = this.map;
    let t = v * map.ay + map.by;
    t = t < map.minY ? map.minY : t > map.maxY ? map.maxY : t;
    let j = Math.floor(t);
    let f = Math.round((t - j) * 256);
    if (f === 256) { j++; f = 0; }
    const upper = this.filtered(j, null);
    if (f === 0 || j + 1 >= this.pic.height) {
      for (let k = a; k < b; k++) out[from + k] = upper[k];
      return;
    }
    const lower = this.filtered(j + 1, upper);
    for (let k = a; k < b; k++) out[from + k] = mix(upper[k], lower[k], f);
  }
}

const sampler = new RowSampler();

/** the columns [x0, x1) whose centres lie inside the layer and its revealed part */
function coveredColumns(W: number, op: DrawOp): [number, number] {
  let x0 = -1, x1 = -1;
  const from = Math.max(0, Math.floor(op.cx - op.w / 2) - 1);
  const to = Math.min(W, Math.ceil(op.cx + op.w / 2) + 1);
  for (let x = from; x < to; x++) {
    const lu = (x + 0.5 - op.cx) / op.w + 0.5;
    if (lu < 0 || lu >= 1 || (op.reveal < 1 && lu > op.reveal)) continue;
    if (x0 < 0) x0 = x;
    x1 = x + 1;
  }
  return [x0, x1];
}

/** unrotated and without effects: the common case of video, pictures and text */
function drawPlain(dst: Uint8Array, W: number, H: number, op: DrawOp, hole: Box | null): void {
  const { pic, w, h, cx, cy } = op;
  const [x0, x1] = coveredColumns(W, op);
  if (x0 < 0) return;
  const count = x1 - x0;
  const map = sourceMap(op.src, pic.region, pic.width, pic.height);
  sampler.start(pic, map, count);
  for (let k = 0; k < count; k++) {
    const lu = (x0 + k + 0.5 - cx) / w + 0.5;
    sampler.column(k, mapAxis(lu, op.flipH, op.mirror, op.pixelate, w));
  }
  const data = pic.data;
  const stride = pic.width * 4;
  const m = op.opacity >= 0.9999 ? 1 : op.opacity;
  const mi = Math.round(m * 65536);
  const src32: Uint32Array | null = sampler.exact ? pixelsOf(pic) : null;
  const dst32 = new Uint32Array(dst.buffer, dst.byteOffset, dst.byteLength >> 2);
  if (line.length < count) line = new Uint32Array(count);

  const rowFrom = Math.max(0, Math.floor(cy - h / 2) - 1);
  const rowTo = Math.min(H, Math.ceil(cy + h / 2) + 1);
  for (let y = rowFrom; y < rowTo; y++) {
    const lv = (y + 0.5 - cy) / h + 0.5;
    if (lv < 0 || lv >= 1) continue;
    const v = mapAxis(lv, op.flipV, false, op.pixelate, h);
    let t = v * map.ay + map.by;
    t = t < map.minY ? map.minY : t > map.maxY ? map.maxY : t;
    const wholeRow = sampler.exact && Math.abs(t - Math.round(t)) < 1 / 512;
    // columns [a, b) of the run that are not hidden under a later opaque layer
    const skip = hole && y >= hole.y0 && y < hole.y1;
    for (let part = 0; part < 2; part++) {
      let a = 0, b = count;
      if (skip) {
        if (part === 0) b = Math.min(count, Math.max(0, hole!.x0 - x0));
        else a = Math.max(0, Math.min(count, hole!.x1 - x0));
      } else if (part === 1) break;
      if (b <= a) continue;
      const first = y * W + x0;
      let pixels: Uint32Array = line, base = 0;
      if (wholeRow) {
        const s = Math.round(t) * stride + sampler.texel(a) * 4;
        if (pic.opaque && mi === 65536) {
          dst.set(data.subarray(s, s + (b - a) * 4), (first + a) * 4);
          continue;
        }
        pixels = src32!;
        base = s / 4 - a;
      } else if (pic.opaque && mi === 65536) {
        sampler.sample(v, dst32, first, a, b);
        continue;
      } else {
        sampler.sample(v, line, 0, a, b);
      }
      if (pic.opaque) {
        const inv = 65536 - mi;
        for (let k = a; k < b; k++) {
          const px = pixels[base + k];
          const o = (first + k) * 4;
          dst[o] = ((px & 255) * mi + dst[o] * inv + 32768) >> 16;
          dst[o + 1] = (((px >>> 8) & 255) * mi + dst[o + 1] * inv + 32768) >> 16;
          dst[o + 2] = (((px >>> 16) & 255) * mi + dst[o + 2] * inv + 32768) >> 16;
        }
      } else {
        for (let k = a; k < b; k++) {
          const px = pixels[base + k];
          if (px === 0) continue;
          const sa = px >>> 24;
          if (sa === 255 && m === 1) {
            dst32[first + k] = px;
            continue;
          }
          const o = (first + k) * 4;
          const keep = 1 - (sa * m) / 255;
          dst[o] = (px & 255) * m + dst[o] * keep + 0.5;
          dst[o + 1] = ((px >>> 8) & 255) * m + dst[o + 1] * keep + 0.5;
          dst[o + 2] = ((px >>> 16) & 255) * m + dst[o + 2] * keep + 0.5;
        }
      }
    }
  }
}

let line = new Uint32Array(8192);
let lineUp = new Uint32Array(8192);
let lineDown = new Uint32Array(8192);
let colour = new Float32Array(8192 * 3);
let alphas = new Float32Array(8192);
let columnU = new Float64Array(8192);

/** straight colour (0..255) of premultiplied word `px`, channel by shift */
function straight(px: number, shift: number, opaque: boolean): number {
  const c = (px >>> shift) & 255;
  if (opaque) return c;
  const a = px >>> 24;
  return a === 0 ? 0 : Math.min(255, (c * 255) / a);
}

/**
 * Unrotated layers with effects, a row at a time: sample, then each effect over the whole
 * row in the order of the specification, then composite.
 */
function drawRows(dst: Uint8Array, W: number, H: number, op: DrawOp, frame: number, hole: Box | null): void {
  const { pic, w, h, cx, cy, chroma, lut, border } = op;
  const [x0, x1] = coveredColumns(W, op);
  if (x0 < 0) return;
  const count = x1 - x0;
  const map = sourceMap(op.src, pic.region, pic.width, pic.height);
  // one column more on each side for the neighbours of sharpen
  sampler.start(pic, map, count + 2);
  if (line.length < count + 2) {
    line = new Uint32Array(count + 2);
    lineUp = new Uint32Array(count + 2);
    lineDown = new Uint32Array(count + 2);
  }
  if (alphas.length < count + 2) {
    colour = new Float32Array((count + 2) * 3);
    alphas = new Float32Array(count + 2);
    columnU = new Float64Array(count + 2);
  }
  const columns = (offset: number) => {
    for (let k = 0; k < count + 2; k++) {
      const lu = (x0 + k - 1 + 0.5 - cx) / w + 0.5;
      const u = mapAxis(lu, op.flipH, op.mirror, op.pixelate, w) + offset;
      columnU[k] = u;
      sampler.column(k, u);
    }
    sampler.changed();
  };
  let offset = 0;
  columns(0);

  const opaque = pic.opaque;
  const masked = isMasked(op);
  const hw = w / 2, hh = h / 2;
  const radius = Math.min(op.cornerRadius, hw, hh);
  const mode = BLEND_INDEX[op.blend] ?? 0;
  const sharpen = op.sharpen * 0.8;
  const step = Math.floor(frame / 2);
  const margin = Math.max(0.5, op.feather, border ? border.width : 0);
  const grain = op.grain * 0.25 * 255;
  const dst32 = new Uint32Array(dst.buffer, dst.byteOffset, dst.byteLength >> 2);

  const rowFrom = Math.max(0, Math.floor(cy - h / 2) - 1);
  const rowTo = Math.min(H, Math.ceil(cy + h / 2) + 1);
  for (let y = rowFrom; y < rowTo; y++) {
    const lv = (y + 0.5 - cy) / h + 0.5;
    if (lv < 0 || lv >= 1) continue;
    const v = mapAxis(lv, op.flipV, false, op.pixelate, h);
    if (op.glitch > 0) {
      const band = Math.floor(v * 32 + 1e-4);
      const wanted = hash3(band, step, 7) < op.glitch * 0.5 ? (hash3(band, step, 13) - 0.5) * 0.3 * op.glitch : 0;
      if (wanted !== offset) {
        offset = wanted;
        columns(offset);
      }
    }
    const skip = hole !== null && y >= hole.y0 && y < hole.y1;
    for (let part = 0; part < 2; part++) {
      let a = 0, b = count;
      if (skip) {
        if (part === 0) b = Math.min(count, Math.max(0, hole!.x0 - x0));
        else a = Math.max(0, Math.min(count, hole!.x1 - x0));
      } else if (part === 1) break;
      if (b <= a) continue;

      // columns are shifted by one in the sampled lines
      sampler.sample(v, line, 0, a, b + 2);
      if (opaque) {
        for (let k = a; k < b; k++) {
          const px = line[k + 1] | 0;
          colour[k * 3] = px & 255;
          colour[k * 3 + 1] = (px >>> 8) & 255;
          colour[k * 3 + 2] = (px >>> 16) & 255;
        }
        alphas.fill(1, a, b);
      } else {
        for (let k = a; k < b; k++) {
          const px = line[k + 1];
          colour[k * 3] = straight(px, 0, false);
          colour[k * 3 + 1] = straight(px, 8, false);
          colour[k * 3 + 2] = straight(px, 16, false);
          alphas[k] = (px >>> 24) / 255;
        }
      }
      if (sharpen > 0) {
        sampler.sample(v - 1 / h, lineUp, 0, a + 1, b + 1);
        sampler.sample(v + 1 / h, lineDown, 0, a + 1, b + 1);
        if (opaque) {
          for (let k = a; k < b; k++) {
            const left = line[k] | 0, right = line[k + 2] | 0, up = lineUp[k + 1] | 0, down = lineDown[k + 1] | 0;
            const r = colour[k * 3], g = colour[k * 3 + 1], bl = colour[k * 3 + 2];
            const sr = r + sharpen * (4 * r - (left & 255) - (right & 255) - (up & 255) - (down & 255));
            const sg = g + sharpen * (4 * g - ((left >>> 8) & 255) - ((right >>> 8) & 255) - ((up >>> 8) & 255) - ((down >>> 8) & 255));
            const sb = bl + sharpen * (4 * bl - ((left >>> 16) & 255) - ((right >>> 16) & 255) - ((up >>> 16) & 255) - ((down >>> 16) & 255));
            colour[k * 3] = sr < 0 ? 0 : sr > 255 ? 255 : sr;
            colour[k * 3 + 1] = sg < 0 ? 0 : sg > 255 ? 255 : sg;
            colour[k * 3 + 2] = sb < 0 ? 0 : sb > 255 ? 255 : sb;
          }
        } else {
          for (let k = a; k < b; k++) {
            const left = line[k], right = line[k + 2], up = lineUp[k + 1], down = lineDown[k + 1];
            for (let c = 0; c < 3; c++) {
              const s = c * 8;
              const value = colour[k * 3 + c];
              const sum = 4 * value - straight(left, s, false) - straight(right, s, false) - straight(up, s, false) - straight(down, s, false);
              const out = value + sharpen * sum;
              colour[k * 3 + c] = out < 0 ? 0 : out > 255 ? 255 : out;
            }
          }
        }
      }
      if (chroma) keyRow(chroma, a, b);
      if (lut) gradeRow(lut, a, b);
      if (op.vignette > 0) {
        const dv = v - 0.5;
        for (let k = a; k < b; k++) {
          const du = columnU[k + 1] - 0.5;
          const d = Math.sqrt(du * du + dv * dv) * 1.41421356;
          if (d <= 0.35) continue;
          const f = 1 - op.vignette * 0.85 * smoothstep(0.35, 1.05, d);
          colour[k * 3] *= f;
          colour[k * 3 + 1] *= f;
          colour[k * 3 + 2] *= f;
        }
      }
      if (grain > 0) {
        // hash3(x, y, frame), with the parts that do not change along the row taken out
        const fixed = (Math.imul(y, 668265263) + Math.imul(frame | 0, 1440662683)) | 0;
        for (let k = a; k < b; k++) {
          let n = (Math.imul(x0 + k, 374761393) + fixed) | 0;
          n = Math.imul(n ^ (n >>> 13), 1274126177);
          n ^= n >>> 16;
          const noise = ((n & 0xffffff) / 16777216 - 0.5) * grain;
          colour[k * 3] += noise;
          colour[k * 3 + 1] += noise;
          colour[k * 3 + 2] += noise;
        }
      }

      // the part of the row that is fully covered and clear of the border
      let inner0 = a, inner1 = b;
      const ly = y + 0.5 - cy;
      if (masked || border) {
        let half = -1;
        if (!op.ellipse && Math.abs(ly) <= hh - margin) half = Math.abs(ly) <= hh - Math.max(radius, margin) ? hw - margin : hw - Math.max(radius, margin);
        inner0 = half < 0 ? b : Math.max(a, Math.ceil(cx - half - 0.5) - x0);
        inner1 = half < 0 ? b : Math.min(b, Math.floor(cx + half - 0.5) + 1 - x0);
      }
      if (opaque && !chroma && !masked && !border && mode === 0 && op.opacity >= 1) {
        const base = y * W + x0;
        for (let k = a; k < b; k++) {
          const r = colour[k * 3], g = colour[k * 3 + 1], bl = colour[k * 3 + 2];
          dst32[base + k] = 0xff000000 |
            ((bl < 0 ? 0 : bl > 255 ? 255 : (bl + 0.5) | 0) << 16) |
            ((g < 0 ? 0 : g > 255 ? 255 : (g + 0.5) | 0) << 8) |
            (r < 0 ? 0 : r > 255 ? 255 : (r + 0.5) | 0);
        }
        continue;
      }
      for (let k = a; k < b; k++) {
        let r = colour[k * 3], g = colour[k * 3 + 1], bl = colour[k * 3 + 2];
        r = r < 0 ? 0 : r > 255 ? 255 : r;
        g = g < 0 ? 0 : g > 255 ? 255 : g;
        bl = bl < 0 ? 0 : bl > 255 ? 255 : bl;
        let cover = op.opacity;
        if ((masked || border) && (k < inner0 || k >= inner1)) {
          const sd = outlineDistance(x0 + k + 0.5 - cx, ly, hw, hh, radius, op.ellipse);
          if (masked) cover *= op.feather > 0 ? smoothstep(0, op.feather, -sd) : clamp01(0.5 - sd);
          if (border && -sd < border.width) {
            r = border.color[0];
            g = border.color[1];
            bl = border.color[2];
          }
        }
        const alpha = alphas[k] * cover;
        if (!(alpha > 0)) continue;
        const o = (y * W + x0 + k) * 4;
        if (mode !== 0) {
          r = blendChannel(mode, dst[o] / 255, r / 255) * 255;
          g = blendChannel(mode, dst[o + 1] / 255, g / 255) * 255;
          bl = blendChannel(mode, dst[o + 2] / 255, bl / 255) * 255;
        }
        dst[o] = dst[o] + (r - dst[o]) * alpha + 0.5;
        dst[o + 1] = dst[o + 1] + (g - dst[o + 1]) * alpha + 0.5;
        dst[o + 2] = dst[o + 2] + (bl - dst[o + 2]) * alpha + 0.5;
      }
    }
  }
}

/** chroma key and spill suppression over the row in `colour` / `alphas` */
function keyRow(chroma: ChromaParams, a: number, b: number): void {
  const [keyU, keyV] = chromaUV(chroma.r, chroma.g, chroma.b);
  const lo = chroma.similarity * 0.4;
  const hi = lo + chroma.smoothness * 0.3 + 0.001;
  const spillChannel = chroma.g >= chroma.b ? 1 : 2;
  const spill = chroma.spill;
  for (let k = a; k < b; k++) {
    const r = colour[k * 3] / 255, g = colour[k * 3 + 1] / 255, bl = colour[k * 3 + 2] / 255;
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    const du = (bl - luma) / 1.8556 - keyU;
    const dv = (r - luma) / 1.5748 - keyV;
    const d2 = du * du + dv * dv;
    if (d2 < hi * hi) alphas[k] *= d2 <= lo * lo ? 0 : smoothstep(lo, hi, Math.sqrt(d2));
    if (spill > 0) {
      const own = colour[k * 3 + spillChannel];
      const other = Math.max(colour[k * 3], colour[k * 3 + 3 - spillChannel]);
      if (other < own) colour[k * 3 + spillChannel] = own + (other - own) * spill;
    }
  }
}

/** the same tetrahedral lookup as grade(), written out for a whole row of 0..255 colours */
function gradeRow(lut: Float32Array, a: number, b: number): void {
  const n = LUT_SIZE;
  const scale = (n - 1) / 255;
  const dx = 3, dy = n * 3, dz = n * n * 3;
  const far = dx + dy + dz;
  for (let k = a; k < b; k++) {
    const x = colour[k * 3] * scale, y = colour[k * 3 + 1] * scale, z = colour[k * 3 + 2] * scale;
    const x0 = x >= n - 2 ? n - 2 : x | 0;
    const y0 = y >= n - 2 ? n - 2 : y | 0;
    const z0 = z >= n - 2 ? n - 2 : z | 0;
    const fx = x - x0, fy = y - y0, fz = z - z0;
    const o = z0 * dz + y0 * dy + x0 * dx;
    let p: number, q: number, w0: number, w1: number, w2: number, w3: number;
    if (fx > fy) {
      if (fy > fz) { p = dx; q = dx + dy; w0 = 1 - fx; w1 = fx - fy; w2 = fy - fz; w3 = fz; }
      else if (fx > fz) { p = dx; q = dx + dz; w0 = 1 - fx; w1 = fx - fz; w2 = fz - fy; w3 = fy; }
      else { p = dz; q = dx + dz; w0 = 1 - fz; w1 = fz - fx; w2 = fx - fy; w3 = fy; }
    } else if (fz > fy) { p = dz; q = dy + dz; w0 = 1 - fz; w1 = fz - fy; w2 = fy - fx; w3 = fx; }
    else if (fz > fx) { p = dy; q = dy + dz; w0 = 1 - fy; w1 = fy - fz; w2 = fz - fx; w3 = fx; }
    else { p = dy; q = dx + dy; w0 = 1 - fy; w1 = fy - fx; w2 = fx - fz; w3 = fz; }
    w0 *= 255; w1 *= 255; w2 *= 255; w3 *= 255;
    const i = o + p, j = o + q, l = o + far;
    colour[k * 3] = w0 * lut[o] + w1 * lut[i] + w2 * lut[j] + w3 * lut[l];
    colour[k * 3 + 1] = w0 * lut[o + 1] + w1 * lut[i + 1] + w2 * lut[j + 1] + w3 * lut[l + 1];
    colour[k * 3 + 2] = w0 * lut[o + 2] + w1 * lut[i + 2] + w2 * lut[j + 2] + w3 * lut[l + 2];
  }
}

// ---------------------------------------------------------------- rotated, no effects

function drawTurned(dst: Uint8Array, W: number, H: number, op: DrawOp, basis: Basis, hole: Box | null): void {
  const { pic, w, h, cx, cy, reveal } = op;
  const map = sourceMap(op.src, pic.region, pic.width, pic.height);
  const src = pixelsOf(pic);
  const { cos, sin, skew } = basis;
  const hw = w / 2, hh = h / 2;
  const box = layerBox(cx, cy, w, h, basis, W, H, 1);
  const pw = pic.width, ph = pic.height;
  const opaque = pic.opaque;
  const dst32 = new Uint32Array(dst.buffer, dst.byteOffset, dst.byteLength >> 2);
  for (let y = box.y0; y < box.y1; y++) {
    const dy = y + 0.5 - cy;
    const inHoleRow = hole !== null && y >= hole.y0 && y < hole.y1;
    for (let x = box.x0; x < box.x1; x++) {
      if (inHoleRow && x >= hole!.x0 && x < hole!.x1) continue;
      const dx = x + 0.5 - cx;
      const lx = dx * cos + dy * sin;
      const ly = -dx * sin + dy * cos;
      let lu = lx / w + 0.5;
      let lv = ly / h + 0.5;
      let cover = op.opacity;
      if (skew) {
        const ex = Math.abs(lx) - hw, ey = Math.abs(ly) - hh;
        if (ex > -0.5 || ey > -0.5) {
          const sd = ex > 0 && ey > 0 ? Math.hypot(ex, ey) : ex > ey ? ex : ey;
          if (sd >= 0.5) continue;
          cover *= 0.5 - sd;
        }
      } else if (lu < 0 || lu >= 1 || lv < 0 || lv >= 1) continue;
      if (reveal < 1 && lu > reveal) continue;
      if (op.flipH) lu = 1 - lu;
      if (op.flipV) lv = 1 - lv;
      let tx = lu * map.ax + map.bx;
      let ty = lv * map.ay + map.by;
      tx = tx < map.minX ? map.minX : tx > map.maxX ? map.maxX : tx;
      ty = ty < map.minY ? map.minY : ty > map.maxY ? map.maxY : ty;
      const ix = tx | 0, iy = ty | 0;
      const fx = ((tx - ix) * 256 + 0.5) | 0, fy = ((ty - iy) * 256 + 0.5) | 0;
      const p = iy * pw + ix;
      const right = ix + 1 < pw ? 1 : 0;
      const down = iy + 1 < ph ? pw : 0;
      const px = mix(mix(src[p], src[p + right], fx), mix(src[p + down], src[p + down + right], fx), fy);
      const o = (y * W + x) * 4;
      if (opaque && cover >= 1) {
        dst32[y * W + x] = px | 0xff000000;
      } else if (opaque) {
        dst[o] = dst[o] + ((px & 255) - dst[o]) * cover + 0.5;
        dst[o + 1] = dst[o + 1] + (((px >>> 8) & 255) - dst[o + 1]) * cover + 0.5;
        dst[o + 2] = dst[o + 2] + (((px >>> 16) & 255) - dst[o + 2]) * cover + 0.5;
      } else {
        if (px === 0) continue;
        const keep = 1 - ((px >>> 24) * cover) / 255;
        dst[o] = (px & 255) * cover + dst[o] * keep + 0.5;
        dst[o + 1] = ((px >>> 8) & 255) * cover + dst[o + 1] * keep + 0.5;
        dst[o + 2] = ((px >>> 16) & 255) * cover + dst[o + 2] * keep + 0.5;
      }
    }
  }
}

// ---------------------------------------------------------------- everything else

/** straight colour and alpha (0..1) sampled at layer coordinate (lu, lv) */
function sample(pic: Picture, map: SourceMap, lu: number, lv: number, out: Float64Array): void {
  let tx = lu * map.ax + map.bx;
  let ty = lv * map.ay + map.by;
  tx = tx < map.minX ? map.minX : tx > map.maxX ? map.maxX : tx;
  ty = ty < map.minY ? map.minY : ty > map.maxY ? map.maxY : ty;
  const ix = Math.floor(tx), iy = Math.floor(ty);
  const fx = tx - ix, fy = ty - iy;
  const data = pic.data;
  const stride = pic.width * 4;
  const p = iy * stride + ix * 4;
  const q = ix + 1 < pic.width ? p + 4 : p;
  const down = iy + 1 < pic.height ? stride : 0;
  const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
  const r = data[p] * w00 + data[q] * w10 + data[p + down] * w01 + data[q + down] * w11;
  const g = data[p + 1] * w00 + data[q + 1] * w10 + data[p + down + 1] * w01 + data[q + down + 1] * w11;
  const b = data[p + 2] * w00 + data[q + 2] * w10 + data[p + down + 2] * w01 + data[q + down + 2] * w11;
  if (pic.opaque) {
    out[0] = r / 255;
    out[1] = g / 255;
    out[2] = b / 255;
    out[3] = 1;
    return;
  }
  const a = data[p + 3] * w00 + data[q + 3] * w10 + data[p + down + 3] * w01 + data[q + down + 3] * w11;
  if (a <= 0) {
    out[0] = out[1] = out[2] = out[3] = 0;
    return;
  }
  out[0] = r / a;
  out[1] = g / a;
  out[2] = b / a;
  out[3] = a / 255;
}

const tapA = new Float64Array(4);
const tapB = new Float64Array(4);
const tapC = new Float64Array(4);

/** sample() with the red and blue channels shifted apart by `shift` (in lu) */
function sampleShifted(pic: Picture, map: SourceMap, lu: number, lv: number, shift: number, out: Float64Array): void {
  sample(pic, map, lu, lv, out);
  if (shift > 0) {
    sample(pic, map, lu + shift, lv, tapC);
    out[0] = tapC[0];
    sample(pic, map, lu - shift, lv, tapC);
    out[2] = tapC[2];
  }
}

/** tetrahedral lookup of (r, g, b) in the grading cube, written back into `out` */
function grade(lut: Float32Array, out: Float64Array): void {
  const n = LUT_SIZE;
  const x = out[0] * (n - 1), y = out[1] * (n - 1), z = out[2] * (n - 1);
  const x0 = x >= n - 2 ? n - 2 : x | 0;
  const y0 = y >= n - 2 ? n - 2 : y | 0;
  const z0 = z >= n - 2 ? n - 2 : z | 0;
  const fx = x - x0, fy = y - y0, fz = z - z0;
  const dx = 3, dy = n * 3, dz = n * n * 3;
  const o = (z0 * n * n + y0 * n + x0) * 3;
  let a: number, b: number, w0: number, w1: number, w2: number, w3: number;
  if (fx > fy) {
    if (fy > fz) { a = dx; b = dx + dy; w0 = 1 - fx; w1 = fx - fy; w2 = fy - fz; w3 = fz; }
    else if (fx > fz) { a = dx; b = dx + dz; w0 = 1 - fx; w1 = fx - fz; w2 = fz - fy; w3 = fy; }
    else { a = dz; b = dx + dz; w0 = 1 - fz; w1 = fz - fx; w2 = fx - fy; w3 = fy; }
  } else if (fz > fy) { a = dz; b = dy + dz; w0 = 1 - fz; w1 = fz - fy; w2 = fy - fx; w3 = fx; }
  else if (fz > fx) { a = dy; b = dy + dz; w0 = 1 - fy; w1 = fy - fz; w2 = fz - fx; w3 = fx; }
  else { a = dy; b = dx + dy; w0 = 1 - fy; w1 = fy - fx; w2 = fx - fz; w3 = fz; }
  const end = o + dx + dy + dz;
  for (let c = 0; c < 3; c++) out[c] = w0 * lut[o + c] + w1 * lut[o + a + c] + w2 * lut[o + b + c] + w3 * lut[end + c];
}

function softLight(b: number, s: number): number {
  if (s <= 0.5) return b - (1 - 2 * s) * b * (1 - b);
  const d = b <= 0.25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b);
  return b + (2 * s - 1) * (d - b);
}

function blendChannel(mode: number, b: number, s: number): number {
  switch (mode) {
    case 1: return b * s;
    case 2: return b + s - b * s;
    case 3: return b <= 0.5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s);
    case 4: return Math.min(1, b + s);
    case 5: return Math.min(b, s);
    case 6: return Math.max(b, s);
    case 7: return Math.abs(b - s);
    case 8: return softLight(b, s);
    default: return s;
  }
}

function chromaUV(r: number, g: number, b: number): [number, number] {
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return [(b - y) / 1.8556, (r - y) / 1.5748];
}

function drawFull(dst: Uint8Array, W: number, H: number, op: DrawOp, basis: Basis, frame: number, hole: Box | null): void {
  const { pic, w, h, cx, cy, reveal, chroma, lut, border } = op;
  const map = sourceMap(op.src, pic.region, pic.width, pic.height);
  const { cos, sin, skew } = basis;
  const masked = isMasked(op);
  const hw = w / 2, hh = h / 2;
  const radius = Math.min(op.cornerRadius, hw, hh);
  const box = layerBox(cx, cy, w, h, basis, W, H, 1);
  const mode = BLEND_INDEX[op.blend] ?? 0;
  const shift = op.chromatic > 0 ? op.chromatic / w : 0;
  const sharpen = op.sharpen * 0.8;
  const dx1 = op.sharpenStep / w, dy1 = op.sharpenStep / h;
  const step = Math.floor(frame / 2);
  const key = chroma ? chromaUV(chroma.r, chroma.g, chroma.b) : null;
  const lo = chroma ? chroma.similarity * 0.4 : 0;
  const hi = chroma ? lo + chroma.smoothness * 0.3 + 0.001 : 0;
  const col = new Float64Array(4);

  for (let y = box.y0; y < box.y1; y++) {
    const dy = y + 0.5 - cy;
    const inHoleRow = hole !== null && y >= hole.y0 && y < hole.y1;
    for (let x = box.x0; x < box.x1; x++) {
      if (inHoleRow && x >= hole!.x0 && x < hole!.x1) continue;
      const dx = x + 0.5 - cx;
      const lx = dx * cos + dy * sin;
      const ly = -dx * sin + dy * cos;
      let lu = lx / w + 0.5;
      let lv = ly / h + 0.5;
      let sd = 0;
      let coverage = 1;
      if (skew) {
        sd = outlineDistance(lx, ly, hw, hh, radius, op.ellipse);
        if (sd >= 0.5) continue;
      } else {
        if (lu < 0 || lu >= 1 || lv < 0 || lv >= 1) continue;
        if (masked || border) sd = outlineDistance(lx, ly, hw, hh, radius, op.ellipse);
      }
      if (reveal < 1 && lu > reveal) continue;
      if (masked || skew) {
        coverage = op.feather > 0 ? smoothstep(0, op.feather, -sd) : clamp01(0.5 - sd);
        if (coverage <= 0) continue;
      }

      if (op.flipH) lu = 1 - lu;
      if (op.flipV) lv = 1 - lv;
      if (op.mirror && lu > 0.5) lu = 1 - lu;
      if (op.pixelate > 0) {
        lu = ((Math.floor((lu * w) / op.pixelate + 1e-3) + 0.5) * op.pixelate) / w;
        lv = ((Math.floor((lv * h) / op.pixelate + 1e-3) + 0.5) * op.pixelate) / h;
      }
      if (op.glitch > 0) {
        const band = Math.floor(lv * 32 + 1e-4);
        if (hash3(band, step, 7) < op.glitch * 0.5) lu += (hash3(band, step, 13) - 0.5) * 0.3 * op.glitch;
      }

      sampleShifted(pic, map, lu, lv, shift, col);
      let alpha = col[3];
      if (sharpen > 0) {
        const r = col[0], g = col[1], b = col[2];
        let sr = 4 * r, sg = 4 * g, sb = 4 * b;
        sampleShifted(pic, map, lu - dx1, lv, shift, tapA);
        sr -= tapA[0]; sg -= tapA[1]; sb -= tapA[2];
        sampleShifted(pic, map, lu + dx1, lv, shift, tapB);
        sr -= tapB[0]; sg -= tapB[1]; sb -= tapB[2];
        sampleShifted(pic, map, lu, lv - dy1, shift, tapA);
        sr -= tapA[0]; sg -= tapA[1]; sb -= tapA[2];
        sampleShifted(pic, map, lu, lv + dy1, shift, tapB);
        sr -= tapB[0]; sg -= tapB[1]; sb -= tapB[2];
        col[0] = clamp01(r + sharpen * sr);
        col[1] = clamp01(g + sharpen * sg);
        col[2] = clamp01(b + sharpen * sb);
      }
      if (chroma) {
        const luma = 0.2126 * col[0] + 0.7152 * col[1] + 0.0722 * col[2];
        const du = (col[2] - luma) / 1.8556 - key![0];
        const dv = (col[0] - luma) / 1.5748 - key![1];
        alpha *= smoothstep(lo, hi, Math.sqrt(du * du + dv * dv));
        if (chroma.spill > 0) {
          if (chroma.g >= chroma.b) col[1] += (Math.min(col[1], Math.max(col[0], col[2])) - col[1]) * chroma.spill;
          else col[2] += (Math.min(col[2], Math.max(col[0], col[1])) - col[2]) * chroma.spill;
        }
      }
      if (lut) grade(lut, col);
      if (op.vignette > 0) {
        const d = Math.sqrt((lu - 0.5) * (lu - 0.5) + (lv - 0.5) * (lv - 0.5)) * 1.41421356;
        const k = 1 - op.vignette * 0.85 * smoothstep(0.35, 1.05, d);
        col[0] *= k; col[1] *= k; col[2] *= k;
      }
      if (op.grain > 0) {
        const n = (hash3(x, y, frame) - 0.5) * op.grain * 0.25;
        col[0] += n; col[1] += n; col[2] += n;
      }
      let r = clamp01(col[0]), g = clamp01(col[1]), b = clamp01(col[2]);
      if (border && -sd < border.width) {
        r = border.color[0] / 255;
        g = border.color[1] / 255;
        b = border.color[2] / 255;
      }
      const a = alpha * coverage * op.opacity;
      if (a <= 0) continue;
      const o = (y * W + x) * 4;
      if (mode !== 0) {
        r = blendChannel(mode, dst[o] / 255, r);
        g = blendChannel(mode, dst[o + 1] / 255, g);
        b = blendChannel(mode, dst[o + 2] / 255, b);
      }
      dst[o] = dst[o] + (r * 255 - dst[o]) * a + 0.5;
      dst[o + 1] = dst[o + 1] + (g * 255 - dst[o + 1]) * a + 0.5;
      dst[o + 2] = dst[o + 2] + (b * 255 - dst[o + 2]) * a + 0.5;
    }
  }
}
