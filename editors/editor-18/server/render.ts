/**
 * Renders a project snapshot with the shared compositor and mixer.
 * Frames come from the original files; ffmpeg encodes the result.
 */
import { createCanvas, ImageData, loadImage } from '@napi-rs/canvas';
import { spawn, type ChildProcess } from 'node:child_process';
import { open, readFile, rm, type FileHandle } from 'node:fs/promises';
import { openSync, readSync, closeSync, statSync } from 'node:fs';
import { once } from 'node:events';
import { join } from 'node:path';
import type { Clip, ProjectData } from '../shared/types.ts';
import { SAMPLE_RATE, frameCount, frameIndex, projectDuration, sourceTime } from '../shared/timeline.ts';
import { clipsAt, maxScale, renderFrame, type Drawable, type RenderEnv, type Surface } from '../shared/render.ts';
import { applyPixelOps, hasPixelOps, opsKey } from '../shared/pixels.ts';
import { audioPlan, duckCurve, mix, PEAKS_PER_SECOND, type Segment } from '../shared/audio.ts';
import type { MediaRecord } from './db.ts';
import { makeImage, makePeaks, makeVariant, mediaDir, originalPath, videoFilter } from './derive.ts';
import { jpegOrientation } from './probe.ts';
import { track } from './ffmpeg.ts';
import { registerFonts } from './fonts.ts';

/** Reads raw frames of one source one after the other. */
class FrameStream {
  private proc: ChildProcess;
  private chunks: Buffer[] = [];
  private have = 0;
  private ended = false;
  private wake: (() => void) | null = null;
  private err = '';
  index: number; // index of the frame in `current`
  current: Buffer | null = null;
  readonly size: number;

  constructor(path: string, filter: string, fps: number, startIndex: number, w: number, h: number) {
    this.size = w * h * 4;
    this.index = startIndex - 1;
    const seek = startIndex > 0 ? ['-ss', (startIndex / fps).toFixed(6)] : [];
    this.proc = track(spawn('ffmpeg', ['-hide_banner', '-nostdin', '-v', 'error', ...seek, '-i', path, '-map', '0:V:0', '-an', '-sn',
      '-vf', filter, '-pix_fmt', 'rgba', '-f', 'rawvideo', 'pipe:1'], { stdio: ['ignore', 'pipe', 'pipe'] }));
    this.proc.stdout!.on('data', (d: Buffer) => {
      this.chunks.push(d);
      this.have += d.length;
      if (this.have > this.size * 3) this.proc.stdout!.pause();
      this.wake?.();
    });
    this.proc.stderr!.on('data', (d) => { this.err = (this.err + d).slice(-1000); });
    this.proc.on('close', () => { this.ended = true; this.wake?.(); });
    this.proc.on('error', () => { this.ended = true; this.wake?.(); });
  }

  private async next(): Promise<Buffer | null> {
    while (this.have < this.size) {
      if (this.ended) return null;
      this.proc.stdout!.resume();
      await new Promise<void>((r) => { this.wake = r; });
      this.wake = null;
    }
    const frame = Buffer.allocUnsafeSlow(this.size);
    let got = 0;
    while (got < this.size) {
      const c = this.chunks[0];
      const n = Math.min(c.length, this.size - got);
      c.copy(frame, got, 0, n);
      got += n;
      if (n === c.length) this.chunks.shift();
      else this.chunks[0] = c.subarray(n);
    }
    this.have -= this.size;
    return frame;
  }

  /** Advances to frame `index`; keeps the last frame if the file ends early. */
  async seek(index: number): Promise<boolean> {
    let changed = false;
    while (this.index < index) {
      const f = await this.next();
      if (!f) {
        if (!this.current) throw new Error(`A video could not be decoded. ${this.err.trim().split('\n')[0] ?? ''}`);
        break;
      }
      this.current = f;
      this.index++;
      changed = true;
    }
    return changed;
  }

  close() { this.proc.kill('SIGKILL'); }
}

interface Source { stream: FrameStream | null; surface: Surface | null; key: string; w: number; h: number; lastUsed: number }

function surfaceOf(w: number, h: number): Surface {
  const canvas = createCanvas(w, h);
  return { canvas, ctx: canvas.getContext('2d') };
}

export class ProjectRenderer {
  private media: Map<string, MediaRecord>;
  private sources = new Map<string, Source>();
  private images = new Map<string, Drawable>();
  private env: RenderEnv;
  private out: Surface;
  private frames = new Map<string, Drawable>();
  private tick = 0;
  private project: ProjectData;

  constructor(project: ProjectData, media: MediaRecord[]) {
    registerFonts();
    this.project = project;
    this.media = new Map(media.map((m) => [m.id, m]));
    this.out = surfaceOf(project.width, project.height);
    this.env = {
      media: (id) => this.media.get(id),
      frame: (clip) => this.frames.get(clip.id) ?? null,
      createSurface: surfaceOf,
      surfaces: new Map(),
    };
  }

  private decodeSize(c: Clip, m: MediaRecord): [number, number] {
    const { width: W, height: H } = this.project;
    const cr = c.crop;
    const cw = m.width! * (1 - (cr ? cr.l + cr.r : 0)), ch = m.height! * (1 - (cr ? cr.t + cr.b : 0));
    const fit = c.fit === 'cover' ? Math.max(W / cw, H / ch) : Math.min(W / cw, H / ch);
    let k = fit * maxScale(c, this.project);
    if (c.bgBlur) k = Math.max(k, 0.1);
    k = Math.min(1, k);
    return [Math.max(2, Math.round(m.width! * k)), Math.max(2, Math.round(m.height! * k))];
  }

  private async image(c: Clip, m: MediaRecord): Promise<Drawable> {
    const [w, h] = this.decodeSize(c, m);
    const key = `${m.id}|${w}x${h}|${opsKey(c)}`;
    let d = this.images.get(key);
    if (d) return d;
    await makeImage(m, await jpegOrientation(originalPath(m)));
    const img = await loadImage(await readFile(join(mediaDir(m.id), 'image.png')));
    // shrink in halving steps to avoid jagged edges
    let cur: any = img, cw = img.width, ch = img.height;
    while (cw / 2 >= w && ch / 2 >= h) {
      const s = surfaceOf(Math.round(cw / 2), Math.round(ch / 2));
      s.ctx.drawImage(cur, 0, 0, s.canvas.width, s.canvas.height);
      cur = s.canvas; cw = s.canvas.width; ch = s.canvas.height;
    }
    const s = surfaceOf(w, h);
    s.ctx.imageSmoothingQuality = 'high';
    s.ctx.drawImage(cur, 0, 0, w, h);
    if (hasPixelOps(c)) {
      const data = s.ctx.getImageData(0, 0, w, h);
      applyPixelOps(data.data, w, h, c);
      s.ctx.putImageData(data, 0, 0);
    }
    d = { img: s.canvas, w, h };
    this.images.set(key, d);
    return d;
  }

  private async video(c: Clip, m: MediaRecord, t: number): Promise<Drawable> {
    const [w, h] = this.decodeSize(c, m);
    const index = frameIndex(sourceTime(c, t), m.fps!, m.duration);
    let src = this.sources.get(c.id);
    if (!src) { src = { stream: null, surface: null, key: '', w, h, lastUsed: 0 }; this.sources.set(c.id, src); }
    src.lastUsed = this.tick;
    const st = src.stream;
    if (!st || index < st.index || index > st.index + Math.max(90, m.fps! * 3)) {
      st?.close();
      src.stream = new FrameStream(originalPath(m), await videoFilter(m, w, h), m.fps!, index, w, h);
      src.key = '';
    }
    await src.stream!.seek(index);
    const key = `${src.stream!.index}`;
    src.surface ??= surfaceOf(w, h);
    if (src.key !== key) {
      const buf = src.stream!.current!;
      let px = new Uint8ClampedArray(buf.buffer, buf.byteOffset, buf.length);
      if (hasPixelOps(c)) { px = px.slice(); applyPixelOps(px, w, h, c); }
      src.surface.ctx.putImageData(new ImageData(px, w, h), 0, 0);
      src.key = key;
    }
    return { img: src.surface.canvas, w, h };
  }

  /** Draws the picture at time t and returns its RGBA pixels. */
  async render(t: number): Promise<any> {
    this.tick++;
    this.frames.clear();
    const clips = clipsAt(this.project, t);
    await Promise.all(clips.map(async (c) => {
      const m = this.media.get(c.mediaId);
      if (!m) return;
      this.frames.set(c.id, m.type === 'image' ? await this.image(c, m) : await this.video(c, m, t));
    }));
    for (const [id, s] of this.sources) {
      if (this.tick - s.lastUsed > 2) { s.stream?.close(); this.sources.delete(id); }
    }
    renderFrame(this.env, this.out.ctx, this.project.width, this.project.height, this.project, t);
    return this.out.canvas;
  }

  close() { for (const s of this.sources.values()) s.stream?.close(); this.sources.clear(); }
}

/** Writes the mixed sound of the first `duration` seconds as 32 bit float stereo. */
export async function renderAudio(project: ProjectData, media: MediaRecord[], duration: number, path: string, onProgress: (p: number) => void) {
  const map = new Map(media.map((m) => [m.id, m]));
  const plan = audioPlan(project, (id) => map.get(id));
  const files = new Map<string, { fd: number; size: number }>();
  const peaks = new Map<string, Uint8Array>();
  for (const s of plan) {
    const key = `${s.mediaId}/${s.variant}`;
    if (files.has(key)) continue;
    const m = map.get(s.mediaId)!;
    const pcm = await makeVariant(m, s.variant);
    files.set(key, { fd: openSync(pcm, 'r'), size: statSync(pcm).size });
    peaks.set(key, await readFile(await makePeaks(m, s.variant)));
  }
  const read = (s: Segment, first: number, count: number) => {
    const f = files.get(`${s.mediaId}/${s.variant}`)!;
    const out = new Int16Array(count * 2);
    const from = Math.max(0, first), to = Math.min(first + count, Math.floor(f.size / 4));
    if (to > from) readSync(f.fd, Buffer.from(out.buffer, (from - first) * 4, (to - from) * 4), 0, (to - from) * 4, from * 4);
    return out;
  };
  const duck = duckCurve(plan, (s, at) => (peaks.get(`${s.mediaId}/${s.variant}`)![Math.floor(at * PEAKS_PER_SECOND)] ?? 0) / 255);
  const total = Math.round(duration * SAMPLE_RATE);
  const block = new Float32Array(SAMPLE_RATE * 2);
  let out: FileHandle | null = null;
  try {
    out = await open(path, 'w');
    for (let at = 0; at < total; at += SAMPLE_RATE) {
      const n = Math.min(SAMPLE_RATE, total - at);
      mix(plan, read, duck, at, n, block, project.masterVolume ?? 1);
      await out.write(new Uint8Array(block.buffer, 0, n * 8));
      onProgress((at + n) / total);
    }
  } finally {
    await out?.close();
    for (const f of files.values()) closeSync(f.fd);
  }
}

const QUALITY: Record<string, string[]> = {
  high: ['-preset', 'fast', '-crf', '17'],
  standard: ['-preset', 'veryfast', '-crf', '20'],
  small: ['-preset', 'veryfast', '-crf', '27'],
};

export async function renderVideo(project: ProjectData, media: MediaRecord[], output: string, quality: string, onProgress: (p: number) => void) {
  const { width: W, height: H, fps } = project;
  if (!(projectDuration(project) > 0)) throw new Error('There is nothing to export.');
  const n = Math.max(1, frameCount(project));
  const audioFile = `${output}.f32`;
  const renderer = new ProjectRenderer(project, media);
  let enc: ChildProcess | null = null;
  try {
    await renderAudio(project, media, n / fps, audioFile, (p) => onProgress(p * 0.04));
    const even = W % 2 === 0 && H % 2 === 0;
    enc = track(spawn('ffmpeg', ['-hide_banner', '-nostdin', '-v', 'error', '-y',
      '-f', 'rawvideo', '-pix_fmt', 'rgba', '-video_size', `${W}x${H}`, '-framerate', String(fps), '-i', 'pipe:0',
      '-f', 'f32le', '-ar', String(SAMPLE_RATE), '-ac', '2', '-i', audioFile,
      '-map', '0:v', '-map', '1:a',
      '-vf', `scale=out_color_matrix=bt709:out_range=tv,format=${even ? 'yuv420p' : 'yuv444p'}`,
      '-c:v', 'libx264', ...(QUALITY[quality] ?? QUALITY.standard),
      '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv',
      '-c:a', 'aac', '-b:a', quality === 'small' ? '128k' : '192k', '-ar', String(SAMPLE_RATE),
      '-movflags', '+faststart', '-f', 'mp4', output], { stdio: ['pipe', 'ignore', 'pipe'] }));
    let err = '';
    enc.stderr!.on('data', (d) => { err = (err + d).slice(-2000); });
    const done = once(enc, 'close');
    let broken = false;
    enc.stdin!.on('error', () => { broken = true; });
    for (let i = 0; i < n && !broken; i++) {
      // sample half a millisecond late, so a cut that falls on a frame is not lost to rounding
      const canvas = await renderer.render(i / fps + 0.0005);
      const data = Buffer.from(canvas.data());
      if (!enc.stdin!.write(data)) await Promise.race([once(enc.stdin!, 'drain'), done]);
      if (enc.exitCode !== null) break;
      if (i % 5 === 0) onProgress(0.04 + (0.94 * (i + 1)) / n);
    }
    enc.stdin!.end();
    const [code] = await done;
    if (code !== 0) throw new Error(`Encoding failed: ${err.trim().split('\n').slice(-3).join(' | ')}`);
    onProgress(0.99);
  } finally {
    renderer.close();
    if (enc && enc.exitCode === null) enc.kill('SIGKILL');
    await rm(audioFile, { force: true });
  }
}
