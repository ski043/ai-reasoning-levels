// The parts of the export renderer that need no server.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { compileProject, sceneAt, type MediaLookup } from '@shared/timing';
import type { MediaItem, Project } from '@shared/types';
import { chapterTime, youtubeChapters } from '../src/client/edit/srt';
import { decodeArgs, probeFile, run } from '../src/server/ffmpeg';
import { blocksOf } from '../src/server/export/decoder';
import { captionsIn, chaptersIn } from '../src/server/export/about';
import { infoText } from '../src/server/export/final';
import { FramePool } from '../src/server/export/frames';
import { load } from '../src/server/export/loaded';
import { needsOf } from '../src/server/export/needs';
import { PcmFiles } from '../src/server/export/pcm';
import { chunksOf, frameRange, outputSize, stepOf } from '../src/server/export/plan';
import type { SourceFile } from '../src/server/export/protocol';
import { plainClip, sceneKey } from '../src/server/export/shortcuts';
import { sampleRange } from '../src/server/export/snapshot';
import { ToRgba, ToYuv, yuvBytes } from '../src/server/export/yuv';
import { dir, fixtures } from './fixtures.mjs';
import { project } from './helpers/api';
import { drawInNode, nodeEnv } from './render/node';
import { media as sceneMedia, SCENES } from './render/scenes';

mkdirSync('.tmp', { recursive: true });
const temp = mkdtempSync('.tmp/export-parts-');
afterAll(() => rmSync(temp, { recursive: true, force: true }));

const made = (parts: Parameters<typeof project>[0]) => ({ id: 'p', version: 1, ...project(parts) }) as Project;
const clip = (extra: object = {}) => ({ mediaId: 'v', out: 4, ...extra });

describe('plan', () => {
  it('scales the layout to even sizes', () => {
    const wide = { width: 1920, height: 1080 };
    expect(outputSize(wide)).toEqual(wide);
    expect(outputSize(wide, 2160)).toEqual({ width: 3840, height: 2160 });
    expect(outputSize(wide, 481)).toEqual({ width: 856, height: 482 });
    expect(outputSize({ width: 1080, height: 1920 }, 640)).toEqual({ width: 360, height: 640 });
  });
  it('turns a range into whole frames and says what is wrong with it', () => {
    const p = made({ fps: 25, clips: [clip()] });
    expect(frameRange(p, undefined)).toEqual({ f0: 0, f1: 100 });
    expect(frameRange(p, { start: 1, end: 2 })).toEqual({ f0: 25, f1: 50 });
    expect(frameRange(p, { start: 1, end: 1.001 })).toEqual({ f0: 25, f1: 26 });
    expect(frameRange(p, { start: 3, end: 99 })).toEqual({ f0: 75, f1: 100 });
    expect(() => frameRange(p, { start: 5, end: 6 })).toThrow('after the end');
    expect(() => frameRange(made({}), undefined)).toThrow('This project is empty. Add something to the timeline first.');
  });
  const chunks = (p: Project, range?: { f0: number; f1: number }, step?: number) => {
    const cp = compileProject(p), media: MediaLookup = () => ({ type: 'video', duration: 1000, fps: 30, width: 1280, height: 720 }) as MediaItem;
    return chunksOf(cp, range ?? { f0: 0, f1: cp.frames }, media, step);
  };
  it('cuts any range into chunks without gaps', () => {
    for (const fps of [1, 23.976, 30, 60, 120]) {
      for (const total of [1, 2, 59, 240, 241, 5000, 200_000]) {
        const all = chunks(made({ fps }), { f0: 7, f1: 7 + total });
        expect(all[0].f0).toBe(7);
        expect(all.at(-1)!.f1).toBe(7 + total);
        all.forEach((c, i) => { expect(c.f1).toBeGreaterThan(c.f0); if (i) expect(c.f0).toBe(all[i - 1].f1); });
        expect(Math.max(...all.map((c) => c.f1 - c.f0)) / fps).toBeLessThanOrEqual(Math.max(10, 2 / fps));
      }
    }
    const steps = chunks(made({ clips: [clip({ out: 20 })] }), { f0: 5, f1: 588 }, 4);
    expect(steps.every((c) => (c.f0 - 5) % 4 === 0)).toBe(true);
  });
  it('begins chunks where something new begins, so that they find each other again after a cut', () => {
    /** Clips one after the other, each from its own place in the file. */
    const line = (parts: [from: number, length: number][]) => { let start = 0; return parts.map(([from, length], i) => { const c = { id: `x${i}`, mediaId: 'v', start, in: from, out: from + length }; start += length; return c; }); };
    const places = (clips: ReturnType<typeof line>) => new Set(chunks(made({ clips })).map(({ f0 }) => { const c = clips.findLast((x) => Math.round(x.start * 30) <= f0)!; return `${c.in} ${f0 - Math.round(c.start * 30)}`; }));
    const parts = [3, 7, 0.4, 0.3, 12, 2, 9, 30, 4].map((length, i): [number, number] => [i * 40, length]);
    const a = places(line(parts)), b = places(line([[500, 1.7], ...parts.slice(1)]));
    // Only right behind the change they may lie elsewhere.
    expect([...b].filter((x) => !a.has(x)).length).toBeLessThanOrEqual(2);
    // The second half of a clip that was split keeps the places of the whole one.
    const whole = [clip({ out: 60 })], halves = [clip({ out: 21.5 }), clip({ start: 21.5, in: 21.5, out: 60 })];
    const [c, d] = [whole, halves].map((clips) => chunks(made({ clips })).map((x) => x.f0));
    expect(d.filter((x) => !c.includes(x))).toEqual([645]);
    expect(c.filter((x) => !d.includes(x))).toEqual([]);
  });
  it('makes GIFs smaller and slower than the video, and not too long', () => {
    expect(outputSize({ width: 1920, height: 1080 }, undefined, 'gif')).toEqual({ width: 854, height: 480 });
    expect(outputSize({ width: 640, height: 360 }, undefined, 'gif')).toEqual({ width: 640, height: 360 });
    expect(outputSize({ width: 1920, height: 1080 }, 720, 'gif')).toEqual({ width: 1280, height: 720 });
    expect([1, 12, 15, 23.976, 25, 29.97, 30, 50, 60, 120].map((fps) => stepOf('gif', { f0: 0, f1: 1 }, fps))).toEqual([1, 1, 1, 2, 2, 2, 2, 4, 4, 8]);
    expect(stepOf('mp4', { f0: 0, f1: 1e6 }, 60)).toBe(1);
    expect(stepOf('gif', { f0: 30, f1: 1830 }, 30)).toBe(2);
    expect(() => stepOf('gif', { f0: 0, f1: 1801 }, 30)).toThrow('A GIF can be at most 60 seconds long. Choose a shorter part.');
  });
  it('gives the sound the length of the picture', () => {
    expect(sampleRange({ f0: 30, f1: 330 }, 30)).toEqual({ from: 48_000, count: 480_000 });
    const parts = [{ f0: 0, f1: 101 }, { f0: 101, f1: 5000 }].map((r) => sampleRange(r, 29.97));
    expect(parts[0].from + parts[0].count).toBe(parts[1].from);
    expect(parts[1].from + parts[1].count).toBe(Math.round((5000 * 48_000 * 1001) / 30_000));
  });
  it('keeps the chapters of the exported part', () => {
    const markers = [{ id: 'a', t: 0, name: 'One', chapter: true }, { id: 'b', t: 5, name: 'no chapter' }, { id: 'c', t: 8, name: 'Two', chapter: true }, { id: 'd', t: 20, name: 'Three', chapter: true }];
    expect(chaptersIn(markers, { f0: 0, f1: 900 }, 30)).toEqual([{ t: 0, name: 'One' }, { t: 8, name: 'Two' }, { t: 20, name: 'Three' }]);
    expect(chaptersIn(markers, { f0: 300, f1: 450 }, 30)).toEqual([{ t: 0, name: 'Two' }]);
    expect(chaptersIn(undefined, { f0: 0, f1: 30 }, 30)).toEqual([]);
    expect(chaptersIn([{ id: 'a', t: 1, name: ' ', chapter: true }], { f0: 0, f1: 60 }, 30)).toEqual([{ t: 1, name: 'Chapter' }]);
  });
  it('writes the same chapters into the file as into the description', () => {
    const inFile = (chapters: { t: number; name: string }[]) => [...infoText('T', chapters, 200).matchAll(/START=(\d+)\nEND=(\d+)\ntitle=(.*)/g)].map(([, from, to, name]) => [Number(from) / 1000, Number(to) / 1000, name]);
    const both = (chapters: { t: number; name: string }[]) => {
      const { list } = youtubeChapters({ markers: chapters.map((c, i) => ({ id: String(i), chapter: true, ...c })) }, 200), file = inFile(chapters);
      expect(file.map(([from, , name]) => `${chapterTime(from as number)} ${name}`)).toEqual(list.map((c) => `${chapterTime(c.t)} ${c.name}`));
      return file;
    };
    expect(both([{ t: 13, name: 'The water' }, { t: 62.2, name: 'The grinder' }])).toEqual([[0, 13, 'Intro'], [13, 62.2, 'The water'], [62.2, 200, 'The grinder']]);
    // As good as at the start.
    expect(both([{ t: 0.4, name: 'Hello' }, { t: 20, name: 'More' }])).toEqual([[0, 20, 'Hello'], [20, 200, 'More']]);
    expect(both([{ t: 0, name: 'Hello' }])).toEqual([[0, 200, 'Hello']]);
    expect(both([])).toEqual([]);
  });
  it('keeps the captions of the exported part, also hidden ones', () => {
    const { titles } = made({ titles: [
      { start: 5, end: 7, text: 'late', caption: true, track: 1 }, { start: 0, end: 3, text: 'early', caption: true }, { start: 1, end: 2, text: 'no caption' },
      { start: 3, end: 5, text: 'off', caption: true, disabled: true }, { start: 7, end: 9, text: ' ', caption: true }, { start: 9, end: 12, text: 'last', caption: true },
    ] });
    expect(captionsIn(titles, { f0: 0, f1: 360 }, 30)).toEqual([{ start: 0, end: 3, text: 'early' }, { start: 5, end: 7, text: 'late' }, { start: 9, end: 12, text: 'last' }]);
    expect(captionsIn(titles, { f0: 60, f1: 180 }, 30)).toEqual([{ start: 0, end: 1, text: 'early' }, { start: 3, end: 4, text: 'late' }]);
  });
});

describe('colour conversion', () => {
  /** BT.709 as it is written down, without any shortcuts. */
  function reference(r: number, g: number, b: number) {
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return [16 + (219 * y) / 255, 128 + (224 * (b - y)) / 1.8556 / 255, 128 + (224 * (r - y)) / 1.5748 / 255];
  }
  it('is exact to one step for flat colours, both ways', () => {
    for (const [r, g, b] of [[0, 0, 0], [255, 255, 255], [255, 0, 0], [0, 255, 0], [0, 0, 255], [128, 128, 128], [200, 30, 90], [12, 240, 199]]) {
      const w = 32, h = 18, rgba = new Uint8Array(w * h * 4), yuv = Buffer.alloc(yuvBytes(w, h));
      for (let i = 0; i < rgba.length; i += 4) rgba.set([r, g, b, 255], i);
      new ToYuv(w, h).run(rgba, yuv);
      const [y, u, v] = reference(r, g, b);
      for (const at of [0, w * h - 1]) expect(Math.abs(yuv[at] - y)).toBeLessThanOrEqual(1);
      expect(Math.abs(yuv[w * h + 3] - u)).toBeLessThanOrEqual(1);
      expect(Math.abs(yuv[(w * h * 5) / 4 + 3] - v)).toBeLessThanOrEqual(1);
      const back = new ToRgba(w, h).run(yuv);
      for (const at of [0, 4 * (w * h - 1)]) [r, g, b, 255].forEach((want, i) => expect(Math.abs(back[at + i] - want)).toBeLessThanOrEqual(2));
    }
  });
  it('agrees with ffmpeg on a real picture of any size', async () => {
    fixtures(['landscape.mp4']);
    for (const [w, h] of [[1920, 1080], [642, 362], [321, 181]]) {
      const pixels = async (format: string) => (await run('ffmpeg', ['-v', 'error', '-ss', '2', '-i', dir + 'landscape.mp4', '-frames:v', '1', '-vf', `scale=${w}:${h}:flags=bicubic+accurate_rnd+full_chroma_int+full_chroma_inp:in_color_matrix=bt709:out_color_matrix=bt709,format=${format}`, '-f', 'rawvideo', 'pipe:1'])).stdout;
      const mine = new ToRgba(w, h).run(await pixels('yuv420p')), theirs = await pixels('rgba');
      let sum = 0;
      for (let i = 0; i < mine.length; i++) sum += Math.abs(mine[i] - theirs[i]);
      expect(mine.length).toBe(theirs.length);
      // Only the edges between strong colours differ, where ffmpeg keeps chroma that a 4:2:0 picture does not have.
      expect(sum / mine.length).toBeLessThan(2.5);
    }
  });
});

describe('decoding', () => {
  it('picks single frames out of a file and always comes to an end', async () => {
    fixtures(['landscape.mp4']);
    const file = dir + 'landscape.mp4', video = (await probeFile(file)).video!;
    const bytes = async (pick: number[]) => {
      const r = await run('ffmpeg', [...decodeArgs(file, video, { from: 100, count: pick.at(-1)! + 1, pick, rate: 30, width: 16, height: 16, format: 'yuv420p', tables: temp }), '-pix_fmt', 'gray', '-f', 'rawvideo', 'pipe:1'], { timeout: 30_000 });
      return [r.code, r.stdout.length / 256];
    };
    expect(await bytes([0, 1, 4, 5, 9])).toEqual([0, 5]);
    expect(await bytes([200, 250, 300, 400])).toEqual([0, 4]);
    // Far more terms than an ffmpeg expression may be deep.
    expect(await bytes(Array.from({ length: 170 }, (_, i) => i + (i >> 2)))).toEqual([0, 170]);
  });
  it('cuts backward runs into blocks that begin at keyframes', () => {
    const video = { fps: 30, alpha: false, keyframes: [0, 2, 4, 6, 8] } as never, width: number = 3840, height = 2160;
    const frames = Array.from({ length: 200 }, (_, i) => 219 - i), blocks = blocksOf({ frames, video, width, height });
    expect(blocks.map((b) => [...b].reverse()).flat()).toEqual(frames);
    expect(Math.max(...blocks.map((b) => b.length * yuvBytes(width, height)))).toBeLessThanOrEqual(160e6);
    const small = blocksOf({ frames, video, width: 320, height: 180 });
    expect(small).toHaveLength(1);
  });
  it('goes on with one decoder where starting again would be more work', () => {
    const item = { id: 'v', type: 'video', name: 'v', width: 1280, height: 720, duration: 60, fps: 30, hasAudio: false } as MediaItem;
    const source = { video: { fps: 30, alpha: false, keyframes: [0, 8, 9, 20] } } as SourceFile['source'];
    const needs = (...parts: [number, number, object?][]) => {
      let t = 0;
      const clips = parts.map(([from, to, extra]) => { const c = clip({ start: t, in: from, out: to, ...extra }); t += to - from; return c; });
      const p = load({ project: made({ clips }), media: { v: { item, source, path: '' } }, width: 1280, height: 720, tables: '' });
      return needsOf(p, Array.from({ length: p.cp.frames }, (_, n) => sceneAt(p.cp, n, p.media)));
    };
    const keys = (...parts: Parameters<typeof needs>) => needs(...parts).map((n) => n.keys.join('+'));
    // No keyframe in the gap, or only just after its beginning.
    expect(keys([1, 2], [3, 4], [7, 9.5])).toEqual(['c1+c2+c3']);
    // Nine seconds would be decoded for nothing.
    expect(keys([10, 11], [21, 22])).toEqual(['c1', 'c2']);
    expect(keys([3, 4], [1, 2])).toEqual(['c1', 'c2']);
    expect(keys([1, 2], [3, 4, { reverse: true }], [5, 6])).toEqual(['c1+c3', 'c2']);
    // The two sides of a transition are on screen together.
    expect(keys([1, 3], [4, 6, { transition: { type: 'dissolve', duration: 1 } }])).toEqual(['c1', 'c2']);
    const [one] = needs([1, 2], [3, 4]);
    expect([one.first, one.last, one.frames.get(29), one.frames.get(30)]).toEqual([0, 59, [59], [90]]);
  });
  it('uses buffers again and keeps them while somebody needs them', () => {
    const pool = new FramePool(1000), a = pool.take(400);
    a.keep();
    a.drop();
    expect(pool.take(400).bytes).not.toBe(a.bytes);
    a.drop();
    expect(pool.take(400).bytes).toBe(a.bytes);
  });
  it('reads decoded sound across pages and past both ends', () => {
    const samples = Int16Array.from({ length: 200_000 * 2 }, (_, i) => (i >> 1) % 30_000 * (i & 1 ? -1 : 1));
    writeFileSync(join(temp, 'a.pcm'), samples);
    const pcm = new PcmFiles({ a: join(temp, 'a.pcm') });
    for (const [start, count] of [[0, 256], [65_500, 100], [60_000, 140_000]]) expect([...pcm.get('a', start, count)!]).toEqual([...samples.subarray(start * 2, (start + count) * 2)]);
    expect([...pcm.get('a', -2, 4)!]).toEqual([0, 0, 0, 0, ...samples.subarray(0, 4)]);
    expect([...pcm.get('a', 199_999, 3)!]).toEqual([...samples.subarray(-2), 0, 0, 0, 0]);
    expect(pcm.get('b', 0, 10)).toBeNull();
    pcm.close();
  });
});

describe('frames that are not drawn', () => {
  it('have the same key only when they look the same', () => {
    const W = 192, H = 108, wrong: string[] = [];
    // Photos instead of videos: otherwise the source frame alone would make almost every key different.
    const media: MediaLookup = (id) => { const m = sceneMedia(id); return m && { ...m, type: 'image', duration: null, fps: null }; };
    const env = { ...nodeEnv, media };
    let same = 0;
    for (const scene of SCENES) {
      const cp = compileProject(scene.project), n = scene.frame;
      const key = sceneKey(sceneAt(cp, n, media), cp, media);
      if (key === null || key !== sceneKey(sceneAt(cp, n + 1, media), cp, media)) continue;
      same++;
      const [a, b] = [n, n + 1].map((frame) => drawInNode({ ...scene, frame }, W, H, env).data());
      if (Buffer.compare(a, b)) wrong.push(scene.name);
    }
    expect(wrong).toEqual([]);
    expect(same).toBeGreaterThan(20);
  });
  it('are recognised when a clip fills the picture and nothing changes it', () => {
    const v = { id: 'v', type: 'video', width: 1920, height: 1080, duration: 60, fps: 30, hasAudio: true } as MediaItem;
    const size = { width: 1280, height: 720 };
    const isPlain = (parts: Parameters<typeof project>[0], n = 45, item = v) => {
      const cp = compileProject(made(parts)), media = () => item;
      return plainClip(sceneAt(cp, n, media), cp, size, media) !== null;
    };
    for (const same of [{}, { volume: 0.5, pan: 0.3, speed: 2 }, { reverse: true }, { fadeIn: 1 }, { opacity: 1, scale: 1, flipX: false }, { keyframes: { volume: [{ t: 0, v: 1 }] } }]) expect(isPlain({ clips: [clip(same)] }), JSON.stringify(same)).toBe(true);
    for (const other of [{ opacity: 0.9 }, { scale: 1.1 }, { x: 0.4 }, { fadeIn: 3 }, { flipX: true }, { look: { id: 'golden-400', amount: 0.5 } }, { color: { exposure: 5 } }, { effects: [{ id: 'e', type: 'grain' }] }, { mask: { type: 'circle' } }, { keyframes: { scale: [{ t: 0, v: 1 }, { t: 1, v: 2 }] } }, { unknown: 1 }]) expect(isPlain({ clips: [clip(other)] }), JSON.stringify(other)).toBe(false);
    expect(isPlain({ clips: [clip()], titles: [{ start: 0, end: 4 }] })).toBe(false);
    expect(isPlain({ clips: [clip()], titles: [{ start: 3, end: 4 }] })).toBe(true);
    expect(isPlain({ clips: [clip()] }, 45, { ...v, width: 1080, height: 1920 })).toBe(false);
    expect(isPlain({ clips: [clip()] }, 45, { ...v, alpha: true } as MediaItem)).toBe(false);
    expect(isPlain({ clips: [clip()] }, 45, { ...v, type: 'image' })).toBe(false);
  });
});

