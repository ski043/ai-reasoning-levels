// Renders one export. Runs in its own process so the server stays responsive.
// Picture: the shared compositor on headless-gl (the same GLSL the browser runs).
// Sound: the shared mixer on the same PCM the browser plays.

import { createCanvas } from '@napi-rs/canvas';
import createGL from 'gl';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { mixAudio, planAudio, speechCurve } from '../../shared/audio.ts';
import { pcmReader } from '../pcm.ts';
import { type MediaLayer, type MediaMap, type MediaInfo, describeFrame } from '../../shared/evaluate.ts';
import { AUDIO_RATE, type Project, frameCount } from '../../shared/model.ts';
import { Renderer, type SourceTexture } from '../../shared/renderer.ts';
import { TextEngine } from '../../shared/text.ts';
import { FONT_DIR } from '../config.ts';
import { even, fpsArg } from '../filters.ts';
import type { VideoInfo } from '../probe.ts';
import { killAll, start, ffmpeg } from '../proc.ts';
import { type Reader, type SourceSpec, openAt, rawFormat, readRun } from './frames.ts';
import { type YuvSource, Yuv, i420Size } from './yuv.ts';

export interface JobMedia extends MediaInfo {
  file: string;
  video: VideoInfo | null;
  /** Lossless decode of an image. */
  still: string | null;
  peaks: string | null;
  pcm: Record<string, string>;
}
export interface Job {
  dir: string;
  project: Project;
  media: Record<string, JobMedia>;
  crf: number;
  preset: string;
}

const SEGMENT = 150;
const MAX_DECODE = 4096;

function say(message: object): Promise<void> {
  return new Promise((resolve) => (process.send ? process.send(message, undefined, {}, () => resolve()) : resolve()));
}

function exactFps(fps: number): [number, number] {
  for (const n of [24000, 30000, 60000, 120000]) if (Math.abs(fps - n / 1001) < 0.006) return [n, 1001];
  return Number.isInteger(fps) ? [fps, 1] : [Math.round(fps * 1000), 1000];
}

/** A texture that decoded frames are put into, whatever their format. */
class Screen {
  texture: WebGLTexture;
  width: number;
  height: number;
  private yuv: Yuv;
  private planes: YuvSource | null = null;
  private renderer: Renderer;
  private gl: WebGL2RenderingContext;

  constructor(spec: SourceSpec, renderer: Renderer, gl: WebGL2RenderingContext, yuv: Yuv) {
    this.width = spec.width;
    this.height = spec.height;
    this.renderer = renderer;
    this.gl = gl;
    this.yuv = yuv;
    if (rawFormat(spec.video) === 'yuv420p') {
      this.planes = yuv.createSource(spec.width, spec.height);
      this.texture = this.planes.texture;
    } else this.texture = renderer.createTexture();
  }

  show(data: Buffer): void {
    if (this.planes) this.yuv.update(this.planes, data);
    else this.renderer.upload(this.texture, { width: this.width, height: this.height, data });
  }

  dispose(): void {
    if (this.planes) this.yuv.deleteSource(this.planes);
    else this.gl.deleteTexture(this.texture);
  }
}

/** Hands the compositor the picture each layer needs for the current frame. */
class Sources {
  private readers: { key: string; reader: Reader; screen: Screen; uploaded: number; claimed: number }[] = [];
  private stills = new Map<string, { texture: WebGLTexture; width: number; height: number; used: number }>();
  private reversed = new Map<string, { from: number; frames: Buffer[]; screen: Screen; uploaded: number; used: number }>();
  private yuv: Yuv;
  private renderer: Renderer;
  private gl: WebGL2RenderingContext;
  private job: Job;

  constructor(job: Job, renderer: Renderer, gl: WebGL2RenderingContext, yuv: Yuv) {
    this.job = job;
    this.renderer = renderer;
    this.gl = gl;
    this.yuv = yuv;
  }

  private decodeSize(layer: MediaLayer, m: JobMedia): [number, number] {
    // As many pixels as the picture ever covers, and no more than the file has.
    const need = Math.max(layer.fullW / m.width!, layer.fullH / m.height!);
    const s = Math.min(1, need, MAX_DECODE / Math.max(m.width!, m.height!));
    return [even(m.width! * s), even(m.height! * s)];
  }

  private async still(layer: MediaLayer, m: JobMedia, frame: number): Promise<SourceTexture> {
    const [w, h] = this.decodeSize(layer, m);
    let entry = this.stills.get(m.id);
    if (!entry || entry.width < w - 1) {
      if (entry) this.gl.deleteTexture(entry.texture);
      const data = await ffmpeg(['-i', m.still!, '-vf', `scale=${w}:${h}:flags=lanczos`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1']);
      const texture = this.renderer.createTexture();
      this.renderer.upload(texture, { width: w, height: h, data }, true);
      entry = { texture, width: w, height: h, used: frame };
      this.stills.set(m.id, entry);
    }
    entry.used = frame;
    return entry;
  }

  private async video(layer: MediaLayer, m: JobMedia, frame: number, backwards: boolean): Promise<SourceTexture> {
    const [width, height] = this.decodeSize(layer, m);
    const spec: SourceSpec = { file: m.file, video: m.video!, width, height };
    const n = layer.frame;

    if (backwards) {
      let run = this.reversed.get(layer.key);
      if (!run) {
        run = { from: 0, frames: [], screen: new Screen(spec, this.renderer, this.gl, this.yuv), uploaded: -1, used: frame };
        this.reversed.set(layer.key, run);
      }
      run.used = frame;
      if (n < run.from || n >= run.from + run.frames.length) {
        const from = Math.max(0, n - 23);
        run.frames = await readRun(spec, from, n);
        run.from = from;
      }
      if (run.uploaded !== n) {
        run.screen.show(run.frames[n - run.from]!);
        run.uploaded = n;
      }
      return run.screen;
    }

    // Reuse a decoder that is at, or shortly before, the frame we need (jump cuts).
    const key = `${m.id}:${width}x${height}`;
    const reach = Math.ceil((m.video!.fps[0] / m.video!.fps[1]) * 4);
    let best: (typeof this.readers)[number] | undefined;
    for (const r of this.readers) {
      if (r.key !== key || r.claimed === frame || n < r.reader.index || n - r.reader.index > reach) continue;
      if (!best || r.reader.index > best.reader.index) best = r;
    }
    if (!best) {
      const reader = await openAt(spec, n);
      best = { key, reader, screen: new Screen(spec, this.renderer, this.gl, this.yuv), uploaded: -1, claimed: frame };
      this.readers.push(best);
    }
    best.claimed = frame;
    const data = await best.reader.advanceTo(n);
    if (!data) throw new Error(`A video frame could not be decoded. ${best.reader.error}`);
    if (best.uploaded !== best.reader.index) {
      best.screen.show(data);
      best.uploaded = best.reader.index;
    }
    return best.screen;
  }

  async prepare(layers: MediaLayer[], frame: number): Promise<Map<MediaLayer, SourceTexture>> {
    const out = new Map<MediaLayer, SourceTexture>();
    for (const layer of layers) {
      const m = this.job.media[layer.mediaId]!;
      if (m.type === 'image') out.set(layer, await this.still(layer, m, frame));
      else {
        const clip = [...this.job.project.clips, ...(this.job.project.overlays ?? [])].find((c) => c.id === layer.key);
        out.set(layer, await this.video(layer, m, frame, !!clip?.reversed));
      }
    }
    this.sweep(frame);
    return out;
  }

  private sweep(frame: number): void {
    this.readers = this.readers.filter((r) => {
      if (frame - r.claimed < 45) return true;
      r.reader.close();
      r.screen.dispose();
      return false;
    });
    for (const [k, v] of this.reversed) {
      if (frame - v.used > 2) {
        v.screen.dispose();
        this.reversed.delete(k);
      }
    }
    for (const [k, v] of this.stills) {
      if (frame - v.used > 300) {
        this.gl.deleteTexture(v.texture);
        this.stills.delete(k);
      }
    }
  }

  close(): void {
    for (const r of this.readers) r.reader.close();
    this.readers = [];
  }
}

async function renderPicture(job: Job, media: MediaMap, total: number, progress: (done: number) => void): Promise<string[]> {
  const { project } = job;
  const W = project.width;
  const H = project.height;
  const fps = exactFps(project.fps);
  const names: string[] = [];
  const pending: number[] = [];
  for (let i = 0; i * SEGMENT < total; i++) {
    const name = `seg-${String(i).padStart(5, '0')}.ts`;
    names.push(name);
    if (!fs.existsSync(path.join(job.dir, name))) pending.push(i);
  }
  let done = total - pending.reduce((n, i) => n + Math.min(SEGMENT, total - i * SEGMENT), 0);
  progress(done);
  if (!pending.length) return names;

  const gl = createGL(16, 16, { antialias: false, premultipliedAlpha: false }, { contextType: 'webgl2' }) as unknown as WebGL2RenderingContext;
  if (!gl) throw new Error('The graphics system could not be started.');
  const fontFiles = new Set(fs.readdirSync(FONT_DIR));
  const text = new TextEngine({
    createCanvas: (w, h) => createCanvas(w, h) as never,
    files: fontFiles,
    read: async (name) => fs.readFileSync(path.join(FONT_DIR, name)),
    readSync: (name) => fs.readFileSync(path.join(FONT_DIR, name)),
  });
  const renderer = new Renderer(gl, text);
  renderer.resize(W, H, W, H);
  const yuv = new Yuv(gl);
  const sources = new Sources(job, renderer, gl, yuv);

  const bytes = i420Size(W, H);
  const buffers = [gl.createBuffer()!, gl.createBuffer()!];
  for (const b of buffers) {
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, b);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, bytes, gl.STREAM_READ);
  }
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);

  for (const i of pending) {
    const from = i * SEGMENT;
    const to = Math.min(total, from + SEGMENT);
    const file = path.join(job.dir, names[i]!);
    const part = `${file}.part`;
    const encoder = start(
      'ffmpeg',
      [
        '-hide_banner', '-v', 'error', '-y',
        '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-s', `${W}x${H}`, '-framerate', fpsArg(fps), '-i', 'pipe:0',
        '-vf', 'setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv',
        '-c:v', 'libx264', '-preset', job.preset, '-crf', String(job.crf), '-g', String(Math.round(project.fps * 2)),
        '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv',
        '-muxdelay', '0', '-muxpreload', '0', '-f', 'mpegts', part,
      ],
      { stdio: ['pipe', 'ignore', 'pipe'] },
    );
    let encoderError = '';
    encoder.stderr!.on('data', (d: Buffer) => {
      if (encoderError.length < 4000) encoderError += d.toString();
    });
    let broken: Error | null = null;
    encoder.stdin!.on('error', (e) => (broken = e));
    const closed = new Promise<number>((resolve) => encoder.once('close', (c) => resolve(c ?? -1)));

    const write = async (data: Buffer) => {
      if (broken || encoder.exitCode !== null) throw new Error(`The video encoder stopped. ${encoderError}`);
      if (!encoder.stdin!.write(data)) await Promise.race([once(encoder.stdin!, 'drain'), closed]);
    };
    const fetch = (slot: number) => {
      const out = Buffer.allocUnsafe(bytes);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffers[slot]!);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, out);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      return out;
    };

    for (let f = from; f < to; f++) {
      const frame = describeFrame(project, f / project.fps, media);
      const layers: MediaLayer[] = [];
      for (const l of frame.layers) {
        if (l.kind === 'media') layers.push(l);
        else if (l.kind === 'transition') {
          if (l.from) layers.push(l.from);
          if (l.to) layers.push(l.to);
        }
      }
      const textures = await sources.prepare(layers, f);
      renderer.render(frame, (l) => textures.get(l) ?? null, f);
      const slot = (f - from) % 2;
      yuv.pack(renderer.sceneTexture, W, H, buffers[slot]!);
      // The frame before this one is ready by now; send it on.
      if (f > from) await write(fetch((f - from - 1) % 2));
      if (++done % 10 === 0) progress(done);
    }
    await write(fetch((to - from - 1) % 2));
    const glError = gl.getError();
    if (glError) throw new Error(`Graphics error ${glError}.`);
    encoder.stdin!.end();
    const code = await closed;
    if (code !== 0) throw new Error(`The video encoder failed. ${encoderError.trim().split('\n').slice(-3).join(' | ')}`);
    fs.renameSync(part, file);
    progress(done);
  }
  sources.close();
  return names;
}

function renderSound(job: Job, media: MediaMap, samples: number): string {
  const plan = planAudio(job.project, media);
  const peaks = new Map<string, Uint8Array | null>();
  const curve = speechCurve(plan, (id) => {
    if (!peaks.has(id)) {
      const file = job.media[id]?.peaks;
      peaks.set(id, file && fs.existsSync(file) ? fs.readFileSync(file) : null);
    }
    return peaks.get(id)!;
  });
  const pcm = pcmReader((s) => job.media[s.variant.mediaId]!.pcm[s.key]);
  const file = path.join(job.dir, 'audio.f32');
  const fd = fs.openSync(file, 'w');
  for (let at = 0; at < samples; at += AUDIO_RATE) {
    const mixed = mixAudio(plan, at, Math.min(AUDIO_RATE, samples - at), pcm.read, curve);
    fs.writeSync(fd, new Uint8Array(mixed.buffer));
  }
  fs.closeSync(fd);
  pcm.close();
  return file;
}

async function render(job: Job): Promise<void> {
  const { project } = job;
  const media: MediaMap = new Map(Object.entries(job.media));
  const total = frameCount(project);
  if (!total) throw new Error('There is nothing on the timeline to export.');
  fs.mkdirSync(job.dir, { recursive: true });

  const segments = await renderPicture(job, media, total, (done) => void say({ type: 'progress', value: (done / total) * 0.95 }));

  const fps = exactFps(project.fps);
  const samples = Math.round((total * fps[1] * AUDIO_RATE) / fps[0]);
  const audio = renderSound(job, media, samples);
  await say({ type: 'progress', value: 0.97 });

  const list = segments
    .map((name, i) => `file '${name}'\nduration ${((Math.min(SEGMENT, total - i * SEGMENT) * fps[1]) / fps[0]).toFixed(9)}`)
    .join('\n');
  const listFile = path.join(job.dir, 'segments.txt');
  fs.writeFileSync(listFile, `ffconcat version 1.0\n${list}\n`);
  const output = path.join(job.dir, 'output.mp4');
  await ffmpeg([
    '-f', 'concat', '-safe', '0', '-i', listFile,
    '-f', 'f32le', '-ar', String(AUDIO_RATE), '-ac', '2', '-i', audio,
    '-map', '0:v:0', '-map', '1:a:0',
    '-c:v', 'copy', '-video_track_timescale', String(fps[0] * (fps[0] > 1000 ? 1 : 1000)),
    '-c:a', 'aac', '-b:a', '192k',
    '-movflags', '+faststart', '-f', 'mp4', `${output}.part`,
  ]);
  fs.renameSync(`${output}.part`, output);
  await say({ type: 'done', file: output });
}

function quit(code: number): void {
  killAll();
  process.exit(code);
}

// If the server goes away, so do we.
process.on('disconnect', () => quit(1));
process.on('SIGTERM', () => quit(1));
process.on('SIGINT', () => quit(1));

process.once('message', (job: Job) => {
  render(job)
    .then(() => quit(0))
    .catch(async (e: Error) => {
      console.error('Export failed:', e);
      await say({ type: 'error', message: e.message });
      quit(1);
    });
});
