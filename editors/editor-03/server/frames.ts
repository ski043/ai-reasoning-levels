import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { MediaInfo, Project } from '../shared/model.ts';
import { fpsRational, speedOf } from '../shared/model.ts';
import { buildKeyLut, buildLut, hasColor, lutToCube } from '../shared/color.ts';
import { clipBox, compile, fadeGain, isPlain, planFrame, SceneRenderer, sourceTime, toFrameEnd, type ClipReq, type Compiled, type Env, type Span, type Surface } from '../shared/scene.ts';
import { inputArgs, pictureChain, type Tech } from './media.ts';
import { makeEnv, makeSurface, putPixels } from './canvas.ts';
import { cwd, track } from './ff.ts';

export interface MediaRef { info: MediaInfo; tech: Tech; dir: string }
export interface RenderJob { project: Project; media: Record<string, MediaRef>; luts: string; outW: number; outH: number }

/** Cuts the output of one ffmpeg into frames, reading ahead only a few of them. */
class Pipe {
  private p: ChildProcess; private size: number; private cur: Buffer | null = null; private fill = 0; private ready: Buffer[] = []; private wait: (() => void) | null = null;
  private done = false; private pool: Buffer[]; err = '';
  constructor(args: string[], size: number, pool: Buffer[]) {
    this.size = size; this.pool = pool;
    this.p = track(spawn('ffmpeg', ['-nostdin', '-v', 'error', '-threads', '4', ...args], { stdio: ['ignore', 'pipe', 'pipe'], cwd: cwd.dir }));
    this.p.stdout!.on('data', (d: Buffer) => this.take(d));
    this.p.stderr!.on('data', (d) => { this.err = (this.err + d).slice(-4000); });
    const end = () => { this.done = true; this.wake(); };
    this.p.on('error', end); this.p.on('close', end);
  }
  private wake() { const w = this.wait; this.wait = null; w?.(); }
  private take(d: Buffer) {
    let o = 0;
    while (o < d.length) {
      if (!this.cur) { this.cur = this.pool.pop() ?? Buffer.allocUnsafeSlow(this.size); this.fill = 0; }
      const n = Math.min(d.length - o, this.size - this.fill); d.copy(this.cur, this.fill, o, o + n); o += n; this.fill += n;
      if (this.fill === this.size) { this.ready.push(this.cur); this.cur = null; this.wake(); }
    }
    if (this.ready.length >= 4) this.p.stdout!.pause();
  }
  async next(): Promise<Buffer | null> {
    while (!this.ready.length && !this.done) await new Promise<void>((r) => { this.wait = r; });
    const b = this.ready.shift() ?? null; if (this.ready.length < 3) this.p.stdout!.resume(); return b;
  }
  close() { this.p.stdout!.removeAllListeners('data'); this.p.kill('SIGKILL'); }
}

export interface Picture { width: number; height: number; canvas: any; /** the buffer is the finished picture already */ full: Buffer | null }

/** Delivers the pictures of one clip, frame after frame. */
class ClipReader {
  private span: Span; private job: RenderJob; private fps: number; private num: number; private den: number;
  private w = 0; private h = 0; private full = false; private vf = ''; private lead = 0; private n0: number; private n1: number;
  private pipe: Pipe | null = null; private at = -1; private buf: Buffer | null = null; private surf: Surface | null = null; private onSurf: Buffer | null = null;
  private pool: Buffer[] = []; private still = false; private back = new Map<number, Promise<Buffer[]>>(); private chunk = 24;

  constructor(job: RenderJob, c: Compiled, span: Span, n0: number, n1: number) {
    this.job = job; this.span = span; this.fps = c.fps; [this.num, this.den] = fpsRational(job.project.fps); this.n0 = n0; this.n1 = n1;
    const { project: p, outW, outH } = job, clip = span.clip, ref = job.media[clip.mediaId], m = ref.info, rs = outH / p.height;
    this.still = m.type === 'image';
    let natW = m.width!, natH = m.height!; if (this.still) { const k = Math.min(1, 3840 / Math.max(natW, natH)); natW = Math.round(natW * k); natH = Math.round(natH * k); }
    this.full = span.main && isPlain(clip) && !m.hasAlpha;
    let post = '';
    if (this.full) { // exactly the whole-pixel rectangle that the scene renderer would use
      const b = clipBox(clip, m, p.width, p.height, 0), x = Math.round((b.cx - b.w / 2) * rs), y = Math.round((b.cy - b.h / 2) * rs), x2 = Math.round((b.cx + b.w / 2) * rs), y2 = Math.round((b.cy + b.h / 2) * rs);
      const cr = b.crop, dw = Math.max(1, x2 - x), dh = Math.max(1, y2 - y);
      this.w = dw; this.h = dh;
      if (cr.l || cr.t || cr.r || cr.b) { this.w = Math.round(dw / (1 - cr.l - cr.r)); this.h = Math.round(dh / (1 - cr.t - cr.b)); post += `,crop=${dw}:${dh}:${Math.round(cr.l * this.w)}:${Math.round(cr.t * this.h)}:exact=1`; }
      if (dw !== outW || dh !== outH) post += `,pad=${outW}:${outH}:${x}:${y}:color=0x${(p.background ?? '#000000').replace('#', '').slice(0, 6).padEnd(6, '0')}`;
    } else {
      let s = clip.scale ?? 1; for (const k of clip.kf?.scale ?? []) s = Math.max(s, k.v); if (clip.animIn || clip.animOut) s *= 1.45;
      const b = clipBox({ ...clip, kf: undefined, scale: s }, m, p.width, p.height, 0);
      const need = (b.w * rs) / (1 - b.crop.l - b.crop.r), k = Math.min(1, need / natW);
      this.w = k > 0.95 ? natW : Math.max(2, Math.ceil(natW * k)); this.h = k > 0.95 ? natH : Math.max(2, Math.round(natH * (this.w / natW)));
    }
    let vf = this.still ? `scale=${this.w}:${this.h}:flags=bicubic+accurate_rnd+full_chroma_int` : pictureChain(ref.tech, this.w, this.h);
    const alpha = !!m.hasAlpha;
    if (hasColor(clip)) {
      const color = this.cube('c', buildLut(clip));
      if (clip.key) vf += `,format=${alpha ? 'gbrap' : 'gbrp'},split[x][y];[x]lut3d=file=${color}:interp=trilinear[x1];[y]lut3d=file=${this.cube('k', buildKeyLut(clip.key))}:interp=trilinear,extractplanes=g[y1];[x1][y1]alphamerge`;
      else vf += `,format=${alpha ? 'gbrap' : 'gbrp'},lut3d=file=${color}:interp=trilinear`;
    }
    this.vf = `${vf}${post},format=rgba`;
    if (this.full) { this.w = outW; this.h = outH; }
    this.chunk = Math.max(6, Math.min(30, Math.floor(200e6 / (this.w * this.h * 4))));
    if (!clip.reverse && !this.still) while (this.n0 + this.lead < n1 - 1 && sourceTime(span, n0 + this.lead, this.fps) < 0) this.lead++;
  }
  private cube(kind: string, lut: Float32Array) {
    const text = lutToCube(lut), name = `${kind}-${createHash('sha1').update(text).digest('hex')}.cube`, f = path.join(this.job.luts, name);
    if (!fs.existsSync(f)) { fs.writeFileSync(`${f}.${process.pid}`, text); fs.renameSync(`${f}.${process.pid}`, f); }
    return name;
  }
  private get bytes() { return this.w * this.h * 4; }

  private open(t0: number, count: number): Pipe {
    const ref = this.job.media[this.span.clip.mediaId], file = path.join(ref.dir, 'original');
    const max = (ref.info.duration ?? 0) + 1, t = Math.max(0, Math.min(t0, max)), seek = t > 1.5 ? t - 1.2 : 0, sp = speedOf(this.span.clip);
    // For every output frame take the last source frame that has started by then (the player does the same).
    const vf = `settb=1/1000000,setpts='(PTS-${Math.round((t - seek) * 1e6) + 500})/${sp}',fps=${this.num}/${this.den}:round=up:start_time=0,${this.vf}`;
    return new Pipe([...(seek ? ['-ss', seek.toFixed(6)] : []), ...inputArgs(ref.tech, file), ...(/;/.test(vf) ? ['-filter_complex', `[0:${ref.tech.v}]${vf}[v]`, '-map', '[v]'] : ['-map', `0:${ref.tech.v}`, '-vf', vf]), '-an', '-sn', '-frames:v', String(count), '-fps_mode', 'passthrough', '-f', 'rawvideo', 'pipe:1'], this.bytes, this.pool);
  }
  /** Lets ffmpeg start before the first picture is needed. */
  warm() { if (this.still || this.pipe || this.back.size) return; if (this.span.clip.reverse) this.backChunk(0); else this.pipe = this.open(sourceTime(this.span, this.n0 + this.lead, this.fps), this.n1 - this.n0 - this.lead); }

  private backChunk(i: number): Promise<Buffer[]> {
    let p = this.back.get(i);
    if (!p) {
      const a = this.n0 + i * this.chunk, b = Math.min(this.n1, a + this.chunk);
      p = (async () => { const t0 = sourceTime(this.span, b - 1, this.fps), pipe = this.open(t0, b - a), out: Buffer[] = []; for (let k = 0; k < b - a; k++) { const f = await pipe.next(); if (!f) break; out.push(f); } pipe.close(); return out.reverse(); })();
      this.back.set(i, p);
    }
    return p;
  }

  async get(n: number): Promise<Picture | null> {
    const k = Math.min(n, this.n1 - 1) - this.n0;
    if (this.still) {
      if (!this.buf) {
        const ref = this.job.media[this.span.clip.mediaId], pic = ['picture.png', 'picture.jpg'].map((f) => path.join(ref.dir, f)).find((f) => fs.existsSync(f)) ?? path.join(ref.dir, 'original');
        const vf = this.vf, p = new Pipe(['-i', pic, ...(/;/.test(vf) ? ['-filter_complex', `[0:v]${vf}[v]`, '-map', '[v]'] : ['-vf', vf]), '-frames:v', '1', '-f', 'rawvideo', 'pipe:1'], this.bytes, this.pool);
        this.buf = await p.next(); if (!this.buf) throw new Error(`A picture could not be read: ${ref.info.name}. ${p.err}`);
      }
    } else if (this.span.clip.reverse) {
      const i = Math.floor(k / this.chunk), c = await this.backChunk(i); this.back.delete(i - 1);
      if ((i + 1) * this.chunk < this.n1 - this.n0) this.backChunk(i + 1).catch(() => {});
      const want = i * this.chunk + Math.min(c.length - 1, k - i * this.chunk); if (c.length) this.buf = c[want - i * this.chunk];
    } else {
      this.warm(); const want = Math.max(0, k - this.lead);
      while (this.at < want) { const b = await this.pipe!.next(); if (!b) break; if (this.buf && this.buf !== b) this.pool.push(this.buf); this.buf = b; this.at++; } // at the end of the file the last picture stays
    }
    const buf = this.buf; if (!buf) return null;
    const me = this;
    return { width: this.w, height: this.h, full: this.full ? buf : null, get canvas() { me.surf ??= makeSurface(me.w, me.h); if (me.onSurf !== buf || !me.still) { putPixels(me.surf, buf, me.w, me.h); me.onSurf = buf; } return me.surf.canvas; } };
  }
  close() { this.pipe?.close(); this.pipe = null; }
}

/** Renders frames in order. */
export class FrameMaker {
  private job: RenderJob; private c: Compiled; private readers = new Map<Span, ClipReader>(); private scene: SceneRenderer; private env: Env; private out: Surface; private n1: number; private black: Buffer | null = null;
  constructor(job: RenderJob, n1: number) {
    this.job = job; this.n1 = n1; this.c = compile(job.project, (id) => job.media[id]?.info);
    this.env = makeEnv(); this.out = makeSurface(job.outW, job.outH); this.scene = new SceneRenderer(job.project, this.env, job.outW, job.outH);
  }
  private spans(): Span[] { return [...this.c.main, ...this.c.overlays]; }
  private reader(s: Span, n: number) { let r = this.readers.get(s); if (!r) this.readers.set(s, (r = new ClipReader(this.job, this.c, s, Math.max(n, s.a), Math.min(this.n1, s.b)))); return r; }

  async frame(n: number): Promise<Buffer> {
    for (const [s, r] of this.readers) if (n >= s.b) { r.close(); this.readers.delete(s); }
    for (const s of this.spans()) if (n < s.b && s.a <= n + this.c.fps * 0.7 && s.a < this.n1) this.reader(s, n).warm();
    const plan = planFrame(this.c, n), pics = new Map<ClipReq, Picture | null>(), all = [...plan.main, ...plan.overlays];
    await Promise.all(all.map(async (r) => { const s = this.spans().find((x) => x.clip === r.clip)!; pics.set(r, await this.reader(s, n).get(n)); }));
    const cap = this.job.project.captions, caps = cap && !cap.hidden && cap.items.some((c) => toFrameEnd(c, n, this.c.fps));
    const only = plan.main.length === 1 && !plan.trans && !plan.overlays.length && !plan.texts.length && !caps ? plan.main[0] : null;
    if (only && pics.get(only)?.full && fadeGain(only.clip, only.local, only.dur) >= 1) return pics.get(only)!.full!;
    this.scene.draw(this.out, plan, (r) => pics.get(r) ? { ...sized(pics.get(r)!) } : null);
    return this.out.canvas.data();
  }
  close() { for (const r of this.readers.values()) r.close(); }
}
const sized = (p: Picture) => ({ img: p.canvas, width: p.width, height: p.height, full: !!p.full });
