// Renders pieces of exports in a process of its own.
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';
import { spawn, type ChildProcess } from 'node:child_process';
import { closeSync, existsSync, openSync, readFileSync, readSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Clip, Media, Project } from '../shared/types.ts';
import { activeMedia, clamp, compile, mix, rate, sourceTime, speedOf, type Compiled, type Entry, type Sound } from '../shared/timing.ts';
import { composeFrame, decodeSize, plainEntry, type Env, type Picture } from '../shared/compose.ts';
import { applyChroma, applyLut, clipLut, cubeText, lutKey } from '../shared/color.ts';
import { faces } from '../shared/fonts.ts';
import { input, look, TAGS, track, killAll, type VideoMeta } from './ff.ts';

export interface JobMedia extends Media { file: string; derived: string; meta: VideoMeta & { image?: string }; hdrFile: string }
export type Task = { job: number; tmp: string; project: Project; media: JobMedia[]; quality: string } & (
  | { type: 'chunk'; a: number; b: number; out: string }
  | { type: 'still'; frame: number; out: string }
  | { type: 'finish'; dir: string; chunks: number; frames: number; out: string }
);

const pkg = join(import.meta.dirname, '..', 'node_modules', '@fontsource');
for (const f of faces()) GlobalFonts.registerFromPath(join(pkg, f.pkg, 'files', f.file), f.family);

let cancelled = false;
class Stopped extends Error {}
const check = () => { if (cancelled) throw new Stopped('cancelled'); };

/** Pictures of one clip, one per timeline frame, decoded by ffmpeg. */
class Source {
  p: ChildProcess; size: number; queue: Buffer[] = []; cur: Buffer; at = 0; ended = false; wake?: () => void; free: Buffer[] = [];
  last: Buffer | null = null; canvas: any; image: any; drawn: Buffer | null = null; err = ''; w: number; h: number; c: Clip;
  constructor(e: Entry, m: JobMedia, first: number, count: number, fps: number, fpsText: string, W: number, H: number, lutFile?: string) {
    const c = (this.c = e.item as Clip), sp = speedOf(c), d = decodeSize(e, W, H);
    this.w = d.w; this.h = d.h; this.size = d.w * d.h * 4; this.cur = Buffer.allocUnsafe(this.size);
    // where the first frame lies in the file; before the file's start the first picture is held
    const want = c.in + ((first - e.s0) / fps) * sp, seek = clamp(want, 0, Math.max(0, m.duration! - 0.001)), hold = Math.max(0, seek - want) / sp;
    const vf = `setpts=(PTS-0.0015/TB)/${sp}+${hold}/TB,fps=${fpsText}:start_time=0:round=up,` + look(m.meta, d.w, d.h, { hdrFile: m.hdrFile, lutFile, rgb: true });
    this.p = track(spawn('ffmpeg', ['-hide_banner', '-nostdin', '-v', 'error', '-threads', '4', '-noaccurate_seek', ...(seek > 0 ? ['-ss', seek.toFixed(6)] : []), ...input(m.file),
      '-map', '0:V:0', '-an', '-sn', '-vf', vf, '-frames:v', String(count), '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { stdio: ['ignore', 'pipe', 'pipe'] }));
    this.p.stderr!.on('data', (b) => { this.err = (this.err + b).slice(-2000); });
    this.p.stdout!.on('data', (b: Buffer) => {
      let o = 0;
      while (o < b.length) {
        const n = Math.min(b.length - o, this.size - this.at); b.copy(this.cur, this.at, o, o + n); o += n; this.at += n;
        if (this.at === this.size) { this.queue.push(this.cur); this.cur = this.free.pop() ?? Buffer.allocUnsafe(this.size); this.at = 0; this.wake?.(); }
      }
      if (this.queue.length >= 4) this.p.stdout!.pause();
    });
    const end = () => { this.ended = true; this.wake?.(); };
    this.p.on('close', end); this.p.on('error', end);
  }
  async next() {
    while (!this.queue.length && !this.ended) { await new Promise<void>((r) => { this.wake = r; }); check(); }
    const b = this.queue.shift();
    if (b) { if (this.last) this.free.push(this.last); this.last = b; if (this.c.chroma) applyChroma(b, this.c.chroma); }
    if (this.queue.length < 3) this.p.stdout!.resume();
  }
  picture(): Picture | null {
    if (!this.last) return null;
    if (this.drawn !== this.last) {
      this.canvas ??= createCanvas(this.w, this.h); const x = this.canvas.getContext('2d');
      this.image ??= x.createImageData(this.w, this.h);
      new Uint8Array(this.image.data.buffer, this.image.data.byteOffset, this.size).set(this.last);
      x.putImageData(this.image, 0, 0); this.drawn = this.last;
    }
    return { img: this.canvas, w: this.w, h: this.h };
  }
  close() { this.p.kill('SIGKILL'); this.free = []; this.queue = []; }
}

const stills = new Map<string, Picture>();
async function stillPicture(m: JobMedia, c: Clip, p: Project): Promise<Picture> {
  const key = [m.id, lutKey(c), JSON.stringify(c.chroma ?? 0)].join();
  const hit = stills.get(key); if (hit) return hit;
  const img = await loadImage(readFileSync(join(m.derived, m.meta.image!)));
  let r: Picture = { img, w: img.width, h: img.height };
  const lut = clipLut(c, p);
  if (lut || c.chroma) {
    const cv = createCanvas(img.width, img.height), x = cv.getContext('2d'); x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, img.width, img.height);
    if (lut) applyLut(d.data, lut); if (c.chroma) applyChroma(d.data, c.chroma);
    x.putImageData(d, 0, 0); r = { img: cv, w: img.width, h: img.height };
  }
  if (stills.size >= 24) stills.delete(stills.keys().next().value!);
  stills.set(key, r); return r;
}

class Frames {
  t: Task; p: Project; c: Compiled; W: number; H: number; fpsText: string; end: number; media = new Map<string, JobMedia>();
  sources = new Map<Entry, Source>(); pictures = new Map<Entry, Picture>(); canvas: any; x: any; env: Env;
  constructor(t: Task, end: number) {
    this.t = t; this.p = t.project; this.end = end; for (const m of t.media) this.media.set(m.id, m);
    this.c = compile(this.p, this.media); this.W = this.p.width; this.H = this.p.height; this.fpsText = rate(this.p.fps).text;
    this.canvas = createCanvas(this.W, this.H); this.x = this.canvas.getContext('2d');
    this.env = { create: (w, h) => createCanvas(w, h), frame: (e) => this.pictures.get(e) ?? this.sources.get(e)?.picture() ?? null };
  }
  async render(n: number): Promise<Buffer> {
    const on = activeMedia(this.c, n);
    for (const [e, s] of this.sources) if (!on.includes(e)) { s.close(); this.sources.delete(e); }
    for (const e of [...this.pictures.keys()]) if (!on.includes(e)) this.pictures.delete(e);
    await Promise.all(on.map(async (e) => {
      const m = this.media.get(e.item.mediaId)!;
      if (m.type === 'image') { if (!this.pictures.has(e)) this.pictures.set(e, await stillPicture(m, e.item, this.p)); return; }
      let s = this.sources.get(e);
      if (!s) {
        const lut = clipLut(e.item, this.p); let file: string | undefined;
        if (lut) { file = join(this.t.tmp, `lut-${process.pid}-${Math.abs(hash(lutKey(e.item)))}.cube`); if (!existsSync(file)) writeFileSync(file, cubeText(lut)); }
        s = new Source(e, m, n, Math.min(e.f1, this.end) - n, this.c.fps, this.fpsText, this.W, this.H, file); this.sources.set(e, s);
      }
      await s.next();
      if (!s.last && s.ended && sourceTime(e, n, this.c.fps) < m.duration! - 1 && s.err) throw new Error(`“${m.name}” could not be read: ${s.err.trim().split('\n').pop()}`);
    }));
    check();
    const plain = plainEntry(this.c, n, this.W, this.H), src = plain && this.sources.get(plain);
    if (src?.last) return src.last;
    composeFrame(this.x, this.W, this.H, this.p, this.c, n, this.env);
    return this.canvas.data();
  }
  close() { for (const s of this.sources.values()) s.close(); this.sources.clear(); }
}
const hash = (s: string) => { let h = 7; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0; return h; };

const X264: Record<string, string[]> = { draft: ['-preset', 'ultrafast', '-crf', '27'], standard: ['-preset', 'veryfast', '-crf', '19'], high: ['-preset', 'fast', '-crf', '15'] };

function writer(p: ChildProcess) {
  let failed: Error | null = null; let err = '';
  p.stderr!.on('data', (b) => { err = (err + b).slice(-2000); });
  p.stdin!.on('error', (e) => { failed = e; });
  const done = new Promise<void>((ok, bad) => { p.on('error', bad); p.on('close', (c) => (c === 0 ? ok() : bad(new Error(err.trim() || `The encoder stopped (${c}).`)))); });
  done.catch(() => {});
  return {
    write: (b: Buffer) => new Promise<void>((ok) => { if (failed || p.exitCode != null) { void done.then(() => ok(), () => ok()); return; } p.stdin!.write(b, () => ok()); }),
    end: () => { p.stdin!.end(); return done; }, get failed() { return failed || p.exitCode != null; }, done,
  };
}

async function chunk(t: Task & { type: 'chunk' }, report: (n: number) => void) {
  const f = new Frames(t, t.b), tmp = `${t.out}.${process.pid}.part.mp4`, r = rate(t.project.fps);
  const enc = track(spawn('ffmpeg', ['-hide_banner', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${f.W}x${f.H}`, '-framerate', r.text, '-i', 'pipe:0',
    '-vf', 'scale=in_range=pc:out_range=tv:out_color_matrix=bt709:flags=bicubic+accurate_rnd+full_chroma_inp,format=yuv420p', '-c:v', 'libx264', ...(X264[t.quality] ?? X264.standard), '-profile:v', 'high',
    '-g', String(Math.max(1, Math.round(r.value * 2))), '-threads', '4', ...TAGS, '-video_track_timescale', String(timescale(t.project.fps)), tmp], { stdio: ['pipe', 'ignore', 'pipe'] }));
  const w = writer(enc);
  try {
    let pending: Promise<void> = Promise.resolve();
    const ring = [0, 1].map(() => Buffer.allocUnsafe(f.W * f.H * 4)); let sent = 0;
    for (let n = t.a; n < t.b; n++) {
      const b = await f.render(n), copy = ring[n & 1]; b.copy(copy);
      await pending; if (w.failed) { await w.done; throw new Error('The encoder stopped.'); }
      pending = w.write(copy);
      if (Date.now() - sent > 150) { sent = Date.now(); report(n - t.a); }
    }
    await pending; await w.end(); check();
    const fd = openSync(tmp, 'r+'); const { fsyncSync } = await import('node:fs'); fsyncSync(fd); closeSync(fd);
    renameSync(tmp, t.out);
  } catch (e) { enc.kill('SIGKILL'); rmSync(tmp, { force: true }); throw e; } finally { f.close(); }
}
function timescale(fps: number) { const [n, d] = rate(fps).text.split('/').map(Number); return d ? n : n < 1000 ? n * 512 : n; }

class Pcm {
  files = new Map<string, number>(); blocks = new Map<string, Buffer>();
  constructor(media: Map<string, JobMedia>) { this.media = media; } media: Map<string, JobMedia>;
  read = (s: Sound, from: number, count: number): Int16Array => {
    const path = join(this.media.get(s.media.id)!.derived, `sound-${s.key}.pcm`);
    let fd = this.files.get(path); if (fd == null) { fd = openSync(path, 'r'); this.files.set(path, fd); }
    const a = new Int16Array(count * 2); readSync(fd, a, 0, a.byteLength, from * 4); return a;
  };
  close() { for (const f of this.files.values()) closeSync(f); }
}

async function finish(t: Task & { type: 'finish' }, report: (n: number) => void) {
  const list = join(t.dir, 'list.txt'), tmp = `${t.out}.part.mp4`, media = new Map(t.media.map((m) => [m.id, m])), c = compile(t.project, media), pcm = new Pcm(media);
  const segs = Array.from({ length: t.chunks }, (_, i) => `file '${join(t.dir, `${i}.mp4`).replace(/'/g, "'\\''")}'`);
  writeFileSync(list, segs.join('\n'));
  const enc = track(spawn('ffmpeg', ['-hide_banner', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', 'pipe:0', '-map', '0:v', '-map', '1:a',
    '-c:v', 'copy', '-c:a', 'aac', '-b:a', t.quality === 'draft' ? '128k' : '256k', '-video_track_timescale', String(timescale(t.project.fps)), '-movflags', '+faststart', '-f', 'mp4', tmp], { stdio: ['pipe', 'ignore', 'pipe'] }));
  const w = writer(enc);
  try {
    const total = Math.round((t.frames / c.fps) * 48000), N = 48000;
    for (let i = 0; i < total; i += N) {
      check(); const n = Math.min(N, total - i), out = new Float32Array(n * 2); mix(c, i, n, pcm.read, out);
      await w.write(Buffer.from(out.buffer)); if (w.failed) { await w.done; throw new Error('The encoder stopped.'); }
      if (i % (N * 20) === 0) { report(i / total); await new Promise(setImmediate); }
    }
    await w.end(); check(); renameSync(tmp, t.out);
  } catch (e) { enc.kill('SIGKILL'); rmSync(tmp, { force: true }); throw e; } finally { pcm.close(); }
}

async function still(t: Task & { type: 'still' }) {
  const f = new Frames(t, t.frame + 1);
  try { const b = await f.render(t.frame), c = createCanvas(f.W, f.H), x = c.getContext('2d'), d = x.createImageData(f.W, f.H); d.data.set(b); x.putImageData(d, 0, 0); writeFileSync(t.out, c.toBuffer('image/png')); }
  finally { f.close(); }
}

process.on('message', async (m: Task | { type: 'cancel' }) => {
  if (m.type === 'cancel') { cancelled = true; killAll(); return; }
  cancelled = false;
  const report = (n: number) => process.send?.({ job: m.job, progress: n });
  try {
    if (m.type === 'chunk') await chunk(m, report); else if (m.type === 'finish') await finish(m, report); else await still(m);
    process.send?.({ job: m.job, done: true });
  } catch (e) { killAll(); process.send?.({ job: m.job, error: cancelled ? 'cancelled' : (e as Error).message || 'Rendering failed.' }); }
});
const quit = () => { killAll(); process.exit(0); };
process.on('disconnect', quit); process.on('SIGTERM', quit); process.on('SIGINT', () => {});
