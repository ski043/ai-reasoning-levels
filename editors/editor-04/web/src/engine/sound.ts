import { BLOCK, RATE, type Pcm } from '../../../shared/audio.ts'
import type { MediaItem } from '../../../shared/types.ts'

const CHUNK = RATE * 2

/** Decoded sound from the server, in pieces of two seconds. */
export class SoundCache implements Pcm {
  private all = new Map<string, Int16Array | Promise<void>>()
  private bytes = 0
  media: (id: string) => MediaItem | undefined
  constructor(media: (id: string) => MediaItem | undefined) { this.media = media }
  hasAudio(id: string) { return !!this.media(id)?.hasAudio }

  private load(id: string, k: number): Promise<void> {
    const key = `${id}/${k}`, have = this.all.get(key)
    if (have instanceof Promise) return have
    if (have) { this.all.delete(key); this.all.set(key, have); return Promise.resolve() }
    const p = fetch(`/api/media/${id}/pcm?from=${k * CHUNK}&n=${CHUNK}`).then((r) => { if (!r.ok) throw new Error(); return r.arrayBuffer() }).then((b) => {
      const v = new Int16Array(b, 0, b.byteLength >> 1)
      this.all.set(key, v)
      this.bytes += b.byteLength
      for (const [k2, x] of this.all) { if (this.bytes < 260e6) break; if (!(x instanceof Promise) && x !== v) { this.bytes -= x.byteLength; this.all.delete(k2) } }
    }).catch(() => { this.all.delete(key); return new Promise<void>((r) => setTimeout(r, 500)) })
    this.all.set(key, p)
    return p
  }
  /** Loads these parts. Returns null if everything is there already. */
  want(parts: { mediaId: string; from: number; to: number }[]): Promise<unknown> | null {
    const wait: Promise<void>[] = []
    for (const q of parts) {
      const max = (this.media(q.mediaId)?.duration ?? 0) * RATE
      for (let k = Math.max(0, Math.floor(q.from / CHUNK)); k <= Math.floor(Math.min(q.to, max) / CHUNK); k++) if (!(this.all.get(`${q.mediaId}/${k}`) instanceof Int16Array)) wait.push(this.load(q.mediaId, k))
    }
    return wait.length ? Promise.all(wait) : null
  }
  read(id: string, from: number, n: number, l: Float32Array, r: Float32Array) {
    l.fill(0, 0, n); r.fill(0, 0, n)
    let i = Math.max(0, -from)
    while (i < n) {
      const s = from + i, k = Math.floor(s / CHUNK), v = this.all.get(`${id}/${k}`), o = s - k * CHUNK, m = Math.min(n - i, CHUNK - o)
      if (v instanceof Int16Array) { const e = Math.min(m, (v.length >> 1) - o); for (let j = 0; j < e; j++) { l[i + j] = v[(o + j) * 2] / 32768; r[i + j] = v[(o + j) * 2 + 1] / 32768 } }
      i += m
    }
  }
}
export { BLOCK, RATE }
