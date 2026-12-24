import type { Frame } from '../../../shared/compose.ts'
import { clamp, exactFps } from '../../../shared/time.ts'
import type { MediaItem } from '../../../shared/types.ts'

// The server cuts every video into pieces of about two seconds that are quick to
// decode. A lane decodes one clip; clips that come up soon get their lane early,
// so cuts play without a stop.

interface Piece { data: Uint8Array; at: Uint32Array; key: Uint8Array; count: number }
type Pic = VideoFrame | ImageBitmap

const CODEC = 'avc1.640033'
export let canDecode = false
/** Finds out once whether this browser can decode the pieces. */
export async function checkDecoder(): Promise<boolean> {
  if (new URLSearchParams(location.search).get('decoder') === 'img') return (canDecode = false)
  try { canDecode = typeof VideoDecoder !== 'undefined' && !!(await VideoDecoder.isConfigSupported({ codec: CODEC, optimizeForLatency: true })).supported } catch { canDecode = false }
  return canDecode
}

class PieceCache {
  private all = new Map<string, { p: Promise<Piece | null>; v: Piece | null; bytes: number }>()
  private bytes = 0
  private running = 0
  private queue: { key: string; url: string; ok: (p: Piece | null) => void; near: boolean }[] = []

  peek(m: MediaItem, k: number, img: boolean): Piece | null { return this.all.get(`${m.id}/${k}/${img ? 'i' : 'h'}`)?.v ?? null }
  get(m: MediaItem, k: number, img: boolean, near: boolean): Promise<Piece | null> {
    const key = `${m.id}/${k}/${img ? 'i' : 'h'}`
    const hit = this.all.get(key)
    if (hit) {
      this.all.delete(key); this.all.set(key, hit)
      if (near && !hit.v) { const q = this.queue.find((x) => x.key === key); if (q) q.near = true }
      return hit.p
    }
    const e: { p: Promise<Piece | null>; v: Piece | null; bytes: number } = { p: Promise.resolve(null), v: null, bytes: 0 }
    e.p = new Promise<Piece | null>((ok) => { this.queue.push({ key, url: `/api/media/${m.id}/seg/${k}?c=${img ? 'img' : 'h264'}`, ok, near }) }).then((v) => {
      if (!v) { this.all.delete(key); return null }
      e.v = v; e.bytes = v.data.length
      this.bytes += e.bytes
      for (const [k2, x] of this.all) { if (this.bytes < 320e6) break; if (x.v && x !== e) { this.bytes -= x.bytes; this.all.delete(k2) } }
      return v
    })
    this.all.set(key, e)
    this.pump()
    return e.p
  }
  private pump() {
    while (this.running < 5 && this.queue.length) {
      let i = this.queue.findIndex((q) => q.near)
      if (i < 0) { if (this.running >= 3) return; i = 0 }
      const q = this.queue.splice(i, 1)[0]
      this.running++
      fetch(q.url).then((r) => (r.ok ? r.arrayBuffer() : null)).then((b) => q.ok(b && b.byteLength > 4 ? unpack(b) : null), () => q.ok(null)).finally(() => { this.running--; this.pump() })
    }
  }
}
function unpack(b: ArrayBuffer): Piece {
  const v = new DataView(b), count = v.getUint32(0, true), at = new Uint32Array(count + 1), key = new Uint8Array(count)
  let o = 4 + count * 4
  for (let i = 0; i < count; i++) { const x = v.getUint32(4 + i * 4, true); at[i] = o; key[i] = x & 1; o += x >>> 1 }
  at[count] = o
  return { data: new Uint8Array(b), at, key, count }
}

const EPOCH = 2 ** 26

class Lane {
  id: string
  m: MediaItem
  img: boolean
  private s: VideoSource
  private dec: VideoDecoder | null = null
  private epoch = 0
  private pics = new Map<number, Pic>()
  private next = -1                      // the frame that will be given to the decoder next, -1 = look for a key frame
  private want = 0
  private step = 1
  private back = false
  private flight = 0
  private pending = new Set<number>()
  private bad = false
  private pieceWait = false
  shown: { i: number; pic: Pic } | null = null
  used = 0
  constructor(s: VideoSource, id: string, m: MediaItem) { this.s = s; this.id = id; this.m = m; this.img = s.useImages(m) }

  get last() { return Math.max(0, (this.m.frames ?? 1) - 1) }
  private get seg() { return this.m.segFrames as number }

  private keep(i: number): boolean {
    const w = this.want
    return this.back ? i <= w + 1 && i > w - 40 : i >= w && i <= w + 40 * this.step
  }
  private store(i: number, pic: Pic) {
    if (!this.keep(i)) { pic.close(); return }
    this.pics.get(i)?.close()
    this.pics.set(i, pic)
    if (this.back ? i <= this.want + 1 : i === this.want || !this.shown) this.s.arrived()
  }
  private output(f: VideoFrame) {
    const e = Math.floor(f.timestamp / EPOCH), i = f.timestamp % EPOCH
    if (e !== this.epoch) { f.close(); return }
    this.flight--
    if (!this.keep(i)) { f.close(); this.pump(); return }
    if (this.back) {
      // Going back needs many frames at once, more than a decoder likes to lend.
      createImageBitmap(f).then((b) => { if (e === this.epoch) this.store(i, b); else b.close() }, () => {}).finally(() => f.close())
    } else this.store(i, f)
    this.pump()
  }
  private decoder(): VideoDecoder {
    if (this.dec && this.dec.state === 'configured') return this.dec
    this.epoch++; this.flight = 0; this.next = -1
    this.dec = this.s.takeDecoder((f) => this.output(f), () => { this.bad = true; this.dec = null; this.s.arrived() })
    return this.dec
  }

  /** Says which frame is needed now. */
  target(i: number, step: number, back: boolean) {
    i = clamp(i, 0, this.last)
    if (back !== this.back) { this.back = back; this.next = -1; this.epoch++; this.flight = 0; for (const p of this.pics.values()) p.close(); this.pics.clear() }
    this.want = i; this.step = Math.max(1, Math.min(8, Math.round(step)))
    for (const [k, p] of this.pics) if (!this.keep(k)) { p.close(); this.pics.delete(k) }
    this.pump()
  }

  /** The picture for frame i, or the closest one there is. */
  take(i: number): { pic: Pic | null; exact: boolean } {
    i = clamp(i, 0, this.last)
    if (this.shown?.i === i) return { pic: this.shown.pic, exact: true }
    const p = this.pics.get(i)
    if (p) { this.pics.delete(i); this.show(i, p); return { pic: p, exact: true } }
    // While playing, a frame that is a little late is better than an old one.
    let best = -1
    for (const k of this.pics.keys()) if (this.back ? k >= i && (best < 0 || k < best) : k <= i && k > best) best = k
    if (best >= 0 && (!this.shown || Math.abs(best - i) < Math.abs(this.shown.i - i))) { const q = this.pics.get(best) as Pic; this.pics.delete(best); this.show(best, q) }
    return { pic: this.shown?.pic ?? null, exact: false }
  }
  private show(i: number, pic: Pic) { if (this.shown && this.shown.pic !== pic) this.shown.pic.close(); this.shown = { i, pic } }
  ready(i: number) { i = clamp(i, 0, this.last); return this.bad || this.shown?.i === i || this.pics.has(i) }

  pump() {
    if (this.bad) { if (!this.img) { this.img = true; this.bad = false } else return }
    if (this.img) this.pumpImages(); else this.pumpVideo()
  }

  private piece(k: number, near: boolean): Piece | null {
    if (k * this.seg > this.last) return null
    const have = this.s.pieces.peek(this.m, k, this.img)
    if (have) return have
    const p = this.s.pieces.get(this.m, k, this.img, near)
    if (near && !this.pieceWait) { this.pieceWait = true; p.then((v) => { this.pieceWait = false; if (v) this.pump(); else setTimeout(() => this.pump(), 600) }) }
    return null
  }
  /** The key frame at or before frame i. */
  private keyBefore(i: number): number {
    const k = Math.floor(i / this.seg), p = this.piece(k, true)
    if (!p) return -1
    let j = Math.min(i - k * this.seg, p.count - 1)
    while (j > 0 && !p.key[j]) j--
    return k * this.seg + j
  }

  private pumpVideo() {
    const gop = Math.max(5, Math.round(Math.min(this.m.fps ?? 30, 60) / 2))
    if (this.back) { this.pumpBack(gop); return }
    const w = this.want
    let guard = 200
    while (guard-- > 0) {
      const ahead = Math.min(14, 5 + 3 * this.step)
      let missing = -1
      for (let i = w; i <= Math.min(this.last, w + ahead); i++) if (!this.pics.has(i) && this.shown?.i !== i) { missing = i; break }
      if (missing < 0) return
      if (this.flight >= 10) return
      const coming = this.next >= 0 && this.next > missing && this.flight > 0
      if (this.next < 0 || (!coming && (this.next > missing || missing - this.next > gop * 1.5))) {
        const k = this.keyBefore(missing)
        if (k < 0) return
        this.next = k
      }
      if (this.next > Math.min(this.last, w + ahead)) return
      if (!this.feed(this.next)) return
      this.next++
    }
  }
  private feed(i: number): boolean {
    const k = Math.floor(i / this.seg), p = this.piece(k, true), j = i - k * this.seg
    if (!p) return false
    if (j > this.seg * 0.5) this.piece(k + 1, false)
    if (j >= p.count) return i <= this.last           // a piece that came out short: nothing to show here
    const d = this.decoder()
    if (this.next < 0) { if (!p.key[j]) return false; this.next = i }
    this.flight++
    try { d.decode(new EncodedVideoChunk({ type: p.key[j] ? 'key' : 'delta', timestamp: this.epoch * EPOCH + i, data: p.data.subarray(p.at[j], p.at[j + 1]) })) } catch { this.bad = true; return false }
    return true
  }
  private pumpBack(gop: number) {
    // Decode whole groups, the one with the wanted frame first and then the one before it.
    if (this.flight > 0) return
    for (const w of [this.want, this.want - Math.floor(gop * 0.6)]) {
      if (w < 0) continue
      const s = this.keyBefore(w)
      if (s < 0) return
      let need = false
      for (let i = s; i <= w; i++) if (!this.pics.has(i) && this.shown?.i !== i && this.keep(i)) need = true
      if (!need || this.pending.has(s)) continue
      this.pending.add(s)
      setTimeout(() => this.pending.delete(s), 400)
      const end = Math.min(this.last, s + gop - 1)
      this.next = s
      for (let i = s; i <= end; i++) { const k = Math.floor(i / this.seg), p = this.s.pieces.peek(this.m, k, false); if (!p || (i > s && p.key[i - k * this.seg])) break; if (!this.feed(i)) break }
      this.next = -1
      const before = Math.floor((s - 1) / this.seg)
      if (before >= 0) this.piece(before, false)
      return
    }
  }

  private pumpImages() {
    const dir = this.back ? -1 : 1
    for (let n = 0; n <= 6; n++) {
      const i = this.want + n * dir * (n ? this.step : 1)
      if (i < 0 || i > this.last) return
      if (this.pics.has(i) || this.shown?.i === i || this.pending.has(i)) continue
      if (this.pending.size >= 6) return
      const k = Math.floor(i / this.seg), p = this.piece(k, n === 0 || !this.pics.size)
      if (!p) return
      const j = i - k * this.seg
      if (j >= p.count) continue
      this.pending.add(i)
      const e = this.epoch
      createImageBitmap(new Blob([p.data.subarray(p.at[j], p.at[j + 1]) as BlobPart])).then((b) => { if (e === this.epoch) this.store(i, b); else b.close() }, () => {}).finally(() => { this.pending.delete(i); this.pump() })
      if (n > 3) this.piece(k + dir, false)
    }
  }

  /** Loads what is needed to start here, without decoding. */
  preload(i: number) { this.piece(Math.floor(clamp(i, 0, this.last) / this.seg), false) }
  close() {
    this.epoch++
    for (const p of this.pics.values()) p.close()
    this.pics.clear()
    this.shown?.pic.close(); this.shown = null
    if (this.dec) this.s.giveBack(this.dec)
    this.dec = null
  }
}

interface Slot { dec: VideoDecoder; out: (f: VideoFrame) => void; err: () => void }

export class VideoSource {
  pieces = new PieceCache()
  private lanes = new Map<string, Lane>()
  private idle: Slot[] = []
  private busy = new Map<VideoDecoder, Slot>()
  arrived: () => void
  constructor(arrived: () => void) { this.arrived = arrived }

  useImages(m: MediaItem) { return !canDecode || !!m.alpha }

  takeDecoder(out: Slot['out'], err: Slot['err']): VideoDecoder {
    let s = this.idle.pop()
    if (!s || s.dec.state !== 'configured') {
      const slot: Slot = { dec: null as unknown as VideoDecoder, out, err }
      slot.dec = new VideoDecoder({ output: (f) => slot.out(f), error: () => { this.busy.delete(slot.dec); slot.err() } })
      slot.dec.configure({ codec: CODEC, optimizeForLatency: true })
      s = slot
    }
    s.out = out; s.err = err
    this.busy.set(s.dec, s)
    return s.dec
  }
  giveBack(d: VideoDecoder) {
    const s = this.busy.get(d)
    this.busy.delete(d)
    if (!s) return
    s.out = (f) => f.close(); s.err = () => {}
    if (d.state === 'configured' && this.idle.length < 4) this.idle.push(s); else if (d.state !== 'closed') d.close()
  }

  index(m: MediaItem, src: number, back: boolean) { return clamp(back ? Math.ceil(src * exactFps(m.fps ?? 30) - 0.01) - 1 : Math.floor((src + 0.002) * exactFps(m.fps ?? 30) + 0.005), 0, Math.max(0, (m.frames ?? 1) - 1)) }

  /** Everything that is on screen now or soon. Lanes that are not in the list are closed. */
  plan(list: { id: string; m: MediaItem; src: number; step: number; back: boolean; now: boolean }[]) {
    const stay = new Set(list.map((x) => x.id))
    for (const [k, l] of this.lanes) if (!stay.has(k)) {
      // The next clip may go on exactly where this one stopped.
      const heir = list.find((x) => !this.lanes.has(x.id) && x.m.id === l.m.id && x.now)
      this.lanes.delete(k)
      if (heir) { l.id = heir.id; this.lanes.set(heir.id, l) } else l.close()
    }
    for (const x of list) {
      let l = this.lanes.get(x.id)
      if (l && l.m.id !== x.m.id) { l.close(); this.lanes.delete(x.id); l = undefined }
      if (!l) { if (!x.now && this.lanes.size >= 10) continue; l = new Lane(this, x.id, x.m); this.lanes.set(x.id, l) }
      l.target(this.index(x.m, x.src, x.back), x.step, x.back)
    }
  }
  preload(m: MediaItem, src: number) { this.pieces.get(m, Math.floor(this.index(m, src, false) / (m.segFrames as number)), this.useImages(m), false) }
  frame(id: string, m: MediaItem, src: number, back: boolean): { frame: Frame | null; exact: boolean } {
    const l = this.lanes.get(id)
    if (!l) return { frame: null, exact: false }
    const { pic, exact } = l.take(this.index(m, src, back))
    if (!pic) return { frame: null, exact: false }
    const w = 'displayWidth' in pic ? pic.displayWidth : pic.width, h = 'displayHeight' in pic ? pic.displayHeight : pic.height
    return { frame: { img: pic, w, h, opaque: !m.alpha }, exact }
  }
  ready(id: string, m: MediaItem, src: number, back: boolean) { return this.lanes.get(id)?.ready(this.index(m, src, back)) ?? false }
  close() { for (const l of this.lanes.values()) l.close(); this.lanes.clear() }
}

/** Pictures, loaded once and kept for a while. */
export class ImageSource {
  private all = new Map<string, { img: ImageBitmap | null; done: boolean }>()
  private arrived: () => void
  constructor(arrived: () => void) { this.arrived = arrived }
  get(m: MediaItem): { frame: Frame | null; exact: boolean } {
    let e = this.all.get(m.id)
    if (!e) {
      e = { img: null, done: false }
      const x = e
      this.all.set(m.id, e)
      if (this.all.size > 60) { const [k, old] = this.all.entries().next().value as [string, { img: ImageBitmap | null }]; old.img?.close(); this.all.delete(k) }
      const load = (n: number) => fetch(`/api/media/${m.id}/image`).then((r) => { if (!r.ok) throw new Error(); return r.blob() }).then((b) => createImageBitmap(b)).then((b) => { x.img = b; x.done = true; this.arrived() }, () => { if (n < 4) setTimeout(() => load(n + 1), 800 * (n + 1)); else { x.done = true; this.arrived() } })
      load(0)
    }
    return { frame: e.img ? { img: e.img, w: e.img.width, h: e.img.height, opaque: !m.alpha } : null, exact: e.done }
  }
  ready(m: MediaItem) { this.get(m); return this.all.get(m.id)?.done ?? false }
}
