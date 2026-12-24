// Between the decoders' YUV pictures and the compositor's RGBA ones. ffmpeg can do this too, but its exact conversion
// takes ten times as long as these kernels, and RGBA frames are almost three times as large to pass around.
//
// Pictures are planar 4:2:0, BT.709, limited range, with chroma where H.264 puts it: on the left of each pair of
// pixels, between the two rows.
import { YUV_WASM } from './wasm/yuv-wasm';

interface Kernels {
  memory: WebAssembly.Memory;
  upright(near: number, far: number, dst: number, end: number): void;
  toRgba(y: number, u: number, v: number, dst: number, end: number): void;
  luma(src: number, dst: number, end: number): void;
  chroma(row0: number, row1: number, u: number, v: number, endU: number): void;
}

/** Room behind each row, because the kernels work on whole blocks. */
const SLACK = 64;
const align = (n: number) => (n + 15) & ~15;
const half = (n: number) => (n + 1) >> 1;

/** Bytes of one 4:2:0 picture. */
export const yuvBytes = (w: number, h: number) => w * h + 2 * half(w) * half(h);

let compiled: WebAssembly.Module | undefined;
function kernels(bytes: number): Kernels {
  compiled ??= new WebAssembly.Module(Buffer.from(YUV_WASM, 'base64'));
  const k = new WebAssembly.Instance(compiled).exports as unknown as Kernels;
  const missing = bytes - k.memory.buffer.byteLength;
  if (missing > 0) k.memory.grow(Math.ceil(missing / 65536));
  return k;
}

/** Turns decoded pictures of one size into RGBA. */
export class ToRgba {
  readonly #k: Kernels;
  readonly #mem: Uint8Array;
  readonly #rgba: Uint8Array;
  readonly #at: { y: number; u: number; v: number; cu: number; cv: number; rgba: number };

  constructor(readonly width: number, readonly height: number) {
    const cw = half(width), row = align(width + SLACK), sums = align(2 * cw + SLACK);
    // Chroma rows start one row in, so that the sample after the last can be repeated.
    const y = 16, u = y + row, v = u + row * half(height), cu = v + row * half(height), cv = cu + sums, rgba = cv + sums;
    this.#at = { y, u, v, cu, cv, rgba };
    this.#k = kernels(rgba + width * height * 4 + SLACK);
    this.#mem = new Uint8Array(this.#k.memory.buffer);
    this.#rgba = this.#mem.subarray(rgba, rgba + width * height * 4);
  }

  /** The result is only valid until the next call. */
  run(yuv: Uint8Array): Uint8Array {
    const { width: w, height: h } = this, k = this.#k, mem = this.#mem, at = this.#at;
    const cw = half(w), ch = half(h), row = align(w + SLACK), sums = 2 * cw;
    for (const [plane, to] of [[w * h, at.u], [w * h + cw * ch, at.v]]) {
      for (let y = 0; y < ch; y++) mem.set(yuv.subarray(plane + y * cw, plane + (y + 1) * cw), to + y * row);
    }
    const last = new Int16Array(k.memory.buffer);
    for (let y = 0; y < h; y++) {
      const near = y >> 1, far = Math.min(ch - 1, Math.max(0, y & 1 ? near + 1 : near - 1));
      k.upright(at.u + near * row, at.u + far * row, at.cu, at.cu + sums);
      k.upright(at.v + near * row, at.v + far * row, at.cv, at.cv + sums);
      last[(at.cu + sums) >> 1] = last[((at.cu + sums) >> 1) - 1];
      last[(at.cv + sums) >> 1] = last[((at.cv + sums) >> 1) - 1];
      mem.set(yuv.subarray(y * w, (y + 1) * w), at.y);
      const to = at.rgba + y * w * 4;
      k.toRgba(at.y, at.cu, at.cv, to, to + w * 4);
    }
    return this.#rgba;
  }
}

/** Turns finished frames of one size (even sides, opaque) into 4:2:0. */
export class ToYuv {
  readonly #k: Kernels;
  readonly #mem: Uint8Array;
  readonly #at: { rows: [number, number]; y: number; u: number; v: number };

  constructor(readonly width: number, readonly height: number) {
    // One pixel is repeated on each side of a row.
    const row = align(width * 4 + SLACK), out = align(width + SLACK), first = 16;
    const y = first + 2 * row;
    this.#at = { rows: [first, first + row], y, u: y + out, v: y + 2 * out };
    this.#k = kernels(y + 3 * out);
    this.#mem = new Uint8Array(this.#k.memory.buffer);
  }

  run(rgba: Uint8Array, out: Uint8Array): void {
    const { width: w, height: h } = this, k = this.#k, mem = this.#mem, { rows, y: ly, u, v } = this.#at;
    const px = new Uint32Array(k.memory.buffer), cw = w / 2, stride = w * 4;
    for (let y = 0; y < h; y += 2) {
      for (let i = 0; i < 2; i++) {
        const at = rows[i];
        mem.set(rgba.subarray((y + i) * stride, (y + i + 1) * stride), at);
        px[(at >> 2) - 1] = px[at >> 2];
        px[(at >> 2) + w] = px[(at >> 2) + w - 1];
        k.luma(at, ly, ly + w);
        out.set(mem.subarray(ly, ly + w), (y + i) * w);
      }
      k.chroma(rows[0], rows[1], u, v, u + cw);
      out.set(mem.subarray(u, u + cw), w * h + (y / 2) * cw);
      out.set(mem.subarray(v, v + cw), w * h + (h / 2 + y / 2) * cw);
    }
  }
}
