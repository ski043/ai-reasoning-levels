// Decoding through server/media/conform.ts: the preview proxy (read from the start) and the
// export (read from where it is needed) must give the same pictures, and sound stays at the
// time its own stamps say.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { codesFromRgba, makeCodedVideo } from '../helpers/framecode.ts';
import type { MediaMeta } from '../../server/media/conform.ts';

mkdirSync(path.join(import.meta.dirname, '../../.work'), { recursive: true });
const dir = mkdtempSync(path.join(import.meta.dirname, '../../.work/decode-'));
process.env.DATA_DIR = path.join(dir, 'data');
const { pcmArgs, rgbaDecodeArgs } = await import('../../server/media/conform.ts');
after(() => rmSync(dir, { recursive: true, force: true }));
const f = (n: string) => path.join(dir, n);
const ff = (args: string[]) => execFileSync('ffmpeg', args, { maxBuffer: 1 << 30 });

test('a picture half way between two steps is the same wherever the decode starts', async () => {
  await makeCodedVideo(f('a.mp4'), { frames: 90 });
  // whole milliseconds, as in a browser recording; every seventh picture just before half way
  const stamps = Array.from({ length: 90 }, (_, i) => Math.round(((i + (i % 7 === 3 ? 0.49 : 0)) / 30) * 1000) / 1000);
  writeFileSync(f('stamps.txt'), `settb=1/1000,setpts=(${stamps.reduceRight((rest, s, i) => `if(eq(N\\,${i})\\,${s * 1000}\\,${rest})`, '0')})`);
  ff(['-v', 'error', '-y', '-i', f('a.mp4'), '-/filter:v', f('stamps.txt'), '-fps_mode', 'passthrough', '-enc_time_base', '1/1000', '-c:v', 'libx264', f('a.mkv')]);
  const meta: MediaMeta = {
    startTime: 0, duration: 3, audio: null,
    video: { index: 0, codec: 'h264', width: 320, height: 240, rate: '30', fps: 30, matrix: 'bt601', fullRange: false, hdr: null, hasAlpha: false },
  };
  const decode = (startFrame: number, frames?: number) => codesFromRgba(ff(rgbaDecodeArgs(f('a.mkv'), meta, { startFrame, width: 320, height: 240, frames })), 320, 240);
  const full = decode(0);
  for (let s = 1; s < 40; s++) assert.deepEqual(decode(s, 6), full.slice(s, s + 6), `decode from step ${s}`);
});

test('holes in the sound are filled: what comes after stays with its picture', () => {
  // a click every half second, with 43 ms of sound lost three times on the way
  const rate = 48000;
  const wav = Buffer.alloc(44 + rate * 5 * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(wav.length - 44, 40);
  const clicks = Array.from({ length: 9 }, (_, i) => 0.25 + i * 0.5);
  for (const t of clicks) for (let i = 0; i < 400; i++) wav.writeInt16LE(i % 24 < 12 ? 20000 : -20000, 44 + (Math.round(t * rate) + i) * 2);
  writeFileSync(f('clicks.wav'), wav);
  ff(['-v', 'error', '-y', '-i', f('clicks.wav'), '-af', "asetnsamples=n=960:p=0,aselect='not(between(t,1,1.03)+between(t,2,2.03)+between(t,3,3.03))'", '-c:a', 'pcm_s16le', f('holes.mka')]);
  const meta: MediaMeta = { startTime: 0, duration: 5, video: null, audio: { index: 0, codec: 'pcm_s16le', channels: 1 } };
  ff(pcmArgs(f('holes.mka'), meta, f('holes.pcm')));
  const pcm = readFileSync(f('holes.pcm'));
  const found: number[] = [];
  for (let i = 0, quiet = -rate; i < pcm.length / 4; i++) {
    if (Math.abs(pcm.readInt16LE(i * 4)) < 5000) continue;
    if (i - quiet > rate / 10) found.push(i / rate);
    quiet = i;
  }
  assert.equal(found.length, clicks.length);
  for (const [i, t] of clicks.entries()) assert.ok(Math.abs(found[i] - t) < 0.002, `click at ${t} s is at ${found[i].toFixed(3)} s`);
});
