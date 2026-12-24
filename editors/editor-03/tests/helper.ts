// Shared by all test files: every file starts its own server on a free port with its own data folder.
import { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync, execFileSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

export const ROOT = path.join(import.meta.dirname, '..'), TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'offcut-test-')), MEDIA = process.env.TEST_MEDIA ?? path.join(TMP, 'media'), DATA = path.join(TMP, "da ta:'1");
let port = 0, srv: ChildProcess;
export let B = '';
const freePort = () => new Promise<number>((r) => { const s = net.createServer().listen(0, () => { const p = (s.address() as any).port; s.close(() => r(p)); }); });
export async function start() {
  srv = spawn('./start.sh', { cwd: ROOT, env: { ...process.env, PORT: String(port), DATA_DIR: DATA }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise<void>((res) => srv.stdout!.on('data', (d) => String(d).includes('ready') && res()));
}
export const stop = (sig: NodeJS.Signals = 'SIGTERM') => new Promise<void>((r) => { srv.once('exit', () => r()); srv.kill(sig); });
export const req = async (m: string, u: string, body?: any) => { const r = await fetch(B + u, { method: m, body: body === undefined ? undefined : JSON.stringify(body) }); const t = await r.text(); return { s: r.status, b: t ? JSON.parse(t) : null }; };
export const up = async (f: string, name = f) => { const r = await fetch(`${B}/api/media?name=${encodeURIComponent(name)}`, { method: 'POST', body: fs.readFileSync(path.join(MEDIA, f)) }); return { s: r.status, b: await r.json() as any }; };
export const sleep = (n: number) => new Promise((r) => setTimeout(r, n));
export const proj = (o: any = {}) => ({ name: 'Test', width: 640, height: 360, fps: 30, clips: [], audio: [], titles: [], ...o });
export const clip = (id: string, m: any, start: number, a: number, b: number, o: any = {}) => ({ id, mediaId: m.id, start, in: a, out: b, volume: 1, fadeIn: 0, fadeOut: 0, ...o });
export async function finish(id: string, file: string) {
  let last = 0;
  for (;;) { const e = (await req('GET', `/api/exports/${id}`)).b; assert.ok(e.progress >= last, 'progress went down'); last = e.progress; if (!['queued', 'running'].includes(e.status)) { assert.equal(e.status, 'done', e.error); break; } await sleep(50); }
  fs.writeFileSync(file, Buffer.from(await (await fetch(`${B}/api/exports/${id}/file`)).arrayBuffer())); return file;
}
let count = 0;
export async function render(p: any) {
  const c = await req('POST', '/api/projects', p); assert.equal(c.s, 201, JSON.stringify(c.b));
  const e = await req('POST', `/api/projects/${c.b.id}/exports`); assert.equal(e.s, 202); assert.equal(e.b.status, 'queued');
  return { p: c.b, e: e.b, f: await finish(e.b.id, path.join(TMP, `out${count++}.mp4`)) };
}
export const probe = (f: string) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_packets', '-show_streams', '-show_format', '-of', 'json', f], { encoding: 'utf8' }));
/** Average RGB of a region of every frame. */
export function colors(f: string, crop = 'iw:ih:0:0'): number[][] { const b = spawnSync('ffmpeg', ['-v', 'error', '-i', f, '-vf', `crop=${crop},scale=1:1:flags=area,format=rgb24`, '-f', 'rawvideo', '-'], { maxBuffer: 1e9 }).stdout; return Array.from({ length: b.length / 3 }, (_, i) => [b[i * 3], b[i * 3 + 1], b[i * 3 + 2]]); }
export function pcm(f: string): Float32Array { const b = spawnSync('ffmpeg', ['-v', 'error', '-i', f, '-ac', '1', '-ar', '48000', '-f', 'f32le', '-'], { maxBuffer: 1e9 }).stdout; return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); }
export const rms = (x: Float32Array, a: number, b: number) => { let s = 0; const i0 = Math.round(a * 48000), i1 = Math.round(b * 48000); for (let i = i0; i < i1; i++) s += (x[i] ?? 0) ** 2; return Math.sqrt(s / (i1 - i0)); };

/** Uploaded media by file name. */
export const M: Record<string, any> = {};
export function setup(files: string[]) {
  before(async () => {
    if (!process.env.TEST_MEDIA) execFileSync(path.join(ROOT, 'tests/make-media.sh'), [MEDIA]);
    port = await freePort(); B = `http://localhost:${port}`; await start();
    await Promise.all(files.map(async (f) => { const r = await up(f); assert.equal(r.s, 201, f); M[f] = r.b; }));
  }, { timeout: 120000 });
  after(async () => { await stop(); fs.rmSync(TMP, { recursive: true, force: true }); });
}
