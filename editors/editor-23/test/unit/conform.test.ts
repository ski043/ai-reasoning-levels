import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { codesFromRgba, decodeCodes, makeCodedVideo } from '../helpers/framecode.ts';
import type { MediaMeta } from '../../server/media/conform.ts';

mkdirSync(path.join(import.meta.dirname, '../../.work'), { recursive: true });
const dir = mkdtempSync(path.join(import.meta.dirname, '../../.work/conform-'));
// the HDR table is cached under DATA_DIR, which must not be the real data folder
process.env.DATA_DIR = path.join(dir, 'data');
const { conformRate, pcmArgs, proxyArgs, rgbaDecodeArgs } = await import('../../server/media/conform.ts');
const f = (n: string) => path.join(dir, n);
const ff = (args: string[]) => execFileSync('ffmpeg', args, { maxBuffer: 1 << 30 });
const startTime = (file: string) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=start_time', '-of', 'csv=p=0', file]).toString()) || 0;

function meta(file: string, fps: number): MediaMeta {
  const r = conformRate(fps);
  return {
    startTime: startTime(file), duration: null, audio: null,
    video: { index: 0, codec: 'h264', width: 320, height: 240, rate: r.rate, fps: r.fps, matrix: 'bt601', fullRange: false, hdr: null, hasAlpha: false },
  };
}

function decode(file: string, m: MediaMeta, startFrame: number, frames?: number) {
  return codesFromRgba(ff(rgbaDecodeArgs(file, m, { startFrame, width: 320, height: 240, frames })), 320, 240);
}

function checkSeeks(file: string, m: MediaMeta) {
  const full = decode(file, m, 0);
  for (const i of [1, 2, 17, 44, 45, 46, 61, 90, full.length - 6]) {
    assert.deepEqual(decode(file, m, i, 5), full.slice(i, i + 5), `seek to frame ${i}`);
  }
  return full;
}

test('constant rate: grid frame n is source frame n', async () => {
  await makeCodedVideo(f('a.mp4'), { frames: 120 });
  const full = checkSeeks(f('a.mp4'), meta(f('a.mp4'), 30));
  assert.equal(full.length, 120);
  assert.ok(full.every((v, i) => v === i), 'identity mapping');
});

test('29.97 fps source', async () => {
  await makeCodedVideo(f('n.mp4'), { frames: 150, rate: '30000/1001' });
  const full = checkSeeks(f('n.mp4'), meta(f('n.mp4'), 30000 / 1001));
  assert.ok(full.every((v, i) => v === i));
});

test('variable frame rate with dropped frames', async () => {
  await makeCodedVideo(f('b.mp4'), { frames: 150 });
  ff(['-v', 'error', '-y', '-i', f('b.mp4'), '-vf', "select='not(eq(mod(n\\,5)\\,3))*not(between(n\\,60\\,75))'", '-fps_mode', 'vfr', '-c:v', 'libx264', '-bf', '2', f('v.mp4')]);
  const full = checkSeeks(f('v.mp4'), meta(f('v.mp4'), 30));
  assert.equal(full[10], 10);
  assert.ok(full[13] === 12 || full[13] === 14, 'a gap holds a neighbour frame');
  assert.equal(full[70], 59, 'a long gap holds the last frame before it');
});

test('millisecond timebase (webm style) keeps every frame', async () => {
  await makeCodedVideo(f('c.mp4'), { frames: 120 });
  ff(['-v', 'error', '-y', '-i', f('c.mp4'), '-c', 'copy', f('c.mkv')]);
  const full = checkSeeks(f('c.mkv'), meta(f('c.mkv'), 30));
  assert.ok(full.every((v, i) => v === i), full.slice(0, 12).join(' '));
});

test('container that does not start at zero', async () => {
  await makeCodedVideo(f('d.mp4'), { frames: 120 });
  ff(['-v', 'error', '-y', '-i', f('d.mp4'), '-c', 'copy', '-output_ts_offset', '1.4', '-muxpreload', '0', '-muxdelay', '0', f('d.ts')]);
  const full = checkSeeks(f('d.ts'), meta(f('d.ts'), 30));
  assert.ok(full.every((v, i) => v === i), full.slice(0, 12).join(' '));
});

test('proxy holds the same frames as the export decode', async () => {
  await makeCodedVideo(f('e.mp4'), { frames: 100 });
  ff(['-v', 'error', '-y', '-i', f('e.mp4'), '-vf', "select='not(eq(mod(n\\,4)\\,1))'", '-fps_mode', 'vfr', '-c:v', 'libx264', f('ev.mp4')]);
  const m = meta(f('ev.mp4'), 30);
  ff(proxyArgs(f('ev.mp4'), m, f('proxy.mp4')));
  assert.deepEqual(decodeCodes(f('proxy.mp4')), decode(f('ev.mp4'), m, 0));
  const tags = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=color_range,color_space,color_transfer,color_primaries', '-of', 'default=nw=1:nk=1', f('proxy.mp4')]).toString().trim().split('\n');
  assert.deepEqual(tags, ['tv', 'bt709', 'bt709', 'bt709']);
});

test('hdr source decodes to sensible sdr', async () => {
  ff(['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x808080:s=320x240:d=1:r=30', '-vf', 'format=yuv420p10le', '-c:v', 'libx265', '-x265-params', 'log-level=error', '-color_trc', 'arib-std-b67', '-color_primaries', 'bt2020', '-colorspace', 'bt2020nc', f('hlg.mp4')]);
  const m = meta(f('hlg.mp4'), 30);
  m.video!.hdr = 'hlg';
  m.video!.matrix = 'bt2020';
  const px = ff(rgbaDecodeArgs(f('hlg.mp4'), m, { startFrame: 0, width: 320, height: 240, frames: 1 }));
  assert.ok(px[0] > 90 && px[0] < 220 && Math.abs(px[0] - px[1]) < 8, `mid grey, got ${px[0]},${px[1]},${px[2]}`);
});

test('audio that starts late is padded so sample 0 is time 0', async () => {
  await makeCodedVideo(f('g.mp4'), { frames: 90 });
  ff(['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=440:d=2:r=48000', '-c:a', 'aac', f('tone.m4a')]);
  ff(['-v', 'error', '-y', '-i', f('g.mp4'), '-itsoffset', '0.5', '-i', f('tone.m4a'), '-map', '0:v', '-map', '1:a', '-c', 'copy', f('late.mp4')]);
  const m = meta(f('late.mp4'), 30);
  m.audio = { index: 1, codec: 'aac' };
  ff(pcmArgs(f('late.mp4'), m, f('late.pcm')));
  const pcm = readFileSync(f('late.pcm'));
  let first = 0;
  while (first * 4 < pcm.length && Math.abs(pcm.readInt16LE(first * 4)) < 500) first++;
  assert.ok(Math.abs(first / 48000 - 0.5) < 0.04, `sound starts at ${first / 48000}`);
});

test.after(() => rmSync(dir, { recursive: true, force: true }));

test('a screen recording with still periods: every picture of every moving stretch is shown once', async () => {
  const { frameTiming } = await import('../../server/media/rate.ts');
  let seed = 4;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  // sixty times: a second in which little moves, then twenty pictures at 30 a second, each
  // stretch on a grid of its own, stamps a few milliseconds early or late
  const t: number[] = [];
  const moving: number[] = [];
  let at = 0;
  for (let stretch = 0; stretch < 60; stretch++) {
    t.push(at, at + 0.3 + random() * 0.2);
    at += 1 + random() / 30;
    for (let i = 0; i < 20; i++) {
      moving.push(t.length);
      t.push(at + i / 30 + (random() - 0.5) * 0.006);
    }
    at += 20 / 30;
  }
  const stamps = t.map((v) => Math.round(v * 1000) / 1000);
  await makeCodedVideo(f('s0.mp4'), { frames: stamps.length });
  // give each frame its stamp: a tree of choices, as ffmpeg's expressions nest only so deep
  const pick = (from: number, to: number): string =>
    to - from === 1 ? String(stamps[from]) : `if(lt(N\\,${(from + to) >> 1})\\,${pick(from, (from + to) >> 1)}\\,${pick((from + to) >> 1, to)})`;
  ff(['-v', 'error', '-y', '-i', f('s0.mp4'), '-vf', `settb=1/1000,setpts=(${pick(0, stamps.length)})/TB`, '-fps_mode', 'passthrough', '-enc_time_base', '1/1000', '-c:v', 'libx264', f('s.mkv')]);

  const average = (stamps.length - 1) / (stamps.at(-1)! - stamps[0]);
  const timing = frameTiming(stamps, average, 0);
  assert.ok(Math.abs(timing.fps - 30) < 0.05, `read as ${timing.fps}`);
  const m = meta(f('s.mkv'), timing.fps);
  Object.assign(m.video!, { rate: timing.rate, fps: timing.fps, shift: timing.shift });
  const shown = new Map<number, number>();
  for (const code of decode(f('s.mkv'), m, 0)) shown.set(code, (shown.get(code) ?? 0) + 1);
  // the last picture of a stretch is held until the next one, so it may be there twice
  const wrong = moving.filter((i, n) => (n % 20 === 19 ? !shown.get(i) : shown.get(i) !== 1));
  assert.deepEqual(wrong, [], `${wrong.length} of ${moving.length} pictures missing or shown twice; ${timing.shift.length} stretches of the grid`);
});
