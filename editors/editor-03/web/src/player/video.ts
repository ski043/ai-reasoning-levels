import type { MediaInfo } from '../../../shared/model.ts';

// Frame-exact access to the preview copies. The server delivers a sample table
// with every copy, so only the few bytes around the wanted frame are loaded.

export interface Shot { img: any; width: number; height: number; exact: boolean; packed: boolean }
export interface Source { /** the picture at source time t, or the closest one there is */ get(t: number): Shot | null; want(t: number, dir: number, playing: boolean, rate: number): void; close(): void }

const BLOCK = 1.5; // seconds of video per request
const cacheLimit = 256 << 20; let cacheBytes = 0; const blocks = new Map<string, { p: Promise<ArrayBuffer>; data: ArrayBuffer | null; size: number }>();
function block(url: string, a: number, b: number) {
  const key = `${url}:${a}`; let x = blocks.get(key);
  if (x) { blocks.delete(key); blocks.set(key, x); return x; }
  const e = { p: null as any as Promise<ArrayBuffer>, data: null as ArrayBuffer | null, size: b - a };
  e.p = fetch(url, { headers: { range: `bytes=${a}-${b - 1}` } }).then((r) => { if (r.status !== 206 && r.status !== 200) throw new Error(`status ${r.status}`); return r.arrayBuffer(); }).then((d) => (e.data = d));
  e.p.catch(() => { if (blocks.get(key) === e) { blocks.delete(key); cacheBytes -= e.size; } });
  blocks.set(key, e); cacheBytes += e.size;
  for (const [k, v] of blocks) { if (cacheBytes <= cacheLimit || v === e) break; blocks.delete(k); cacheBytes -= v.size; }
  return e;
}

class Track {
  pts!: Float64Array; pos!: Uint32Array; size!: Uint32Array; key!: Uint8Array; n = 0; config!: VideoDecoderConfig; url: string; ready = false; failed = false; starts: number[] = []; blockOf!: Uint32Array; loading: Promise<void>;
  constructor(id: string) {
    this.url = `/api/media/${id}/proxy`;
    this.loading = fetch(`/api/media/${id}/index`).then((r) => { if (!r.ok) throw new Error('no index'); return r.arrayBuffer(); }).then((b) => {
      const hl = new DataView(b).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, hl))), n = (this.n = h.n); let o = 4 + hl;
      this.pts = new Float64Array(b, o, n); o += n * 8; this.pos = new Uint32Array(b, o, n); o += n * 4; this.size = new Uint32Array(b, o, n); o += n * 4; this.key = new Uint8Array(b, o, n);
      this.config = { codec: h.codec, description: Uint8Array.from(atob(h.description), (c) => c.charCodeAt(0)), optimizeForLatency: true };
      this.blockOf = new Uint32Array(n); let t0 = -1e9;
      for (let i = 0; i < n; i++) { if (this.key[i] && this.pts[i] - t0 >= BLOCK) { this.starts.push(i); t0 = this.pts[i]; } this.blockOf[i] = this.starts.length - 1; }
      this.ready = true;
    }).catch(() => { this.failed = true; });
  }
  at(t: number): number { let lo = 0, hi = this.n - 1; const x = t + 0.0005; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.pts[m] <= x) lo = m; else hi = m - 1; } return lo; }
  keyBefore(i: number) { while (i > 0 && !this.key[i]) i--; return i; }
  nextKey(i: number) { i++; while (i < this.n && !this.key[i]) i++; return i; }
  /** Encoded sample, or a promise while it is loading. */
  sample(i: number): Uint8Array | Promise<unknown> {
    const b = this.blockOf[i], a = this.starts[b], e = (this.starts[b + 1] ?? this.n) - 1, base = this.pos[a], x = block(this.url, base, this.pos[e] + this.size[e]);
    return x.data ? new Uint8Array(x.data, this.pos[i] - base, this.size[i]) : x.p;
  }
  preload(i: number) { if (i >= 0 && i < this.n) { const r = this.sample(i); if (r instanceof Promise) r.catch(() => {}); } }
}
const tracks = new Map<string, Track>();
const trackOf = (id: string) => { let t = tracks.get(id); if (!t || t.failed) tracks.set(id, (t = new Track(id))); return t; };
export const canDecode = typeof VideoDecoder !== 'undefined' && typeof EncodedVideoChunk !== 'undefined';

export class CodecSource implements Source {
  private t: Track; private dec: VideoDecoder | null = null; private frames = new Map<number, VideoFrame>(); private fed = 0; private out = 0; private target = -1; private back = false; private look = 3; private closed = false; private pumping = false; private flushed = false;
  private onFrame: () => void; private m: MediaInfo; private last: number | null = null; private errors = 0;
  constructor(m: MediaInfo, onFrame: () => void) { this.m = m; this.t = trackOf(m.id); this.onFrame = onFrame; if (!this.t.ready) this.t.loading.then(() => { if (!this.closed) { onFrame(); } }); }

  get(t: number): Shot | null {
    if (!this.t.ready) return null; const i = this.t.at(t); let f = this.frames.get(i), exact = true;
    if (!f) { exact = false; let best = -1; for (const k of this.frames.keys()) if (best < 0 || Math.abs(k - i) < Math.abs(best - i)) best = k; if (best < 0) return null; f = this.frames.get(best)!; }
    const packed = !!this.m.hasAlpha; return { img: f, width: f.displayWidth, height: packed ? f.displayHeight / 2 : f.displayHeight, exact, packed };
  }
  want(t: number, dir: number, playing: boolean, rate: number) {
    if (this.closed) return; if (!this.t.ready) { void this.t.loading.then(() => { if (!this.closed && this.t.ready) this.want(t, dir, playing, rate); }); return; }
    this.target = this.t.at(t); this.back = dir < 0 && playing; this.look = playing ? Math.min(24, Math.ceil(7 * Math.max(1, rate))) : 2; this.pump();
  }
  private reset(from: number) {
    if (!this.dec || this.dec.state === 'closed') {
      this.dec = new VideoDecoder({
        output: (f) => {
          const i = f.timestamp; this.out = i + 1; if (this.closed) return f.close();
          const keep = this.back ? i <= this.target + 1 || this.target < 0 : i >= this.target;
          if (!keep && !(this.last === null)) { f.close(); return void this.pump(); }
          this.frames.get(i)?.close(); this.frames.set(i, f); this.last = i; this.trim(); if (i === this.target || this.frames.size === 1) this.onFrame(); this.pump();
        },
        error: () => { this.dec = null; if (++this.errors < 5 && !this.closed) setTimeout(() => { this.fed = -1; this.pump(); }, 50); },
      });
    } else this.dec.reset();
    this.dec.configure(this.t.config); this.fed = this.out = from; this.flushed = false;
  }
  private trim() {
    const tr = this.t, lo = this.back ? tr.keyBefore(Math.max(0, tr.keyBefore(this.target) - 1)) : this.target, hi = this.back ? this.target + 1 : this.target + this.look + 8;
    let nearest = -1; for (const k of this.frames.keys()) if (nearest < 0 || Math.abs(k - this.target) < Math.abs(nearest - this.target)) nearest = k;
    for (const [k, f] of this.frames) if ((k < lo || k > hi) && k !== nearest) { f.close(); this.frames.delete(k); }
  }
  private pump() {
    if (this.pumping || this.closed || this.target < 0) return; this.pumping = true;
    try {
      const tr = this.t; this.trim(); let end: number;
      if (this.back) { // whole groups of pictures, the current one first, then the one before it
        const k = tr.keyBefore(this.target), group = !this.frames.has(this.target) ? k : k > 0 ? tr.keyBefore(k - 1) : -1; if (group < 0) return;
        end = Math.min(tr.nextKey(group), group === k ? this.target + 1 : Infinity); const busy = this.dec && this.fed > group && this.fed <= end && this.fed > this.out - 1 && this.out < end;
        if (!busy) { let have = true; for (let i = group; i < end; i++) if (!this.frames.has(i)) { have = false; break; } if (have) return; this.reset(group); }
      } else {
        end = Math.min(tr.n, this.target + this.look + 1); const has = this.frames.has(this.target);
        const coming = this.dec && this.dec.state === 'configured' && this.fed >= 0 && this.target >= this.out && (this.target < this.fed || tr.keyBefore(this.target) <= this.fed);
        if (!coming && !has) this.reset(tr.keyBefore(this.target));
        else if (has && (!this.dec || this.dec.state !== 'configured' || this.fed <= this.target)) { let n = this.target; while (this.frames.has(n + 1)) n++; if (n + 1 >= end) return; this.reset(tr.keyBefore(Math.min(n + 1, tr.n - 1))); }
      }
      while (this.fed < end && this.dec && this.dec.state === 'configured') {
        if (this.dec.decodeQueueSize > 8) { this.dec.addEventListener('dequeue', () => this.pump(), { once: true }); return; }
        if (this.flushed && !tr.key[this.fed]) { this.reset(tr.keyBefore(this.fed)); continue; }
        const d = tr.sample(this.fed); if (d instanceof Promise) { d.then(() => this.pump(), () => setTimeout(() => this.pump(), 500)); return; }
        this.flushed = false; this.dec.decode(new EncodedVideoChunk({ type: tr.key[this.fed] ? 'key' : 'delta', timestamp: this.fed, data: d })); this.fed++;
      }
      // Some decoders hold the last frames back until they are asked for them.
      if (this.dec?.state === 'configured' && !this.flushed && this.fed >= end && this.out < this.fed && (end >= tr.n || this.look <= 2 || this.back)) { this.flushed = true; this.dec.flush().catch(() => {}); }
      if (!this.back) tr.preload(tr.starts[tr.blockOf[this.target] + 1] ?? -1);
    } finally { this.pumping = false; }
  }
  close() { this.closed = true; for (const f of this.frames.values()) f.close(); this.frames.clear(); if (this.dec && this.dec.state !== 'closed') this.dec.close(); this.dec = null; }
}

/** A <video> element: plays the original until the preview copy is ready, and everything in browsers without WebCodecs. */
export class ElementSource implements Source {
  el = document.createElement('video'); private packed: boolean; private onFrame: () => void;
  constructor(m: MediaInfo, onFrame: () => void) {
    const proxy = m.proxy?.state === 'ready'; this.packed = proxy && !!m.hasAlpha; this.onFrame = onFrame;
    Object.assign(this.el, { muted: true, playsInline: true, preload: 'auto', src: `/api/media/${m.id}/${proxy ? 'proxy' : 'file'}` });
    this.el.addEventListener('seeked', onFrame); this.el.addEventListener('loadeddata', onFrame);
  }
  get(t: number): Shot | null {
    const e = this.el; if (e.readyState < 2 || !e.videoWidth) return null;
    return { img: e, width: e.videoWidth, height: this.packed ? e.videoHeight / 2 : e.videoHeight, exact: !e.seeking && Math.abs(e.currentTime - t) < 0.1, packed: this.packed };
  }
  want(t: number, dir: number, playing: boolean, rate: number) {
    const e = this.el; if (e.readyState < 1) return;
    if (playing && dir > 0 && rate <= 8) { if (e.playbackRate !== rate) e.playbackRate = Math.max(0.0625, rate); if (e.paused) { e.currentTime = t; e.play().catch(() => {}); } else if (Math.abs(e.currentTime - t) > 0.15 * Math.max(1, rate) && !e.seeking) e.currentTime = t + 0.05 * rate; this.onFrame(); }
    else { if (!e.paused) e.pause(); if (!e.seeking && Math.abs(e.currentTime - t) > 0.004) e.currentTime = Math.min(t + 0.002, Math.max(0, (e.duration || t) - 0.001)); }
  }
  close() { this.el.pause(); this.el.removeAttribute('src'); this.el.load(); }
}
