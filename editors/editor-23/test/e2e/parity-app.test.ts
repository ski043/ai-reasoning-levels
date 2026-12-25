// What the editor shows and plays must be what the export holds: real server, real editor in
// headless Chrome, real export. Needs the built app (npm run build) and an installed Chrome:
//   node --test test/e2e/parity-app.test.ts
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { chromium } from 'playwright-core';
import type { Browser, Page } from 'playwright-core';
import { ffmpeg, ROOT, scratch, sleep, startServer } from '../api/helpers.ts';
import type { Server } from '../api/helpers.ts';
import type { MediaItem, ProjectData } from '../../shared/types.ts';

const WIDTH = 640;
const HEIGHT = 360;
const RATE = 48000;

const work = scratch('parity-app-e2e');
const file = (name: string) => path.join(work.dir, name);
let server: Server;
let browser: Browser;
let projectId = '';
let exported = '';

/** records everything the page sends to its speakers */
const TAP = `
const connect = AudioNode.prototype.connect;
window.__heard = [];
AudioNode.prototype.connect = function (to, ...rest) {
  if (to && to === this.context.destination && !this.__tapped) {
    this.__tapped = true;
    const tap = this.context.createScriptProcessor(4096, 2, 2);
    tap.onaudioprocess = (e) => window.__heard.push([e.inputBuffer.getChannelData(0).slice(), e.inputBuffer.getChannelData(1).slice()]);
    connect.call(this, tap);
    connect.call(tap, this.context.destination);
  }
  return connect.call(this, to, ...rest);
};`;

before(async () => {
  assert.ok(existsSync(path.join(ROOT, 'web/dist/index.html')), 'run "npm run build" first');
  // flat colour patches, so that a shift of brightness or colour cannot hide in detail
  const colours = [[16, 16, 16], [128, 128, 128], [235, 235, 235], [200, 30, 30], [30, 200, 30], [30, 30, 200], [224, 172, 105], [90, 130, 180]];
  const patches = createCanvas(WIDTH, HEIGHT);
  const g = patches.getContext('2d');
  colours.forEach(([r, gr, b], i) => {
    g.fillStyle = `rgb(${r},${gr},${b})`;
    g.fillRect((i % 4) * 160, Math.floor(i / 4) * 180, 160, 180);
  });
  writeFileSync(file('patches.png'), patches.toBuffer('image/png'));
  await ffmpeg(['-loop', '1', '-i', file('patches.png'), '-f', 'lavfi', '-i', "aevalsrc='0.4*sin(2*PI*300*t)*gt(mod(t\\,1)\\,0.4)':s=48000", '-t', '6', '-r', '30',
    '-vf', 'scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p', '-c:v', 'libx264', '-crf', '12',
    '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv', '-c:a', 'aac', '-b:a', '192k', file('patches.mp4')]);
  await ffmpeg(['-f', 'lavfi', '-i', "aevalsrc='0.3*sin(2*PI*440*t)+0.2*sin(2*PI*660*t)':s=44100:d=8", '-c:a', 'libmp3lame', '-b:a', '192k', file('music.mp3')]);

  server = await startServer(file('data'));
  const add = async (name: string): Promise<MediaItem> => server.ready((await server.add(file(name))).id);
  const [video, music] = [await add('patches.mp4'), await add('music.mp3')];
  const clip = (id: string, start: number, inPoint: number, seconds: number, over: object = {}) =>
    ({ id, mediaId: video.id, start, in: inPoint, out: inPoint + seconds, volume: 1, fadeIn: 0, fadeOut: 0, ...over });
  const data = {
    name: 'parity', width: WIDTH, height: HEIGHT, fps: 30,
    clips: [
      clip('a', 0, 0, 2, { fadeIn: 0.5 }),
      clip('b', 2, 1, 2, { look: { id: 'cinematic', strength: 1 }, transition: { type: 'dissolve', duration: 0.8 } }),
      { ...clip('c', 4, 0.5, 2), out: 3.5, speed: 1.5, fadeOut: 0.5, color: { exposure: 0.3, saturation: -0.4 } },
    ],
    overlays: [{ ...clip('o', 1, 0, 4, { muted: true, transform: { scale: 0.4, x: 0.75, y: 0.3, rotation: 8 }, mask: { type: 'rounded' }, border: { width: 0.012, color: '#ffffff' } }), track: 1 }],
    audio: [{ id: 'm', mediaId: music.id, start: 0, in: 0, out: 6, volume: 0.6, fadeIn: 0, fadeOut: 1, role: 'music', keyframes: { volume: [{ t: 0, v: 0.2 }, { t: 3, v: 0.9 }] } }],
    titles: [{ id: 't', text: 'Preview = export', start: 0.5, end: 5.5, x: 0.5, y: 0.8, size: 0.1, color: '#ffffff', stroke: { color: '#000000', width: 0.08 } }],
    captions: [],
    ducking: { enabled: true, amount: 0.7 },
  } satisfies Record<string, unknown> & Partial<ProjectData>;
  const made = await server.request('POST', '/api/projects', { body: data });
  assert.equal(made.status, 201, made.body.toString());
  projectId = made.json.id;

  let info = (await server.request('POST', `/api/projects/${projectId}/exports`)).json;
  for (let i = 0; info.status === 'queued' || info.status === 'running'; i++) {
    assert.ok(i < 600, 'the export did not end');
    await sleep(100);
    info = (await server.request('GET', `/api/exports/${info.id}`)).json;
  }
  assert.equal(info.status, 'done', info.error);
  exported = file('export.mp4');
  writeFileSync(exported, (await server.request('GET', `/api/exports/${info.id}/file`)).body);
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
});

after(async () => {
  await browser?.close();
  await server?.stop();
  work.remove();
});

async function open(): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  await page.addInitScript(TAP);
  await page.goto(`${server.url}/?project=${projectId}`);
  await page.waitForSelector('.preview-frame canvas');
  await sleep(1000);
  return page;
}

/** the preview picture at a time, once it has stopped changing */
async function previewAt(page: Page, seconds: number): Promise<Buffer> {
  const input = page.locator('input[aria-label="Current time"]');
  await input.click();
  await input.fill(String(seconds));
  await input.press('Enter');
  const grab = () => page.evaluate(() => (document.querySelector('.preview-frame canvas') as HTMLCanvasElement).toDataURL('image/png'));
  await sleep(300);
  let last = await grab();
  for (let i = 0, same = 0; i < 60 && same < 3; i++) {
    await sleep(150);
    const now = await grab();
    same = now === last ? same + 1 : 0;
    last = now;
  }
  return Buffer.from(last.split(',')[1], 'base64');
}

test('the export shows the picture the editor shows', async () => {
  const page = await open();
  // fade, plain, title and overlay, transition, grade, speed change, fade out
  for (const n of [6, 36, 60, 75, 99, 141, 174]) {
    const image = await loadImage(await previewAt(page, (n + 0.2) / 30));
    assert.deepEqual([image.width, image.height], [WIDTH, HEIGHT], 'the preview is drawn at project size');
    const canvas = createCanvas(WIDTH, HEIGHT);
    const g = canvas.getContext('2d');
    g.drawImage(image, 0, 0);
    const shown = g.getImageData(0, 0, WIDTH, HEIGHT).data;
    const frame = execFileSync('ffmpeg', ['-v', 'error', '-i', exported, '-vf',
      `select=eq(n\\,${n}),scale=flags=accurate_rnd+full_chroma_int:in_color_matrix=bt709:in_range=tv:out_range=pc,format=rgba`,
      '-frames:v', '1', '-f', 'rawvideo', '-'], { maxBuffer: 1 << 24 });
    let sum = 0, far = 0;
    const bias = [0, 0, 0];
    for (let i = 0; i < shown.length; i += 4) {
      let worst = 0;
      for (let k = 0; k < 3; k++) {
        const d = frame[i + k] - shown[i + k];
        bias[k] += d;
        sum += Math.abs(d);
        worst = Math.max(worst, Math.abs(d));
      }
      if (worst > 40) far++;
    }
    const pixels = WIDTH * HEIGHT;
    assert.ok(shown.reduce((total, v, i) => (i % 4 === 3 ? total : total + v), 0) / (pixels * 3) > 20, `frame ${n}: there is a picture to compare`);
    assert.ok(sum / (pixels * 3) < 2.5, `frame ${n}: mean difference ${(sum / (pixels * 3)).toFixed(2)}`);
    assert.ok(far / pixels < 0.012, `frame ${n}: ${((far / pixels) * 100).toFixed(2)}% of the pixels differ clearly`);
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(bias[k] / pixels) < 1.5, `frame ${n}: channel ${k} is off by ${(bias[k] / pixels).toFixed(2)}`);
  }
  await page.close();
});

test('the export sounds as the editor plays', async () => {
  const page = await open();
  await page.keyboard.press('Home');
  await sleep(500);
  await page.keyboard.press('Space');
  await sleep(7500);
  const base64 = await page.evaluate(() => {
    const heard = (window as unknown as { __heard: [Float32Array, Float32Array][] }).__heard;
    const all = new Float32Array(heard.length * 4096 * 2);
    let at = 0;
    for (const [l, r] of heard) for (let i = 0; i < l.length; i++, at++) all.set([l[i], r[i]], at * 2);
    const bytes = new Uint8Array(all.buffer);
    let text = '';
    for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(text);
  });
  await page.close();
  const floats = (b: Buffer) => new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  const preview = floats(Buffer.from(base64, 'base64'));
  const film = floats(execFileSync('ffmpeg', ['-v', 'error', '-i', exported, '-map', '0:a', '-ac', '2', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 26 }));
  assert.ok(Math.abs(film.length / 2 / RATE - 6) < 0.05, `the soundtrack lasts ${film.length / 2 / RATE} s`);

  // where in the recording the film begins: the best match of one second from its middle
  const probe = 3 * RATE;
  let start = 0, best = Infinity;
  for (let lag = 0; lag < (preview.length - film.length) / 2; lag++) {
    let error = 0;
    for (let i = probe; i < probe + RATE && error < best; i += 7) error += (preview[(i + lag) * 2] - film[i * 2]) ** 2;
    if (error < best) [best, start] = [error, lag];
  }
  let signal = 0, noise = 0;
  const window = RATE / 10;
  for (let at = 0; at + window <= film.length / 2; at += window) {
    let a = 0, b = 0;
    for (let i = at * 2; i < (at + window) * 2; i++) {
      const x = film[i], y = preview[i + start * 2] ?? 0;
      a += x * x;
      b += y * y;
      noise += (x - y) ** 2;
    }
    signal += a;
    const db = (v: number) => 10 * Math.log10(v / (window * 2) + 1e-7);
    assert.ok(Math.abs(db(a) - db(b)) < 1, `at ${(at / RATE).toFixed(1)} s the export is ${db(a).toFixed(1)} dB, the preview ${db(b).toFixed(1)} dB`);
  }
  assert.ok(signal > 0 && 10 * Math.log10(noise / signal) < -30, `the waveforms differ by ${(10 * Math.log10(noise / signal)).toFixed(1)} dB`);
});
