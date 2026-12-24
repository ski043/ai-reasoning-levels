import type { Media, Project } from '../../../shared/types.ts';
import { activeMedia, clamp, compile, sourceTime, type Compiled, type Entry } from '../../../shared/timing.ts';
import { composeFrame, type Env, type Picture } from '../../../shared/compose.ts';
import { lutKey } from '../../../shared/color.ts';
import { url } from '../api.ts';
import * as store from '../store.ts';
import { onSound, prepare, Speaker } from './audio.ts';
import { gradePicture, needsGrade } from './gl.ts';
import { makeReader, type Reader } from './video.ts';

const images = new Map<string, HTMLImageElement | ImageBitmap | 'loading'>();
interface Slot { reader: Reader; graded?: HTMLCanvasElement; gradeKey?: string; id: string; proxy: boolean }

class Player {
  time = 0; playing = false; rate = 1; loop = false; volume = store.pref('volume', 1); waiting = false; fps = 0;
  private subs = new Set<() => void>(); private slots = new Map<string, Slot>(); private canvas: HTMLCanvasElement | null = null; private x!: CanvasRenderingContext2D;
  private env: Env; private speaker: Speaker | null = null; private dirty = true; private lastProject: Project | null = null; private lastMedia: any; private lastFrame = -1; private last = 0; private slow = 0; private count = 0; private stamp = 0;
  private override: Project | null = null; private startedAt = 0; private graded = new WeakMap<Entry, { v: number; key: string; pic: Picture }>();
  constructor() {
    this.env = { create: (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }, frame: (e, f) => this.picture(e, f) };
    onSound(() => { this.dirty = true; }); store.subscribe(() => { this.dirty = true; }); const loop = () => { this.tick(); requestAnimationFrame(loop); }; requestAnimationFrame(loop);
  }
  on(f: () => void) { this.subs.add(f); return () => { this.subs.delete(f); }; }
  private emit() { this.subs.forEach((f) => f()); }
  attach(c: HTMLCanvasElement | null) { this.canvas = c; if (c) this.x = c.getContext('2d', { alpha: false })!; this.dirty = true; }
  invalidate() { this.dirty = true; }
  /** Shows another project in the viewer, such as a single file from the library. */
  show(p: Project | null) { if (p === this.override) return; this.pause(); this.override = p; this.time = 0; this.dirty = true; this.emit(); }
  get project() { return this.override ?? store.get().project; }
  get compiled(): Compiled { return compile(this.project, store.get().media); }
  get frame() { return Math.floor(this.time * this.compiled.fps + 0.01); }
  get end() { return this.compiled.duration; }

  seek(t: number) {
    const c = this.compiled; this.time = clamp(Math.round(t * c.fps) / c.fps, 0, Math.max(0, this.override ? c.duration - 1 / c.fps : c.duration)); this.dirty = true;
    if (this.playing) { this.speaker?.stop(); this.speaker = null; this.waiting = true; this.startedAt = performance.now(); }
    this.emit();
  }
  toggle() { if (this.playing) this.pause(); else this.play(); }
  play(rate = 1) {
    const c = this.compiled; if (!c.frames) return; if (rate > 0 && this.time >= c.duration - 1.5 / c.fps) this.time = 0;
    this.speaker?.stop(); this.speaker = null; this.rate = rate; this.playing = true; this.waiting = rate > 0; this.startedAt = this.last = performance.now(); this.emit();
  }
  pause() { if (!this.playing) return; if (this.speaker) this.time = Math.min(this.speaker.heard, this.end); this.speaker?.stop(); this.speaker = null; this.playing = this.waiting = false; this.rate = 1; const f = this.compiled.fps; this.time = Math.floor(this.time * f + 0.01) / f; this.dirty = true; this.emit(); }
  shuttle(dir: 1 | -1) { const r = this.playing && Math.sign(this.rate) === dir ? clamp(this.rate * 2, -8, 8) : dir; this.play(r); }
  setVolume(v: number) { this.volume = v; store.setPref('volume', v); this.speaker?.volume(v); this.emit(); }
  level() { return this.speaker?.level() ?? { l: 0, r: 0 }; }

  private slot(e: Entry): Slot | null {
    const m = e.media!, i = store.get().info[m.id], proxy = !!i?.proxy, k = e.item.id + e.kind; let s = this.slots.get(k);
    if (s && (s.id !== m.id || s.proxy !== proxy)) { s.reader.close(); this.slots.delete(k); s = undefined; }
    if (!s) { if (!proxy && i?.status === 'failed') return null; s = { reader: makeReader(m.id, proxy, () => { this.dirty = true; }), id: m.id, proxy }; this.slots.set(k, s); }
    s.reader.used = performance.now(); return s;
  }
  private image(m: Media): any {
    const i = images.get(m.id); if (i && i !== 'loading') return i;
    if (!i) { images.set(m.id, 'loading'); const e = new Image(); e.src = url.image(m.id); e.decode().then(async () => { const k = Math.min(1, 2560 / Math.max(e.naturalWidth, e.naturalHeight)); images.set(m.id, k < 1 ? await createImageBitmap(e, { resizeWidth: Math.round(e.naturalWidth * k), resizeHeight: Math.round(e.naturalHeight * k), resizeQuality: 'high' }) : e); this.dirty = true; }, () => { setTimeout(() => images.delete(m.id), 3000); }); }
    return null;
  }
  private picture(e: Entry, frame: number): Picture | null {
    const m = e.media!; let img: any, w: number, h: number, v = 0;
    if (m.type === 'image') { img = this.image(m); if (!img) return null; w = img.naturalWidth ?? img.width; h = img.naturalHeight ?? img.height; }
    else {
      const s = this.slot(e); if (!s) return null; const r = s.reader; r.pick(sourceTime(e, frame, this.compiled.fps), this.playing && this.rate > 0); if (!r.img) return null; img = r.img; w = r.w; h = r.h; v = r.version;
    }
    if (!needsGrade(e.item, this.project)) return { img, w, h };
    const key = lutKey(e.item) + JSON.stringify(e.item.chroma ?? 0), hit = this.graded.get(e); if (hit && hit.v === v && hit.key === key) return hit.pic;
    const k = Math.min(1, 1920 / Math.max(w, h)), gw = Math.round(w * k), gh = Math.round(h * k), c = (hit?.pic.img as HTMLCanvasElement) ?? document.createElement('canvas'); c.width = gw; c.height = gh; c.getContext('2d')!.drawImage(gradePicture(img, gw, gh, e.item, this.project), 0, 0);
    const pic = { img: c, w: gw, h: gh }; this.graded.set(e, { v, key, pic }); return pic;
  }
  /** Are all pictures for a frame there? */
  ready(frame = this.frame): boolean {
    const c = this.compiled; for (const e of activeMedia(c, frame)) { if (e.media!.type === 'image') { if (!this.image(e.media!)) return false; } else { const s = this.slot(e); if (s && !s.reader.ready(sourceTime(e, frame, c.fps))) { s.reader.pick(sourceTime(e, frame, c.fps), this.playing && this.rate > 0); return false; } } } return true;
  }
  private warm(c: Compiled) { // open clips shortly before they are needed
    const f = this.frame, ahead = Math.round(c.fps * 1.3 * Math.max(1, Math.abs(this.rate))); let n = 0;
    for (const e of [...c.main, ...c.upper]) if (e.media && e.f0 > f && e.f0 <= f + ahead && n++ < 5) { if (e.media.type === 'image') this.image(e.media); else { const s = this.slot(e); if (s && s.reader.version === 0) s.reader.pick(sourceTime(e, e.f0, c.fps), true); } }
  }
  private tick() {
    const st = store.get(); if (!st.ready) return; const p = this.project, c = this.compiled, now = performance.now(), dt = Math.min(0.2, (now - this.last) / 1000); this.last = now;
    if (p !== this.lastProject || st.media !== this.lastMedia) { this.lastProject = p; this.lastMedia = st.media; this.dirty = true; this.speaker?.refresh(); if (this.time > c.duration) { this.time = c.duration; this.emit(); } }
    if (this.playing) {
      const end = this.loop && st.range && !this.override ? st.range.to : c.duration, begin = this.loop && st.range && !this.override ? st.range.from : 0;
      if (this.rate < 0) { this.time = Math.max(0, this.time + dt * this.rate); if (this.time <= 0) { this.pause(); return; } this.emit(); }
      else if (this.waiting) {
        const ok = prepare(c, this.time, Math.min(this.time + 0.7, c.duration)), pic = this.ready();
        if ((ok && pic) || now - this.startedAt > 4000 || (ok && now - this.startedAt > 1500)) { this.waiting = false; this.slow = 0; this.speaker = new Speaker(this.time, this.rate, this.volume); this.speaker.pump(c); this.emit(); }
      } else if (this.speaker) {
        const good = this.speaker.pump(c); this.time = this.speaker.heard;
        if (!good) { this.speaker.stop(); this.speaker = null; this.waiting = true; this.startedAt = now; }
        if (this.time >= end - 0.5 / c.fps) { if (this.loop) this.seek(begin); else { this.pause(); this.time = end; this.emit(); return; } }
        this.emit();
      }
      this.warm(c); this.stamp ||= now; if (now - this.stamp > 1000) { this.fps = Math.round((this.count * 1000) / (now - this.stamp)); this.count = 0; this.stamp = now; }
    } else { this.stamp = 0; prepare(c, this.time, this.time + 0.5); }
    const f = Math.min(this.frame, Math.max(0, c.frames - 1));
    if ((this.dirty || f !== this.lastFrame) && this.canvas && this.canvas.width > 1) {
      if (f !== this.lastFrame) this.count++;
      this.dirty = false; this.lastFrame = f; composeFrame(this.x, this.canvas.width, this.canvas.height, p, c, this.time >= c.duration && !this.override && c.frames ? c.frames - 1 : f, this.env);
    }
    if (this.slots.size > 6) for (const [k, s] of this.slots) if (now - s.reader.used > 4000) { s.reader.close(); this.slots.delete(k); }
  }
}
export const player = new Player();
