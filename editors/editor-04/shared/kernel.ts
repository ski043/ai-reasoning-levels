import type { Cube } from './color.ts'
import type { PixelSpec } from './fx.ts'

/** What build/pixels.wasm exports (see kernel/pixels.ts). */
export interface KernelExports {
  memory: WebAssembly.Memory
  alloc(n: number): number
  release(p: number): void
  applyCube(px: number, count: number, lut: number, n: number): void
  applyKey(px: number, count: number, u: number, v: number, sim: number, smooth: number, spill: number, ch: number): void
  sharpen(src: number, dst: number, w: number, h: number, amount: number, step: number): void
  split(src: number, dst: number, w: number, h: number, d: number): void
  yuvToRgba(src: number, dst: number, w: number, h: number, rv: number, gu: number, gv: number, bu: number, tmp: number): void
}

export const KERNEL_IMPORTS = { env: { abort() { throw new Error('pixel kernel failed') } } }
export const yuvSize = (w: number, h: number) => w * h + 2 * ((w + 1) >> 1) * ((h + 1) >> 1)
// Luma weights of red and blue in each matrix.
const WEIGHTS: Record<string, [number, number]> = { bt601: [0.299, 0.114], bt709: [0.2126, 0.0722], bt2020: [0.2627, 0.0593], smpte240m: [0.212, 0.087] }

export class Kernel {
  private k: KernelExports
  private buffers: [number, number] = [0, 0]
  private size = 0
  private cubes = new Map<Cube, number>()
  private yuv = { size: 0, src: 0, dst: 0, tmp: 0 }
  constructor(exports: unknown) { this.k = exports as KernelExports }

  private cubeAt(c: Cube): number {
    const { k, cubes } = this, hit = cubes.get(c)
    if (hit) return hit
    if (cubes.size > 24) { const [old, p] = cubes.entries().next().value as [Cube, number]; k.release(p); cubes.delete(old) }
    const n = c.size ** 3, p = k.alloc(n * 16), f = new Float32Array(k.memory.buffer, p, n * 4)
    for (let i = 0; i < n; i++) { f[i * 4] = c.data[i * 3] * 255; f[i * 4 + 1] = c.data[i * 3 + 1] * 255; f[i * 4 + 2] = c.data[i * 3 + 2] * 255 }
    cubes.set(c, p)
    return p
  }

  /** Applies the spec to RGBA pixels in place. */
  run(data: Uint8Array | Uint8ClampedArray, w: number, h: number, s: PixelSpec) {
    const { k } = this, bytes = w * h * 4
    if (bytes > this.size) { for (const b of this.buffers) if (b) k.release(b); this.size = bytes; this.buffers = [k.alloc(bytes), k.alloc(bytes)] }
    const cube = s.cube ? this.cubeAt(s.cube) : 0
    let [a, b] = this.buffers
    new Uint8Array(k.memory.buffer, a, bytes).set(data)
    if (s.key) k.applyKey(a, w * h, s.key.u, s.key.v, s.key.similarity, s.key.smoothness, s.key.spill, s.key.channel)
    if (s.cube) k.applyCube(a, w * h, cube, s.cube.size)
    if (s.sharpen) { k.sharpen(a, b, w, h, s.sharpen, s.sharpenStep ?? 1); [a, b] = [b, a] }
    if (s.split) { k.split(a, b, w, h, s.split); [a, b] = [b, a] }
    data.set(new Uint8Array(k.memory.buffer, a, bytes))
  }

  /** Converts one planar picture to RGBA. The result is only valid until the next call. */
  yuvToRgba(data: Uint8Array, w: number, h: number, matrix: string): Uint8ClampedArray {
    const { k } = this, size = w * h * 4
    if (size > this.yuv.size) {
      for (const p of [this.yuv.src, this.yuv.dst, this.yuv.tmp]) if (p) k.release(p)
      this.yuv = { size, src: k.alloc(yuvSize(w, h) + 64), dst: k.alloc(size + 64), tmp: k.alloc((w + h + 64) * 4 + 128) }
    }
    const [kr, kb] = WEIGHTS[matrix] ?? WEIGHTS.bt709, kg = 1 - kr - kb, c = 255 / 224, q = (v: number) => Math.round((v / 2) * 32768)
    new Uint8Array(k.memory.buffer, this.yuv.src, data.length).set(data)
    k.yuvToRgba(this.yuv.src, this.yuv.dst, w, h, q(2 * (1 - kr) * c), q((-2 * kb * (1 - kb) * c) / kg), q((-2 * kr * (1 - kr) * c) / kg), q(2 * (1 - kb) * c - 2), this.yuv.tmp)
    return new Uint8ClampedArray(k.memory.buffer, this.yuv.dst, size)
  }
}
