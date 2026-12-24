// Shared plumbing for the tests: a server on a free port with its own data folder,
// generated media with known content, and ways to read results back.

import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const WORK = path.join(ROOT, '.tmp', 'tests');
export const FIXTURES = path.join(WORK, 'fixtures');

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => resolve(port));
    });
  });
}

export function dataDir(name: string): string {
  mkdirSync(WORK, { recursive: true });
  return mkdtempSync(path.join(WORK, `${name}-`));
}

export interface Server {
  url: string;
  port: number;
  data: string;
  proc: ChildProcess;
  log: () => string;
  /** SIGKILL by default: the tests are about surviving a sudden stop. */
  stop: (signal?: NodeJS.Signals) => Promise<void>;
  api: (method: string, url: string, body?: unknown) => Promise<{ status: number; body: any }>;
  upload: (file: string, name?: string) => Promise<any>;
}

export async function startServer(data: string, port?: number): Promise<Server> {
  const p = port ?? (await freePort());
  const proc = spawn(path.join(ROOT, 'start.sh'), [], { env: { ...process.env, PORT: String(p), DATA_DIR: data }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  proc.stdout!.on('data', (d) => (log += d));
  proc.stderr!.on('data', (d) => (log += d));
  const url = `http://127.0.0.1:${p}`;
  const server: Server = {
    url,
    port: p,
    data,
    proc,
    log: () => log,
    async stop(signal = 'SIGKILL') {
      if (proc.exitCode !== null || proc.signalCode !== null) return;
      const gone = new Promise((r) => proc.once('exit', r));
      proc.kill(signal);
      await gone;
    },
    async api(method, u, body) {
      const r = await fetch(url + u, {
        method,
        headers: body === undefined ? {} : { 'content-type': 'application/json' },
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      });
      const text = await r.text();
      let parsed: unknown = text;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {}
      return { status: r.status, body: parsed };
    },
    async upload(file, name) {
      const r = await fetch(`${url}/api/media?name=${encodeURIComponent(name ?? path.basename(file))}`, { method: 'POST', body: await readFile(file) });
      return { status: r.status, body: await r.json() };
    },
  };
  for (let i = 0; i < 200; i++) {
    try {
      await fetch(`${url}/api/status`);
      return server;
    } catch {
      await sleep(50);
    }
    if (proc.exitCode !== null) break;
  }
  throw new Error(`server did not start:\n${log}`);
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function waitExport(server: Server, id: string, timeout = 180_000): Promise<any> {
  const until = Date.now() + timeout;
  let last = 0;
  for (;;) {
    const { body } = await server.api('GET', `/api/exports/${id}`);
    if (body.status === 'running' && body.progress < last) throw new Error(`progress went down: ${last} -> ${body.progress}`);
    last = body.progress;
    if (body.status !== 'queued' && body.status !== 'running') return body;
    if (Date.now() > until) throw new Error('export timed out');
    await sleep(100);
  }
}

export async function download(server: Server, url: string, to: string): Promise<string> {
  const r = await fetch(server.url + url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const { writeFile } = await import('node:fs/promises');
  await writeFile(to, Buffer.from(await r.arrayBuffer()));
  return to;
}

export function ffmpeg(...args: string[]): Buffer {
  return execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...args], { maxBuffer: 1 << 30 });
}

export function probe(file: string): any {
  return JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', file]).toString());
}

/** Makes a fixture once; later runs reuse it. */
export function fixture(name: string, build: (out: string) => void): string {
  mkdirSync(FIXTURES, { recursive: true });
  const out = path.join(FIXTURES, name);
  if (!existsSync(out)) {
    const tmp = path.join(FIXTURES, `tmp-${process.pid}-${name}`);
    build(tmp);
    renameSync(tmp, out);
  }
  return out;
}

const BITS = 12;

/** A video whose every frame carries its own number as black and white columns. */
export function barcodeVideo(name: string, rate: string, frames: number, extra: string[] = []): string {
  return fixture(name, (out) => {
    // Column b of frame N is white when bit b of N is set.
    const expr = `if(mod(floor(N/pow(2,floor(X*${BITS}/W))),2),235,16)`;
    ffmpeg(
      '-f', 'lavfi', '-i', `nullsrc=s=384x216:r=${rate},format=gray,geq=lum='${expr}'`,
      '-frames:v', String(frames), ...extra,
      '-c:v', 'libx264', '-crf', '12', '-pix_fmt', 'yuv420p', '-g', '48', '-bf', '3', out,
    );
  });
}

/** 50 ms of 1 kHz at every full second. */
export function beeps(name: string, seconds: number): string {
  return fixture(name, (out) => {
    ffmpeg('-f', 'lavfi', '-i', `aevalsrc='if(lt(mod(t,1),0.05),0.8*sin(2*PI*1000*t),0)':s=48000:d=${seconds}`, '-c:a', 'pcm_s16le', out);
  });
}

export function solid(name: string, color: string, size: string): string {
  return fixture(name, (out) => ffmpeg('-f', 'lavfi', '-i', `color=c=${color}:s=${size}`, '-frames:v', '1', out));
}

export interface Picture {
  width: number;
  height: number;
  data: Buffer;
}

/** Every frame of a file as raw RGB. */
export function decodeFrames(file: string): { width: number; height: number; frames: Buffer[] } {
  const v = probe(file).streams.find((s: any) => s.codec_type === 'video');
  const raw = ffmpeg('-i', file, '-map', '0:v:0', '-fps_mode', 'passthrough', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-');
  const size = v.width * v.height * 3;
  const frames: Buffer[] = [];
  for (let i = 0; i + size <= raw.length; i += size) frames.push(raw.subarray(i, i + size));
  return { width: v.width, height: v.height, frames };
}

export function pixel(p: Picture, x: number, y: number): [number, number, number] {
  const i = (Math.round(y) * p.width + Math.round(x)) * 3;
  return [p.data[i]!, p.data[i + 1]!, p.data[i + 2]!];
}

/** Reads the frame number back. Returns null if the picture is not a full barcode. */
export function readBarcode(p: Picture): number | null {
  let n = 0;
  for (let b = 0; b < BITS; b++) {
    const v = pixel(p, ((b + 0.5) * p.width) / BITS, Math.floor(p.height / 2))[1];
    if (v > 170) n |= 1 << b;
    else if (v > 80) return null;
  }
  return n;
}

export function decodeAudio(file: string): Float32Array {
  const raw = ffmpeg('-i', file, '-map', '0:a:0', '-ac', '1', '-ar', '48000', '-f', 'f32le', '-');
  return new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
}

/** Times (s) where sound starts after silence. */
export function onsets(samples: Float32Array, threshold = 0.08): number[] {
  const out: number[] = [];
  let quiet = 48000;
  for (let i = 0; i < samples.length; i++) {
    if (Math.abs(samples[i]!) > threshold) {
      if (quiet > 4800) out.push(i / 48000);
      quiet = 0;
    } else quiet++;
  }
  return out;
}

export function rms(samples: Float32Array, from: number, to: number): number {
  let e = 0;
  const a = Math.round(from * 48000);
  const b = Math.min(samples.length, Math.round(to * 48000));
  for (let i = a; i < b; i++) e += samples[i]! ** 2;
  return Math.sqrt(e / Math.max(1, b - a));
}

export function cleanup(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}

export interface ClipInput {
  id: string;
  mediaId: string;
  start: number;
  in: number;
  out: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  [extra: string]: unknown;
}

export function clip(id: string, mediaId: string, start: number, inn: number, out: number, extra: Record<string, unknown> = {}): ClipInput {
  return { id, mediaId, start, in: inn, out, volume: 1, fadeIn: 0, fadeOut: 0, ...extra };
}

export function project(name: string, width: number, height: number, fps: number, parts: { clips?: unknown[]; audio?: unknown[]; titles?: unknown[]; [extra: string]: unknown } = {}) {
  return { name, width, height, fps, clips: [], audio: [], titles: [], ...parts };
}
