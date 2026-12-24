import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const ff = (...a: string[]) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a], { maxBuffer: 1 << 30 });
export const probe = (f: string) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', f]).toString());
export const tmp = () => mkdtempSync(join(tmpdir(), 'offcut-'));
/** Pictures that carry their own number as 10 bars, black or white. */
export const numbered = (w: number, h: number, fps: string, d: number) => `color=black:s=${w}x${h}:r=${fps}:d=${d},format=gray,geq=lum='if(mod(floor(N/pow(2,floor(X*10/W))),2),235,16)',format=yuv420p`;
export function readNumbers(file: string, crop = ''): number[] {
  const b = ff('-i', file, '-vf', `${crop}scale=10:1:flags=area,format=gray`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-'), r: number[] = [];
  for (let i = 0; i + 10 <= b.length; i += 10) { let n = 0; for (let k = 0; k < 10; k++) if (b[i + k] > 125) n += 1 << k; r.push(n); }
  return r;
}
export const pcm = (file: string) => { const b = ff('-i', file, '-vn', '-ac', '1', '-ar', '48000', '-f', 'f32le', '-'); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
export const rms = (a: Float32Array, from: number, to: number) => { let s = 0; const x = Math.round(from * 48000), y = Math.round(to * 48000); for (let i = x; i < y; i++) s += (a[i] ?? 0) ** 2; return Math.sqrt(s / (y - x)); };
export const freePort = () => new Promise<number>((r) => { const s = createServer(); s.listen(0, () => { const p = (s.address() as any).port; s.close(() => r(p)); }); });

export class App {
  p!: ChildProcess; url = ''; data: string; port = 0;
  constructor(data = tmp()) { this.data = data; }
  async start() {
    this.port = await freePort(); this.url = `http://localhost:${this.port}`;
    this.p = spawn('./start.sh', { cwd: join(import.meta.dirname, '..'), env: { ...process.env, PORT: String(this.port), DATA_DIR: this.data }, stdio: ['ignore', 'ignore', 'inherit'] });
    for (let i = 0; i < 100; i++) { try { await fetch(this.url + '/api/media'); return this; } catch { await new Promise((r) => setTimeout(r, 50)); } }
    throw new Error('did not start');
  }
  stop(signal: NodeJS.Signals = 'SIGTERM') { return new Promise<void>((r) => { this.p.once('exit', () => r()); this.p.kill(signal); }); }
  async end() { await this.stop(); rmSync(this.data, { recursive: true, force: true }); }
  async call(method: string, path: string, body?: any) {
    const r = await fetch(this.url + path, { method, body: body === undefined ? undefined : body instanceof Uint8Array ? (body as any) : JSON.stringify(body) }), t = await r.text();
    let j: any = t; try { j = JSON.parse(t); } catch { /* not JSON */ } return { status: r.status, body: j };
  }
  upload(file: string, name = file.split('/').pop()!) { return this.call('POST', `/api/media?name=${encodeURIComponent(name)}`, readFileSync(file)); }
  async media(file: string) { const r = await this.upload(file); if (r.status !== 201) throw new Error(JSON.stringify(r)); return r.body; }
  async render(project: any, body?: any): Promise<string> {
    const p = await this.call('POST', '/api/projects', project); if (p.status !== 201) throw new Error(JSON.stringify(p.body));
    const e = await this.call('POST', `/api/projects/${p.body.id}/exports`, body); if (e.status !== 202) throw new Error(JSON.stringify(e.body));
    return this.wait(e.body.id);
  }
  async wait(id: string): Promise<string> {
    let last = 0;
    for (;;) {
      const s = (await this.call('GET', `/api/exports/${id}`)).body;
      if (s.progress < last) throw new Error('progress went down'); last = s.progress;
      if (s.status === 'done') return `${this.url}/api/exports/${id}/file`;
      if (s.status !== 'queued' && s.status !== 'running') throw new Error(`${s.status}: ${s.error}`);
      await new Promise((r) => setTimeout(r, 60));
    }
  }
}
export const project = (o: any = {}) => ({ name: 'Test', width: 640, height: 360, fps: 30, clips: [], audio: [], titles: [], ...o });
export const clip = (id: string, mediaId: string, start: number, a: number, b: number, o: any = {}) => ({ id, mediaId, start, in: a, out: b, volume: 1, fadeIn: 0, fadeOut: 0, ...o });
