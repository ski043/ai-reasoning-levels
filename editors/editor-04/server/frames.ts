import type { ChildProcess } from 'node:child_process'
import { shownSize, type Need } from '../shared/compose.ts'
import { clamp, exactFps, fpsFraction, speedOf } from '../shared/time.ts'
import type { Clip } from '../shared/types.ts'
import type { MediaRow } from './db.ts'
import { runTool, start } from './ff.ts'
import { yuvSize } from '../shared/kernel.ts'
import { matrixAfter, steadyFrames } from './source.ts'

/** `matrix` is set if the data is planar 4:2:0 and not RGBA yet. */
export interface Raw { data: Uint8ClampedArray; w: number; h: number; n: number; matrix: string | null }

/** Reads raw pictures from ffmpeg, one after another. */
class Stream {
  private c: ChildProcess
  private size: number
  private ready: Uint8ClampedArray[] = []
  private free: Uint8ClampedArray[] = []
  private cur: Uint8ClampedArray
  private at = 0
  private ended = false
  private wake: (() => void) | null = null
  constructor(args: string[], size: number) {
    this.size = size
    this.cur = new Uint8ClampedArray(this.size)
    this.c = start('ffmpeg', args)
    this.c.stderr?.resume()
    const out = this.c.stdout as NonNullable<ChildProcess['stdout']>
    out.on('data', (b: Buffer) => {
      let i = 0
      while (i < b.length) {
        const n = Math.min(b.length - i, this.size - this.at)
        this.cur.set(b.subarray(i, i + n), this.at)
        i += n; this.at += n
        if (this.at === this.size) { this.ready.push(this.cur); this.cur = this.free.pop() ?? new Uint8ClampedArray(this.size); this.at = 0; this.ping() }
      }
      if (this.ready.length >= 3) out.pause()
    })
    const end = () => { this.ended = true; this.ping() }
    out.on('end', end); this.c.on('error', end); this.c.on('close', end)
  }
  private ping() { const w = this.wake; this.wake = null; w?.() }
  async next(): Promise<Uint8ClampedArray | null> {
    while (!this.ready.length) { if (this.ended) return null; await new Promise<void>((r) => { this.wake = r }) }
    const f = this.ready.shift() as Uint8ClampedArray
    if (this.ready.length < 2) this.c.stdout?.resume()
    return f
  }
  recycle(f: Uint8ClampedArray) { if (this.free.length < 4) this.free.push(f) }
  close() { this.ended = true; this.c.stdout?.destroy(); this.c.kill('SIGKILL') }
}

/** Gives the pictures of one item for the frames of an export, in order. */
export class ItemFrames {
  private item: Clip; private m: MediaRow
  readonly w: number; readonly h: number
  private size: number; private matrix: string | null
  private stream: Stream | null = null
  private s0 = 0; private rate = 0; private rateText = ''
  private k = -1
  private cur: Uint8ClampedArray | null = null
  private n = 0
  private back: { from: number; frames: Uint8ClampedArray[] } | null = null   // for playing backwards
  used = 0

  constructor(item: Clip, m: MediaRow, W: number, H: number, fps: number) {
    this.item = item; this.m = m
    const mw = m.width as number, mh = m.height as number
    let [w, h] = shownSize(item, mw, mh, W, H)
    // Let ffmpeg scale to the size that will be seen, but never carry more than is useful.
    const [rw, rh] = m.internal.size ?? [mw, mh]
    if (w * h > Math.max(rw * rh, W * H * 1.05) || w > 8192 || h > 8192) { const k = Math.min(1, 4096 / Math.max(rw, rh)); w = rw * k; h = rh * k }
    const W0 = Math.max(2, Math.round(w)), H0 = Math.max(2, Math.round(h))
    this.w = W0; this.h = H0
    this.matrix = m.internal.still || m.internal.alpha ? null : matrixAfter(m)
    this.size = this.matrix ? yuvSize(W0, H0) : W0 * H0 * 4
    const speed = speedOf(item)
    if (item.speedCurve && item.speedCurve.length >= 2) { this.rate = clamp(Math.max(m.internal.srcFps, exactFps(fps)), 10, 120); this.rateText = String(this.rate) } else {
      const [n, d] = fpsFraction(fps)
      this.rate = exactFps(fps) / speed
      this.rateText = speed === 1 ? `${n}/${d}` : `${Math.round(n * 100000)}/${Math.round(d * speed * 100000)}`
    }
  }

  private args(t0: number, count?: number) {
    const { input, filter } = steadyFrames(this.m, t0, this.rateText, this.w, this.h, this.matrix ? 'yuv' : 'rgba')
    return ['-v', 'error', '-nostdin', ...input, ...(this.m.internal.still ? [] : ['-map', `0:${this.m.internal.video}`]), '-an', '-sn', '-dn', '-vf', filter, ...(count ? ['-frames:v', String(count)] : []), '-f', 'rawvideo', '-pix_fmt', this.matrix ? 'yuv420p' : 'rgba', 'pipe:1']
  }

  async at(need: Need): Promise<Raw | null> {
    const d = (x: Uint8ClampedArray | null) => (x ? { data: x, w: this.w, h: this.h, n: this.n, matrix: this.matrix } : null)
    if (this.m.internal.still) {
      if (!this.cur) { const { out } = await runTool('ffmpeg', this.args(0, 1), { timeout: 120_000 }); if (out.length >= this.w * this.h * 4) this.cur = new Uint8ClampedArray(out.buffer, out.byteOffset, this.w * this.h * 4); this.n++ }
      return d(this.cur)
    }
    const s = clamp(need.src, 0, Math.max(0, (this.m.duration as number) - 0.0005))
    if (this.item.reverse) return d(await this.backwards(s))
    if (!this.stream) { this.s0 = s; this.stream = new Stream(this.args(s), this.size); this.k = -1 }
    const want = Math.max(0, Math.round((s - this.s0) * this.rate))
    while (this.k < want) {
      const f = await this.stream.next()
      if (!f) break                                       // after the last picture it stays on screen
      if (this.cur) this.stream.recycle(this.cur)
      this.cur = f; this.k++; this.n++
    }
    if (!this.cur && this.s0 > 0) {
      // The picture ends before the sound does. Show its last frame.
      const { out } = await runTool('ffmpeg', this.args(Math.max(0, this.s0 - 3)), { timeout: 120_000 }).catch(() => ({ out: Buffer.alloc(0) }))
      const { size } = this, count = Math.floor(out.length / size)
      if (count) { this.cur = new Uint8ClampedArray(out.subarray((count - 1) * size, count * size)); this.n++; this.k = Number.MAX_SAFE_INTEGER }
    }
    return d(this.cur)
  }

  /** Decodes short parts forward and gives them back in reverse. */
  private async backwards(s: number): Promise<Uint8ClampedArray | null> {
    const { size } = this
    const count = clamp(Math.floor(160e6 / size), 6, 45)
    // show the frame that ends here, not the one that starts here
    s = Math.max(0, s - Math.min(0.5 / this.rate, 0.02))
    if (!this.back || s < this.back.from - 1e-6 || !this.back.frames.length) {
      const from = Math.max(0, s - (count - 1) / this.rate)
      const { out } = await runTool('ffmpeg', this.args(from, Math.round((s - from) * this.rate) + 1), { timeout: 120_000 }).catch(() => ({ out: Buffer.alloc(0) }))
      const frames: Uint8ClampedArray[] = []
      for (let i = 0; i + size <= out.length; i += size) frames.push(new Uint8ClampedArray(out.buffer, out.byteOffset + i, size))
      this.back = { from, frames }
    }
    const f = this.back.frames[clamp(Math.round((s - this.back.from) * this.rate), 0, Math.max(0, this.back.frames.length - 1))]
    if (f && f !== this.cur) { this.cur = f; this.n++ }
    return this.cur
  }
  close() { this.stream?.close(); this.stream = null; this.back = null; this.cur = null }
}
