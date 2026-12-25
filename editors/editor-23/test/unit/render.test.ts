// Exports, end to end through the export manager: real ffmpeg, real worker threads, and the
// finished files are decoded again and measured. Sources carry their frame number in the
// picture (helpers/framecode.ts), so every output frame can be checked for the right one.
//
// The same file is also the child process of the kill -9 test (RENDER_CHILD).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { decodeCodes, makeCodedVideo } from '../helpers/framecode.ts';
import type { ExportInfo, ExportOptions, Project } from '../../shared/types.ts';
import type { ExportManager, ExportRequest, MediaRecord } from '../../server/types.ts';

const SELF = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(SELF), '../..');
const CHILD = process.env.RENDER_CHILD;
const WORK = path.join(ROOT, '.work', 'render', 'unit');
const DATA = CHILD ? (JSON.parse(CHILD) as { data: string }).data : path.join(WORK, 'data');

if (!CHILD) rmSync(WORK, { recursive: true, force: true });
mkdirSync(DATA, { recursive: true });
process.env.DATA_DIR = DATA;
const { createExportManager } = await import('../../server/render/manager.ts');
const { conformRate } = await import('../../server/media/conform.ts');

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ended = (s: string) => s === 'done' || s === 'failed' || s === 'cancelled';

function openDb(file: string): DatabaseSync {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
  return db;
}

// ---------------------------------------------------------------- child of the kill test

if (CHILD) {
  const spec = JSON.parse(CHILD) as { data: string; request?: string };
  const db = openDb(path.join(spec.data, 'db.sqlite'));
  const m = createExportManager({ db });
  m.start();
  const id = spec.request ? m.create(JSON.parse(readFileSync(spec.request, 'utf8')) as ExportRequest).id : m.list()[0].id;
  for (;;) {
    const info = m.get(id)!;
    process.stdout.write(`${JSON.stringify(info)}\n`);
    if (ended(info.status)) break;
    await sleep(60);
  }
  await m.stop();
  db.close();
} else {
  declareTests();
}

// ---------------------------------------------------------------- tests

function declareTests(): void {
  const media = path.join(WORK, 'media');
  const src = path.join(WORK, 'src');
  mkdirSync(media, { recursive: true });
  mkdirSync(src, { recursive: true });

  const db = openDb(path.join(DATA, 'db.sqlite'));
  const manager: ExportManager = createExportManager({ db });
  manager.start();

  after(async () => {
    await manager.stop();
    db.close();
    rmSync(path.join(WORK, 'data'), { recursive: true, force: true });
    rmSync(src, { recursive: true, force: true });
  });

  const ff = (...args: string[]) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { maxBuffer: 1 << 30 });

  const probe = (file: string) =>
    JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', file], { maxBuffer: 1 << 26 }).toString()) as {
      streams: Record<string, any>[];
      format: Record<string, any>;
    };

  let ids = 0;
  /** what the media store would hand to the export manager */
  function record(file: string, name = path.basename(file)): MediaRecord {
    const id = `media-${++ids}`;
    const dir = path.join(media, id);
    mkdirSync(dir, { recursive: true });
    const original = path.join(dir, `original${path.extname(file)}`);
    copyFileSync(file, original);
    const p = probe(file);
    const v = p.streams.find((s) => s.codec_type === 'video');
    const a = p.streams.find((s) => s.codec_type === 'audio');
    const image = /\.(png|jpe?g)$/.test(file);
    let video = null;
    let width: number | null = null;
    let height: number | null = null;
    let fps: number | null = null;
    if (v) {
      const [n, d] = v.r_frame_rate.split('/').map(Number);
      const rate = conformRate(n / d);
      const turned = Math.abs(Number(v.side_data_list?.find((s: any) => s.rotation !== undefined)?.rotation ?? 0)) % 180 === 90;
      width = turned ? v.height : v.width;
      height = turned ? v.width : v.height;
      fps = image ? null : rate.fps;
      video = {
        index: v.index, codec: v.codec_name, width: width!, height: height!, rate: rate.rate, fps: rate.fps,
        matrix: v.color_space === 'bt709' ? ('bt709' as const) : ('bt601' as const), fullRange: false, hdr: null,
        hasAlpha: /^(rgba|bgra|argb|abgr|yuva|ya8|ya16|gbrap|pal8)/.test(v.pix_fmt),
      };
    }
    const duration = image ? null : Number(p.format.duration);
    return {
      item: {
        id, name, type: image ? 'image' : v ? 'video' : 'audio', duration, width, height, hasAudio: !!a,
        status: 'ready', progress: 1, createdAt: new Date().toISOString(), size: statSync(file).size, fps,
      },
      dir,
      file: original,
      meta: { startTime: Number(p.format.start_time) || 0, duration, video, audio: a ? { index: a.index, codec: a.codec_name } : null },
    };
  }

  function project(over: Partial<Project> = {}): Project {
    return { id: 'p1', version: 1, name: 'Test', width: 320, height: 240, fps: 30, clips: [], audio: [], titles: [], ...over };
  }

  const clip = (id: string, mediaId: string, start: number, from: number, to: number, more: Record<string, unknown> = {}) =>
    ({ id, mediaId, start, in: from, out: to, volume: 1, fadeIn: 0, fadeOut: 0, ...more });

  /** run until the export has ended; progress must never go down on the way */
  async function finish(id: string, m: ExportManager = manager, timeout = 240000): Promise<ExportInfo> {
    const until = Date.now() + timeout;
    let last = 0;
    for (;;) {
      const info = m.get(id)!;
      assert.ok(info.progress >= last - 1e-9, `progress went down from ${last} to ${info.progress}`);
      assert.ok(info.progress >= 0 && info.progress <= 1, `progress ${info.progress}`);
      last = info.progress;
      if (ended(info.status)) return info;
      assert.ok(Date.now() < until, `export still ${info.status} at ${info.progress}`);
      await sleep(40);
    }
  }

  async function exported(p: Project, records: MediaRecord[], options: ExportOptions = {}): Promise<string> {
    const created = manager.create({ project: p, media: records, options });
    const info = await finish(created.id);
    assert.equal(info.status, 'done', info.error ?? '');
    assert.equal(info.progress, 1);
    const file = manager.file(info.id);
    assert.ok(file && file !== 'not-done');
    assert.equal(info.size, statSync(file.path).size);
    // nothing but the result stays on disk
    await sleep(100);
    assert.deepEqual(readdirSync(path.dirname(file.path)), ['output.mp4']);
    return file.path;
  }

  const frames = (file: string, w: number, h: number): Uint8Array[] => {
    const raw = ff('-i', file, '-map', '0:v:0', '-vf', `scale=${w}:${h}:flags=bicubic+accurate_rnd+full_chroma_int`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-');
    const size = w * h * 4;
    return Array.from({ length: Math.floor(raw.length / size) }, (_, i) => raw.subarray(i * size, (i + 1) * size));
  };
  const pixel = (f: Uint8Array, w: number, x: number, y: number) => [f[(y * w + x) * 4], f[(y * w + x) * 4 + 1], f[(y * w + x) * 4 + 2]];
  const difference = (a: Uint8Array, b: Uint8Array) => {
    let sum = 0;
    for (let i = 0; i < a.length; i += 4) sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
    return sum / ((a.length / 4) * 3);
  };

  /** left channel of the file's sound, as decoded by ffmpeg the way players do */
  const samples = (file: string): Float32Array => {
    const raw = ff('-i', file, '-map', '0:a:0', '-f', 'f32le', '-ac', '2', '-ar', '48000', '-');
    const all = new Float32Array(raw.buffer, raw.byteOffset, raw.length >> 2);
    const left = new Float32Array(all.length >> 1);
    for (let i = 0; i < left.length; i++) left[i] = all[i * 2];
    return left;
  };
  /** times (s) where a click starts */
  const clicks = (x: Float32Array): number[] => {
    const out: number[] = [];
    let quiet = -48000;
    for (let i = 0; i < x.length; i++) {
      if (Math.abs(x[i]) <= 0.15) continue;
      if (i - quiet > 9600) out.push(i / 48000);
      quiet = i;
    }
    return out;
  };

  /** a silent WAV with a 2 ms burst at each of the given times */
  function clickWav(file: string, seconds: number, at: number[]): void {
    const n = Math.round(seconds * 48000);
    const data = Buffer.alloc(44 + n * 4);
    data.write('RIFF', 0);
    data.writeUInt32LE(36 + n * 4, 4);
    data.write('WAVEfmt ', 8);
    data.writeUInt32LE(16, 16);
    data.writeUInt16LE(1, 20);
    data.writeUInt16LE(2, 22);
    data.writeUInt32LE(48000, 24);
    data.writeUInt32LE(48000 * 4, 28);
    data.writeUInt16LE(4, 32);
    data.writeUInt16LE(16, 34);
    data.write('data', 36);
    data.writeUInt32LE(n * 4, 40);
    for (const t of at) {
      const first = Math.round(t * 48000);
      for (let i = 0; i < 96; i++) {
        const v = (i % 12 < 6 ? 1 : -1) * 22000;
        data.writeInt16LE(v, 44 + (first + i) * 4);
        data.writeInt16LE(v, 46 + (first + i) * 4);
      }
    }
    writeFileSync(file, data);
  }

  /** ffmpeg processes working for one export */
  const processes = (id: string): { pid: number; command: string }[] =>
    execFileSync('ps', ['-A', '-o', 'pid=,command='], { maxBuffer: 1 << 26 })
      .toString()
      .split('\n')
      .filter((l) => l.includes(id) && /ffmpeg/.test(l))
      .map((l) => ({ pid: Number(l.trim().split(/\s+/)[0]), command: l }));

  let coded = '';
  let codedRecord: MediaRecord;

  test('setup: frame-coded source', { timeout: 120000 }, async () => {
    coded = path.join(src, 'coded.mp4');
    await makeCodedVideo(coded, { frames: 360 });
    codedRecord = record(coded);
    assert.equal(codedRecord.item.fps, 30);
  });

  test('cuts, trims, gaps and speed changes land on the exact source frames', { timeout: 240000 }, async () => {
    const m = codedRecord.item.id;
    const p = project({
      clips: [
        clip('a', m, 0, 1, 2),
        clip('b', m, 1, 5, 6),
        clip('c', m, 2.5, 2, 4, { speed: 2 }),
        clip('d', m, 3.5, 7, 7.5, { speed: 0.5 }),
        clip('e', m, 4.5, 0, 8, { speed: 4 }),
        clip('f', m, 6.5, 0, 9, { speed: 8 }),
      ],
    });
    const want: number[] = [];
    for (let k = 0; k < 30; k++) want.push(30 + k);
    for (let k = 0; k < 30; k++) want.push(150 + k);
    for (let k = 0; k < 15; k++) want.push(0); // the gap is black
    for (let k = 0; k < 30; k++) want.push(60 + 2 * k);
    for (let k = 0; k < 30; k++) want.push(210 + Math.floor(k / 2));
    for (let k = 0; k < 60; k++) want.push(4 * k);
    for (let k = 0; k < 34; k++) want.push(8 * k);
    const out = await exported(p, [codedRecord]);
    assert.deepEqual(decodeCodes(out), want);
    const video = probe(out).streams.find((s) => s.codec_type === 'video')!;
    assert.equal(Number(video.nb_read_frames), 229);
  });

  test('a high frame rate video that ends before its container: the end shows its last picture', { timeout: 240000 }, async () => {
    // the sound runs on for 33 ms after the picture, as it often does in Matroska and WebM;
    // the decoder only passes on every fourth picture, so the last one wanted is not there
    const file = path.join(src, 'fast.mkv');
    await makeCodedVideo(path.join(src, 'fast.mp4'), { frames: 240, rate: '120' });
    ff('-i', path.join(src, 'fast.mp4'), '-f', 'lavfi', '-i', 'sine=d=2.033:r=48000', '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'pcm_s16le', file);
    const fast = record(file);
    assert.ok(fast.item.duration! > 2.02);
    const out = await exported(project({ clips: [clip('a', fast.item.id, 0, 0, fast.item.duration!)] }), [fast]);
    assert.deepEqual(decodeCodes(out), [...Array.from({ length: 60 }, (_, i) => i * 4), 239]);
  });

  test('sound that runs on long after the picture: the last picture stays', { timeout: 240000 }, async () => {
    // 2 s of picture, 20 s of sound: the second clip begins more than 300 frames past the end,
    // and lasts over enough segments for a worker to meet that end a second time
    const file = path.join(src, 'tail.mp4');
    await makeCodedVideo(path.join(src, 'short.mp4'), { frames: 60 });
    ff('-i', path.join(src, 'short.mp4'), '-f', 'lavfi', '-i', 'sine=d=20:r=48000', '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', file);
    const tail = record(file);
    assert.ok(tail.item.duration! > 19.9);
    const out = await exported(project({ clips: [clip('a', tail.item.id, 0, 1, 17, { speed: 4 }), clip('b', tail.item.id, 4, 10, 19)] }), [tail]);
    assert.deepEqual(decodeCodes(out), [
      ...Array.from({ length: 120 }, (_, k) => Math.min(59, 30 + 4 * k)),
      ...Array.from({ length: 270 }, () => 59),
    ]);
  });

  test('the file has the promised format', { timeout: 240000 }, async () => {
    const p = project({ width: 640, height: 480, fps: 30000 / 1001, clips: [clip('a', codedRecord.item.id, 0, 0, 2.002)] });
    const out = await exported(p, [codedRecord]);
    const info = probe(out);
    const video = info.streams.find((s) => s.codec_type === 'video')!;
    const audio = info.streams.find((s) => s.codec_type === 'audio')!;
    assert.equal(video.codec_name, 'h264');
    assert.equal(video.pix_fmt, 'yuv420p');
    assert.deepEqual([video.width, video.height], [640, 480]);
    assert.equal(video.r_frame_rate, '30000/1001');
    assert.equal(video.avg_frame_rate, '30000/1001');
    assert.equal(Number(video.nb_read_frames), 60);
    assert.deepEqual([video.color_space, video.color_primaries, video.color_transfer, video.color_range], ['bt709', 'bt709', 'bt709', 'tv']);
    assert.equal(Number(video.start_time), 0);
    // no sound in the project: a silent track of the same length
    assert.equal(audio.codec_name, 'aac');
    assert.equal(audio.sample_rate, '48000');
    assert.equal(audio.channels, 2);
    assert.ok(Math.abs(Number(audio.duration) - 60 / (30000 / 1001)) < 1 / 30, `audio ${audio.duration}`);
    assert.ok(samples(out).every((v) => Math.abs(v) < 1e-4));
    assert.deepEqual(decodeCodes(out), Array.from({ length: 60 }, (_, i) => i));
    const bytes = readFileSync(out);
    assert.ok(bytes.indexOf('moov') > 0 && bytes.indexOf('moov') < bytes.indexOf('mdat'), 'faststart');
    assert.equal((manager.file(manager.list()[0].id) as { name: string }).name, 'Test.mp4');
  });

  test('height override and odd dimensions', { timeout: 240000 }, async () => {
    const clips = [clip('a', codedRecord.item.id, 0, 0, 1)];
    const smaller = probe(await exported(project({ width: 640, height: 480, clips }), [codedRecord], { height: 240, quality: 'small' }));
    const v = smaller.streams.find((s) => s.codec_type === 'video')!;
    assert.deepEqual([v.width, v.height], [320, 240]);
    const odd = await exported(project({ width: 321, height: 241, clips }), [codedRecord], { quality: 'standard' });
    const o = probe(odd).streams.find((s) => s.codec_type === 'video')!;
    assert.deepEqual([o.width, o.height, o.pix_fmt], [321, 241, 'yuv444p']);
    assert.deepEqual(decodeCodes(odd), Array.from({ length: 30 }, (_, i) => i));
  });

  test('titles and transitions appear on the right frames', { timeout: 240000 }, async () => {
    const black = path.join(src, 'black.png');
    const white = path.join(src, 'white.png');
    ff('-f', 'lavfi', '-i', 'color=c=black:s=320x240', '-frames:v', '1', black);
    ff('-f', 'lavfi', '-i', 'color=c=white:s=320x240', '-frames:v', '1', white);
    const b = record(black);
    const w = record(white);
    const p = project({
      clips: [clip('a', b.item.id, 0, 0, 2), clip('b', w.item.id, 2, 0, 1, { transition: { type: 'dissolve', duration: 0.4 } })],
      titles: [{ id: 't', text: 'MMMM', start: 0.5, end: 1.5, x: 0.5, y: 0.5, size: 0.2, color: '#ffffff' }],
    });
    const out = await exported(p, [b, w]);
    const all = frames(out, 320, 240);
    assert.equal(all.length, 90);
    const bright = all.map((f) => {
      let n = 0;
      for (let i = 0; i < f.length; i += 4) if (f[i] > 200) n++;
      return n;
    });
    for (let n = 0; n < 54; n++) {
      if (n >= 15 && n < 45) assert.ok(bright[n] > 500, `title missing on frame ${n}`);
      else assert.equal(bright[n], 0, `title visible on frame ${n}`);
    }
    // the dissolve is centred on the cut at 2 s: frames 54..65
    const level = (n: number) => pixel(all[n], 320, 10, 10)[0];
    assert.ok(level(53) < 3 && level(54) < 3, 'before the window');
    for (let n = 55; n < 66; n++) assert.ok(Math.abs(level(n) - ((n - 54) / 12) * 255) < 4, `frame ${n}: ${level(n)}`);
    assert.ok(level(66) > 252, 'after the window');
  });

  test('sound is in the right place within one frame', { timeout: 240000 }, async () => {
    const wav = path.join(src, 'clicks.wav');
    clickWav(wav, 8, [1, 3]);
    // a video with its own sound: clicks at 5.5 s of the file
    const own = path.join(src, 'own.wav');
    clickWav(own, 12, [5.5]);
    const withSound = path.join(src, 'withsound.mov');
    ff('-i', coded, '-i', own, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'pcm_s16le', '-shortest', withSound);
    const audio = record(wav);
    const video = record(withSound);
    const p = project({
      clips: [clip('v', video.item.id, 0, 5, 7)],
      audio: [
        clip('a', audio.item.id, 2, 0.5, 3.5),
        clip('fast', audio.item.id, 6, 0, 2, { speed: 2 }),
      ],
    });
    const out = await exported(p, [video, audio]);
    const found = clicks(samples(out));
    const want = [0.5, 2.5, 4.5, 6.5];
    assert.equal(found.length, want.length, `clicks at ${found.join(', ')}`);
    want.forEach((t, i) => assert.ok(Math.abs(found[i] - t) <= 1 / 30, `click ${i} at ${found[i]}, expected ${t}`));
    // the untouched ones are sample exact apart from the codec's blur
    for (const i of [0, 1, 2]) assert.ok(Math.abs(found[i] - want[i]) < 0.004, `click ${i} at ${found[i]}`);
    const info = probe(out);
    const a = info.streams.find((s) => s.codec_type === 'audio')!;
    assert.ok(Math.abs(Number(a.duration) - 7) < 1 / 30, `audio ${a.duration}`);
    assert.equal(decodeCodes(out).length, 210);
  });

  test('decoder shortcuts give the same picture as drawing from the full source', { timeout: 240000 }, async () => {
    const pattern = path.join(src, 'pattern.mp4');
    // mid tones, so that the grade below has something to change
    ff('-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30', '-vf', 'eq=contrast=0.6', '-t', '1', '-c:v', 'libx264', '-crf', '12', '-pix_fmt', 'yuv420p', pattern);
    const r = record(pattern);
    const portrait = (more: Record<string, unknown>) =>
      project({ width: 360, height: 640, clips: [clip('a', r.item.id, 0, 0, 0.5, { transform: { fit: 'cover', x: 0.7 }, ...more })] });
    // cover crop: only the visible part is decoded; a (practically) absent effect turns that off
    const cropped = frames(await exported(portrait({}), [r]), 360, 640);
    const whole = frames(await exported(portrait({ effects: { glitch: 1e-12 } }), [r]), 360, 640);
    assert.equal(cropped.length, 15);
    for (const n of [0, 7, 14]) assert.ok(difference(cropped[n], whole[n]) < 0.6, `crop: ${difference(cropped[n], whole[n])}`);
    // colour grades run inside the decoder unless an effect needs the ungraded picture
    const color = { exposure: 0.3, saturation: 0.6, contrast: 0.2, temperature: 0.4, hue: 40 };
    const inDecoder = frames(await exported(portrait({ color }), [r]), 360, 640);
    const inCompositor = frames(await exported(portrait({ color, effects: { sharpen: 1e-12 } }), [r]), 360, 640);
    for (const n of [0, 14]) assert.ok(difference(inDecoder[n], inCompositor[n]) < 1.2, `lut: ${difference(inDecoder[n], inCompositor[n])}`);
    assert.ok(difference(inDecoder[0], cropped[0]) > 8, `the grade is visible: ${difference(inDecoder[0], cropped[0])}`);
  });

  test('transparent pictures and rotated phone video', { timeout: 240000 }, async () => {
    const png = path.join(src, 'alpha.png');
    ff('-f', 'lavfi', '-i', 'color=c=red:s=320x240,format=rgba', '-vf', "geq=r=255:g=0:b=0:a='if(lt(X,100),255,if(lt(X,220),128,0))'", '-frames:v', '1', png);
    const alpha = record(png);
    assert.equal(alpha.meta.video!.hasAlpha, true);
    const out = await exported(project({ background: '#0000ff', clips: [clip('a', alpha.item.id, 0, 0, 0.5)] }), [alpha]);
    const f = frames(out, 320, 240)[3];
    const near = (x: number, want: number[]) =>
      pixel(f, 320, x, 120).forEach((v, c) => assert.ok(Math.abs(v - want[c]) < 8, `x=${x}: ${pixel(f, 320, x, 120)}`));
    near(50, [255, 0, 0]);
    near(160, [128, 0, 127]);
    near(270, [0, 0, 255]);

    const turned = path.join(src, 'turned.mp4');
    ff('-display_rotation', '90', '-i', coded, '-c', 'copy', turned);
    const phone = record(turned);
    assert.deepEqual([phone.item.width, phone.item.height], [240, 320]);
    const up = await exported(project({ width: 240, height: 320, clips: [clip('a', phone.item.id, 0, 1, 1.5)] }), [phone]);
    const got = frames(up, 240, 320);
    const reference = frames(turned, 240, 320);
    for (const n of [0, 14]) assert.ok(difference(got[n], reference[30 + n]) < 3, `rotated: ${difference(got[n], reference[30 + n])}`);
  });

  test('an empty project and a broken file fail with a readable message', { timeout: 120000 }, async () => {
    const empty = await finish(manager.create({ project: project(), media: [], options: {} }).id);
    assert.equal(empty.status, 'failed');
    assert.match(empty.error!, /empty/i);
    assert.equal(manager.file(empty.id), 'not-done');

    const broken = record(coded, 'holiday.mp4');
    writeFileSync(broken.file, Buffer.alloc(5000, 7));
    const warn = console.warn;
    const error = console.error;
    const warnings: string[] = [];
    console.warn = (...a: unknown[]) => warnings.push(a.join(' '));
    console.error = () => {};
    try {
      const failed = await finish(manager.create({ project: project({ clips: [clip('a', broken.item.id, 0, 0, 1)] }), media: [broken], options: {} }).id);
      assert.equal(failed.status, 'failed');
      assert.match(failed.error!, /holiday\.mp4/);
    } finally {
      console.warn = warn;
      console.error = error;
    }
    assert.ok(warnings.some((w) => /retrying/.test(w)), 'a failed segment is tried a second time');

    const gone = record(coded, 'gone.mp4');
    rmSync(gone.file);
    const missing = manager.create({ project: project({ clips: [clip('a', gone.item.id, 0, 0, 1)] }), media: [gone], options: {} });
    assert.equal(missing.status, 'failed');
    assert.match(missing.error!, /gone\.mp4/);
  });

  test('deleting the media right after starting the export does not matter', { timeout: 240000 }, async () => {
    const r = record(coded);
    const created = manager.create({ project: project({ clips: [clip('a', r.item.id, 0, 2, 4)] }), media: [r], options: {} });
    rmSync(r.dir, { recursive: true, force: true });
    const info = await finish(created.id);
    assert.equal(info.status, 'done', info.error ?? '');
    const file = manager.file(info.id) as { path: string };
    assert.deepEqual(decodeCodes(file.path), Array.from({ length: 60 }, (_, i) => 60 + i));
    assert.equal(manager.remove(info.id), true);
    assert.equal(manager.get(info.id), null);
  });

  test('several exports queue up, and a project of only sound or text works', { timeout: 240000 }, async () => {
    const wav = path.join(src, 'only.wav');
    clickWav(wav, 2, [1]);
    const sound = record(wav);
    const made = [
      manager.create({ project: project({ audio: [clip('a', sound.item.id, 0, 0, 2)] }), media: [sound], options: {} }),
      manager.create({ project: project({ titles: [{ id: 't', text: 'only text', start: 0.5, end: 1, x: 0.5, y: 0.5, size: 0.2, color: '#ffffff' }] }), media: [], options: {} }),
      manager.create({ project: project({ clips: [clip('a', codedRecord.item.id, 0, 0, 1)] }), media: [codedRecord], options: {} }),
      manager.create({ project: project({ clips: [clip('a', codedRecord.item.id, 0, 1, 2)] }), media: [codedRecord], options: {} }),
    ];
    assert.deepEqual(made.map((m) => m.status), ['queued', 'queued', 'queued', 'queued']);
    const done = await Promise.all(made.map((m) => finish(m.id)));
    assert.deepEqual(done.map((d) => d.status), ['done', 'done', 'done', 'done'], done.map((d) => d.error).join());
    const file = (i: number) => (manager.file(made[i].id) as { path: string }).path;
    assert.equal(decodeCodes(file(0)).length, 60);
    assert.ok(Math.abs(clicks(samples(file(0)))[0] - 1) < 0.004);
    assert.equal(decodeCodes(file(1)).length, 30);
    assert.deepEqual(decodeCodes(file(3)), Array.from({ length: 30 }, (_, i) => 30 + i));
    assert.deepEqual(manager.list().slice(0, 4).map((e) => e.id), made.map((m) => m.id).reverse());
  });

  /** a project that takes a while: 30 s of 720p with grain, coded frames running through */
  const slow = (): { p: Project; want: number[] } => {
    const m = codedRecord.item.id;
    const clips = [0, 1, 2].map((i) => clip(`c${i}`, m, i * 10, 1, 11, { effects: { grain: 0.05 } }));
    const want: number[] = [];
    for (let i = 0; i < 3; i++) for (let k = 0; k < 300; k++) want.push(30 + k);
    return { p: project({ width: 1280, height: 720, clips: clips.map((c) => ({ ...c, transform: { fit: 'stretch' as const } })) }), want };
  };

  test('cancel stops the workers and ffmpeg', { timeout: 120000 }, async () => {
    const { id } = manager.create({ project: slow().p, media: [codedRecord], options: {} });
    while (manager.get(id)!.progress < 0.04) await sleep(20);
    assert.ok(processes(id).length > 0);
    const info = manager.cancel(id);
    assert.ok(info && info !== 'ended' && info.status === 'cancelled');
    assert.equal(manager.cancel(id), 'ended');
    const t = Date.now();
    while ((processes(id).length > 0 || existsSync(path.join(DATA, 'exports', id))) && Date.now() - t < 8000) await sleep(50);
    assert.deepEqual(processes(id), []);
    assert.ok(!existsSync(path.join(DATA, 'exports', id)), 'files of the cancelled export are removed');
    assert.equal(manager.get(id)!.status, 'cancelled');
    assert.equal(manager.file(id), 'not-done');
  });

  test('a killed encoder costs one segment, not the export', { timeout: 240000 }, async () => {
    const { p, want } = slow();
    const warn = console.warn;
    const warnings: string[] = [];
    console.warn = (...a: unknown[]) => warnings.push(a.join(' '));
    try {
      const { id } = manager.create({ project: p, media: [codedRecord], options: {} });
      let victim: { pid: number } | undefined;
      while (!victim) {
        assert.ok(!ended(manager.get(id)!.status), 'finished before an encoder was seen');
        if (manager.get(id)!.progress > 0.03) victim = processes(id).find((x) => /segment-\d+\.mp4\.[^ ]*\.tmp/.test(x.command));
        await sleep(20);
      }
      process.kill(victim.pid, 'SIGKILL');
      const info = await finish(id);
      assert.equal(info.status, 'done', info.error ?? '');
      assert.ok(warnings.some((w) => /retrying/.test(w)), warnings.join('\n'));
      assert.deepEqual(decodeCodes((manager.file(id) as { path: string }).path), want);
    } finally {
      console.warn = warn;
    }
  });

  test('stop() keeps the status and start() carries on', { timeout: 240000 }, async () => {
    const { p, want } = slow();
    const own = openDb(path.join(DATA, 'db.sqlite'));
    const first = createExportManager({ db: own });
    // only one manager may work on a database at a time
    await manager.stop();
    first.start();
    const { id } = first.create({ project: p, media: [codedRecord], options: {} });
    while (first.get(id)!.progress < 0.2) await sleep(20);
    const before = first.get(id)!;
    await first.stop();
    const stopped = first.get(id)!;
    assert.equal(stopped.status, 'running');
    assert.ok(stopped.progress >= before.progress);
    assert.deepEqual(processes(id), []);
    own.close();
    manager.start();
    assert.ok(manager.get(id)!.progress >= stopped.progress, 'progress survives the restart');
    const info = await finish(id);
    assert.equal(info.status, 'done', info.error ?? '');
    assert.deepEqual(decodeCodes((manager.file(id) as { path: string }).path), want);
  });

  test('kill -9 in the middle: finished segments are reused and the film is whole', { timeout: 300000 }, async () => {
    const data = path.join(WORK, 'killed');
    mkdirSync(data, { recursive: true });
    const { p, want } = slow();
    const request = path.join(src, 'request.json');
    writeFileSync(request, JSON.stringify({ project: p, media: [codedRecord], options: {} }));

    const child = (spec: { data: string; request?: string }, watch: (info: ExportInfo) => void) => {
      const env: NodeJS.ProcessEnv = { ...process.env, RENDER_CHILD: JSON.stringify(spec) };
      delete env.NODE_TEST_CONTEXT;
      const proc = spawn(process.execPath, [SELF], { env, stdio: ['ignore', 'pipe', 'inherit'] });
      let text = '';
      proc.stdout.on('data', (d) => {
        text += d;
        const lines = text.split('\n');
        text = lines.pop()!;
        for (const line of lines) if (line.startsWith('{')) watch(JSON.parse(line) as ExportInfo);
      });
      return { proc, exit: new Promise<number | null>((r) => proc.on('close', r)) };
    };

    let id = '';
    let seen = 0;
    let work = '';
    const done = () => (existsSync(work) ? readdirSync(work).filter((n) => /^segment-\d+\.mp4$/.test(n)) : []);
    const one = child({ data, request }, (info) => {
      id = info.id;
      work = path.join(data, 'exports', id, 'work');
      seen = Math.max(seen, info.progress);
      if (info.progress > 0.3 && done().length >= 2) one.proc.kill('SIGKILL');
    });
    await one.exit;
    assert.equal(one.proc.signalCode, 'SIGKILL', 'the child was killed before it finished');
    const kept = new Map(done().map((n) => [n, statSync(path.join(work, n)).ino]));
    assert.ok(kept.size >= 2);
    // the orphaned ffmpeg processes notice that nobody is left and end by themselves
    const t = Date.now();
    while (processes(id).length > 0 && Date.now() - t < 15000) await sleep(100);
    assert.deepEqual(processes(id), []);

    let last: ExportInfo | null = null;
    let replaced = false;
    let lowest = Infinity;
    const two = child({ data }, (info) => {
      last = info;
      lowest = Math.min(lowest, info.progress);
      for (const [n, ino] of kept) {
        const file = path.join(work, n);
        try {
          if (info.status === 'running' && statSync(file).ino !== ino) replaced = true;
        } catch {
          // cleaned up after the export was finished
        }
      }
    });
    assert.equal(await two.exit, 0);
    const info = last as ExportInfo | null;
    assert.equal(info?.status, 'done', info?.error ?? '');
    assert.ok(!replaced, 'a finished segment was rendered again');
    assert.ok(lowest >= seen - 1e-9, `progress went back from ${seen} to ${lowest}`);
    const out = path.join(data, 'exports', id, 'output.mp4');
    assert.deepEqual(decodeCodes(out), want);
    assert.equal(Number(probe(out).streams[0].nb_read_frames), 900);
    rmSync(data, { recursive: true, force: true });
  });

  test('1080p30 with a title exports faster than real time without blocking the server', { timeout: 400000 }, async (t) => {
    const footage = path.join(src, 'footage.mp4');
    ff('-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=30', '-f', 'lavfi', '-i', 'sine=f=440:r=48000', '-t', '20',
      '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', footage);
    const r = record(footage);
    const p = project({
      width: 1920,
      height: 1080,
      clips: [clip('a', r.item.id, 0, 0, 20, { fadeIn: 0.5 })],
      titles: [{ id: 't', text: 'Faster than real time', start: 1, end: 18, x: 0.5, y: 0.8, size: 0.08, color: '#ffffff', stroke: { color: '#000000', width: 0.08 } }],
    });
    const delay = monitorEventLoopDelay({ resolution: 5 });
    delay.enable();
    const started = performance.now();
    const created = manager.create({ project: p, media: [r], options: {} });
    const answered = performance.now() - started;
    const info = await finish(created.id);
    const seconds = (performance.now() - started) / 1000;
    delay.disable();
    assert.equal(info.status, 'done', info.error ?? '');
    const fps = 600 / seconds;
    t.diagnostic(`1080p30 export: 600 frames in ${seconds.toFixed(1)} s = ${fps.toFixed(0)} frames per second (${(fps / 30).toFixed(1)}x real time)`);
    t.diagnostic(`create() returned after ${answered.toFixed(1)} ms; event loop delay p99 ${(delay.percentile(99) / 1e6).toFixed(1)} ms`);
    // a stopwatch says little on a machine that is already busier than it has cores
    const load = os.loadavg()[0] / os.availableParallelism();
    if (load > 1.5) t.diagnostic(`machine load is ${load.toFixed(1)}x its cores: real time is not required here`);
    assert.ok(fps > (load > 1.5 ? 10 : 30), `${fps.toFixed(1)} fps`);
    assert.ok(delay.percentile(99) / 1e6 < (load > 1.5 ? 250 : 100), 'the event loop stayed free');
    const video = probe((manager.file(created.id) as { path: string }).path).streams.find((s) => s.codec_type === 'video')!;
    assert.equal(Number(video.nb_read_frames), 600);
  });
}
