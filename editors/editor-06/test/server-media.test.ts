// Uploads, media items and file downloads, against the real server.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { join } from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { MediaItem } from '@shared/types';
import { contentDisposition, parseRange } from '../src/server/http';
import { dir, fixtures } from './fixtures.mjs';
import { api, project, until } from './helpers/api';
import { damageSound } from './helpers/damage';
import { newDataDir, startServer, type TestServer } from './helpers/server';

fixtures();
let server: TestServer, a: ReturnType<typeof api>;
const scratch = newDataDir();
const ff = (...args: string[]) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: 'ignore' });
beforeAll(async () => { server = await startServer(); a = api(server.url); });
afterAll(() => server.stop());

const fetchBytes = async (path: string, headers: Record<string, string> = {}) => {
  const r = await fetch(server.url + path, { headers });
  return { status: r.status, headers: r.headers, bytes: Buffer.from(await r.arrayBuffer()) };
};
/** Mean colour of a small area of an image, as a part of its size. */
async function pixel(bytes: Buffer, x: number, y: number) {
  const image = await loadImage(bytes), canvas = createCanvas(image.width, image.height), ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0);
  return { size: [image.width, image.height], rgba: [...ctx.getImageData(Math.floor(image.width * x), Math.floor(image.height * y), 1, 1).data] };
}
const near = (got: number[], want: number[], by = 12) => got.forEach((v, i) => expect(Math.abs(v - want[i]), `${got} instead of ${want}`).toBeLessThanOrEqual(by));

/** Puts still, square WebP pictures together to an animated one. */
function animatedWebp(width: number, height: number, frames: { picture: Buffer; at: [number, number]; ms: number; clear?: boolean }[]): Buffer {
  const chunk = (type: string, data: Buffer) => { const head = Buffer.from(`${type}    `, 'latin1'); head.writeUInt32LE(data.length, 4); return Buffer.concat([head, data, Buffer.alloc(data.length & 1)]); };
  const u24 = (...n: number[]) => { const b = Buffer.alloc(3 * n.length); n.forEach((v, i) => b.writeUIntLE(v, 3 * i, 3)); return b; };
  const parts = frames.map(({ picture, at: [x, y], ms, clear }) => {
    const size = picture.readUIntLE(24, 3) + 1, kept: Buffer[] = [];
    for (let at = 12; at < picture.length;) { const end = at + 8 + picture.readUInt32LE(at + 4); if (['ALPH', 'VP8 ', 'VP8L'].includes(picture.toString('latin1', at, at + 4))) kept.push(chunk(picture.toString('latin1', at, at + 4), picture.subarray(at + 8, end))); at = end + (end & 1); }
    return chunk('ANMF', Buffer.concat([u24(x / 2, y / 2, size - 1, size - 1, ms), Buffer.from([clear ? 1 : 0]), ...kept]));
  });
  const body = Buffer.concat([Buffer.from('WEBP'), chunk('VP8X', Buffer.concat([Buffer.from([0x12, 0, 0, 0]), u24(width - 1, height - 1)])), chunk('ANIM', Buffer.alloc(6)), ...parts]);
  const head = Buffer.from('RIFF    ', 'latin1');
  head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

describe('uploading', () => {
  const expected: Record<string, [string, number | null, number | null, number | null, boolean] | 400> = {
    'landscape.mp4': ['video', 12, 1920, 1080, true], 'small25.mp4': ['video', 8, 640, 360, true], 'film23976.mov': ['video', 6, 1280, 720, true],
    'sixty.mp4': ['video', 5, 1280, 720, true], 'silent.mp4': ['video', 5, 1280, 720, false], 'portrait-coded.mp4': ['video', 6, 1920, 1080, true],
    'phone-portrait.mov': ['video', 6, 1080, 1920, true], 'vfr.mp4': ['video', 10, 640, 360, true], 'hlg4k.mov': ['video', 4, 3840, 2160, true],
    'web.webm': ['video', 5, 854, 480, true], 'alpha.webm': ['video', 3, 400, 400, false], 'surround.mkv': ['video', 4, 1280, 720, true],
    'old.avi': ['video', 4, 720, 576, true], 'camera.ts': ['video', 5.76, 1280, 720, true], 'late-video.mp4': ['video', 4.5, 640, 360, true],
    'anim.gif': ['video', 2, 200, 150, false], 'cut-off.mp4': ['video', 6.4, 1920, 1080, true], 'red.mp4': ['video', 5, 1280, 720, true],
    'tone.wav': ['audio', 10, null, null, true], 'mono.wav': ['audio', 6, null, null, true], 'song.mp3': ['audio', 20, null, null, true],
    'voice.m4a': ['audio', 15, null, null, true], 'beat.wav': ['audio', 16, null, null, true],
    'photo.jpg': ['image', null, 1600, 1000, false], 'exif6.jpg': ['image', null, 1000, 1600, false], 'logo.png': ['image', null, 500, 300, false],
    'pic.webp': ['image', null, 1600, 1000, false], 'pic.heic': ['image', null, 1600, 1000, false], 'pic.bmp': ['image', null, 1600, 1000, false],
    'garbage.mp4': 400, 'garbage.mp3': 400, 'notes.txt': 400, 'empty.mp4': 400, 'no-index.mp4': 400,
  };
  it('knows every kind of file', async () => {
    await Promise.all(Object.entries(expected).map(async ([name, want]) => {
      const r = await a.send(dir + name);
      if (want === 400) {
        expect(r.status, name).toBe(400);
        expect(r.body.error).toMatch(/\S+ \S+/);
        return;
      }
      const [type, duration, width, height, hasAudio] = want;
      expect(r.status, `${name}: ${r.body.error}`).toBe(201);
      expect(r.body, name).toMatchObject({ name, type, width, height, hasAudio, size: statSync(dir + name).size });
      if (duration === null) expect(r.body.duration, name).toBeNull(); else expect(Math.abs(r.body.duration! - duration), name).toBeLessThan(0.05);
      expect((await a.get(`/api/media/${r.body.id}`)).body.id).toBe(r.body.id);
    }));
    expect(readdirSync(join(server.dataDir, 'tmp')).filter((f) => /-m[0-9a-f]{16}$/.test(f))).toEqual([]);
  });

  it('takes 30 files at once and lists them oldest first', async () => {
    const names = ['small25.mp4', 'photo.jpg', 'mono.wav'];
    const done: string[] = [];
    const items = await Promise.all(Array.from({ length: 30 }, async (_, i) => { const m = await a.upload(dir + names[i % 3], `file ${i}`); done.push(m.id); return m; }));
    expect(new Set(items.map((m) => m.id)).size).toBe(30);
    const { status, body } = await a.get<{ media: MediaItem[] }>('/api/media');
    expect(status).toBe(200);
    const mine = body.media.filter((m) => done.includes(m.id));
    expect(mine.length).toBe(30);
    expect([...body.media].map((m) => m.createdAt)).toEqual([...body.media].map((m) => m.createdAt).sort());
    // The original bytes are kept.
    const r = await fetchBytes(`/api/media/${items[0].id}/file`);
    expect(r.bytes.equals(readFileSync(dir + 'small25.mp4'))).toBe(true);
  });

  it('keeps odd names and gives nameless files one', async () => {
    const data = readFileSync(dir + 'photo.jpg');
    for (const name of ['Ferien 2024 – Größe ½ 🎬.jpg', "it's \"quoted\"; a=b & c%d.jpg", '../../etc/passwd.jpg', 'a/b\\c.jpg', '.jpg', 'no extension', 'ünïcode.JPG']) {
      const r = await a.post(`/api/media?name=${encodeURIComponent(name)}`, data);
      expect(r.status, name).toBe(201);
      expect(r.body.name).toBe(name);
      const saved = await fetchBytes(`/api/media/${r.body.id}/file?download=1`);
      expect(saved.bytes.length).toBe(data.length);
      const header = saved.headers.get('content-disposition')!;
      const star = /filename\*=UTF-8''(.*)$/.exec(header)?.[1];
      expect(star ? decodeURIComponent(star) : /filename="(.*)"$/.exec(header)?.[1]).toBe(name);
    }
    expect((await a.post('/api/media', data)).body.name).toBe('Untitled image');
    expect((await a.post('/api/media?name=', data)).body.name).toBe('Untitled image');
    expect((await a.post('/api/media?name=line%0D%0AX-Bad%3A%201.jpg', data)).body.name).toBe('line X-Bad: 1.jpg');
    expect((await a.post(`/api/media?name=${'x'.repeat(1000)}.jpg`, data)).body.name).toMatch(/^x{251}\.jpg$/);
    expect(existsSync(join(server.dataDir, '..', 'etc'))).toBe(false);
  });

  it('refuses files that cannot fit before reading them, and playlists that point elsewhere', async () => {
    const started = Date.now();
    const answer = await new Promise<string>((done) => {
      const s = connect(server.port, '127.0.0.1');
      let text = '';
      s.on('data', (d) => { text += d; });
      s.on('close', () => done(text));
      s.on('error', () => {});
      s.write(`POST /api/media?name=big.mp4 HTTP/1.1\r\nHost: x\r\nContent-Length: ${900 * 1024 ** 4}\r\n\r\n`);
      const block = Buffer.alloc(1 << 20);
      const more = () => { while (!s.destroyed && s.write(block)); };
      s.on('drain', more);
      more();
    });
    expect(answer).toMatch(/^HTTP\/1\.1 507/);
    expect(answer).toMatch(/There is not enough room on the disk: this needs 989560\.\d GB, and \d+\.\d GB can be used\. Free some space and try again\./);
    expect(Date.now() - started).toBeLessThan(4000);
    for (const text of ['#EXTM3U\n#EXTINF:1,\n/etc/passwd\n', `ffconcat version 1.0\nfile ${dir}red.mp4\n`]) {
      const r = await a.post('/api/media?name=list.m3u8', text);
      expect([r.status, r.body.error]).toEqual([400, expect.stringContaining('playlist')]);
    }
  });

  it('puts files where they are wanted', async () => {
    const p = await a.create(project()), photo = readFileSync(dir + 'photo.jpg'), video = readFileSync(dir + 'small25.mp4');
    const mine = await a.post<MediaItem>(`/api/media?name=mine.mp4&project=${p.id}`, video), shared = await a.post<MediaItem>('/api/media?name=shared.jpg', photo);
    expect([mine.body.projectId, shared.body.projectId]).toEqual([p.id, null]);
    expect((await a.post<MediaItem>(`/api/media/${mine.body.id}/still?t=1`)).body.projectId).toBe(p.id);
    expect((await a.get<MediaItem>(`/api/media/${mine.body.id}`)).body.projectId).toBe(p.id);
    // The project was deleted while the file was on its way.
    expect((await a.post<MediaItem>('/api/media?name=x.jpg&project=nope', photo)).body.projectId).toBeNull();
  });

  it('cleans up after an upload that was broken off', async () => {
    const before = (await a.get('/api/media')).body.media.length;
    await new Promise<void>((done) => {
      const s = connect(server.port, '127.0.0.1');
      s.write('POST /api/media?name=half.mp4 HTTP/1.1\r\nHost: x\r\nContent-Length: 50000000\r\n\r\n');
      s.write(Buffer.alloc(5_000_000), () => setTimeout(() => { s.destroy(); done(); }, 100));
    });
    await until(async () => (readdirSync(join(server.dataDir, 'tmp')).some((f) => /-m[0-9a-f]{16}$/.test(f)) ? undefined : true));
    expect((await a.get('/api/media')).body.media.length).toBe(before);
    expect(server.log()).not.toContain('Error');
  });
});

describe('images', () => {
  const display = async (item: MediaItem) => (await fetchBytes(`/api/media/${item.id}/image`)).bytes;
  it('are turned upright for every orientation', async () => {
    // Left half red, right half blue; top left corner green.
    const c = createCanvas(80, 40), ctx = c.getContext('2d');
    ctx.fillStyle = 'red'; ctx.fillRect(0, 0, 40, 40); ctx.fillStyle = 'blue'; ctx.fillRect(40, 0, 40, 40); ctx.fillStyle = 'lime'; ctx.fillRect(0, 0, 16, 16);
    const plain = c.toBuffer('image/jpeg', 100);
    // Where the green corner is seen for EXIF orientations 1 to 8.
    const corner = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0], [1, 0], [1, 1], [0, 1]];
    await Promise.all(corner.map(async ([x, y], i) => {
      const app = Buffer.from('Exif\0\0MM\0*\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0\x00\0\0\0\0\0\0', 'latin1');
      app[25] = i + 1;
      const length = Buffer.alloc(2); length.writeUInt16BE(app.length + 2);
      const file = Buffer.concat([plain.subarray(0, 2), Buffer.from([0xff, 0xe1]), length, app, plain.subarray(2)]);
      const { body } = await a.post(`/api/media?name=o${i + 1}.jpg`, file);
      const { size, rgba } = await pixel(await display(body), x ? 0.95 : 0.05, y ? 0.95 : 0.05);
      expect([body.width, body.height], `orientation ${i + 1}`).toEqual(i < 4 ? [80, 40] : [40, 80]);
      expect(size).toEqual([body.width, body.height]);
      near(rgba, [0, 255, 0, 255], 40);
    }));
  });

  it('come from many formats', async () => {
    const file = (name: string) => join(scratch, name);
    ff('-i', dir + 'photo.jpg', '-frames:v', '1', file('p.tiff'));
    ff('-i', dir + 'photo.jpg', '-frames:v', '1', '-c:v', 'libsvtav1', '-f', 'avif', file('p.avif'));
    ff('-i', dir + 'logo.png', '-frames:v', '1', '-pix_fmt', 'rgba64be', file('deep.png'));
    const photo = await loadImage(dir + 'photo.jpg'), c = createCanvas(photo.width, photo.height);
    c.getContext('2d').drawImage(photo, 0, 0);
    writeFileSync(file('p.webp'), c.toBuffer('image/webp', 95));
    ff('-f', 'lavfi', '-i', 'testsrc2=s=9000x3000', '-frames:v', '1', file('huge.jpg'));
    for (const [name, w, h, alpha] of [['p.tiff', 1600, 1000, false], ['p.avif', 1600, 1000, false], ['p.webp', 1600, 1000, false], ['deep.png', 500, 300, true]] as const) {
      const item = await a.upload(file(name));
      expect(item, name).toMatchObject({ type: 'image', width: w, height: h, alpha, duration: null });
      const { size, rgba } = await pixel(await display(item), 0.3, 0.4);
      expect(size).toEqual([w, h]);
      near(rgba, name === 'deep.png' ? [255, 165, 0, 255] : (await pixel(readFileSync(dir + 'photo.jpg'), 0.3, 0.4)).rgba);
    }
    const huge = await a.upload(file('huge.jpg'));
    expect([huge.width, huge.height]).toEqual([9000, 3000]);
    expect((await pixel(await display(huge), 0.5, 0.5)).size).toEqual([4096, 1365]);
  });

  it.runIf(process.platform === 'darwin')('keep the colours of phone photos', async () => {
    const icc = '/System/Library/ColorSync/Profiles/Display P3.icc';
    const sips = (...args: string[]) => execFileSync('sips', args, { stdio: 'ignore' });
    sips('-m', icc, dir + 'photo.jpg', '--out', join(scratch, 'p3.jpg'));
    sips('-s', 'format', 'heic', join(scratch, 'p3.jpg'), '--out', join(scratch, 'p3.heic'));
    // A rotated tile grid, as phones write it.
    sips('-s', 'format', 'heic', dir + 'exif6.jpg', '--out', join(scratch, 'turned.heic'));
    const want = (await pixel(readFileSync(dir + 'photo.jpg'), 0.3, 0.4)).rgba;
    for (const name of ['p3.jpg', 'p3.heic']) near((await pixel(await display(await a.upload(join(scratch, name))), 0.3, 0.4)).rgba, want);
    const turned = await a.upload(join(scratch, 'turned.heic'));
    expect([turned.width, turned.height]).toEqual([1000, 1600]);
    near((await pixel(await display(turned), 0.4, 0.7)).rgba, (await pixel(readFileSync(dir + 'exif6.jpg'), 0.4, 0.7)).rgba, 25);
  });

  it('can be drawings', async () => {
    const svg = async (text: string) => { const r = await a.post('/api/media?name=drawing.svg', text); expect(r.status, text).toBe(201); return r.body as MediaItem; };
    const ns = 'xmlns="http://www.w3.org/2000/svg"';
    const square = await svg(`<?xml version="1.0"?>\n<!-- made by hand -->\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x.dtd" [<!ENTITY a "b">]>\n<svg ${ns} viewBox="0 0 24 24"><rect width="24" height="12" fill="#f00"/></svg>`);
    expect(square).toMatchObject({ type: 'image', width: 24, height: 24, alpha: true });
    const drawn = await pixel(await display(square), 0.5, 0.25);
    expect(drawn.size).toEqual([2048, 2048]);
    near(drawn.rgba, [255, 0, 0, 255]);
    expect(await svg(`<svg ${ns} width="200" height="100"><rect width="200" height="100" fill="blue"/></svg>`)).toMatchObject({ width: 200, height: 100, alpha: false });
    expect(await svg(`<svg ${ns} width="100%" height="100%" viewBox="0 0 300 100"><circle r="5"/></svg>`)).toMatchObject({ width: 300, height: 100 });
    const evil = await svg(`<svg ${ns} width="10" height="10"><script>fetch('/api/media')</script><image href="file:///etc/passwd" width="10" height="10"/><rect width="10" height="10"/></svg>`);
    const r = await fetchBytes(`/api/media/${evil.id}/file`);
    expect(r.headers.get('content-type')).toBe('image/svg+xml');
    expect(r.headers.get('content-security-policy')).toMatch(/^sandbox/);
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect((await a.post('/api/media?name=x.svg', '<svg this is broken')).status).toBe(400);
    expect((await a.post('/api/media?name=page.html', '<!doctype html><html><svg></svg></html>')).status).toBe(400);
  });

  it('that move become videos where ffmpeg can read them', async () => {
    ff('-i', dir + 'anim.gif', '-f', 'apng', '-plays', '0', join(scratch, 'moving.png'));
    ff('-i', dir + 'anim.gif', '-frames:v', '1', join(scratch, 'one.gif'));
    expect(await a.upload(join(scratch, 'moving.png'))).toMatchObject({ type: 'video', width: 200, height: 150 });
    expect(await a.upload(join(scratch, 'one.gif'))).toMatchObject({ type: 'image', width: 200, height: 150 });
  });

  it('that move as WebP do so here too', async () => {
    // Red all over, then a green corner that is taken away again, then a half transparent blue square in the middle.
    const square = (color: string, size: number) => { const c = createCanvas(size, size), g = c.getContext('2d'); g.fillStyle = color; g.fillRect(0, 0, size, size); return c.toBuffer('image/webp', 100); };
    const file = animatedWebp(64, 64, [
      { picture: square('#ff0000', 64), at: [0, 0], ms: 500 }, { picture: square('#00ff00', 32), at: [0, 0], ms: 250, clear: true },
      { picture: square('rgba(0, 0, 255, 0.5)', 32), at: [16, 16], ms: 250 },
    ]);
    const { status, body: item } = await a.post<MediaItem>('/api/media?name=sticker.webp', file);
    expect(status).toBe(201);
    expect(item).toMatchObject({ type: 'video', width: 64, height: 64, hasAudio: false, size: file.length });
    expect(item.duration).toBeCloseTo(1, 1);
    const at = async (t: number, x: number, y: number) => {
      const still = await a.post<MediaItem>(`/api/media/${item.id}/still?t=${t}`);
      return (await pixel((await fetchBytes(`/api/media/${still.body.id}/file`)).bytes, x, y)).rgba;
    };
    near(await at(0.2, 0.1, 0.1), [255, 0, 0, 255], 4);
    near(await at(0.6, 0.1, 0.1), [0, 255, 0, 255], 4);
    near(await at(0.6, 0.9, 0.9), [255, 0, 0, 255], 4);
    expect((await at(0.8, 0.1, 0.1))[3]).toBe(0);
    near(await at(0.8, 0.5, 0.5), [127, 0, 128, 255], 6);
    // The original stays what it was, and everything that shows videos works.
    expect((await fetchBytes(`/api/media/${item.id}/file`)).bytes.equals(file)).toBe(true);
    expect((await a.prepared(item.id)).derived.video).toBe('ready');
    expect((await fetchBytes(`/api/media/${item.id}/preview/h264/0`)).status).toBe(200);

    const single = await a.post<MediaItem>('/api/media?name=one.webp', animatedWebp(32, 32, [{ picture: square('#ff0000', 32), at: [0, 0], ms: 100 }]));
    expect(single.body).toMatchObject({ type: 'image', width: 32, height: 32 });
    const broken = await a.post('/api/media?name=broken.webp', animatedWebp(16, 16, [{ picture: square('#ff0000', 32), at: [0, 0], ms: 100 }, { picture: square('#ff0000', 32), at: [0, 0], ms: 100 }]));
    expect([broken.status, broken.body.error]).toEqual([400, expect.stringContaining('broken.webp cannot be used')]);
  });

  it('that are damaged are refused', async () => {
    const png = readFileSync(dir + 'logo.png');
    png.fill(7, 40, 2000);
    for (const [name, data] of [['a.png', png], ['b.jpg', readFileSync(dir + 'garbage.mp4')], ['c.webp', Buffer.from('RIFF\0\0\0\0WEBPVP8 nonsense')], ['d.heic', Buffer.from('\0\0\0\x18ftypheic\0\0\0\0mif1heic')]] as const) {
      const r = await a.post(`/api/media?name=${name}`, data);
      expect([r.status, typeof r.body.error], name).toEqual([400, 'string']);
    }
  });
});

describe('sound', () => {
  /** The loudest sample of each side, as the editor and the export get them. */
  const peak = async (item: MediaItem) => {
    const { bytes } = await fetchBytes(`/api/media/${item.id}/audio`), s = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length >> 1), top = [0, 0];
    for (let i = 0; i < s.length; i++) top[i % 2] = Math.max(top[i % 2], Math.abs(s[i]) / 32768);
    return top;
  };
  const tone = (hz: number, level: number) => ['-f', 'lavfi', '-i', `aevalsrc=${level}*sin(2*PI*${hz}*t):s=48000:d=3`];

  it('may be very short', async () => {
    for (const ms of [1, 5, 40]) {
      ff(...tone(1000, 0.5), '-t', String(ms / 1000), join(scratch, `click${ms}.wav`));
      const item = await a.upload(join(scratch, `click${ms}.wav`));
      expect(item).toMatchObject({ type: 'audio', hasAudio: true });
      expect(item.duration).toBeCloseTo(ms / 1000, 3);
      expect((await a.prepared(item.id)).derived.audio).toBe('ready');
    }
  });

  it('is kept when only a part of it is damaged, wherever that is, or when it starts late', async () => {
    const whole = join(scratch, 'whole.mp4'), damaged = (from: number, to: number) => damageSound(whole, join(scratch, `damaged-${from}-${to}.mp4`), from, to);
    ff('-f', 'lavfi', '-i', 'testsrc2=s=160x90:r=10:d=20', '-f', 'lavfi', '-i', 'sine=440:d=20', '-c:v', 'libx264', '-c:a', 'aac', whole);
    ff('-i', whole, '-itsoffset', '12', '-i', whole, '-map', '0:v', '-map', '1:a', '-c', 'copy', '-t', '20', join(scratch, 'late.mp4'));
    for (const [file, hasAudio] of [[damaged(-1, 1), true], [damaged(5, 6), true], [damaged(-1, 12), true], [join(scratch, 'late.mp4'), true], [damaged(-1, 21), false]] as const) {
      expect(await a.upload(file), file).toMatchObject({ type: 'video', hasAudio });
    }
    ff('-i', whole, '-vn', '-c', 'copy', join(scratch, 'whole.m4a'));
    damageSound(join(scratch, 'whole.m4a'), join(scratch, 'only-noise.m4a'), -1, 21);
    expect((await a.send(join(scratch, 'only-noise.m4a'))).status).toBe(400);
  });

  it('comes from all tracks that have something of their own', async () => {
    const voice = tone(300, 0.2), game = tone(1100, 0.3), map = (...tracks: number[]) => tracks.flatMap((t) => ['-map', `${t}:a`]);
    ff(...voice, ...game, ...map(0, 1), '-c:a', 'pcm_s16le', join(scratch, 'apart.mov'));
    ff(...voice, ...game, '-filter_complex', '[0:a][1:a]amix=normalize=0[mix]', '-map', '[mix]', ...map(0, 1), '-c:a', 'pcm_s16le', join(scratch, 'mixed.mov'));
    ff(...voice, ...map(0, 0, 0), '-c:a', 'pcm_s16le', join(scratch, 'copies.mov'));
    for (const [name, level] of [['apart.mov', 0.5], ['mixed.mov', 0.5], ['copies.mov', 0.2]] as const) {
      const item = await a.prepared((await a.upload(join(scratch, name))).id);
      expect(item, name).toMatchObject({ type: 'audio', derived: { audio: 'ready' } });
      for (const side of await peak(item)) expect(side, name).toBeCloseTo(level, 1);
    }
  });
});

describe('one item', () => {
  it('can be renamed', async () => {
    const m = await a.upload(dir + 'logo.png');
    const r = await a.call('PATCH', `/api/media/${m.id}`, { name: 'Channel logo.png' });
    expect([r.status, r.body.name]).toEqual([200, 'Channel logo.png']);
    expect((await a.get(`/api/media/${m.id}`)).body.name).toBe('Channel logo.png');
    for (const body of [{}, { name: '' }, { name: 5 }, null, [], '{"name":']) expect((await a.call('PATCH', `/api/media/${m.id}`, body)).status).toBe(400);
    expect((await a.call('PATCH', '/api/media/nope', { name: 'x' })).status).toBe(404);
  });

  it('can be deleted and brought back, but not while a project uses it', async () => {
    const m = await a.upload(dir + 'small25.mp4', 'holiday.mp4');
    const p = await a.create(project({ name: 'Summer', clips: [{ mediaId: m.id, out: 2 }] }));
    const refused = await a.del(`/api/media/${m.id}`);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toBe('holiday.mp4 is used in "Summer". Remove it there first.');
    expect((await a.del(`/api/projects/${p.id}`)).status).toBe(204);
    const gone = await a.del(`/api/media/${m.id}`);
    expect([gone.status, gone.body]).toEqual([204, '']);
    for (const path of ['', '/file', '/poster', '/audio', '/peaks', '/image', '/strips/0', '/preview/h264/0']) {
      const r = await a.get(`/api/media/${m.id}${path}`);
      expect([r.status, typeof r.body.error], path).toEqual([404, 'string']);
    }
    expect((await a.del(`/api/media/${m.id}`)).status).toBe(404);
    expect((await a.get('/api/media')).body.media.some((x: MediaItem) => x.id === m.id)).toBe(false);
    expect((await a.post('/api/projects', project({ clips: [{ mediaId: m.id, out: 2 }] }))).status).toBe(400);
    const back = await a.post(`/api/media/${m.id}/restore`);
    expect([back.status, back.body.name]).toEqual([200, 'holiday.mp4']);
    expect((await fetchBytes(`/api/media/${m.id}/file`)).bytes.length).toBe(m.size);
    expect((await a.prepared(m.id)).derived.video).toBe('ready');
    expect((await a.post('/api/media/nope/restore')).status).toBe(404);
  });

  it('gives freeze frames in full size', async () => {
    const m = await a.upload(dir + 'landscape.mp4');
    const still = await a.post(`/api/media/${m.id}/still?t=3.5`);
    expect([still.status, still.body.type, still.body.width, still.body.height, still.body.name]).toEqual([201, 'image', 1920, 1080, 'landscape at 3.50s.png']);
    const picture = (await fetchBytes(`/api/media/${still.body.id}/file`)).bytes;
    let code = 0;
    for (let i = 0; i < 16; i++) if ((await pixel(picture, (i + 0.5) / 16, 0.75)).rgba[0] > 128) code |= 1 << i;
    expect(code).toBe(105);
    expect((await a.post(`/api/media/${m.id}/still?t=12`)).status).toBe(201);
    for (const t of ['-1', '99', 'x', '']) expect((await a.post(`/api/media/${m.id}/still?t=${t}`)).status, t).toBe(400);
    const sound = await a.upload(dir + 'mono.wav');
    expect((await a.post(`/api/media/${sound.id}/still?t=0`)).status).toBe(400);
    expect((await a.get(`/api/media/${sound.id}/poster`)).status).toBe(404);
    expect((await a.get(`/api/media/${sound.id}/preview/h264/0`)).status).toBe(404);
    expect((await a.get(`/api/media/${still.body.id}/audio`)).status).toBe(404);
    expect((await a.get(`/api/media/${m.id}/image`)).status).toBe(404);
    expect((await a.get(`/api/media/${m.id}/preview/vp9/0`)).status).toBe(404);
    expect((await a.get(`/api/media/${m.id}/preview/h264/-1`)).status).toBe(404);
  });
});

describe('downloads', () => {
  it('support ranges and caching', async () => {
    copyFileSync(dir + 'small25.mp4', join(scratch, 'r.mp4'));
    const all = readFileSync(join(scratch, 'r.mp4')), size = all.length;
    const m = await a.upload(join(scratch, 'r.mp4'));
    const path = `/api/media/${m.id}/file`;
    const whole = await fetchBytes(path);
    expect([whole.status, whole.headers.get('accept-ranges'), whole.headers.get('content-type'), whole.headers.get('content-length')]).toEqual([200, 'bytes', 'video/mp4', String(size)]);
    expect(whole.bytes.equals(all)).toBe(true);
    const tag = whole.headers.get('etag')!;

    for (const [range, from, to] of [['bytes=0-0', 0, 0], ['bytes=0-499', 0, 499], ['bytes=500-', 500, size - 1], ['bytes=-500', size - 500, size - 1], [`bytes=${size - 1}-`, size - 1, size - 1],
      [`bytes=10-${size * 5}`, 10, size - 1], [`bytes=-${size * 5}`, 0, size - 1], ['BYTES=5-9', 5, 9]] as const) {
      const r = await fetchBytes(path, { Range: range });
      expect([r.status, r.headers.get('content-range'), r.headers.get('content-length')], range).toEqual([206, `bytes ${from}-${to}/${size}`, String(to - from + 1)]);
      expect(r.bytes.equals(all.subarray(from, to + 1)), range).toBe(true);
    }
    for (const range of [`bytes=${size}-`, `bytes=${size + 5}-${size + 9}`, 'bytes=-0']) {
      const r = await fetchBytes(path, { Range: range });
      expect([r.status, r.headers.get('content-range')], range).toEqual([416, `bytes */${size}`]);
      expect(JSON.parse(r.bytes.toString()).error).toBeTruthy();
    }
    for (const range of ['bytes=9-5', 'bytes=a-b', 'items=0-5', 'bytes=-', 'bytes=0-1,5-6']) expect((await fetchBytes(path, { Range: range })).status, range).toBe(200);

    expect((await fetchBytes(path, { Range: 'bytes=0-9', 'If-Range': tag })).status).toBe(206);
    expect((await fetchBytes(path, { Range: 'bytes=0-9', 'If-Range': '"other"' })).status).toBe(200);
    expect((await fetchBytes(path, { 'If-None-Match': tag })).status).toBe(304);
    expect((await fetchBytes(path, { 'If-None-Match': `"x", W/${tag}` })).status).toBe(304);
    expect((await fetchBytes(path, { 'If-None-Match': '"x"' })).status).toBe(200);
    expect((await fetchBytes(path, { 'If-Modified-Since': whole.headers.get('last-modified')! })).status).toBe(304);
    const head = await fetch(server.url + path, { method: 'HEAD' });
    expect([head.status, head.headers.get('content-length'), (await head.arrayBuffer()).byteLength]).toEqual([200, String(size), 0]);
    expect(whole.headers.get('content-disposition')).toBe('inline; filename="r.mp4"');
    expect((await fetchBytes(`${path}?download=1`)).headers.get('content-disposition')).toBe('attachment; filename="r.mp4"');
    await a.prepared(m.id);
    for (const p of ['audio', 'peaks', 'preview/h264/0', 'strips/0', 'poster']) {
      const r = await fetchBytes(`/api/media/${m.id}/${p}`, { Range: 'bytes=2-5' });
      expect([r.status, r.bytes.length, r.headers.get('cache-control')], p).toEqual([206, 4, 'public, max-age=31536000, immutable']);
    }
  });

  it('close the file when the client leaves', async () => {
    const m = await a.upload(dir + 'hlg4k.mov');
    await Promise.all(Array.from({ length: 40 }, () => new Promise<void>((done) => {
      const s = connect(server.port, '127.0.0.1');
      s.write(`GET /api/media/${m.id}/file HTTP/1.1\r\nHost: x\r\n\r\n`);
      s.once('data', () => { s.destroy(); done(); });
    })));
    await until(async () => {
      const open = execFileSync('sh', ['-c', `lsof -p ${server.process.pid} 2>/dev/null | grep -c original.mov || true`]).toString().trim();
      return open === '0' ? true : undefined;
    });
  });

  it('header helpers', () => {
    expect(parseRange(undefined, 10)).toBeUndefined();
    expect(parseRange('bytes=0-', 0)).toBeNull();
    expect(parseRange('bytes=-3', 10)).toEqual([7, 9]);
    expect(contentDisposition('attachment', 'a.mp4')).toBe('attachment; filename="a.mp4"');
    expect(contentDisposition('attachment', 'ä"(1).mp4')).toBe(`attachment; filename="__(1).mp4"; filename*=UTF-8''%C3%A4%22%281%29.mp4`);
  });
});
