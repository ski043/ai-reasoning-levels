// Per-pixel work on the CPU: table lookup, chroma key, sharpening, channel shift. The inner loops are WebAssembly
// SIMD (see wasm/build.mjs). src/client/engine/gl-pixels.ts does the same maths in WebGL2.
import { chromaParams, matteParams, type Lut, type PixelFx } from './env';
import { PIXELS_WASM } from './wasm/pixels-wasm';

interface Kernels {
  memory: WebAssembly.Memory;
  lut(src: number, dst: number, end: number, tab: number, strideG: number, strideB: number): void;
  curve(src: number, dst: number, end: number, tab: number): void;
  split(src: number, dst: number, end: number, d0: number, d1: number): void;
  sharpen(src: number, dst: number, end: number, n: number, s: number, w: number, e: number, k: number): void;
  chroma(src: number, dst: number, end: number, n: number, s: number, ku: number, kv: number, du: number, dv: number, lo: number, inv: number, spill: number): void;
  matte(src: number, dst: number, end: number, at: number, gain: number, mix: number): void;
}

const MAX_LUT = 33;
const LUT_SLOTS = 6;
const LUT_BYTES = MAX_LUT ** 3 * 8 + 8;
const TAB = 0, CURVE = 3 * 2048, POINTS = CURVE + 1024, LUTS = 8192;
const FRAMES = LUTS + LUT_SLOTS * LUT_BYTES + 56;
/** The kernels work on 16 bytes at a time and may run past the end of a row. */
const SLACK = 64;

let compiled: WebAssembly.Module | undefined;

export class CpuPixels {
  #k: Kernels;
  #slots: { key: string; used: number }[] = [];
  #clock = 0;

  constructor() {
    compiled ??= new WebAssembly.Module(Uint8Array.from(atob(PIXELS_WASM), (c) => c.charCodeAt(0)));
    this.#k = new WebAssembly.Instance(compiled).exports as unknown as Kernels;
  }

  /** `src` is straight-alpha RGBA, w x h. The returned bytes are only valid until the next call. */
  run(src: Uint8Array | Uint8ClampedArray, w: number, h: number, fx: PixelFx): Uint8ClampedArray<ArrayBuffer> {
    const k = this.#k, bytes = w * h * 4;
    const matte = matteParams(fx.chroma, w, h);
    const margin = Math.max(4, Math.abs(Math.round(fx.split?.dx ?? 0)), fx.sharpen?.radius ?? 0, matte?.reach ?? 0);
    const stride = (w + 2 * margin) * 4;
    const tight = FRAMES, padded = (tight + bytes + SLACK + 15) & ~15;
    this.#reserve(padded + stride * h + SLACK);
    const mem = new Uint8Array(k.memory.buffer);
    mem.set(src.length === bytes ? src : src.subarray(0, bytes), tight);

    /** Copies the current picture with its edge pixels repeated to the sides, then calls `row` for each line. */
    const rows = (row: (from: number, to: number, end: number, up: number, down: number, y: number) => void, dy = 1) => {
      const px = new Uint32Array(k.memory.buffer);
      for (let y = 0; y < h; y++) {
        const a = tight + y * w * 4, b = padded + y * stride, left = b >> 2, right = left + margin + w;
        mem.copyWithin(b + margin * 4, a, a + w * 4);
        px.fill(px[a >> 2], left, left + margin);
        px.fill(px[(a >> 2) + w - 1], right, right + margin);
      }
      for (let y = 0; y < h; y++) {
        const from = padded + y * stride + margin * 4;
        row(from, tight + y * w * 4, from + w * 4, -Math.min(y, dy) * stride, Math.min(h - 1 - y, dy) * stride, y);
      }
    };

    if (fx.split) {
      const dx = Math.round(fx.split.dx) * 4, dy = Math.round(fx.split.dy);
      if (dx || dy) {
        rows((from, to, end, up, down) => {
          const [red, blue] = dy >= 0 ? [up, down] : [down, up];
          k.split(from, to, end, red - dx, blue + dx);
        }, Math.abs(dy));
      }
    }
    if (fx.chroma) {
      const c = chromaParams(fx.chroma);
      rows((from, to, end, up, down) => k.chroma(from, to, end, up, down, c.ku, c.kv, c.du, c.dv, c.lo, c.inv, c.spill));
    }
    if (matte) {
      const at = new Int32Array(k.memory.buffer, POINTS, matte.points.length);
      rows((from, to, end, _up, _down, y) => {
        matte.points.forEach(([dx, dy], i) => { at[i] = (Math.min(h - 1, Math.max(0, y + dy)) - y) * stride + dx * 4; });
        k.matte(from, to, end, POINTS, matte.gain, matte.mix);
      });
    }
    if (fx.lut) {
      const n = fx.lut.size;
      this.#useLut(fx.lut);
      k.lut(tight, tight, tight + bytes, TAB, n * 8, n * n * 8);
    }
    if (fx.sharpen && fx.sharpen.amount > 0) {
      const r = Math.max(1, Math.round(fx.sharpen.radius)), amount = Math.min(127, Math.round(fx.sharpen.amount * 64));
      rows((from, to, end, up, down) => k.sharpen(from, to, end, up, down, -r * 4, r * 4, amount), r);
    }
    if (fx.curve) {
      mem.set(fx.curve.data, CURVE);
      k.curve(tight, tight, tight + bytes, CURVE);
    }
    return new Uint8ClampedArray(k.memory.buffer as ArrayBuffer, tight, bytes);
  }

  #reserve(bytes: number) {
    const missing = bytes - this.#k.memory.buffer.byteLength;
    if (missing > 0) this.#k.memory.grow(Math.ceil(missing / 65536));
  }

  /** Puts the table into memory if it is not there yet and points the index table at it. */
  #useLut(lut: Lut) {
    if (lut.size > MAX_LUT) throw new Error(`Tables can have at most ${MAX_LUT} steps`);
    let slot = this.#slots.findIndex((s) => s.key === lut.key);
    if (slot < 0) {
      if (this.#slots.length < LUT_SLOTS) slot = this.#slots.push({ key: lut.key, used: 0 }) - 1;
      else slot = this.#slots.reduce((best, s, i, all) => (s.used < all[best].used ? i : best), 0);
      this.#slots[slot].key = lut.key;
      const to = new Int16Array(this.#k.memory.buffer, LUTS + slot * LUT_BYTES, lut.size ** 3 * 4);
      for (let i = 0, o = 0; o < to.length; i += 3, o += 4) {
        to[o] = lut.data[i] << 6; to[o + 1] = lut.data[i + 1] << 6; to[o + 2] = lut.data[i + 2] << 6;
      }
    }
    this.#slots[slot].used = ++this.#clock;
    const tab = new Int32Array(this.#k.memory.buffer, TAB, 3 * 512);
    for (let v = 0; v < 256; v++) {
      const p = (v * (lut.size - 1)) / 255, i = Math.min(lut.size - 2, Math.floor(p));
      const f = Math.min(32767, Math.round((p - i) * 32768));
      for (let c = 0; c < 3; c++) {
        tab[c * 512 + v * 2] = i * lut.size ** c * 8 + (c ? 0 : LUTS + slot * LUT_BYTES);
        tab[c * 512 + v * 2 + 1] = f;
      }
    }
  }
}
