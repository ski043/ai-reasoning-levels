// Renders in its own process, so a crash or a heavy picture never touches the server.
import { once } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import { createCanvas, GlobalFonts, ImageData } from '@napi-rs/canvas'
import { BLOCK, Mixer, type Pcm } from '../shared/audio.ts'
import { parseCube, type Cube } from '../shared/color.ts'
import { Composer, neededFrames, type Env, type Frame } from '../shared/compose.ts'
import { allFaces } from '../shared/fonts.ts'
import { exactFps, fpsFraction, timescale } from '../shared/time.ts'
import type { ExportOptions, Project } from '../shared/types.ts'
import { dirs, FONT_DIR } from './config.ts'
import type { MediaRow } from './db.ts'
import { killAll, start } from './ff.ts'
import { ItemFrames } from './frames.ts'
import { loadKernel } from './pixels.ts'
import { pcmPath } from './source.ts'

export interface PieceJob { kind: 'piece'; project: Project; media: MediaRow[]; from: number; count: number; out: string; options: ExportOptions; W: number; H: number; threads: number }
export interface SoundJob { kind: 'sound'; project: Project; media: MediaRow[]; from: number; samples: number; out: string }
export interface StillJob { kind: 'still'; project: Project; media: MediaRow[]; time: number; out: string; W: number; H: number }
export type Job = PieceJob | SoundJob | StillJob
export type Reply = { frames: number } | { done: true } | { error: string }

const kernel = loadKernel()
for (const f of allFaces()) GlobalFonts.registerFromPath(path.join(FONT_DIR, f.file), f.family)

const newCanvas = (w: number, h: number) => { const canvas = createCanvas(w, h); return { canvas, ctx: canvas.getContext('2d') } }
const lutCache = new Map<string, Cube | null>()
function lut(id: string): Cube | null {
  if (!/^[a-f0-9]{16,64}$/.test(id)) return null
  let c = lutCache.get(id)
  if (c === undefined) { try { c = parseCube(fs.readFileSync(path.join(dirs.luts, `${id}.cube`), 'utf8')) } catch { c = null } lutCache.set(id, c) }
  return c
}

class Renderer {
  private p: Project; private media: Map<string, MediaRow>; private W: number; private H: number
  private items = new Map<string, ItemFrames>()
  private now = new Map<string, Frame>()
  private pics = new Map<string, { canvas: any; ctx: any; n: number }>()
  private round = 0
  composer: Composer
  canvas: any; ctx: any
  constructor(p: Project, media: MediaRow[], W: number, H: number) {
    this.p = p; this.W = W; this.H = H; this.media = new Map(media.map((m) => [m.id, m]))
    const c = newCanvas(W, H); this.canvas = c.canvas; this.ctx = c.ctx
    const pix = new Map<string, { canvas: any; ctx: any }>()
    const env: Env = {
      newCanvas, lut, snap: true,
      frame: (item, _s, slot) => this.now.get(`${item.id}:${slot}`) ?? null,
      pixels: (canvas, w, h, spec) => {
        const img = canvas.getContext('2d').getImageData(0, 0, w, h)
        kernel.run(img.data, w, h, spec)
        let o = pix.get('o')
        if (!o || o.canvas.width !== w || o.canvas.height !== h) { o = newCanvas(w, h); pix.set('o', o) }
        o.ctx.putImageData(img, 0, 0)
        return o.canvas
      },
    }
    this.composer = new Composer(env)
  }
  async draw(t: number) {
    const needs = neededFrames(this.p, t)
    this.now.clear()
    this.round++
    await Promise.all(needs.map(async (n) => {
      const m = this.media.get(n.item.mediaId)
      if (!m || m.type === 'audio') return
      // Both sides of a transition use one reader, because their times run on without a break.
      const key = n.item.id
      let f = this.items.get(key)
      if (!f) { f = new ItemFrames(n.item, m, this.W, this.H, this.p.fps); this.items.set(key, f) }
      f.used = this.round
      const raw = await f.at(n)
      if (!raw) return
      let pic = this.pics.get(key)
      if (!pic || pic.canvas.width !== raw.w || pic.canvas.height !== raw.h) { pic = { ...newCanvas(raw.w, raw.h), n: -1 }; this.pics.set(key, pic) }
      if (pic.n !== raw.n) { pic.ctx.putImageData(new ImageData((raw.matrix ? kernel.yuvToRgba(raw.data as any, raw.w, raw.h, raw.matrix) : raw.data) as any, raw.w, raw.h), 0, 0); pic.n = raw.n }
      this.now.set(`${n.item.id}:${n.slot}`, { img: pic.canvas, w: raw.w, h: raw.h, opaque: !m.internal.alpha })
    }))
    for (const [k, f] of this.items) if (this.round - f.used > 2) { f.close(); this.items.delete(k); this.pics.delete(k) }
    this.composer.render(this.ctx, this.W, this.H, this.p, t)
  }
  close() { for (const f of this.items.values()) f.close(); this.items.clear(); this.pics.clear() }
}

const QUALITY = { draft: ['veryfast', '26'], good: ['veryfast', '18'], best: ['medium', '15'] } as const

async function piece(j: PieceJob) {
  const fps = exactFps(j.project.fps), [fn, fd] = fpsFraction(j.project.fps)
  const r = new Renderer(j.project, j.media, j.W, j.H)
  const [preset, crf] = QUALITY[j.options.quality ?? 'good']
  const enc = start('ffmpeg', [
    '-v', 'error', '-nostdin', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-video_size', `${j.W}x${j.H}`, '-framerate', `${fn}/${fd}`, '-blocksize', '4194304', '-i', 'pipe:0',
    '-vf', 'scale=in_range=pc:out_range=tv:out_color_matrix=bt709:flags=bicubic+accurate_rnd+full_chroma_int,format=yuv420p',
    '-c:v', 'libx264', '-preset', preset, '-crf', crf, '-profile:v', 'high', '-threads', String(j.threads), '-g', String(Math.max(1, Math.round(fps * 2))), '-bf', '2',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    '-video_track_timescale', String(timescale(j.project.fps)), '-frames:v', String(j.count), '-f', 'mp4', '-y', j.out], ['pipe', 'ignore', 'pipe'])
  let err = '', code: number | null = null, closed = false
  enc.stderr?.on('data', (b) => { if (err.length < 4000) err += b })
  const input = enc.stdin as NonNullable<typeof enc.stdin>
  input.on('error', () => {})
  const end = new Promise<void>((ok) => { enc.on('close', (c) => { code = c; closed = true; ok() }); enc.on('error', (e) => { err += e.message; closed = true; ok() }) })
  try {
    let last = 0
    for (let i = 0; i < j.count; i++) {
      await r.draw((j.from + i) / fps + 1e-7)
      if (closed) break
      if (!input.write(r.canvas.data())) await Promise.race([once(input, 'drain').catch(() => {}), end])
      const now = Date.now()
      if (now - last > 120) { last = now; send({ frames: i + 1 }) }
    }
    input.end()
    await end
    if (code !== 0) throw new Error(err.trim().split('\n').pop() || 'The video could not be encoded.')
  } finally { r.close(); if (!closed) enc.kill('SIGKILL') }
}

/** Sounds are read from the decoded files, so the mix uses the very same samples as the preview. */
class Files implements Pcm {
  private open = new Map<string, { fd: number; size: number }>()
  private media: Map<string, MediaRow>
  private buf = Buffer.alloc(1 << 16)
  constructor(media: MediaRow[]) { this.media = new Map(media.map((m) => [m.id, m])) }
  hasAudio(id: string) { return this.media.get(id)?.hasAudio ?? false }
  read(id: string, from: number, n: number, l: Float32Array, r: Float32Array) {
    let f = this.open.get(id)
    if (!f) { try { const fd = fs.openSync(pcmPath(id), 'r'); f = { fd, size: fs.fstatSync(fd).size >> 2 } } catch { f = { fd: -1, size: 0 } } this.open.set(id, f) }
    l.fill(0, 0, n); r.fill(0, 0, n)
    const a = Math.max(0, from), b = Math.min(f.size, from + n)
    if (b <= a) return
    const bytes = (b - a) * 4
    if (this.buf.length < bytes) this.buf = Buffer.alloc(bytes)
    const got = fs.readSync(f.fd, this.buf, 0, bytes, a * 4) >> 2
    const x = new Int16Array(this.buf.buffer, this.buf.byteOffset, got * 2), o = a - from
    for (let i = 0; i < got; i++) { l[o + i] = x[i * 2] / 32768; r[o + i] = x[i * 2 + 1] / 32768 }
  }
  close() { for (const f of this.open.values()) if (f.fd >= 0) fs.closeSync(f.fd) }
}

async function sound(j: SoundJob) {
  const pcm = new Files(j.media), mixer = new Mixer(j.project, pcm)
  const enc = start('ffmpeg', ['-v', 'error', '-nostdin', '-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', 'pipe:0', '-c:a', 'aac', '-b:a', '256k', '-f', 'mp4', '-y', j.out], ['pipe', 'ignore', 'pipe'])
  let err = '', code: number | null = null, closed = false
  enc.stderr?.on('data', (b) => { if (err.length < 4000) err += b })
  const input = enc.stdin as NonNullable<typeof enc.stdin>
  input.on('error', () => {})
  const end = new Promise<void>((ok) => { enc.on('close', (c) => { code = c; closed = true; ok() }); enc.on('error', (e) => { err += e.message; closed = true; ok() }) })
  try {
    const N = BLOCK * 50, l = new Float32Array(N), r = new Float32Array(N)
    // The mixer works in whole blocks. A range that starts inside one drops the first samples.
    const base = Math.floor(j.from / BLOCK) * BLOCK
    let skip = j.from - base
    for (let n = 0; n < j.samples + (j.from - base) && !closed; n += N) {
      mixer.render(base + n, l, r)
      const count = Math.min(N, j.samples + (j.from - base) - n)
      const out = new Float32Array((count - skip) * 2)
      for (let i = skip; i < count; i++) { out[(i - skip) * 2] = l[i]; out[(i - skip) * 2 + 1] = r[i] }
      skip = 0
      if (!input.write(Buffer.from(out.buffer))) await Promise.race([once(input, 'drain').catch(() => {}), end])
    }
    input.end()
    await end
    if (code !== 0) throw new Error(err.trim().split('\n').pop() || 'The sound could not be encoded.')
  } finally { pcm.close(); if (!closed) enc.kill('SIGKILL') }
}

async function still(j: StillJob) {
  const r = new Renderer(j.project, j.media, j.W, j.H)
  try { await r.draw(j.time + 1e-7); fs.writeFileSync(j.out, await r.canvas.encode('png')) } finally { r.close() }
}

const send = (m: Reply) => { if (process.connected) process.send?.(m) }
process.on('message', async (j: Job) => {
  try {
    if (j.kind === 'piece') await piece(j); else if (j.kind === 'sound') await sound(j); else await still(j)
    send({ done: true })
  } catch (e) { send({ error: (e as Error).message || 'Rendering failed.' }) }
})
// Without the server there is nothing to do.
process.on('disconnect', () => { killAll(); process.exit(0) })
