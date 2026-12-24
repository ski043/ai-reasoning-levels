import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import net from 'node:net';

const ex = promisify(execFile);
export const ROOT = join(import.meta.dirname, '..');
export const TMP = process.env.TEST_TMP || join(ROOT, 'data', '.test');
export const FX = join(TMP, 'fx');
mkdirSync(FX, { recursive: true });
export const ff = (args: string[], cwd = FX) => ex('ffmpeg', ['-v', 'error', '-y', ...args], { cwd, maxBuffer: 1e9, encoding: 'buffer' as any });
export const probe = async (f: string, args: string[]) => JSON.parse((await ex('ffprobe', ['-v', 'error', '-of', 'json', ...args, f], { maxBuffer: 1e9 })).stdout);

/** Small test files. "count" videos carry the frame number as grey level: value = 16 + (n % 40) * 5. */
export async function fixtures() {
  const x264 = ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p'];
  const mk = (name: string, args: string[]) => (existsSync(join(FX, name)) ? null : ff([...args, name]));
  const count = (s: string, r: string, d: number) => ['-f', 'lavfi', '-i', `color=black:s=${s}:r=${r}:d=${d},format=gray,geq=lum='16+mod(N\\,40)*5',format=yuv420p`];
  await Promise.all([
    mk('count30.mp4', [...count('640x360', '30', 6), '-f', 'lavfi', '-i', 'sine=440:r=48000:d=6', ...x264, '-qp', '4', '-c:a', 'aac', '-shortest']),
    mk('count25.mkv', [...count('320x240', '25', 4), ...x264, '-qp', '4']),
    mk('bars.mp4', ['-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=8', '-f', 'lavfi', '-i', 'sine=330:r=44100:d=8', ...x264, '-c:a', 'aac']),
    mk('portrait0.mp4', ['-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=60:d=3', '-f', 'lavfi', '-i', 'sine=550:d=3', ...x264, '-c:a', 'aac']),
    mk('red.mp4', ['-f', 'lavfi', '-i', 'color=red:s=640x360:r=30:d=4', ...x264]),
    mk('hdr.mov', ['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=2,format=yuv420p10le', '-c:v', 'libx265', '-x265-params', 'log-level=error:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc', '-tag:v', 'hvc1']),
    mk('anam.mp4', ['-f', 'lavfi', '-i', 'testsrc2=s=720x576:r=25:d=1,setsar=16/11', ...x264]),
    mk('tone.mp3', ['-f', 'lavfi', '-i', 'sine=880:r=44100:d=5']),
    mk('tone.wav', ['-f', 'lavfi', '-i', 'sine=1000:r=48000:d=5', '-af', 'volume=4']),
    mk('blue.png', ['-f', 'lavfi', '-i', 'color=blue:s=400x400,format=rgba', '-frames:v', '1']),
    mk('photo0.jpg', ['-f', 'lavfi', '-i', 'testsrc=s=400x200', '-frames:v', '1']),
    mk('anim.gif', ['-f', 'lavfi', '-i', 'testsrc=s=160x120:r=10:d=2']),
    mk('talk2.mp4', ['-f', 'lavfi', '-i', 'color=gray:s=320x180:r=30:d=2', '-f', 'lavfi', '-i', 'sine=300:d=2', ...x264, '-c:a', 'aac']),
    mk('voice.webm', ['-f', 'lavfi', '-i', 'sine=300:r=48000:d=3', '-c:a', 'libopus', '-live', '1']),
  ]);
  if (!existsSync(join(FX, 'portrait.mp4'))) await ff(['-display_rotation', '90', '-i', 'portrait0.mp4', '-c', 'copy', 'portrait.mp4']);
  const d = readFileSync(join(FX, 'photo0.jpg')), t = Buffer.from('457869660000' + '4d4d002a00000008' + '0001' + '011200030000000100060000' + '00000000', 'hex'), l = Buffer.alloc(2); l.writeUInt16BE(t.length + 2);
  writeFileSync(join(FX, 'photo.jpg'), Buffer.concat([d.subarray(0, 2), Buffer.from('ffe1', 'hex'), l, t, d.subarray(2)]));
  const whole = readFileSync(join(FX, 'bars.mp4'));
  writeFileSync(join(FX, 'cut.mp4'), whole.subarray(0, whole.length >> 1));
  const junk = Buffer.from(whole); for (let i = 64; i < junk.length; i++) junk[i] = (i * 7919) & 255; writeFileSync(join(FX, 'junk.mp4'), junk);
  writeFileSync(join(FX, 'notes.txt'), 'Just some words.\n'.repeat(50));
  writeFileSync(join(FX, 'evil.m3u8'), '#EXTM3U\n#EXTINF:1,\n/etc/passwd\n#EXT-X-ENDLIST\n');
  writeFileSync(join(FX, 'empty.mp4'), '');
}
export const freePort = () => new Promise<number>((r) => { const s = net.createServer().listen(0, () => { const p = (s.address() as any).port; s.close(() => r(p)); }); });
export async function startServer(dataDir: string, port?: number) {
  port ||= await freePort();
  const p = spawn('./start.sh', { cwd: ROOT, env: { ...process.env, PORT: String(port), DATA_DIR: dataDir }, stdio: ['ignore', 'pipe', 'inherit'] });
  process.on('exit', () => p.kill()); // also after a failed test
  await new Promise<void>((res, rej) => { p.stdout!.on('data', (d) => String(d).includes('running') && res()); p.once('exit', () => rej(new Error('server stopped'))); });
  return { url: `http://localhost:${port}`, port, p, stop: (sig: NodeJS.Signals = 'SIGTERM') => new Promise<void>((r) => { if (p.exitCode !== null || p.signalCode) return r(); p.once('exit', () => r()); p.kill(sig); }) };
}
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failed = 0, passed = 0;
export function ok(c: unknown, what: string, extra?: unknown) { if (c) passed++; else { failed++; console.log('  FAIL', what, extra ?? ''); } }
export function done(name: string) { console.log(`${name}: ${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0); }
export function client(base: string) {
  const call = async (method: string, path: string, body?: any) => {
    const r = await fetch(base + path, { method, body: body === undefined ? undefined : body instanceof Uint8Array ? (body as any) : JSON.stringify(body) }), t = await r.text();
    let j: any; try { j = t ? JSON.parse(t) : null; } catch { j = t; } return { s: r.status, j, h: r.headers };
  };
  const upload = (f: string, name = f) => call('POST', `/api/media?name=${encodeURIComponent(name)}`, readFileSync(join(FX, f)));
  const exportNow = async (pid: string, opt?: any) => {
    const e = (await call('POST', `/api/projects/${pid}/exports`, opt)).j; let last = 0;
    for (;;) { const x = (await call('GET', `/api/exports/${e.id}`)).j; if (x.progress < last) ok(false, 'progress went down'); last = x.progress; if (!['queued', 'running'].includes(x.status)) return x; await sleep(60); }
  };
  const file = async (id: string, name: string) => { const f = join(TMP, name); writeFileSync(f, Buffer.from(await (await fetch(`${base}/api/exports/${id}/file`)).arrayBuffer())); return f; };
  return { call, upload, exportNow, file };
}
export const project = (o: any = {}) => ({ name: 'Test', width: 640, height: 360, fps: 30, clips: [], audio: [], titles: [], ...o });
export const clip = (id: string, mediaId: string, start: number, a: number, b: number, o: any = {}) => ({ id, mediaId, start, in: a, out: b, volume: 1, fadeIn: 0, fadeOut: 0, ...o });
/** Average RGB of a small area of every frame. */
export async function pixels(f: string, x = 0.5, y = 0.5) {
  const b = (await ff(['-i', f, '-vf', `crop=8:8:iw*${x}-4:ih*${y}-4,scale=1:1:flags=area,format=rgb24`, '-f', 'rawvideo', '-'])).stdout as unknown as Buffer;
  return Array.from({ length: b.length / 3 }, (_, i) => [b[i * 3], b[i * 3 + 1], b[i * 3 + 2]]);
}
export async function sound(f: string, mean = false) { const b = (await ff(['-i', f, ...(mean ? ['-af', 'pan=mono|c0=.5*c0+.5*c1'] : ['-ac', '1']), '-ar', '48000', '-f', 'f32le', '-'])).stdout as unknown as Buffer; return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); }
export const rms = (s: Float32Array, a: number, b: number) => { let v = 0, n = 0; for (let i = Math.round(a * 48000); i < b * 48000 && i < s.length; i++) { v += s[i] * s[i]; n++; } return Math.sqrt(v / (n || 1)); };
