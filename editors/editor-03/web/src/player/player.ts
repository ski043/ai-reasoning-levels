import type { MediaInfo, Project } from '../../../shared/model.ts';
import { exactFps, frameAt, projectDuration, speedOf } from '../../../shared/model.ts';
import { compile, planFrame, sourceTime, SceneRenderer, type ClipReq, type Compiled, type Env, type Pic, type Span, type Surface } from '../../../shared/scene.ts';
import { faceName, getFonts } from '../../../shared/text.ts';
import { ColorPass } from './gl.ts';
import { SoundOut } from './sound.ts';
import { canDecode, CodecSource, ElementSource, type Source } from './video.ts';

const pictures = new Map<string, { img: ImageBitmap | null; p: Promise<void> }>();
function picture(m: MediaInfo, done: () => void): ImageBitmap | null {
  let e = pictures.get(m.id);
  if (!e) { e = { img: null, p: Promise.resolve() }; const x = e; pictures.set(m.id, e); e.p = fetch(`/api/media/${m.id}/poster`).then((r) => { if (!r.ok) throw new Error('missing'); return r.blob(); }).then((b) => createImageBitmap(b)).then((i) => { x.img = i; }).catch(() => { pictures.delete(m.id); }); }
  if (!e.img) void e.p.then(done);
  return e.img;
}

export function browserEnv(): Env {
  const map = new Map<string, Surface & { w: number; h: number }>();
  return { surface(key, w, h) { let s = map.get(key); if (!s) { const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h; s = { canvas, ctx: canvas.getContext('2d')!, w, h }; map.set(key, s); } else if (s.w !== w || s.h !== h) { s.canvas.width = w; s.canvas.height = h; s.w = w; s.h = h; (s as any).ready = false; } return s; } };
}

/** Plays a project on a canvas. */
export class Player {
  time = 0; playing = false; rate = 1; duration = 0; loop = false; range: [number, number] | null = null; quality = 1; hide: string | null = null;
  /** This clip is shown without its colours (to compare). */
  plain: string | null = null;
  /** This clip is shown whole while its crop is being changed. */
  uncrop: string | null = null;
  sound = new SoundOut(); scene: SceneRenderer | null = null; missing = 0; ready = false;
  private project: Project | null = null; private media: (id: string) => MediaInfo | undefined = () => undefined; private c: Compiled | null = null; private env = browserEnv(); private color = new ColorPass();
  private canvas: HTMLCanvasElement | null = null; private out: Surface | null = null; private box: [number, number] = [640, 360]; private sources = new Map<string, { s: Source; kind: string; used: number }>();
  private dirty = true; private raf = 0; private peekT: number | null = null; private subs = new Set<(t: number, playing: boolean) => void>(); private starting = 0; private lastN = -1; private wall = 0; private wallT = 0;
  stats = { drawn: 0, late: 0 };

  attach(c: HTMLCanvasElement | null) { this.canvas = c; this.out = c ? { canvas: c, ctx: c.getContext('2d', { alpha: false })! } : null; this.resize(); this.kick(); }
  /** Size of the canvas on the screen, in device pixels. */
  view(w: number, h: number) { this.box = [w, h]; this.resize(); }
  private resize() {
    const p = this.project, c = this.canvas; if (!p || !c) return;
    const k = Math.min(1, this.box[0] / p.width, this.box[1] / p.height) * this.quality, w = Math.max(16, Math.round(p.width * k)), h = Math.max(16, Math.round((w * p.height) / p.width));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } this.scene = new SceneRenderer(p, this.env, w, h); this.redraw();
  }
  load(p: Project, media: (id: string) => MediaInfo | undefined) {
    this.project = p; this.media = media; this.duration = projectDuration(p); this.c = compile(this.special(p), media);
    this.sound.load(p, media); this.resize(); void loadFonts(p).then((n) => { if (n) this.redraw(); });
    if (this.time > this.duration && !this.playing) this.seek(this.duration);
  }
  /** Loads the same project again after `plain`, `uncrop` or `hide` changed. */
  reload() { if (this.project) this.load(this.project, this.media); }
  private special(p: Project): Project {
    const { hide, plain, uncrop } = this; if (!hide && !plain && !uncrop) return p;
    const f = <T extends { id: string }>(c: T): T => { let r: any = c; if (c.id === plain) r = { ...r, color: undefined, look: undefined, key: undefined }; if (c.id === uncrop) r = { ...r, crop: undefined, kf: undefined, x: 0, y: 0, scale: 1, rotation: 0, fit: 'fit', mask: 'none', animIn: undefined, animOut: undefined, opacity: 1, flipX: false, flipY: false }; return r; };
    return { ...p, clips: p.clips.map(f), overlays: uncrop && p.overlays?.some((c) => c.id === uncrop) ? p.overlays.filter((c) => c.id === uncrop).map(f) : p.overlays?.map(f), titles: p.titles.filter((t) => t.id !== hide) };
  }
  on(f: (t: number, playing: boolean) => void) { this.subs.add(f); return () => { this.subs.delete(f); }; }
  private tell() { for (const f of this.subs) f(this.time, this.playing); }
  redraw() { this.dirty = true; this.kick(); }
  private kick() { if (!this.raf) this.raf = requestAnimationFrame(() => this.tick()); }

  seek(t: number) {
    this.peekT = null; this.time = Math.max(0, Math.min(t, this.duration)); if (this.playing) this.begin(this.rate); else void this.sound.prefetch(this.time, this.time + 2); this.tell(); this.redraw();
  }
  /** Shows another moment without moving the playhead. */
  peek(t: number | null) { if (this.playing || t === this.peekT) return; this.peekT = t === null ? null : Math.max(0, Math.min(t, this.duration)); this.redraw(); }

  play(rate = 1) {
    if (!this.project || this.duration <= 0) return; this.peekT = null;
    const [a, b] = this.range ?? [0, this.duration]; if (rate > 0 && this.time >= b - 0.5 / this.project.fps) this.time = this.range || this.loop ? a : 0; if (rate < 0 && this.time <= 0) return;
    this.begin(rate);
  }
  private begin(rate: number) {
    this.rate = rate; this.playing = true; this.sound.halt(); this.sound.open(); const id = ++this.starting, t = this.time; this.wall = 0; this.tell(); this.redraw();
    // Start only when the first pictures and sounds are there, but never wait long.
    const t0 = performance.now(), go = () => { if (id !== this.starting || !this.playing) return; this.wall = performance.now(); this.wallT = t; if (rate > 0) this.sound.start(t, rate, this.duration); this.kick(); };
    let heard = rate < 0; void this.sound.prefetch(t, t + 0.5).then(() => { heard = true; }); const check = () => { if (id !== this.starting) return; if ((heard && this.ready) || performance.now() - t0 > 900) go(); else setTimeout(check, 12); }; check();
  }
  pause() { if (!this.playing) return; this.playing = false; this.starting++; this.sound.halt(); if (this.project) { const f = exactFps(this.project.fps); this.time = Math.min(this.duration, frameAt(this.time, f) / f); } this.tell(); this.redraw(); }
  toggle() { if (this.playing) this.pause(); else this.play(1); }

  private clock(): number {
    if (!this.wall) return this.time; const c = this.sound.ctx;
    if (this.rate > 0 && c && c.state === 'running') return this.sound.now();
    return this.wallT + ((performance.now() - this.wall) / 1000) * this.rate;
  }

  private tick() {
    this.raf = 0; const p = this.project, c = this.c; if (!p || !c || !this.out || !this.scene) return;
    if (this.playing) {
      let t = this.clock(); const end = this.range && this.time <= this.range[1] ? this.range[1] : this.duration;
      if (this.rate > 0 && t >= end) { if (this.loop) { this.time = this.range ? this.range[0] : 0; this.begin(this.rate); return; } this.time = end; this.pause(); return; }
      if (t <= 0 && this.rate < 0) { this.time = 0; this.pause(); return; }
      this.time = Math.max(0, t); for (const f of this.subs) f(this.time, true);
    }
    const t = this.peekT ?? this.time, total = Math.max(1, Math.round(this.duration * c.fps)), n = Math.min(frameAt(t, c.fps), total - 1);
    if (this.dirty || n !== this.lastN || !this.ready) { this.dirty = false; this.draw(n); }
    if (this.playing) this.kick();
  }

  private source(s: Span): Source | null {
    const m = s.media; if (m.type !== 'video') return null;
    const kind = m.proxy?.state === 'ready' ? (canDecode ? 'codec' : 'proxy') : m.playable ? 'file' : 'none', key = (s.main ? 'm' : 'o') + s.clip.id + m.id; let e = this.sources.get(key);
    if (e && e.kind !== kind) { e.s.close(); this.sources.delete(key); e = undefined; }
    if (kind === 'none') return null;
    if (!e) { const cb = () => this.redraw(); e = { s: kind === 'codec' ? new CodecSource(m, cb) : new ElementSource(m, cb), kind, used: 0 }; this.sources.set(key, e); }
    e.used = performance.now(); return e.s;
  }

  private draw(n: number) {
    const c = this.c!, live = this.playing && this.wall > 0, dir = this.rate < 0 && this.playing ? -1 : 1, plan = planFrame(c, n), active = [...plan.main, ...plan.overlays]; let ok = true, missing = 0;
    const spans = [...c.main, ...c.overlays], shots = new Map<ClipReq, { s: Source | null; m: MediaInfo }>();
    for (const r of active) {
      const s = spans.find((x) => x.clip === r.clip)!, src = this.source(s); shots.set(r, { s: src, m: r.media });
      if (src) { const back = !!r.clip.reverse !== dir < 0; src.want(r.src, back ? -1 : 1, this.playing, speedOf(r.clip) * Math.abs(this.rate)); const g = src.get(r.src); if (!g) { ok = false; missing++; } else if (!g.exact) ok = false; }
      else if (r.media.type === 'image') { if (!picture(r.media, () => this.redraw())) ok = false; } else missing++;
    }
    // Get the next clips ready before they are needed.
    const ahead = c.fps * (this.playing ? 1.6 * Math.max(1, Math.abs(this.rate)) : 1);
    for (const s of spans) {
      const soon = dir > 0 ? s.a > n && s.a <= n + ahead : s.b <= n && s.b > n - ahead; if (!soon) continue;
      if (s.media.type === 'image') { picture(s.media, () => {}); continue; }
      const src = this.source(s); if (src instanceof CodecSource) src.want(Math.max(0, sourceTime(s, dir > 0 ? s.a : s.b - 1, c.fps)), !!s.clip.reverse !== dir < 0 ? -1 : 1, false, 1);
    }
    this.missing = missing; this.ready = ok || missing === active.length;
    // While playing or scrubbing show the closest picture there is; it is replaced as soon as the exact one is decoded.
    this.scene!.draw(this.out!, plan, (r): Pic | null => {
      const x = shots.get(r)!; if (x.m.type === 'image') { const i = picture(x.m, () => {}); if (!i) return null; if (!this.color.needed(r.clip, false)) return { img: i, width: i.width, height: i.height }; return this.color.run(i, i.width, i.height, r.clip, false) ? { img: this.color.canvas, width: i.width, height: i.height } : { img: i, width: i.width, height: i.height }; }
      const g = x.s?.get(r.src); if (!g) return null;
      if (this.color.needed(r.clip, g.packed) && this.color.run(g.img, g.width, g.height, r.clip, g.packed)) return { img: this.color.canvas, width: g.width, height: g.height };
      return { img: g.img, width: g.width, height: g.height };
    });
    this.lastN = n; this.stats.drawn++; if (!ok && live) this.stats.late++;
    const now = performance.now(); for (const [k, e] of this.sources) if (now - e.used > 4000 || this.sources.size > 14) { if (now - e.used > 50) { e.s.close(); this.sources.delete(k); } }
  }
  /** The current picture in the size of the project. */
  async snapshot(): Promise<Blob> { const c = this.canvas!; return new Promise((r) => c.toBlob((b) => r(b!), 'image/png')); }
  destroy() { this.pause(); cancelAnimationFrame(this.raf); for (const e of this.sources.values()) e.s.close(); this.sources.clear(); this.canvas = null; this.out = null; void this.sound.ctx?.close(); }
}

/** Loads the fonts a project uses. Returns how many were new. */
export async function loadFonts(p: Project): Promise<number> {
  const want = new Set<string>(); const add = (id = 'inter', w = 700, i = false) => { const f = getFonts().find((x) => x.id === id); if (!f) return; const pool = f.faces.filter((x) => x.i === i), face = (pool.length ? pool : f.faces).reduce((a, b) => (Math.abs(b.w - w) < Math.abs(a.w - w) ? b : a)); want.add(faceName(f.id, face)); };
  for (const t of p.titles) add(t.font, t.weight, t.italic); if (p.captions?.items.length) add(p.captions.style.font, p.captions.style.weight);
  const miss = [...want].filter((f) => !document.fonts.check(`20px "${f}"`)); await Promise.all(miss.map((f) => document.fonts.load(`20px "${f}"`, 'Hg').catch(() => {}))); return miss.length;
}
