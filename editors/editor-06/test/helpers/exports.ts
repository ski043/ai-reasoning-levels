// Exports a project on the test server and measures the finished file.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ExportJob, ExportOptions, MediaItem } from '@shared/types';
import { run } from '../../src/server/ffmpeg';
import { dir, fixtures } from '../fixtures.mjs';
import { api, project } from './api';

export const clip = (m: MediaItem, start: number, from: number, to: number, extra: { speed?: number } & Record<string, unknown> = {}) => ({ mediaId: m.id, start, in: from, out: to, ...extra });

export interface FileInfo { width: number; height: number; frames: number; rate: string; video: number; audio: number; total: number; pixels: string; profile: string; colours: string[]; /** Every picture stays exactly as long as the others. */ even: boolean }

export function exporter(url: string) {
  const a = api(url);
  mkdirSync('.tmp', { recursive: true });
  const folder = mkdtempSync('.tmp/export-test-');
  const uploads = new Map<string, Promise<MediaItem>>();
  let n = 0;
  return {
    ...a, folder,
    clean: () => rmSync(folder, { recursive: true, force: true }),
    /** A fixture as a media item, uploaded once. */
    media(name: string): Promise<MediaItem> {
      if (!uploads.has(name)) { fixtures([name]); uploads.set(name, a.upload(dir + name)); }
      return uploads.get(name)!;
    },
    /** Saves the finished file of an export and returns its path. */
    async download(job: ExportJob): Promise<string> {
      if (job.status !== 'done') throw new Error(`${job.status}: ${job.error}`);
      const r = await fetch(`${url}/api/exports/${job.id}/file`), path = join(folder, `${++n}.${job.options.format ?? 'mp4'}`);
      if (r.status !== 200) throw new Error(`file: ${r.status}`);
      writeFileSync(path, Buffer.from(await r.arrayBuffer()));
      return path;
    },
    /** The path of the exported project. */
    async file(parts: Parameters<typeof project>[0], options?: ExportOptions): Promise<string> {
      const p = await a.create(project(parts));
      return this.download(await a.export(p.id, options));
    },
  };
}

export async function infoOf(file: string): Promise<FileInfo> {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-count_packets', '-show_streams', '-show_format', '-of', 'json', file]);
  const { streams, format } = JSON.parse(stdout.toString()) as { streams: Record<string, string | number>[]; format: { duration: string } };
  const packets = await run('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'packet=pts', '-of', 'csv=p=0', file]);
  const times = packets.stdout.toString().split('\n').filter(Boolean).map((x) => parseInt(x)).sort((a, b) => a - b), step = times[1] - times[0];
  const v = streams.find((s) => s.codec_type === 'video')!, s = streams.find((x) => x.codec_type === 'audio')!;
  return {
    width: Number(v.width), height: Number(v.height), frames: Number(v.nb_read_packets), rate: String(v.avg_frame_rate), video: Number(v.duration), audio: Number(s.duration), total: Number(format.duration),
    pixels: String(v.pix_fmt), profile: String(v.profile), colours: [v.color_range, v.color_space, v.color_primaries, v.color_transfer].map(String),
    even: times.every((t, i) => t === i * step || times.length === 1),
  };
}

export interface Frames { w: number; h: number; count: number; /** Colour at a place given as fractions. */ at(n: number, x: number, y: number): number[]; /** 0..255 */ light(n: number): number }

/** All pictures of a file, scaled down. */
export async function framesOf(file: string, w = 320, h = 180): Promise<Frames> {
  const { stdout, stderr } = await run('ffmpeg', ['-v', 'error', '-i', file, '-map', '0:v', '-vf', `scale=${w}:${h}:flags=area,format=rgb24`, '-fps_mode', 'passthrough', '-f', 'rawvideo', 'pipe:1'], { maxStdout: 2e9 });
  if (stderr) throw new Error(stderr);
  const size = w * h * 3;
  return {
    w, h, count: stdout.length / size,
    at: (n, x, y) => { const o = n * size + (Math.floor(y * h) * w + Math.floor(x * w)) * 3; return [...stdout.subarray(o, o + 3)]; },
    light: (n) => { let sum = 0; for (let i = n * size; i < (n + 1) * size; i++) sum += stdout[i]; return sum / size; },
  };
}

/** The left channel, or the right one. */
export async function soundOf(file: string, channel = 0): Promise<Float32Array> {
  const { stdout } = await run('ffmpeg', ['-v', 'error', '-i', file, '-map', '0:a', '-af', `pan=mono|c0=c${channel}`, '-ar', '48000', '-f', 'f32le', 'pipe:1']);
  return new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.length));
}
/** Amplitude of one frequency between two times. */
export function tone(s: Float32Array, freq: number, from: number, to: number): number {
  let re = 0, im = 0;
  const a = Math.round(from * 48_000), b = Math.round(to * 48_000);
  for (let i = a; i < b; i++) { re += s[i] * Math.cos((2 * Math.PI * freq * i) / 48_000); im += s[i] * Math.sin((2 * Math.PI * freq * i) / 48_000); }
  return (2 * Math.hypot(re, im)) / (b - a);
}
export function loudest(s: Float32Array, from: number, to: number): number {
  let m = 0;
  for (let i = Math.round(from * 48_000); i < Math.min(s.length, Math.round(to * 48_000)); i++) m = Math.max(m, Math.abs(s[i]));
  return m;
}
