// Runs in its own process. Renders a range of video frames, or the audio mix,
// from a frozen copy of the project.
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { closeSync, openSync, readFileSync, readSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { createCanvas, GlobalFonts, ImageData } from '@napi-rs/canvas';
import { ROOT } from './config.ts';
import { pictureFilters } from './color.ts';
import { pcmName } from './derive.ts';
import { SAFE } from './util.ts';
import type { MediaRecord } from './media.ts';
import { FONTS, fontFamily } from '../shared/fonts.ts';
import { gradePixels, type GradeParams } from '../shared/grade.ts';
import { renderFrame, type Env, type Picture } from '../shared/render.ts';
import { setEmojiShift } from '../shared/text.ts';
import { clamp, itemDuration, itemEnd, placementAt, sourcesAt, speedOf, transitionWindows } from '../shared/timeline.ts';
import { audioSegments, duckEnvelope, mix, RATE } from '../shared/audio.ts';
import type { Clip, Overlay, ProjectData } from '../shared/types.ts';

export interface Task {
  kind: 'video' | 'audio';
  dir: string;
  from: number;
  to: number;
  frames: number;
  out: string;
  crf: number;
}

export interface Snapshot {
  project: ProjectData;
  media: MediaRecord[];
}

const children = new Set<ChildProcess>();
function launch(args: string[], stdio: any): ChildProcess {
  const c = spawn('ffmpeg', args, { stdio });
  children.add(c);
  c.on('close', () => children.delete(c));
  return c;
}
const stop = () => {
  for (const c of children) c.kill('SIGKILL');
  process.exit(1);
};
process.on('disconnect', stop);
process.on('SIGTERM', stop);

/** Reads a video's frames in order, on the same frame grid as the preview copy. */
class VideoReader {
  private child: ChildProcess | null = null;
  private stream: AsyncIterator<Buffer> | null = null;
  private pending: Buffer[] = [];
  private pendingBytes = 0;
  private next = 0;
  data: Buffer;
  index = -1;
  readonly file: string;
  readonly media: MediaRecord;
  readonly width: number;
  readonly height: number;

  constructor(file: string, media: MediaRecord, width: number, height: number) {
    this.file = file;
    this.media = media;
    this.width = width;
    this.height = height;
    this.data = Buffer.alloc(width * height * 4);
  }

  private open(index: number) {
    this.close();
    const fps = this.media.fps!;
    // Start a little early so rounding at the seek point cannot shift the grid.
    const seek = Math.max(0, index - 3);
    const filters = [`fps=${fps}:start_time=0`, ...pictureFilters(this.media.source, this.width, this.height, 'rgba')];
    this.child = launch(['-v', 'error', ...SAFE, '-ss', (seek / fps).toFixed(6), '-i', this.file, '-map', `0:${this.media.source.videoIndex}`, '-an', '-sn', '-vf', filters.join(','), '-f', 'rawvideo', 'pipe:1'], ['ignore', 'pipe', 'inherit']);
    this.stream = (this.child.stdout as any)[Symbol.asyncIterator]();
    this.pending = [];
    this.pendingBytes = 0;
    this.next = seek;
  }

  private async read(): Promise<boolean> {
    const size = this.data.length;
    while (this.pendingBytes < size) {
      const r = await this.stream!.next();
      if (r.done) return false;
      this.pending.push(r.value);
      this.pendingBytes += r.value.length;
    }
    let at = 0;
    while (at < size) {
      const chunk = this.pending[0];
      const n = Math.min(chunk.length, size - at);
      chunk.copy(this.data, at, 0, n);
      at += n;
      if (n === chunk.length) this.pending.shift();
      else this.pending[0] = chunk.subarray(n);
    }
    this.pendingBytes -= size;
    return true;
  }

  /** Loads frame `index` (or the nearest one the file has). */
  async seek(index: number) {
    if (index === this.index) return;
    if (!this.child || index < this.next - 1 || index > this.next + 600) {
      if (index < this.index) this.index = -1;
      this.open(index);
    }
    while (this.next <= index) {
      if (!(await this.read())) break;
      this.index = this.next++;
    }
    if (this.index < 0) {
      // Asked past the end straight away: step back until there is a picture.
      for (let back = 5; back <= 320 && this.index < 0; back *= 4) {
        this.open(Math.max(0, index - back));
        while (await this.read()) this.index = this.next++;
      }
    }
  }

  close() {
    this.child?.kill('SIGKILL');
    this.child = null;
  }
}

function readImage(file: string, width: number, height: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const c = launch(['-v', 'error', ...SAFE, '-i', file, '-frames:v', '1', '-vf', `scale=${width}:${height}:flags=bicubic+accurate_rnd`, '-pix_fmt', 'rgba', '-f', 'rawvideo', 'pipe:1'], ['ignore', 'pipe', 'inherit']);
    const chunks: Buffer[] = [];
    c.stdout!.on('data', (d) => chunks.push(d));
    c.on('error', reject);
    c.on('close', () => {
      const b = Buffer.concat(chunks);
      if (b.length < width * height * 4) reject(new Error('An image could not be decoded'));
      else resolve(b);
    });
  });
}

const surface = (w: number, h: number) => {
  const canvas = createCanvas(w, h);
  return { canvas, ctx: canvas.getContext('2d') as any };
};

function put(s: ReturnType<typeof surface>, data: Buffer | Uint8ClampedArray, w: number, h: number) {
  const view = new Uint8ClampedArray(data.buffer, data.byteOffset, w * h * 4);
  s.ctx.putImageData(new ImageData(view, w, h), 0, 0);
}

interface Layer {
  surface: ReturnType<typeof surface>;
  graded: ReturnType<typeof surface> | null;
  raw: Buffer;
  shown: number;
  gradedShown: string;
  reader: VideoReader | null;
  width: number;
  height: number;
}

/** Largest size at which a layer is ever drawn, so decoding does no needless work. */
function decodeSize(item: Clip | Overlay, m: MediaRecord, W: number, H: number): [number, number] {
  const srcW = m.width!, srcH = m.height!;
  const c = item.crop;
  const cw = srcW * (1 - (c?.l ?? 0) - (c?.r ?? 0));
  const ch = srcH * (1 - (c?.t ?? 0) - (c?.b ?? 0));
  let scale = 0;
  const dur = itemDuration(item);
  for (let i = 0; i <= 40; i++) scale = Math.max(scale, placementAt(item, (dur * i) / 40).scale);
  for (const k of item.keyframes ?? []) scale = Math.max(scale, k.scale ?? 0);
  let k = (item.fit === 'cover' ? Math.max(W / cw, H / ch) : Math.min(W / cw, H / ch)) * scale;
  if ((item as Clip).background === 'blur') k = Math.max(k, 0.5 * Math.max(W / srcW, H / srcH));
  k = clamp(k, 16 / Math.max(srcW, srcH), 1);
  return [Math.max(2, Math.round(srcW * k)), Math.max(2, Math.round(srcH * k))];
}

async function renderVideo(task: Task, snap: Snapshot) {
  const p = snap.project;
  const W = p.width, H = p.height;
  setEmojiShift(process.platform === 'darwin' ? 0.13 : 0);
  for (const f of FONTS) GlobalFonts.registerFromPath(join(ROOT, 'public/fonts', f.file), fontFamily(f.id));
  const media = new Map(snap.media.map((m) => [m.id, m]));
  const windows = transitionWindows(p);
  const layers = new Map<string, Layer>();
  const scratch = new Map<string, ReturnType<typeof surface>>();
  let current = new Map<string, Picture>();

  const env: Env = {
    media: (id) => media.get(id),
    picture: (key) => current.get(key) ?? null,
    grade(key: string, pic: Picture, params: GradeParams) {
      const layer = layers.get(key)!;
      const stamp = `${layer.shown}|${params.signature}`;
      layer.graded ??= surface(layer.width, layer.height);
      if (layer.gradedShown !== stamp) {
        // Clamped, so colours pushed past black or white stop there instead of wrapping round.
        const copy = new Uint8ClampedArray(layer.raw.subarray(0, layer.width * layer.height * 4));
        gradePixels(copy, layer.width, layer.height, params);
        put(layer.graded, copy, layer.width, layer.height);
        layer.gradedShown = stamp;
      }
      return { image: layer.graded.canvas, width: pic.width, height: pic.height };
    },
    canvas(key, w, h) {
      let s = scratch.get(key);
      if (!s || s.canvas.width !== w || s.canvas.height !== h) scratch.set(key, (s = surface(w, h)));
      return s;
    },
  };

  const even = W % 2 === 0 && H % 2 === 0;
  const rate = Math.abs(p.fps * 1001 - Math.round(p.fps) * 1000) < 1 && Math.abs(p.fps - Math.round(p.fps)) > 0.001 ? `${Math.round(p.fps) * 1000}/1001` : String(p.fps);
  const encoder = launch(['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', rate, '-i', 'pipe:0',
    '-vf', `scale=out_color_matrix=bt709:out_range=tv:flags=bicubic+accurate_rnd,format=${even ? 'yuv420p' : 'yuv444p'}`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(task.crf), '-threads', '4', '-g', String(Math.round(p.fps * 2)),
    '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv',
    '-video_track_timescale', '90000', '-f', 'mp4', task.out], ['pipe', 'ignore', 'inherit']);
  const finished = once(encoder, 'close');
  encoder.stdin!.on('error', () => {});

  const out = surface(W, H);
  for (let n = task.from; n < task.to; n++) {
    const t = n / p.fps;
    const refs = sourcesAt(p, t, env.media, windows);
    current = new Map();
    await Promise.all(refs.map(async (ref) => {
      const m = media.get(ref.mediaId)!;
      let layer = layers.get(ref.key);
      if (!layer) {
        const [w, h] = decodeSize(ref.clip, m, W, H);
        const file = join(task.dir, m.type === 'image' ? `${m.id}.image` : `${m.id}.media`);
        layer = { surface: surface(w, h), graded: null, raw: Buffer.alloc(0), shown: -1, gradedShown: '', reader: null, width: w, height: h };
        layers.set(ref.key, layer);
        if (m.type === 'image') {
          layer.raw = await readImage(file, w, h);
          layer.shown = 0;
          put(layer.surface, layer.raw, w, h);
        } else layer.reader = new VideoReader(file, m, w, h);
      }
      if (layer.reader) {
        await layer.reader.seek(Math.floor(ref.sourceTime * m.fps! + 1e-4));
        if (layer.reader.index >= 0 && layer.reader.index !== layer.shown) {
          layer.raw = layer.reader.data;
          layer.shown = layer.reader.index;
          put(layer.surface, layer.raw, layer.width, layer.height);
        }
      }
      if (layer.shown >= 0) current.set(ref.key, { image: layer.surface.canvas, width: layer.width, height: layer.height });
    }));
    // Stop decoders of layers that are over.
    if (n % 30 === 0) {
      for (const [key, layer] of layers) {
        const clip = key.startsWith('c:') ? p.clips.find((c) => 'c:' + c.id === key) : p.overlays?.find((o) => 'o:' + o.id === key);
        if (clip && itemEnd(clip) + 11 < t) {
          layer.reader?.close();
          layers.delete(key);
        }
      }
    }
    renderFrame(out.ctx, env, p, t, W, H, { windows });
    const pixels = out.ctx.getImageData(0, 0, W, H).data;
    if (encoder.exitCode !== null) throw new Error('The video encoder stopped');
    if (!encoder.stdin!.write(Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength))) {
      await Promise.race([once(encoder.stdin!, 'drain'), finished]);
    }
    if ((n - task.from) % 5 === 4 || n === task.to - 1) process.send?.({ frames: n + 1 - task.from });
  }
  for (const layer of layers.values()) layer.reader?.close();
  encoder.stdin!.end();
  const [code] = await finished;
  if (code !== 0) throw new Error('The video could not be encoded');
}

function renderAudio(task: Task, snap: Snapshot) {
  const p = snap.project;
  const media = new Map(snap.media.map((m) => [m.id, m]));
  const segments = audioSegments(p, (id) => media.get(id));
  const files = new Map<string, number>();
  const read = (mediaId: string, speed: number, from: number, frames: number, out: Int16Array) => {
    const path = join(task.dir, mediaId, pcmName(speed));
    let fd = files.get(path);
    if (fd === undefined) files.set(path, (fd = openSync(path, 'r')));
    const skip = Math.max(0, -from);
    if (skip >= frames) return;
    const view = new Uint8Array(out.buffer, out.byteOffset + skip * 4, (frames - skip) * 4);
    readSync(fd, view, 0, view.length, (from + skip) * 4);
  };
  const duck = segments.some((s) => s.duck > 0)
    ? duckEnvelope(p, segments, (id) => {
        try {
          return new Uint8Array(readFileSync(join(task.dir, id, 'peaks.bin')));
        } catch {
          return null;
        }
      })
    : null;
  const total = Math.round((task.frames / p.fps) * RATE);
  const fd = openSync(task.out, 'w');
  const BLOCK = RATE;
  for (let at = 0; at < total; at += BLOCK) {
    const block = new Float32Array(Math.min(BLOCK, total - at) * 2);
    mix(block, at, segments, read, duck, p.masterVolume ?? 1);
    writeSync(fd, new Uint8Array(block.buffer));
  }
  closeSync(fd);
  for (const f of files.values()) closeSync(f);
}

process.once('message', async (task: Task) => {
  try {
    const snap = JSON.parse(readFileSync(join(task.dir, 'snapshot.json'), 'utf8')) as Snapshot;
    if (task.kind === 'audio') renderAudio(task, snap);
    else await renderVideo(task, snap);
    process.send!({ done: true }, () => process.exit(0));
  } catch (e: any) {
    console.error(e);
    process.send!({ error: String(e?.message ?? e) }, () => stop());
  }
});
