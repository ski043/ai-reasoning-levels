// The export must show on every frame what the preview shows: the frame of the prepared copy
// that the plan names. Real server, real uploads and exports, for sources and settings where
// the export decode takes its special paths.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { buildFramePlan } from '../../shared/plan.ts';
import type { MediaLayer } from '../../shared/plan.ts';
import type { Ctx } from '../../shared/raster.ts';
import type { ExportInfo, MediaItem, ProjectData } from '../../shared/types.ts';
import { decodeCodes, makeCodedVideo } from '../helpers/framecode.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const WORK = path.join(ROOT, '.work', 'parity-e2e');
const PORT = 41000 + Math.floor(Math.random() * 2000);
const URL_BASE = `http://127.0.0.1:${PORT}`;

let server: ChildProcess;
const measure = createCanvas(16, 16).getContext('2d') as unknown as Ctx;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ff = (...args: string[]) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { maxBuffer: 1 << 30 });

async function json<T>(route: string, init?: RequestInit): Promise<T> {
  const r = await fetch(URL_BASE + route, init);
  const body = await r.text();
  assert.ok(r.ok, `${init?.method ?? 'GET'} ${route}: ${r.status} ${body}`);
  return JSON.parse(body) as T;
}

const media: Record<string, MediaItem> = {};
/** the frame codes of each prepared preview copy: what the editor shows */
const proxies: Record<string, number[]> = {};

async function upload(key: string, file: string): Promise<void> {
  const item = await json<MediaItem>(`/api/media?name=${encodeURIComponent(path.basename(file))}`, { method: 'POST', body: readFileSync(file) });
  media[key] = item;
}

async function proxyCodes(key: string): Promise<number[]> {
  for (let i = 0; i < 600; i++) {
    const r = await fetch(`${URL_BASE}/api/media/${media[key].id}/proxy`);
    if (r.status === 200) {
      const file = path.join(WORK, `proxy-${key}.mp4`);
      writeFileSync(file, Buffer.from(await r.arrayBuffer()));
      return decodeCodes(file);
    }
    await r.arrayBuffer();
    await sleep(100);
  }
  throw new Error(`no preview copy of ${key}`);
}

before(async () => {
  rmSync(WORK, { recursive: true, force: true });
  mkdirSync(WORK, { recursive: true });
  const src = (name: string) => path.join(WORK, name);
  await makeCodedVideo(src('long-gop.ts'), { frames: 600, extra: ['-g', '240', '-keyint_min', '240', '-sc_threshold', '0', '-f', 'mpegts'] });
  await makeCodedVideo(src('coded60.mp4'), { frames: 600, rate: '60' });
  await makeCodedVideo(src('coded.mp4'), { frames: 600 });
  // a screen recording: nothing changes for ten seconds, so there are no frames
  ff('-i', src('coded.mp4'), '-vf', "select='lt(n\\,60)+gte(n\\,360)'", '-fps_mode', 'vfr', '-c:v', 'libx264', '-preset', 'veryfast', '-g', '30', src('gap.mp4'));
  ff('-f', 'lavfi', '-i', 'testsrc2=s=320x240:r=30:d=2', '-pix_fmt', 'yuv420p', src('colour.mp4'));
  // stickers: a red disc on nothing
  const disc = "color=c=red:s=320x240:r=30:d=1,format=rgba,geq=r=255:g=0:b=0:a='if(lt(hypot(X-160,Y-120),60),255,0)'";
  ff('-f', 'lavfi', '-i', disc, '-filter_complex', 'split[a][b];[a]palettegen=reserve_transparent=1[p];[b][p]paletteuse', src('sticker.gif'));
  ff('-f', 'lavfi', '-i', disc, '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-auto-alt-ref', '0', src('sticker.webm'));

  server = spawn(process.execPath, [path.join(ROOT, 'server/index.ts')], {
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: path.join(WORK, 'data') },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  server.stdout!.on('data', (d) => (log += d));
  server.stderr!.on('data', (d) => (log += d));
  for (let i = 0; !log.includes('is running'); i++) {
    assert.ok(i < 200 && server.exitCode === null, `the server did not start:\n${log}`);
    await sleep(50);
  }
  for (const [key, file] of [['ts', 'long-gop.ts'], ['fast', 'coded60.mp4'], ['coded', 'coded.mp4'], ['gap', 'gap.mp4'], ['colour', 'colour.mp4'], ['gif', 'sticker.gif'], ['webm', 'sticker.webm']] as const) {
    await upload(key, src(file));
  }
  for (const key of ['ts', 'fast', 'coded', 'gap']) proxies[key] = await proxyCodes(key);
}, { timeout: 120_000 });

after(async () => {
  if (server && server.exitCode === null) {
    const gone = new Promise((r) => server.once('exit', r));
    server.kill('SIGTERM');
    await gone;
  }
  rmSync(path.join(WORK, 'data'), { recursive: true, force: true });
});

const project = (fps: number, extra: Partial<ProjectData>): ProjectData => ({ name: 'parity', width: 320, height: 240, fps, clips: [], audio: [], titles: [], ...extra });
const clip = (id: string, mediaKey: string, start: number, from: number, to: number, extra: Record<string, unknown> = {}) =>
  ({ id, mediaId: media[mediaKey].id, start, in: from, out: to, volume: 1, fadeIn: 0, fadeOut: 0, ...extra });

async function exported(data: ProjectData, name: string): Promise<string> {
  const saved = await json<{ id: string }>('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
  let info = await json<ExportInfo>(`/api/projects/${saved.id}/exports`, { method: 'POST' });
  while (info.status === 'queued' || info.status === 'running') {
    await sleep(100);
    info = await json<ExportInfo>(`/api/exports/${info.id}`);
  }
  assert.equal(info.status, 'done', `${name}: ${info.error}`);
  const file = path.join(WORK, `export-${name}.mp4`);
  writeFileSync(file, Buffer.from(await (await fetch(`${URL_BASE}/api/exports/${info.id}/file`)).arrayBuffer()));
  return file;
}

/** every output frame shows the source frame that the plan of the editor names */
function assertFrames(file: string, data: ProjectData, keys: Record<string, string>, name: string): void {
  const got = decodeCodes(file);
  const infos = Object.fromEntries(Object.values(media).map((m) => [m.id, m]));
  const wrong: string[] = [];
  let checked = 0;
  for (let n = 0; n < got.length; n++) {
    const plan = buildFramePlan(data, infos, n / data.fps, 320, 240, measure);
    const layer = plan.base.layers.find((l): l is MediaLayer => l.kind === 'media');
    if (!layer) continue;
    const reference = proxies[keys[layer.mediaId]];
    const want = reference[Math.min(layer.frameIndex, reference.length - 1)];
    checked++;
    if (got[n] !== want) wrong.push(`frame ${n}: ${got[n]} instead of ${want}`);
  }
  assert.ok(checked > 0);
  assert.equal(wrong.length, 0, `${name}: ${wrong.length} of ${checked} frames wrong, e.g. ${wrong.slice(0, 5).join(', ')}`);
}

const keysById = () => Object.fromEntries(Object.entries(media).map(([key, m]) => [m.id, key]));

test('a transport stream with long groups of pictures is cut on the right frames', { timeout: 240_000 }, async () => {
  const clips = Array.from({ length: 8 }, (_, i) => clip(`c${i}`, 'ts', i, 2.03 + i * 2.1, 3.03 + i * 2.1));
  const data = project(30, { clips: [...clips, clip('all', 'ts', 8, 0, 19)] });
  assertFrames(await exported(data, 'ts'), data, keysById(), 'transport stream');
});

test('video without frames for a while holds the last picture, as the preview does', { timeout: 240_000 }, async () => {
  const data = project(30, { clips: [clip('a', 'gap', 0, 0, 14), clip('b', 'gap', 14, 6, 10)] });
  assertFrames(await exported(data, 'gap'), data, keysById(), 'gapped video');
});

test('fast clips export however many frames a segment skips', { timeout: 240_000 }, async () => {
  // long enough that one segment holds more than a hundred frames of the fast clip
  const sped = project(30, {
    clips: [clip('a', 'coded', 0, 0, 20, { speed: 4 })],
    titles: [{ id: 't', text: '.', start: 0, end: 60, x: 0.05, y: 0.05, size: 0.03, color: '#000000' }],
  });
  assertFrames(await exported(sped, 'speed4'), sped, keysById(), 'speed 4');
  const film = project(23.976, { clips: [clip('a', 'fast', 0, 0, 10)] });
  assertFrames(await exported(film, 'sixty-in-film'), film, keysById(), '60 fps in 23.976');
});

test('a grade is applied after the colour channels are shifted apart, as in the preview', { timeout: 240_000 }, async () => {
  const data = project(30, { clips: [clip('a', 'colour', 0, 0, 1, { look: { id: 'bw', strength: 1 }, effects: { chromatic: 1 } })] });
  const file = await exported(data, 'bw-chromatic');
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-ss', '0.5', '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 26 });
  let coloured = 0;
  for (let i = 0; i < raw.length; i += 3) if (Math.max(raw[i], raw[i + 1], raw[i + 2]) - Math.min(raw[i], raw[i + 1], raw[i + 2]) > 40) coloured++;
  assert.ok(coloured < raw.length / 3 / 500, `${coloured} coloured pixels in a black and white picture`);
});

test('transparent GIF and WebM stickers show what is under them', { timeout: 240_000 }, async () => {
  for (const key of ['gif', 'webm']) {
    const overlays = [{ ...clip('o', key, 0, 0, 1), track: 1 }];
    const data = project(30, { background: '#0000ff', clips: [], overlays });
    const file = await exported(data, `sticker-${key}`);
    const raw = execFileSync('ffmpeg', ['-v', 'error', '-ss', '0.5', '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 26 });
    const at = (x: number, y: number) => [...raw.subarray((y * 320 + x) * 3, (y * 320 + x) * 3 + 3)];
    const [r, , b] = at(160, 120);
    assert.ok(r > 200 && b < 60, `${key}: the sticker itself is ${at(160, 120)}`);
    assert.ok(at(20, 20)[2] > 200 && at(20, 20)[0] < 60, `${key}: around the sticker is ${at(20, 20)} instead of the background`);
  }
});
