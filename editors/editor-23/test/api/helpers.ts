// Shared by the API tests: a real server on a free port with its own data folder, a small
// HTTP client and media files made with ffmpeg.
import { spawn, execFile } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

export const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const exec = promisify(execFile);

export function scratch(name: string): { dir: string; remove: () => void } {
  const dir = path.join(ROOT, '.work', 'api-test', `${name}-${randomBytes(4).toString('hex')}`);
  mkdirSync(dir, { recursive: true });
  return { dir, remove: () => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) };
}

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const address = s.address();
      s.close(() => (address && typeof address === 'object' ? resolve(address.port) : reject(new Error('no port'))));
    });
  });
}

export interface Reply {
  status: number;
  headers: Headers;
  body: Buffer;
  /** parsed body when it is JSON, else undefined */
  json: any;
}

export interface Server {
  url: string;
  port: number;
  dataDir: string;
  child: ChildProcess;
  log(): string;
  request(method: string, route: string, options?: { body?: unknown; raw?: Uint8Array | string; headers?: Record<string, string> }): Promise<Reply>;
  upload(file: string | Uint8Array, name?: string): Promise<Reply>;
  /** upload that must succeed; resolves with the new media item */
  add(file: string, name?: string): Promise<any>;
  /** waits until processing has ended */
  ready(id: string): Promise<any>;
  stop(signal?: NodeJS.Signals): Promise<number>;
}

export async function startServer(dataDir: string, env: Record<string, string> = {}): Promise<Server> {
  const port = await freePort();
  const child = spawn(process.execPath, ['server/index.ts'], {
    cwd: ROOT,
    // bound to the loopback address, so a port already taken there fails loudly
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dataDir, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`The server did not start.\n${log}`)), 30000);
    const collect = (chunk: Buffer) => {
      log = (log + chunk.toString()).slice(-20000);
      if (log.includes('is running at')) {
        clearTimeout(timer);
        resolve();
      }
    };
    child.stdout!.on('data', collect);
    child.stderr!.on('data', collect);
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`The server exited with ${code}.\n${log}`));
    });
  });
  const url = env.HOST === '::1' ? `http://[::1]:${port}` : `http://127.0.0.1:${port}`;

  const request: Server['request'] = async (method, route, options = {}) => {
    const headers: Record<string, string> = { ...options.headers };
    let body: Uint8Array | string | undefined = options.raw;
    if (options.body !== undefined) {
      body = JSON.stringify(options.body);
      headers['content-type'] = 'application/json';
    }
    const res = await fetch(url + route, { method, headers, body: body as never, signal: AbortSignal.timeout(120000) });
    const data = Buffer.from(await res.arrayBuffer());
    let json: any;
    if (res.headers.get('content-type')?.startsWith('application/json') && data.length) json = JSON.parse(data.toString());
    return { status: res.status, headers: res.headers, body: data, json };
  };

  const upload: Server['upload'] = (file, name) => {
    const data = typeof file === 'string' ? readFileSync(file) : file;
    const label = name ?? (typeof file === 'string' ? path.basename(file) : 'file');
    return request('POST', `/api/media?name=${encodeURIComponent(label)}`, { raw: data, headers: { 'content-type': 'application/octet-stream' } });
  };

  return {
    url,
    port,
    dataDir,
    child,
    log: () => log,
    request,
    upload,
    async add(file, name) {
      const reply = await upload(file, name);
      if (reply.status !== 201) throw new Error(`Upload of ${name ?? path.basename(file)} failed: ${reply.status} ${reply.body.toString()}`);
      return reply.json;
    },
    async ready(id) {
      for (let i = 0; i < 1200; i++) {
        const { json } = await request('GET', `/api/media/${id}`);
        if (json.status !== 'processing') return json;
        await sleep(50);
      }
      throw new Error(`Media ${id} never finished processing.`);
    },
    stop(signal = 'SIGTERM') {
      return new Promise((resolve) => {
        const started = Date.now();
        if (child.exitCode !== null || child.signalCode !== null) return resolve(0);
        const timer = setTimeout(() => child.kill('SIGKILL'), 10000);
        child.once('exit', () => {
          clearTimeout(timer);
          resolve(Date.now() - started);
        });
        child.kill(signal);
      });
    },
  };
}

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export async function ffmpeg(args: string[]): Promise<void> {
  await exec('ffmpeg', ['-hide_banner', '-v', 'error', '-nostdin', '-y', ...args], { maxBuffer: 1 << 24 });
}

export async function probe(file: string): Promise<any> {
  const { stdout } = await exec('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-count_frames', '-of', 'json', file], { maxBuffer: 1 << 24 });
  return JSON.parse(stdout);
}

const H264 = ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p'];
const picture = (size: string, rate: number, seconds: number) => ['-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=${rate}:duration=${seconds}`];
const tone = (seconds: number, hz = 440) => ['-f', 'lavfi', '-i', `sine=frequency=${hz}:sample_rate=48000:duration=${seconds}`];

/** recipes for the files the tests upload */
const RECIPES: Record<string, (out: string, dir: string) => Promise<void>> = {
  'video.mp4': (out) => ffmpeg([...picture('640x360', 30, 3), ...tone(3), ...H264, '-c:a', 'aac', '-shortest', out]),
  // a phone held upright: stored sideways with a rotation in the display matrix
  'rotated.mov': async (out, dir) => ffmpeg(['-display_rotation:v:0', '90', '-i', await make(dir, 'video.mp4'), '-c', 'copy', out]),
  'silent.mp4': (out) => ffmpeg([...picture('320x240', 25, 2), ...H264, out]),
  // variable frame rate: 30 fps for half a second, then 10 fps
  'vfr.mp4': (out) =>
    ffmpeg([...picture('320x240', 30, 2), '-vf', "setpts='if(lt(N,15),N/30,0.5+(N-15)/10)/TB'", '-fps_mode', 'vfr', ...H264, out]),
  // like a browser recording: written to a pipe, so it has neither duration nor index
  'recording.webm': async (out) => {
    const { stdout } = await exec(
      'ffmpeg',
      ['-hide_banner', '-v', 'error', '-nostdin', ...picture('320x240', 30, 2), ...tone(2), '-c:v', 'libvpx', '-b:v', '300k', '-c:a', 'libopus', '-shortest', '-f', 'webm', 'pipe:1'],
      { encoding: 'buffer', maxBuffer: 1 << 26 },
    );
    writeFileSync(out, stdout);
  },
  'photo.jpg': (out) => ffmpeg([...picture('1200x800', 1, 1), '-frames:v', '1', out]),
  'alpha.png': (out) => ffmpeg(['-f', 'lavfi', '-i', 'color=c=red@0.5:s=400x300,format=rgba', '-frames:v', '1', out]),
  'anim.gif': (out) => ffmpeg([...picture('200x120', 10, 1), out]),
  'still.gif': (out) => ffmpeg([...picture('200x120', 1, 1), '-frames:v', '1', out]),
  'music.mp3': (out) => ffmpeg([...tone(4, 330), '-c:a', 'libmp3lame', out]),
  // cover art must not turn a song into a video
  'cover.mp3': async (out, dir) =>
    ffmpeg(['-i', await make(dir, 'music.mp3'), '-i', await make(dir, 'photo.jpg'), '-map', '0', '-map', '1', '-c', 'copy', '-disposition:v', 'attached_pic', out]),
  'sound.wav': (out) => ffmpeg([...tone(2), out]),
  'sound.flac': (out) => ffmpeg([...tone(2), out]),
  'sound.m4a': (out) => ffmpeg([...tone(2), '-c:a', 'aac', out]),
  'sound.ogg': (out) => ffmpeg([...tone(2), '-c:a', 'libopus', out]),
};

const made = new Map<string, Promise<string>>();

/** the path of a test file, created on first use */
export function make(dir: string, name: string): Promise<string> {
  const file = path.join(dir, name);
  let job = made.get(file);
  if (!job) {
    const recipe = RECIPES[name];
    if (!recipe) throw new Error(`No recipe for ${name}`);
    job = recipe(file, dir).then(() => file);
    made.set(file, job);
  }
  return job;
}

/** a project body with only the fields SPEC.md names */
export function projectBody(over: Record<string, unknown> = {}): Record<string, unknown> {
  return { name: 'My video', width: 640, height: 360, fps: 30, clips: [], audio: [], titles: [], ...over };
}
