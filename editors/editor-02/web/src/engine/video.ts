// Finds the right picture of a video for any moment, for playing and for jumping.
import { ALL_FORMATS, Input, UrlSource, VideoSampleSink, type VideoSample } from 'mediabunny';
import { url } from '../api.ts';

const BIAS = 0.0015; // same rounding as the export
export const canDecode = typeof VideoDecoder !== 'undefined';
interface Opened { sink: VideoSampleSink; proxy: boolean; first: number }
const opened = new Map<string, Promise<Opened | null>>();
export function openMedia(id: string, proxy: boolean): Promise<Opened | null> {
  const key = id + (proxy ? ':p' : ':o'); let o = opened.get(key);
  if (!o) {
    o = (async () => {
      const input = new Input({ formats: ALL_FORMATS, source: new UrlSource(new URL(proxy ? url.proxy(id) : url.file(id), location.href).href) });
      const t = await input.getPrimaryVideoTrack(); if (!t || !(await t.canDecode())) return null;
      return { sink: new VideoSampleSink(t), proxy, first: proxy ? 0 : await input.getFirstTimestamp() };
    })().catch((e) => { console.warn('Cannot open media', id, e); opened.delete(key); return null; });
    opened.set(key, o);
  }
  return o;
}

export interface Reader {
  /** Newest picture that belongs to time `t`. */ pick(t: number, playing: boolean): boolean;
  img: any; w: number; h: number; version: number; ready(t: number): boolean; close(): void; used: number;
}

export class CodecReader implements Reader {
  canvas = document.createElement('canvas'); img: any = null; w = 0; h = 0; version = 0; used = 0;
  private x = this.canvas.getContext('2d')!;
  private q: VideoSample[] = []; private cur = -1; private curEnd = -1; private run = 0; private target = -1; private from = -1; private pumping = false; private ended = false; private wake?: () => void; private closed = false; private restart = false; private got = false; private first = false;
  private id: string; private proxy: boolean; private notify: () => void;
  constructor(id: string, proxy: boolean, notify: () => void) { this.id = id; this.proxy = proxy; this.notify = notify; }
  /** `got`: the jump under way has shown its first picture. `first`: that picture is still the current one. */
  private covers(t: number) { return this.got && (t >= this.cur - 1e-6 || (this.first && t >= this.from - 1e-6)); }
  ready(t: number) { t += BIAS; return this.covers(t) && (t < Math.max(this.curEnd, this.q[0]?.timestamp ?? 0) || (this.ended && !this.q.length)); }
  pick(t: number, playing: boolean): boolean {
    t += BIAS; this.target = t; let hit: VideoSample | null = null;
    while (this.q.length && this.q[0].timestamp <= t) { hit?.close(); hit = this.q.shift()!; }
    if (hit) { this.show(hit); this.first = false; this.wake?.(); }
    const end = this.q.length ? this.q[this.q.length - 1].timestamp : this.got ? Math.max(this.cur, this.from) : this.from, far = t > end + (playing ? 1.2 : 0.35);
    // until the first picture of a jump arrives, what counts is where the jump goes, not what is still shown
    const back = this.got ? !this.covers(t) : t < this.from - 1e-6;
    if (this.from < 0 || back || (far && !(this.got && this.ended))) this.seek(t);
    return this.ready(t - BIAS);
  }
  private seek(t: number) {
    this.from = t; this.got = this.first = this.ended = false; this.q.forEach((s) => s.close()); this.q = []; this.restart = true; this.run++; this.wake?.(); if (!this.pumping) void this.pump();
  }
  private show(s: VideoSample) {
    const w = s.displayWidth, h = s.displayHeight; if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = this.w = w; this.canvas.height = this.h = h; }
    s.draw(this.x, 0, 0, w, h); this.cur = s.timestamp; this.curEnd = s.timestamp + Math.max(s.duration || 0, 0.001); this.img = this.canvas; this.version++; s.close();
  }
  private async pump() {
    this.pumping = true;
    try {
      const o = await openMedia(this.id, this.proxy); if (!o || this.closed) { this.from = -1; return; }
      while (this.restart && !this.closed) {
        this.restart = false; const run = this.run;
        const start = Math.max(0, this.from); let got = false;
        const it = o.sink.samples(o.first ? start + o.first : start);
        try {
          for await (const s of it) {
            if (o.first) s.setTimestamp(s.timestamp - o.first);
            if (run !== this.run || this.closed) { s.close(); break; }
            if (!got) { got = this.got = this.first = true; this.show(s); this.notify(); } else { this.q.push(s); if (this.q.length === 1) { this.curEnd = Math.max(this.curEnd, s.timestamp); if (s.timestamp <= this.target) this.notify(); } }
            while (this.q.length >= 8 && run === this.run && !this.closed) await new Promise<void>((r) => { this.wake = r; });
            if (run !== this.run || this.closed) break;
          }
        } finally { void it.return?.(); }
        if (run === this.run) {
          this.ended = true;
          if (!got && start > 0 && !this.closed) { const s = await o.sink.getSample(Math.max(0, start + o.first - 0.05)) ?? await o.sink.getSample(1e9); if (s) { if (run === this.run) { this.got = this.first = true; this.show(s); } else s.close(); } }
          this.notify();
        }
      }
    } catch (e) { this.from = -1; if (!this.closed) console.warn('Decoding stopped', e); } finally { this.pumping = false; }
  }
  close() { this.closed = true; this.run++; this.wake?.(); this.q.forEach((s) => s.close()); this.q = []; }
}

/** For pages that may not use WebCodecs, such as plain http on another computer. */
export class ElementReader implements Reader {
  v = document.createElement('video'); w = 0; h = 0; version = 0; used = 0; private want = -1; private notify: () => void;
  get img() { return this.v.readyState >= 2 ? this.v : null; }
  constructor(id: string, proxy: boolean, notify: () => void) {
    this.notify = notify; const v = this.v; v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = proxy ? url.proxy(id) : url.file(id);
    v.onloadeddata = v.onseeked = () => { this.w = v.videoWidth; this.h = v.videoHeight; this.version++; if (Math.abs(v.currentTime - this.want) > 0.02 && v.paused) v.currentTime = this.want; this.notify(); };
  }
  ready(t: number) { return this.v.readyState >= 2 && !this.v.seeking && Math.abs(this.v.currentTime - t) < 0.12; }
  pick(t: number, playing: boolean) {
    const v = this.v; this.want = t + 0.004; if (!v.readyState) return false; const off = v.currentTime - this.want;
    if (playing) { if (v.paused) void v.play().catch(() => {}); if (Math.abs(off) > 0.25 && !v.seeking) v.currentTime = this.want; else v.playbackRate = Math.min(4, Math.max(0.25, 1 - off)); this.version++; }
    else { if (!v.paused) v.pause(); if (Math.abs(off) > 0.004 && !v.seeking) v.currentTime = this.want; }
    return this.ready(t);
  }
  close() { this.v.pause(); this.v.removeAttribute('src'); this.v.load(); }
}
export const makeReader = (id: string, proxy: boolean, notify: () => void): Reader => (canDecode ? new CodecReader(id, proxy, notify) : new ElementReader(id, proxy, notify));
