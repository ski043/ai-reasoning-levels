import type { Clip, Project } from '../../shared/types.ts';
import { clipDur, clipEnd, neededAt, projectDuration, sorted, sourceTime, speedOf, transitions } from '../../shared/timeline.ts';
import { renderFrame, type Env, type Picture } from '../../shared/compose.ts';
import { SR } from '../../shared/audio.ts';
import { FONTS, familyName, EMOJI_FAMILY } from '../../shared/fonts.ts';
import { get, mediaById, subscribe } from './store.ts';
import { Grader } from './gl.ts';

const EPS = 0.002; // same slack as the export uses when it picks a frame
interface Slot { el: HTMLVideoElement; clipId: string; mediaId: string; proxy: boolean; target: number; used: number; failed: boolean }

class Player {
  time = 0; playing = false; rate = 1; duration = 0; canvas: HTMLCanvasElement | null = null; missing = false; levels: [number, number] = [0, 0]; dropped = 0; frames = 0;
  private ctx: CanvasRenderingContext2D | null = null; private slots = new Map<string, Slot>(); private images = new Map<string, HTMLImageElement>(); private grader: Grader | null = null;
  private env: Env = { createCanvas: (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; } };
  private subs = new Set<(t: number) => void>(); private playSubs = new Set<() => void>(); private dirty = true; private waiting = 0; private peekAt: number | null = null;
  private ac: AudioContext | null = null; private worker: Worker; private run = 0; private startCtx = 0; private startT = 0; private nextAt = 0; private asked = 0; private nodes = new Set<AudioBufferSourceNode>(); private out: GainNode | null = null; private meters: AnalyserNode[] = []; private began = false; private wall = 0;
  private sent: Project | null = null; private tick = 0;

  constructor() {
    this.worker = new Worker(new URL('./audio-worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e) => this.gotBlock(e.data);
    subscribe(() => this.sync()); this.sync();
    const loop = () => { this.frame(); requestAnimationFrame(loop); }; requestAnimationFrame(loop);
    // Keep the sound going when the tab is hidden and animation frames stop.
    setInterval(() => { if (document.hidden && this.playing) { this.advance(); } }, 100);
  }
  private sync() {
    const s = get(); if (s.project !== this.sent) { this.sent = s.project; this.duration = projectDuration(s.project); this.worker.postMessage({ type: 'project', project: s.project }); if (!this.playing) this.worker.postMessage({ type: 'warm', sample: Math.round(this.time * SR) }); }
    this.dirty = true;
  }
  attach(c: HTMLCanvasElement | null) { this.canvas = c; this.ctx = c ? c.getContext('2d', { alpha: false }) : null; this.dirty = true; }
  redraw() { this.dirty = true; }
  onTime(f: (t: number) => void) { this.subs.add(f); f(this.time); return () => { this.subs.delete(f); }; }
  onPlay = (f: () => void) => { this.playSubs.add(f); return () => { this.playSubs.delete(f); }; };
  private emit() { for (const f of this.subs) f(this.time); }
  private emitPlay() { for (const f of this.playSubs) f(); }

  seek(t: number, snap = true) {
    const fps = get().project.fps; t = Math.max(0, Math.min(t, this.duration)); if (snap) t = Math.round(t * fps) / fps;
    const was = this.playing && this.rate === 1; this.time = t; this.peekAt = null; this.dirty = true;
    if (was) this.startAudio(); else { this.wall = performance.now(); this.worker.postMessage({ type: 'warm', sample: Math.round(t * SR) }); }
    this.emit();
  }
  /** Show another moment without moving the playhead, e.g. while trimming. */
  peek(t: number | null) { if (this.peekAt !== t) { this.peekAt = t; this.dirty = true; } }
  toggle() { if (this.playing) this.pause(); else this.play(); }
  play(rate = 1) {
    if (this.duration <= 0) return;
    if (rate > 0 && this.time >= this.duration - 0.5 / get().project.fps) this.time = 0;
    this.stopAudio(); this.rate = rate; this.playing = true; this.wall = performance.now(); this.peekAt = null;
    if (rate === 1) this.startAudio();
    this.emitPlay();
  }
  pause() {
    if (!this.playing) return; this.playing = false; this.stopAudio(); const fps = get().project.fps; this.time = Math.min(this.duration, Math.round(this.time * fps) / fps);
    for (const s of this.slots.values()) s.el.pause(); this.dirty = true; this.emit(); this.emitPlay();
  }
  shuttle(dir: 1 | -1) { if (!this.playing) return this.play(dir); const r = this.rate; this.play(Math.sign(r) === dir ? Math.max(-8, Math.min(8, r * 2)) : dir); }
  private audio() {
    if (!this.ac) {
      this.ac = new AudioContext({ sampleRate: SR, latencyHint: 'interactive' }); this.out = this.ac.createGain(); this.out.connect(this.ac.destination);
      const sp = this.ac.createChannelSplitter(2); this.out.connect(sp); this.meters = [0, 1].map((i) => { const a = this.ac!.createAnalyser(); a.fftSize = 1024; sp.connect(a, i); return a; });
    }
    if (this.ac.state !== 'running') void this.ac.resume(); return this.ac;
  }
  private startAudio() { this.stopAudio(); this.audio(); this.run++; this.began = false; this.startT = this.time; this.asked = 0; this.worker.postMessage({ type: 'seek', run: this.run, sample: Math.round(this.time * SR) }); for (let i = 0; i < 4; i++) this.ask(i === 0); }
  private ask(first = false) { this.asked++; this.worker.postMessage({ type: 'block', run: this.run, n: SR / 10, first }); }
  private stopAudio() { this.run++; for (const n of this.nodes) { try { n.stop(); } catch { /* not started */ } } this.nodes.clear(); this.began = false; }
  private gotBlock(m: { run: number; L: Float32Array<ArrayBuffer>; R: Float32Array<ArrayBuffer> }) {
    if (m.run !== this.run || !this.playing || !this.ac) return; const ac = this.ac; this.asked--;
    if (!this.began) { this.began = true; this.startCtx = this.nextAt = ac.currentTime + 0.04; }
    const b = ac.createBuffer(2, m.L.length, SR); b.copyToChannel(m.L, 0); b.copyToChannel(m.R, 1);
    const n = ac.createBufferSource(); n.buffer = b; n.connect(this.out!); const late = ac.currentTime - this.nextAt;
    if (late < b.duration) { if (late > 0) n.start(ac.currentTime, late); else n.start(this.nextAt); this.nodes.add(n); n.onended = () => this.nodes.delete(n); }
    this.nextAt += b.duration;
  }
  private advance() {
    const now = performance.now(), dt = (now - this.wall) / 1000; this.wall = now;
    if (this.rate === 1 && this.ac) {
      if (this.began) { this.time = Math.max(this.time, this.startT + this.ac.currentTime - this.startCtx - (this.ac.outputLatency || 0)); while (this.asked < 4 && this.nextAt + this.asked * 0.1 < this.ac.currentTime + 0.45) this.ask(); }
    } else this.time += dt * this.rate;
    if (this.time >= this.duration && this.rate > 0) { if (get().loop) { this.time = 0; if (this.rate === 1) this.startAudio(); } else { this.time = this.duration; this.pause(); } }
    if (this.time <= 0 && this.rate < 0) { this.time = 0; this.pause(); }
  }

  // ---- pictures --------------------------------------------------------
  private slot(c: Clip): Slot | null {
    const m = mediaById(c.mediaId); if (!m) return null;
    const proxy = !!m.info.proxy; let s = this.slots.get(c.id);
    if (s && (s.mediaId !== c.mediaId || (proxy && !s.proxy))) { this.drop(s); s = undefined; for (const o of [...this.slots.values()]) if (proxy && !o.proxy && o.mediaId === c.mediaId) this.drop(o); }
    if (!s) {
      const el = document.createElement('video'); el.muted = true; el.playsInline = true; el.preload = 'auto'; el.src = `/api/media/${m.id}/${proxy ? 'proxy' : 'file'}`;
      const n: Slot = (s = { el, clipId: c.id, mediaId: c.mediaId, proxy, target: -1, used: this.tick, failed: false });
      const again = () => { this.dirty = true; if (n.target >= 0 && Math.abs(el.currentTime - n.target) > 0.001 && el.paused) this.aim(n, n.target); };
      el.addEventListener('seeked', again); el.addEventListener('loadeddata', again); el.addEventListener('error', () => { n.failed = true; this.dirty = true; });
      this.slots.set(c.id, s);
      if (this.slots.size > 6) { const old = [...this.slots.values()].filter((x) => x.used < this.tick - 2).sort((a, b) => a.used - b.used)[0]; if (old) this.drop(old); }
    }
    s.used = this.tick; return s;
  }
  private drop(s: Slot) { s.el.pause(); s.el.removeAttribute('src'); s.el.load(); this.slots.delete(s.clipId); }
  /** Jump, but never pile up jumps: only the newest target counts. */
  private aim(s: Slot, t: number) { s.target = t; if (s.el.readyState >= 1 && !s.el.seeking && Math.abs(s.el.currentTime - t) > 0.0005) s.el.currentTime = t; }
  private image(id: string): HTMLImageElement { let i = this.images.get(id); if (!i) { i = new Image(); i.src = `/api/media/${id}/image`; i.onload = () => { this.dirty = true; }; this.images.set(id, i); } return i; }

  private frame() {
    this.tick++; if (this.playing) { this.advance(); this.emit(); this.dirty = true; }
    if (this.meters.length) for (const i of [0, 1]) { const a = this.meters[i], d = new Float32Array(a.fftSize); a.getFloatTimeDomainData(d); let k = 0; for (const v of d) k = Math.max(k, Math.abs(v)); this.levels[i] = this.playing ? k : this.levels[i] * 0.8; }
    if (!this.dirty || !this.ctx || !this.canvas) return;
    const p = get().project, fps = p.fps, t = this.peekAt ?? (this.playing ? Math.floor(this.time * fps + 1e-6) / fps : Math.min(this.time, Math.max(0, this.duration - 1 / fps))), live = this.playing && this.peekAt === null;
    const need = neededAt(p, t); let ready = true, lost = false;
    const place = (c: Clip, at: number, moving: boolean) => {
      const m = mediaById(c.mediaId); if (!m) return true;
      if (m.type === 'image') return this.image(m.id).complete;
      if (moving && !this.slots.has(c.id)) this.inherit(p, c);
      const s = this.slot(c); if (!s) return true; if (s.failed) { lost = true; return true; }
      const want = Math.max(0, Math.min(sourceTime(c, at), (m.duration || 0) - 0.001)) + EPS, el = s.el;
      if (!moving || this.rate < 0) { if (!el.paused) el.pause(); this.aim(s, want); return el.readyState >= 2 && !el.seeking && Math.abs(el.currentTime - s.target) < 0.01; }
      s.target = -1; const v = speedOf(c) * this.rate, exact = Math.max(0, sourceTime(c, this.time)) + EPS, before = this.time < c.start;
      if (before && exact <= EPS) { if (!el.seeking && Math.abs(el.currentTime - EPS) > 0.01) el.currentTime = EPS; return el.readyState >= 2; }
      if (exact >= (el.duration || Infinity) - 0.01) return true;
      const drift = el.currentTime - exact;
      if (el.paused) { if (Math.abs(drift) > 0.05 && !el.seeking) el.currentTime = exact; el.playbackRate = Math.min(16, Math.max(0.0625, v)); void el.play().catch(() => {}); }
      else if (Math.abs(drift) > 0.3 && !el.seeking) el.currentTime = exact + 0.05 * v;
      else { const r = Math.min(16, Math.max(0.0625, v * (Math.abs(drift) > 0.02 ? 1 - Math.max(-0.25, Math.min(0.25, (drift / v) * 1.5)) : 1))); if (Math.abs(el.playbackRate - r) > 0.005) el.playbackRate = r; }
      return el.readyState >= 2 && !el.seeking;
    };
    for (const c of need) if (!place(c, t, live)) ready = false;
    const ids = new Set(need.map((c) => c.id));
    if (live && this.rate > 0) { for (const c of this.upcoming(p, t)) if (!ids.has(c.id)) { ids.add(c.id); const m = mediaById(c.mediaId); if (m?.type === 'image') this.image(m.id); else if (m) { const s = this.slot(c); if (s && !s.failed) { if (!s.el.paused) s.el.pause(); this.aim(s, Math.max(0, sourceTime(c, Math.max(t, this.firstSeen(p, c)))) + EPS); } } } }
    for (const s of this.slots.values()) if (!ids.has(s.clipId) && !s.el.paused) s.el.pause();
    this.missing = lost;
    if (!ready) { if (!this.waiting) this.waiting = performance.now(); if (performance.now() - this.waiting < (live ? 350 : 2500)) return; this.dropped++; } else this.waiting = 0;
    const W = this.canvas.width, H = this.canvas.height; this.frames++;
    renderFrame(this.ctx, this.env, p, t, W, H, (c) => this.picture(c)); this.dirty = !ready;
  }
  private firstSeen(p: Project, c: Clip) { for (const w of transitions(p)) if (w.to === c) return Math.min(w.start, c.start); return c.start; }
  private upcoming(p: Project, t: number): Clip[] {
    const out: Clip[] = [];
    for (const c of sorted(p.clips)) { const a = this.firstSeen(p, c); if (a > t && a < t + 2) { const prev = p.clips.find((x) => Math.abs(clipEnd(x) - c.start) < 0.02); if (!(prev && this.joined(prev, c))) out.push(c); } }
    for (const c of sorted(p.overlays)) if (c.start > t && c.start < t + 2) out.push(c);
    return out.slice(0, 4);
  }
  private joined = (a: Clip, b: Clip) => a.mediaId === b.mediaId && Math.abs(a.out - b.in) < 0.03 && speedOf(a) === speedOf(b) && !b.transition;
  /** A cut inside one continuous shot keeps the running video: nothing to load, no hitch. */
  private inherit(p: Project, c: Clip) { const prev = p.clips.find((x) => this.slots.has(x.id) && Math.abs(clipEnd(x) - c.start) < 0.02 && this.joined(x, c)); if (prev) { const s = this.slots.get(prev.id)!; this.slots.delete(prev.id); s.clipId = c.id; this.slots.set(c.id, s); } }
  private picture(c: Clip): Picture | null {
    const m = mediaById(c.mediaId); if (!m || !m.width || !m.height) return null; let src: any, w = 0, h = 0;
    if (m.type === 'image') { src = this.image(m.id); if (!src.complete || !src.naturalWidth) return null; w = src.naturalWidth; h = src.naturalHeight; }
    else { const s = this.slots.get(c.id); if (!s || s.el.readyState < 2) return null; src = s.el; w = src.videoWidth; h = src.videoHeight; }
    if (Grader.needed(c)) { this.grader ||= new Grader(); if (this.grader.lost) this.grader = new Grader(); const g = this.grader.run(src, w, h, c); if (g) src = g; }
    return { img: src, w: m.width, h: m.height };
  }
  /** The current picture in full project size, as a PNG. */
  async still(): Promise<Blob> {
    const p = get().project, c = document.createElement('canvas'); c.width = p.width; c.height = p.height;
    renderFrame(c.getContext('2d'), this.env, p, Math.min(this.time, Math.max(0, this.duration - 1 / p.fps)), p.width, p.height, (x) => this.picture(x));
    return new Promise((r) => c.toBlob((b) => r(b!), 'image/png'));
  }
}
export const player = new Player();
if (typeof window !== 'undefined') (window as any).__player = player;
export const lastFrameOf = (c: Clip, fps: number) => c.start + clipDur(c) - 1 / fps;

/** Load every title font before it is drawn, otherwise the first frames would show another one. */
export async function loadFonts() {
  const faces = FONTS.flatMap((f) => f.weights.map((w) => new FontFace(familyName(f.id, w), `url(/fonts/${f.id}-${w}.ttf)`)));
  faces.push(new FontFace(EMOJI_FAMILY, 'url(/fonts/NotoColorEmoji.ttf)'));
  await Promise.all(faces.map((f) => f.load().then(() => { document.fonts.add(f); player.redraw(); }).catch(() => {})));
}
