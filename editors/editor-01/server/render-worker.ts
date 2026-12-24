// A child process that renders one piece of an export at a time.
import { spawn, type ChildProcess } from 'node:child_process';
import { closeSync, existsSync, openSync, readSync, renameSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { createCanvas, GlobalFonts, ImageData } from '@napi-rs/canvas';
import type { Clip, ProjectBody } from '../shared/types.ts';
import { exactFps, fpsFraction, neededAt, sourceTime, speedOf, clamp, num } from '../shared/timeline.ts';
import { renderFrame, baseBox, peakScale, type Picture } from '../shared/compose.ts';
import { applyColor, chromaKey, colorUniforms, hasGrade } from '../shared/color.ts';
import { FONTS, familyName, EMOJI_FAMILY } from '../shared/fonts.ts';
import { Mixer, SR } from '../shared/audio.ts';
import { inputArgs, normalizeFilters, type MediaMeta } from './ff.ts';

export interface WorkerMedia { type: string; width: number; height: number; duration: number; meta: MediaMeta; dir: string; pcm?: string; pcmDn?: string }
export type Job =
  | { kind: 'video'; id: string; project: ProjectBody; media: Record<string, WorkerMedia>; from: number; to: number; W: number; H: number; quality: string; out: string; dir: string }
  | { kind: 'audio'; id: string; project: ProjectBody; media: Record<string, WorkerMedia>; samples: number; out: string; quality: string };

const fontDir = join(import.meta.dirname, '../assets/fonts');
for (const f of FONTS) for (const w of f.weights) GlobalFonts.registerFromPath(join(fontDir, `${f.id}-${w}.ttf`), familyName(f.id, w));
GlobalFonts.registerFromPath(join(fontDir, 'NotoColorEmoji.ttf'), EMOJI_FAMILY);

const kids = new Set<ChildProcess>();
function ff(args: string[], stdin: 'pipe' | 'ignore', stdout: 'pipe' | 'ignore', cwd?: string) {
  const c = spawn('ffmpeg', ['-hide_banner', '-v', 'error', ...(stdin === 'ignore' ? ['-nostdin'] : []), '-y', ...args], { stdio: [stdin, stdout, 'pipe'], cwd });
  let err = ''; c.stderr!.on('data', (d) => { err = (err + d).slice(-3000); });
  kids.add(c);
  const closed = new Promise<number>((r) => { c.once('close', (code) => { kids.delete(c); r(code ?? -1); }); c.once('error', () => r(-1)); });
  c.stdin?.on('error', () => {});
  return { c, closed, err: () => err };
}
const bye = () => { for (const k of kids) k.kill('SIGKILL'); process.exit(0); };
process.on('disconnect', bye); process.on('SIGTERM', bye); process.on('SIGINT', () => {});

/** Reads fixed-size frames from a pipe, a few ahead. */
class Frames {
  private ready: Buffer[] = []; private free: Buffer[] = []; private cur: Buffer; private at = 0; private ended = false;
  private wake: (() => void) | null = null; private stream; private size: number;
  constructor(stream: NodeJS.ReadableStream, size: number) {
    this.size = size; this.stream = stream; this.cur = Buffer.allocUnsafe(size);
    stream.on('data', (d: any) => {
      let o = 0;
      while (o < d.length) {
        const n = Math.min(size - this.at, d.length - o); d.copy(this.cur, this.at, o, o + n); this.at += n; o += n;
        if (this.at === size) { this.ready.push(this.cur); this.cur = this.free.pop() || Buffer.allocUnsafe(size); this.at = 0; }
      }
      if (this.ready.length >= 3) stream.pause();
      this.wake?.();
    });
    const end = () => { this.ended = true; this.wake?.(); };
    stream.on('end', end); stream.on('close', end); stream.on('error', end);
  }
  async next(): Promise<Buffer | null> {
    while (!this.ready.length) { if (this.ended) return null; await new Promise<void>((r) => (this.wake = r)); this.wake = null; }
    const b = this.ready.shift()!;
    if (this.ready.length < 2) this.stream.resume();
    return b;
  }
  recycle(b: Buffer) { if (this.free.length < 4) this.free.push(b); }
}

/** The picture of one clip, frame by frame, already graded and sized. */
class ClipSource {
  pic: Picture; private canvas; private ctx; private frames: Frames | null = null; private proc: ReturnType<typeof ff> | null = null;
  private w: number; private h: number; private got = false; private still: boolean; private done = false;
  clip: Clip; private m: WorkerMedia; private vf: string[]; private job: Job & { kind: 'video' };
  constructor(clip: Clip, m: WorkerMedia, job: Job & { kind: 'video' }, src0: number) {
    this.clip = clip; this.m = m; this.job = job; this.still = m.type === 'image';
    const s = Math.min(1, baseBox(clip, m.width, m.height, job.W, job.H).s * peakScale(clip));
    this.w = Math.max(2, Math.round(m.width * s)); this.h = Math.max(2, Math.round(m.height * s));
    this.canvas = createCanvas(this.w, this.h); this.ctx = this.canvas.getContext('2d');
    this.pic = { img: this.canvas, w: m.width, h: m.height };
    this.vf = this.still ? [`scale=${this.w}:${this.h}:flags=lanczos`, 'format=rgba'] : normalizeFilters(m.meta, this.w, this.h, true);
    const c = clip.color;
    if (c && hasGrade(c)) this.vf.push(`lut3d=file=${lut(c, job.dir)}:interp=tetrahedral`);
    const blur = clamp(num(c?.blur, 0), 0, 1), sharp = clamp(num(c?.sharpen, 0), 0, 1);
    if (blur > 0) this.vf.push(`gblur=sigma=${(blur * 0.03 * this.h).toFixed(3)}:steps=2`);
    if (sharp > 0) this.vf.push(`split[sa][sb];[sb]gblur=sigma=${Math.max(0.5, 0.0015 * this.h).toFixed(3)}:steps=2[sc];[sa][sc]mix=inputs=2:weights='${1 + sharp * 1.5} ${-sharp * 1.5}':scale=1`);
    this.vf.push('format=rgba');
    this.open(src0);
  }
  private open(src0: number) {
    const { m, job } = this;
    if (this.still) this.proc = ff(['-i', join(m.dir, 'image.png'), '-vf', this.vf.join(','), '-frames:v', '1', '-f', 'rawvideo', '-'], 'ignore', 'pipe', job.dir);
    else {
      // src0 is below zero while a transition shows a clip before its file begins: the first picture is held.
      const s = Math.max(0, src0 - 1), sp = speedOf(this.clip), fps = fpsFraction(job.project.fps);
      // One output frame per timeline frame: the latest source frame at or before it. 2 ms of slack absorbs rounded timestamps.
      const time = [m.meta.interlaced ? 'bwdif=mode=send_frame' : '', 'settb=1/1000000', `setpts=(PTS-(${Math.round((src0 - s) * 1e6) + 2000}))/${sp}`, `fps=${fps}:start_time=0:round=up`].filter(Boolean);
      this.proc = ff(['-threads', '4', ...(s > 0 ? ['-ss', s.toFixed(6)] : []), ...inputArgs(join(m.dir, 'original')), '-map', `0:${m.meta.vIndex}`, '-an', '-sn', '-vf', [...time, ...this.vf].join(','), '-f', 'rawvideo', '-'], 'ignore', 'pipe', job.dir);
    }
    this.frames = new Frames(this.proc.c.stdout!, this.w * this.h * 4);
  }
  private put(b: Buffer) {
    const px = new Uint8ClampedArray(b.buffer, b.byteOffset, b.length), k = this.clip.chroma;
    if (k && k.color) chromaKey(px, k.color, clamp(num(k.similarity, 0.3), 0, 1), clamp(num(k.smooth, 0.1), 0, 1), clamp(num(k.spill, 0.5), 0, 1));
    this.ctx.putImageData(new ImageData(px, this.w, this.h), 0, 0); this.got = true;
  }
  async advance() {
    if (this.done) return;
    const b = await this.frames!.next();
    if (b) { this.put(b); this.frames!.recycle(b); if (this.still) this.done = true; return; }
    // The picture ended before the clip did: hold the last frame.
    this.done = true;
    if (this.got) return;
    if (this.still) throw new Error('An image could not be read: ' + this.proc!.err());
    const p = ff(['-sseof', '-3', ...inputArgs(join(this.m.dir, 'original')), '-map', `0:${this.m.meta.vIndex}`, '-an', '-vf', this.vf.join(','), '-f', 'rawvideo', '-'], 'ignore', 'pipe', this.job.dir);
    const fr = new Frames(p.c.stdout!, this.w * this.h * 4); let last: Buffer | null = null, x: Buffer | null;
    while ((x = await fr.next())) { if (last) fr.recycle(last); last = x; }
    if (last) this.put(last);
  }
  close() { this.proc?.c.kill('SIGKILL'); }
}

function lut(c: NonNullable<Clip['color']>, dir: string) {
  const u = colorUniforms(c), name = 'lut_' + createHash('sha1').update(JSON.stringify(u)).digest('hex').slice(0, 16) + '.cube', path = join(dir, name);
  if (existsSync(path)) return name;
  const S = 33, L = [`LUT_3D_SIZE ${S}`];
  for (let b = 0; b < S; b++) for (let g = 0; g < S; g++) for (let r = 0; r < S; r++) L.push(applyColor(u, r / (S - 1), g / (S - 1), b / (S - 1)).map((v) => v.toFixed(6)).join(' '));
  writeFileSync(path + process.pid, L.join('\n')); renameSync(path + process.pid, path);
  return name;
}

const CRF: Record<string, [string, string]> = { small: ['26', 'fast'], standard: ['20', 'veryfast'], high: ['16', 'fast'] };

async function video(job: Job & { kind: 'video' }) {
  const { project: p, W, H } = job, fps = exactFps(p.fps), rate = fpsFraction(p.fps);
  const canvas = createCanvas(W, H), ctx = canvas.getContext('2d'), env = { createCanvas: (w: number, h: number) => createCanvas(w, h) };
  const [crf, preset] = CRF[job.quality] || CRF.standard, tmp = job.out + '.part';
  const enc = ff(['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-framerate', rate, '-i', '-', '-vf', 'scale=out_color_matrix=bt709:out_range=tv:flags=bicubic+accurate_rnd+full_chroma_int,format=yuv420p,setsar=1',
    '-c:v', 'libx264', '-preset', preset, '-crf', crf, '-g', String(Math.max(1, Math.round(fps * 2))), '-threads', '5', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv',
    '-video_track_timescale', String(timescale(rate)), '-f', 'mp4', tmp], 'pipe', 'ignore');
  const live = new Map<string, ClipSource>();
  let broken = false; enc.closed.then(() => { broken = true; });
  try {
    for (let n = job.from; n < job.to; n++) {
      const t = n / fps, need = neededAt(p, t), keys = new Set(need.map((c) => c.id));
      for (const [k, s] of live) if (!keys.has(k)) { s.close(); live.delete(k); }
      for (const c of need) if (!live.has(c.id)) live.set(c.id, new ClipSource(c, job.media[c.mediaId], job, sourceTime(c, t)));
      await Promise.all(need.map((c) => live.get(c.id)!.advance()));
      renderFrame(ctx, env, p, t, W, H, (c) => live.get(c.id)?.pic || null);
      if (broken) throw new Error('The encoder stopped: ' + enc.err());
      if (!enc.c.stdin!.write(canvas.data())) await Promise.race([new Promise((r) => enc.c.stdin!.once('drain', r)), enc.closed]);
      if ((n - job.from) % 10 === 9) process.send!({ id: job.id, frames: n - job.from + 1 });
    }
    enc.c.stdin!.end();
    if ((await enc.closed) !== 0) throw new Error('Encoding failed: ' + enc.err());
    renameSync(tmp, job.out);
  } finally { for (const s of live.values()) s.close(); enc.c.kill('SIGKILL'); }
}
export const timescale = (rate: string) => { const [a, b] = rate.split('/').map(Number); let ts = b ? a : a * 512; while (ts < 10000) ts *= 2; return ts; };

async function audio(job: Job & { kind: 'audio' }) {
  const fds = new Map<string, number>(); let buf = Buffer.alloc(1 << 20);
  const open = (id: string, dn: boolean) => { const k = id + dn; let fd = fds.get(k); if (fd === undefined) { const m = job.media[id]; fds.set(k, (fd = openSync((dn ? m.pcmDn : m.pcm)!, 'r'))); } return fd; };
  const mixer = new Mixer(job.project, (id, dn, start, count, L, R) => {
    const skip = Math.max(0, -start), n = count - skip;
    if (n <= 0 || !job.media[id]?.pcm) return; // clips without sound are silent
    if (buf.length < n * 4) buf = Buffer.alloc(n * 4);
    const got = readSync(open(id, dn), buf, 0, n * 4, (start + skip) * 4) >> 2, s = new Int16Array(buf.buffer, buf.byteOffset, got * 2);
    for (let i = 0; i < got; i++) { L[skip + i] = s[i * 2] / 32768; R[skip + i] = s[i * 2 + 1] / 32768; }
    for (let i = skip + got; i < count; i++) L[i] = R[i] = 0;
  });
  const tmp = job.out + '.part', enc = ff(['-f', 'f32le', '-ar', String(SR), '-ch_layout', 'stereo', '-i', '-', '-c:a', 'aac', '-b:a', job.quality === 'small' ? '128k' : '256k', '-f', 'mp4', tmp], 'pipe', 'ignore');
  try {
    for (let done = 0; done < job.samples;) {
      const n = Math.min(SR, job.samples - done), [L, R] = mixer.render(n), out = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) { out[i * 2] = L[i]; out[i * 2 + 1] = R[i]; }
      if (!enc.c.stdin!.write(Buffer.from(out.buffer))) await Promise.race([new Promise((r) => enc.c.stdin!.once('drain', r)), enc.closed]);
      done += n;
    }
    enc.c.stdin!.end();
    if ((await enc.closed) !== 0) throw new Error('Encoding the sound failed: ' + enc.err());
    renameSync(tmp, job.out);
  } finally { for (const fd of fds.values()) closeSync(fd); enc.c.kill('SIGKILL'); }
}

process.on('message', async (job: Job) => {
  try { await (job.kind === 'video' ? video(job) : audio(job)); process.send!({ id: job.id, done: true }); }
  catch (e: any) { process.send!({ id: job.id, error: String(e?.message || e) }); }
});
process.send!({ ready: true });
