import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { createCanvas } from '@napi-rs/canvas'

export const ROOT = path.resolve(import.meta.dirname, '..')
export const FILES = path.join(os.tmpdir(), 'kerf-test-media')
export function makeFiles() { if (!fs.existsSync(path.join(FILES, 'swap.cube'))) execFileSync(path.join(ROOT, 'tests/media.sh'), [FILES], { stdio: 'inherit' }) }
/** A WebP file with two pictures. ffmpeg cannot always write these. */
export function movingWebp(): Buffer {
  const u24 = (v: number) => Buffer.from([v & 255, (v >> 8) & 255, v >> 16]), chunk = (n: string, b: Buffer) => { const h = Buffer.alloc(8); h.write(n, 'latin1'); h.writeUInt32LE(b.length, 4); return Buffer.concat([h, b, Buffer.alloc(b.length % 2)]) }
  const size = Buffer.concat([u24(319), u24(239)])
  // only the picture itself, without the notes about it
  const picture = (b: Buffer) => { const l: Buffer[] = []; for (let i = 12; i < b.length;) { const n = b.readUInt32LE(i + 4), end = i + 8 + n + (n % 2); if (/^(ALPH|VP8 |VP8L)$/.test(b.toString('latin1', i, i + 4))) l.push(b.subarray(i, end)); i = end } return Buffer.concat(l) }
  const frame = (color: string) => { const c = createCanvas(320, 240), g = c.getContext('2d'); g.fillStyle = color; g.fillRect(0, 0, 320, 240); return chunk('ANMF', Buffer.concat([u24(0), u24(0), size, u24(100), Buffer.from([0]), picture(c.toBuffer('image/webp'))])) }
  const body = Buffer.concat([Buffer.from('WEBP'), chunk('VP8X', Buffer.concat([Buffer.from([2, 0, 0, 0]), size])), chunk('ANIM', Buffer.alloc(6)), frame('#ff0000'), frame('#0000ff')])
  return chunk('RIFF', body)
}
export const sample = (n: string) => path.join(FILES, n)

const freePort = () => new Promise<number>((ok) => { const s = net.createServer().listen(0, () => { const p = (s.address() as net.AddressInfo).port; s.close(() => ok(p)) }) })
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export class Server {
  port = 0; dir: string; proc: ChildProcess | null = null; base = ''
  constructor() { this.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kerf-data-')) }
  async start() {
    this.port ||= await freePort()
    this.base = `http://localhost:${this.port}`
    this.proc = spawn(path.join(ROOT, 'start.sh'), [], { env: { ...process.env, PORT: String(this.port), DATA_DIR: this.dir }, stdio: ['ignore', 'ignore', 'inherit'] })
    for (let i = 0; i < 200; i++) { try { if ((await fetch(`${this.base}/api/media`)).ok) return this } catch { /* not yet */ } await sleep(50) }
    throw new Error('The server did not start.')
  }
  stop(signal: NodeJS.Signals = 'SIGTERM') { return new Promise<void>((ok) => { const p = this.proc; this.proc = null; if (!p || p.exitCode !== null) { ok(); return } p.once('exit', () => ok()); p.kill(signal) }) }
  async end() { await this.stop(); fs.rmSync(this.dir, { recursive: true, force: true }) }

  async call(method: string, url: string, body?: unknown): Promise<{ status: number; body: any }> {
    const r = await fetch(this.base + url, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: body === undefined ? {} : { 'content-type': 'application/json' } })
    const t = await r.text()
    return { status: r.status, body: t ? JSON.parse(t) : null }
  }
  async upload(name: string, as = name): Promise<{ status: number; body: any }> {
    const r = await fetch(`${this.base}/api/media?name=${encodeURIComponent(as)}`, { method: 'POST', body: fs.readFileSync(sample(name)) })
    return { status: r.status, body: await r.json() }
  }
  async export(project: any, options?: unknown): Promise<string> {
    const p = await this.call('POST', '/api/projects', project)
    if (p.status !== 201) throw new Error(JSON.stringify(p.body))
    const e = await this.call('POST', `/api/projects/${p.body.id}/exports`, options)
    if (e.status !== 202) throw new Error(JSON.stringify(e.body))
    return this.finish(e.body.id)
  }
  async finish(id: string): Promise<string> {
    let last = 0
    for (;;) {
      const { body } = await this.call('GET', `/api/exports/${id}`)
      if (body.progress < last) throw new Error(`Progress went down from ${last} to ${body.progress}`)
      last = body.progress
      if (body.status === 'done') break
      if (body.status === 'failed' || body.status === 'cancelled') throw new Error(`${body.status}: ${body.error}`)
      await sleep(60)
    }
    const f = path.join(this.dir, `out-${id}.mp4`)
    fs.writeFileSync(f, Buffer.from(await (await fetch(`${this.base}/api/exports/${id}/file`)).arrayBuffer()))
    return f
  }
}

export const project = (o: Record<string, unknown> = {}) => ({ name: 'Test', width: 640, height: 360, fps: 30, clips: [], audio: [], titles: [], ...o })
let n = 0
export const clip = (mediaId: string, start: number, a: number, b: number, o: Record<string, unknown> = {}) => ({ id: `x${n++}`, mediaId, start, in: a, out: b, volume: 1, fadeIn: 0, fadeOut: 0, ...o })

export function probe(f: string): any { return JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', f]).toString()) }
/** The frames of a video as RGB. */
export function frames(f: string, w: number, h: number, crop = ''): Buffer[] {
  const b = execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-vf', `${crop ? `${crop},` : ''}scale=${w}:${h}:flags=area`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 2 ** 30 }), n = w * h * 3
  return Array.from({ length: b.length / n }, (_, i) => b.subarray(i * n, i * n + n))
}
export function sound(f: string): Float32Array { const b = execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-vn', '-ac', '1', '-ar', '48000', '-f', 'f32le', '-'], { maxBuffer: 2 ** 30 }); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)) }
export const rms = (x: Float32Array, a: number, b: number) => { let e = 0; const i0 = Math.round(a * 48000), i1 = Math.min(x.length, Math.round(b * 48000)); for (let i = i0; i < i1; i++) e += x[i] ** 2; return Math.sqrt(e / Math.max(1, i1 - i0)) }
export const near = (a: ArrayLike<number>, b: number[], tol: number) => b.every((v, i) => Math.abs(a[i] - v) <= tol)
