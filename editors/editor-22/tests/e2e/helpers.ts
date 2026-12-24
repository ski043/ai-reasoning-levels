// Shared helpers for the end-to-end tests: starts the built server on a free
// port with a throw-away data folder, and talks to its API.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const TMP = path.join(ROOT, '.tmp');
export const FIXTURES = path.join(TMP, 'fixtures');

export function fixture(name: string): string {
  return path.join(FIXTURES, name);
}

export async function ensureFixtures(): Promise<void> {
  if (['truncated-nomoov.mp4', 'beeps.wav', 'alpha.webm'].every((f) => fs.existsSync(fixture(f)))) return;
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tests/fixtures.mjs'), FIXTURES], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('could not create test media');
}

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const port = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(port));
    });
  });
}

export interface Server {
  url: string;
  port: number;
  dataDir: string;
  process: ChildProcess;
  log: () => string;
  stop: (signal?: NodeJS.Signals) => Promise<void>;
}

export function freshDataDir(name: string): string {
  const dir = path.join(TMP, 'e2e', name);
  fs.rmSync(dir, { recursive: true, force: true });
  return dir;
}

/** Starts `./start.sh` the way a person would, and waits until it answers. */
export async function startServer(dataDir: string, port?: number): Promise<Server> {
  const p = port ?? (await freePort());
  const child = spawn(path.join(ROOT, 'start.sh'), [], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(p), DATA_DIR: dataDir },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: false,
  });
  let log = '';
  child.stdout!.on('data', (d) => (log += d));
  child.stderr!.on('data', (d) => (log += d));
  const url = `http://127.0.0.1:${p}`;
  const started = Date.now();
  for (;;) {
    if (child.exitCode !== null) throw new Error(`server exited early:\n${log}`);
    try {
      const r = await fetch(`${url}/api/health`);
      if (r.ok) break;
    } catch {
      // not listening yet
    }
    if (Date.now() - started > 60_000) throw new Error(`server did not start:\n${log}`);
    await delay(100);
  }
  return {
    url,
    port: p,
    dataDir,
    process: child,
    log: () => log,
    stop: (signal = 'SIGTERM') =>
      new Promise((resolve) => {
        if (child.exitCode !== null || child.signalCode !== null) return resolve();
        child.once('exit', () => resolve());
        child.kill(signal);
      }),
  };
}

export const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function api(
  server: Server,
  method: string,
  route: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: any; headers: Headers }> {
  const init: RequestInit & { duplex?: string } = { method, headers: { ...headers } };
  if (body !== undefined) {
    if (body instanceof Uint8Array) init.body = body as Uint8Array<ArrayBuffer>;
    else if (typeof body === 'string') init.body = body;
    else {
      init.body = JSON.stringify(body);
      (init.headers as Record<string, string>)['Content-Type'] = 'application/json';
    }
  }
  const r = await fetch(server.url + route, init);
  const type = r.headers.get('content-type') ?? '';
  const data = type.includes('application/json') ? await r.json() : new Uint8Array(await r.arrayBuffer());
  return { status: r.status, body: data, headers: r.headers };
}

export async function upload(server: Server, file: string, name = path.basename(file)) {
  return api(server, 'POST', `/api/media?name=${encodeURIComponent(name)}`, fs.readFileSync(file));
}

/** Waits until every artifact of the media item has been produced. */
export async function waitReady(server: Server, id: string, timeoutMs = 300_000): Promise<any> {
  const started = Date.now();
  for (;;) {
    const { body } = await api(server, 'GET', `/api/media/${id}`);
    if (body.status === 'ready') return body;
    if (body.status === 'error') throw new Error(`processing failed: ${body.error}`);
    if (Date.now() - started > timeoutMs) throw new Error(`media not ready: ${JSON.stringify(body)}`);
    await delay(200);
  }
}

export async function waitExport(server: Server, id: string, timeoutMs = 600_000): Promise<any> {
  const started = Date.now();
  let progress = 0;
  for (;;) {
    const { body } = await api(server, 'GET', `/api/exports/${id}`);
    if (body.status === 'running') {
      if (body.progress + 1e-9 < progress) throw new Error(`progress went down: ${progress} -> ${body.progress}`);
      progress = body.progress;
    }
    if (body.status === 'done' || body.status === 'failed' || body.status === 'cancelled') return body;
    if (Date.now() - started > timeoutMs) throw new Error(`export did not finish: ${JSON.stringify(body)}`);
    await delay(150);
  }
}

export async function download(server: Server, route: string, to: string): Promise<void> {
  const r = await fetch(server.url + route);
  if (!r.ok) throw new Error(`download failed: ${r.status} ${await r.text()}`);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, Buffer.from(await r.arrayBuffer()));
}

export function ffprobeJson(file: string): any {
  const r = spawnSync('ffprobe', ['-v', 'error', '-count_frames', '-show_format', '-show_streams', '-of', 'json', file], { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout);
}

/** Decodes every frame of a video as RGB, scaled to width x height. */
export function decodeFrames(file: string, width: number, height: number): Buffer[] {
  const r = spawnSync(
    'ffmpeg',
    ['-v', 'error', '-i', file, '-vf', `scale=${width}:${height}:flags=accurate_rnd+full_chroma_int:in_color_matrix=bt709:in_range=tv`, '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'],
    { maxBuffer: 1 << 30 },
  );
  if (r.status !== 0) throw new Error(String(r.stderr));
  const size = width * height * 3;
  const frames: Buffer[] = [];
  for (let at = 0; at + size <= r.stdout.length; at += size) frames.push(r.stdout.subarray(at, at + size));
  return frames;
}

/** Decodes the audio as mono 48 kHz floats. */
export function decodeAudio(file: string): Float32Array {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', '48000', '-f', 'f32le', 'pipe:1'], { maxBuffer: 1 << 30 });
  if (r.status !== 0) throw new Error(String(r.stderr));
  const b = r.stdout;
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length - (b.length % 4)));
}

/** Reads the frame index that the fixtures draw into the bottom row of their pictures. */
export function frameCode(rgb: Buffer, width: number, height: number, top = 0, bottom = height, left = 0, right = width): number {
  const y = Math.floor(bottom - (bottom - top) / 32);
  let code = 0;
  for (let b = 0; b < 16; b++) {
    const x = Math.floor(left + ((b + 0.5) * (right - left)) / 16);
    const at = (y * width + x) * 3;
    const value = (rgb[at] + rgb[at + 1] + rgb[at + 2]) / 3;
    if (value > 128) code |= 1 << b;
  }
  return code;
}

export function basicProject(overrides: Record<string, unknown> = {}) {
  return { name: 'Test', width: 640, height: 360, fps: 30, clips: [], audio: [], titles: [], ...overrides };
}

let counter = 0;
export function clip(mediaId: string, start: number, inPoint: number, out: number, extra: Record<string, unknown> = {}) {
  return { id: `c${++counter}_${Date.now().toString(36)}`, mediaId, start, in: inPoint, out, volume: 1, fadeIn: 0, fadeOut: 0, ...extra };
}
