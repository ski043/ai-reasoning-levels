// The picture of finished exports, frame by frame. Most fixtures carry their frame number as a barcode.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { run } from '../src/server/ffmpeg';
import { clip, exporter, framesOf, infoOf } from './helpers/exports';
import { project } from './helpers/api';
import { codesIn, sourceCodes } from './helpers/frames';
import { startServer, type TestServer } from './helpers/server';
import { dir } from './fixtures.mjs';

let server: TestServer, e: ReturnType<typeof exporter>;
beforeAll(async () => { server = await startServer(); e = exporter(server.url); });
afterAll(async () => { e.clean(); await server.stop(); });

const range = (from: number, count: number, step = 1) => Array.from({ length: count }, (_, i) => from + i * step);

describe.concurrent('exported pictures', () => {
  it('show exactly the right frame at every cut', async () => {
    const [l, s] = await Promise.all([e.media('landscape.mp4'), e.media('small25.mp4')]);
    const file = await e.file({ clips: [clip(l, 0, 2.5, 6), clip(s, 3.5, 1, 3), clip(l, 6.5, 0, 0.1), clip(l, 6.6, 11, 12)] });
    const codes = await codesIn(file);
    expect(codes.slice(0, 105)).toEqual(range(75, 105));
    expect(codes.slice(105, 165)).toEqual(range(0, 60).map((n) => 25 + Math.floor((n * 25) / 30)));
    expect(codes.slice(165, 195)).toEqual(new Array(30).fill(0));
    expect(codes.slice(195)).toEqual([...range(0, 3), ...range(330, 30)]);
  });

  it('survive hundreds of cuts in one recording', async () => {
    const l = await e.media('landscape.mp4');
    // Pauses cut out, a jump back, the same moment twice, and different speeds, all shorter than a second.
    const starts = [0, 0.4, 0.9, 1, 2.5, 2.6, 2.7, 4.9, 5, 9, 3, 3, 3.1, 8, 11], speeds = [1, 1, 2, 1, 0.5];
    let t = 0;
    const clips = Array.from({ length: 150 }, (_, i) => { const from = starts[i % starts.length], speed = speeds[i % speeds.length], c = clip(l, t, from, from + 0.1 * speed, { speed }); t = Math.round(10 * t + 1) / 10; return c; });
    const want = clips.flatMap((c) => range(0, 3).map((n) => Math.floor(c.in * 30 + n * c.speed! + 0.02)));
    expect(await codesIn(await e.file({ clips }))).toEqual(want);
  });

  it('match the source frame by frame for every kind of file', async () => {
    const files: [string, number][] = [['film23976.mov', 24000 / 1001], ['sixty.mp4', 60], ['silent.mp4', 30], ['vfr.mp4', 30], ['web.webm', 30], ['surround.mkv', 30], ['camera.ts', 30], ['late-video.mp4', 30]];
    await Promise.all(files.map(async ([name, fps]) => {
      const m = await e.media(name), seconds = Math.floor(m.duration! - 0.2), count = Math.floor(seconds * fps);
      expect([name, Math.abs(m.fps! - fps) < 1e-6]).toEqual([name, true]);
      const codes = await codesIn(await e.file({ fps, clips: [clip(m, 0, 0, seconds)] }));
      const want = await sourceCodes(dir + name, fps, count);
      expect([name, codes.slice(0, count)]).toEqual([name, want]);
    }));
  });

  it('play files that carry no barcode', async () => {
    const names = ['phone-portrait.mov', 'hlg4k.mov', 'old.avi', 'anim.gif', 'photo.jpg', 'exif6.jpg', 'logo.png', 'pic.webp', 'alpha.webm'];
    const media = await Promise.all(names.map((n) => e.media(n)));
    const f = await framesOf(await e.file({ clips: media.map((m, i) => clip(m, i, 0, 1)) }));
    expect(f.count).toBe(30 * names.length);
    names.forEach((name, i) => expect([name, f.light(i * 30 + 15) > 3]).toEqual([name, true]));
    // Upright and centred with black on both sides.
    for (const i of [0, 5]) { expect(f.at(i * 30 + 15, 0.1, 0.5)).toEqual([0, 0, 0]); expect(Math.max(...f.at(i * 30 + 15, 0.45, 0.4))).toBeGreaterThan(30); }
    // A growing red circle on nothing.
    expect(f.at(8 * 30 + 15, 0.5, 0.5)[0]).toBeGreaterThan(200);
    expect(Math.max(...f.at(8 * 30 + 15, 0.25, 0.1))).toBeLessThan(8);
  });

  it('follow speed and direction', async () => {
    const l = await e.media('landscape.mp4');
    const codes = await codesIn(await e.file({ clips: [
      clip(l, 0, 0, 2, { speed: 0.5 }), clip(l, 4, 2, 6, { speed: 2 }), clip(l, 6, 0, 12, { speed: 8 }), clip(l, 7.5, 0, 4, { reverse: true }), clip(l, 11.5, 4, 8, { reverse: true, speed: 2 }), clip(l, 13.5, 0, 4.5, { speed: 1.5 }),
    ] }));
    expect(codes.slice(0, 120)).toEqual(range(0, 120).map((n) => n >> 1));
    expect(codes.slice(120, 180)).toEqual(range(60, 60, 2));
    expect(codes.slice(180, 225)).toEqual(range(0, 45, 8));
    expect(codes.slice(225, 345)).toEqual(range(119, 120, -1));
    expect(codes.slice(345, 405)).toEqual(range(239, 60, -2));
    expect(codes.slice(405)).toEqual(range(0, 90).map((n) => Math.floor(n * 1.5)));
  });

  it('have the size, rate, length and colours they should have', async () => {
    const l = await e.media('landscape.mp4');
    await Promise.all(([[1080, 1920, 25, '25/1'], [640, 640, 60, '60/1'], [1920, 1080, 29.97, '30000/1001'], [854, 480, 23.976, '24000/1001'], [3840, 2160, 50, '50/1'], [426, 240, 12, '12/1']] as const).map(async ([width, height, fps, rate]) => {
      const file = await e.file({ width, height, fps, clips: [clip(l, 0, 1, 11)] }, { quality: 'draft' }), i = await infoOf(file);
      const [num, den] = rate.split('/').map(Number), frames = Math.round((10 * num) / den);
      expect(i).toMatchObject({ even: true, width, height, rate, frames, pixels: 'yuv420p', profile: 'High', colours: ['tv', 'bt709', 'bt709', 'bt709'] });
      for (const length of [i.video, i.total]) expect(length).toBeCloseTo((frames * den) / num, 5);
      expect(Math.abs(i.audio - i.video)).toBeLessThan(1 / 47_000);
      if (width / height > 1.7) expect(await codesIn(file)).toEqual(range(0, frames).map((n) => 30 + Math.floor((n * den * 30) / num + 0.02)));
    }));
  });

  it('can be a part of the project in another size', async () => {
    const l = await e.media('landscape.mp4');
    const file = await e.file({ clips: [clip(l, 0, 0, 12)], markers: [{ id: 'm', t: 0, name: 'Start; one', chapter: true }, { id: 'n', t: 4, name: 'Two', chapter: true }] }, { range: { start: 3.1, end: 5.5 }, height: 360, name: 'Best part' });
    expect(await infoOf(file)).toMatchObject({ width: 640, height: 360, frames: 72, video: 2.4, audio: 2.4 });
    expect(await codesIn(file)).toEqual(range(93, 72));
    const { stdout } = await run('ffprobe', ['-v', 'error', '-show_chapters', '-show_format', '-of', 'json', file]);
    const { chapters, format } = JSON.parse(stdout.toString());
    expect(format.tags.title).toBe('Best part');
    expect(chapters.map((c: { start_time: string; tags: { title: string } }) => [Number(c.start_time), c.tags.title])).toEqual([[0, 'Start; one'], [0.9, 'Two']]);
    // The chapter track of a file cannot begin later than the video.
    const late = await e.file({ clips: [clip(l, 0, 0, 5)], markers: [{ id: 'm', t: 2, name: 'The water', chapter: true }] }, { height: 360 });
    const found = JSON.parse((await run('ffprobe', ['-v', 'error', '-show_chapters', '-of', 'json', late])).stdout.toString()).chapters;
    expect(found.map((c: { start_time: string; end_time: string; tags: { title: string } }) => [Number(c.start_time), Number(c.end_time), c.tags.title])).toEqual([[0, 2, 'Intro'], [2, 5, 'The water']]);
  });

  it('fade, dissolve and stay black where nothing is', async () => {
    const [r, b] = await Promise.all([e.media('red.mp4'), e.media('blue.mp4')]);
    const f = await framesOf(await e.file({ clips: [clip(r, 0, 0, 3, { fadeIn: 1 }), clip(b, 3, 1, 3, { transition: { type: 'dissolve', duration: 1 }, fadeOut: 1 }), clip(r, 6, 0, 1)] }), 32, 18);
    const red = (n: number) => f.at(n, 0.5, 0.5)[0], blue = (n: number) => f.at(n, 0.5, 0.5)[2], full = red(45);
    expect(full).toBeGreaterThan(245);
    expect(Math.abs(red(14) / full - 14.5 / 30)).toBeLessThan(0.03);
    expect(red(0)).toBeLessThan(12);
    expect([red(74) > 245, blue(74) < 10]).toEqual([true, true]);
    expect(Math.abs(red(90) / full - 0.5)).toBeLessThan(0.05);
    expect(Math.abs(blue(90) / 255 - 0.5)).toBeLessThan(0.05);
    expect([red(106) < 10, blue(106) > 245]).toEqual([true, true]);
    expect(Math.abs(blue(134) / 255 - 0.5)).toBeLessThan(0.05);
    for (const n of [150, 165, 179]) expect(f.light(n)).toBeLessThan(1);
    expect(red(180)).toBeGreaterThan(245);
  });

  it('put titles in the right place at the right time', async () => {
    const f = await framesOf(await e.file({ width: 1920, height: 1080, titles: [{ text: 'HOH', start: 1, end: 2, x: 0.3, y: 0.8, size: 0.2, color: '#00ff00' }] }), 480, 270);
    expect(f.count).toBe(60);
    expect([f.light(29), f.light(30) > 1, f.light(59) > 1]).toEqual([0, true, true]);
    let [x0, x1, y0, y1] = [480, -1, 270, -1];
    for (let y = 0; y < 270; y++) for (let x = 0; x < 480; x++) if (f.at(45, (x + 0.5) / 480, (y + 0.5) / 270)[1] > 128) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    expect(Math.abs((x0 + x1 + 1) / 960 - 0.3)).toBeLessThan(0.006);
    expect(Math.abs((y0 + y1 + 1) / 540 - 0.8)).toBeLessThan(0.01);
    expect(Math.abs((y1 - y0 + 1) / 270 - 0.2 * 0.727)).toBeLessThan(0.01);
  });

  it('use one file several times at once', async () => {
    const l = await e.media('landscape.mp4');
    const small = { kind: 'media', track: 1, scale: 0.5, x: 0.25, y: 0.25 };
    const f = await e.file({
      clips: [clip(l, 0, 0, 3), clip(l, 3, 5, 8, { transition: { type: 'dissolve', duration: 1 } })],
      overlays: [{ id: 'o1', volume: 0, fadeIn: 0, fadeOut: 0, ...small, ...clip(l, 0, 9, 12) }, { id: 'o2', volume: 0, fadeIn: 0, fadeOut: 0, ...small, track: 2, x: 0.75, ...clip(l, 0, 8, 12, { reverse: true }) }],
    });
    const quarter = (x: number) => codesIn(f, ['-t', '3']).then(() => run('ffmpeg', ['-v', 'error', '-t', '3', '-i', f, '-vf', `crop=iw/2:ih/2:${x}:0`, '-c:v', 'libx264', '-crf', '10', '-preset', 'ultrafast', '-y', `${e.folder}/q${x ? 'r' : 'l'}.mp4`])).then(() => codesIn(`${e.folder}/q${x ? 'r' : 'l'}.mp4`));
    expect(await quarter(0)).toEqual(range(270, 90));
    expect(await quarter(640)).toEqual(range(359, 90, -1));
  });

  it('hold a photo for minutes without drawing it again and again', async () => {
    const photo = await e.media('photo.jpg'), p = await e.create(project({ clips: [clip(photo, 0, 0, 600)], titles: [{ start: 0, end: 600 }] })), t = performance.now();
    const file = await e.download(await e.export(p.id, { quality: 'draft' }));
    expect(await infoOf(file)).toMatchObject({ frames: 18_000, video: 600, audio: 600 });
    // Drawing every frame would take many times as long.
    expect((performance.now() - t) / 1000).toBeLessThan(90);
  });
});

describe('single frames', () => {
  it('are the same as in the exported video', async () => {
    const [l, d] = await Promise.all([e.media('landscape.mp4'), e.media('photo.jpg')]);
    const p = await e.create(project({
      clips: [clip(l, 0, 1, 3, { look: { id: 'teal-orange', amount: 1 }, scale: 1.2, rotation: 3 }), clip(d, 2, 0, 1)],
      titles: [{ text: 'Same everywhere', start: 0.5, end: 2.5, y: 0.8, stroke: { color: '#000000', width: 0.1 } }],
    }));
    const file = await e.download(await e.export(p.id, { quality: 'high' }));
    for (const t of [0, 1.5, 2.2, 99]) {
      const r = await fetch(`${server.url}/api/projects/${p.id}/frame?t=${t}&h=720`), n = Math.min(89, Math.floor(t * 30 + 0.02));
      expect([r.status, r.headers.get('content-type')]).toEqual([200, 'image/png']);
      const image = await loadImage(Buffer.from(await r.arrayBuffer())), canvas = createCanvas(1280, 720);
      expect([image.width, image.height]).toEqual([1280, 720]);
      canvas.getContext('2d').drawImage(image, 0, 0);
      const still = canvas.getContext('2d').getImageData(0, 0, 1280, 720).data;
      const { stdout } = await run('ffmpeg', ['-v', 'error', '-i', file, '-vf', `select=eq(n\\,${n}),scale=in_color_matrix=bt709:flags=accurate_rnd+full_chroma_int,format=rgba`, '-frames:v', '1', '-f', 'rawvideo', 'pipe:1']);
      let sum = 0;
      for (let i = 0; i < stdout.length; i++) sum += Math.abs(stdout[i] - still[i]);
      expect([t, sum / (1280 * 720 * 3) < 2.5]).toEqual([t, true]);
    }
  });
  it('are black for an empty project', async () => {
    const p = await e.create(project({ background: '#204060' }));
    const r = await fetch(`${server.url}/api/projects/${p.id}/frame?t=0&h=90`), canvas = createCanvas(160, 90);
    canvas.getContext('2d').drawImage(await loadImage(Buffer.from(await r.arrayBuffer())), 0, 0);
    expect([...canvas.getContext('2d').getImageData(80, 45, 1, 1).data]).toEqual([0x20, 0x40, 0x60, 255]);
  });
});
