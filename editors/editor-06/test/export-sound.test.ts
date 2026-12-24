// The sound of finished exports: where it starts, how loud it is, and that it fits the picture.
import { readdirSync, rmSync, statSync, truncateSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { run } from '../src/server/ffmpeg';
import { project } from './helpers/api';
import { damageSound } from './helpers/damage';
import { clip, exporter, framesOf, infoOf, loudest, soundOf, tone } from './helpers/exports';
import { startServer, type TestServer } from './helpers/server';

let server: TestServer, e: ReturnType<typeof exporter>;
beforeAll(async () => { server = await startServer(); e = exporter(server.url); });
afterAll(async () => { e.clean(); await server.stop(); });

/** What a tone of 0.25 becomes when ffmpeg spreads it over two channels. */
const LEVEL = 0.25 * Math.SQRT1_2;
/** First sample from `from` on that is louder than `level`, in seconds. */
const onset = (s: Float32Array, from: number, level: number) => { for (let i = Math.round(from * 48_000); i < s.length; i++) if (Math.abs(s[i]) > level) return i / 48_000; return Infinity; };

/** From, to and seed. After each of these ffmpeg's AAC decoder is silent up to the end, plays noise or gives up, unless it never sees the damage. */
const DAMAGE = [[-1, 1, 22], [-1, 9, 1], [-1, 9, 14], [3, 9, 1], [3, 9, 17]] as const;

describe.concurrent('exported sound', () => {
  it('starts, ends and mixes as the timeline says', async () => {
    const [l, s, mono, song] = await Promise.all(['landscape.mp4', 'small25.mp4', 'mono.wav', 'song.mp3'].map((n) => e.media(n)));
    const file = await e.file({
      clips: [clip(l, 0, 2, 4), clip(s, 2, 1, 3, { volume: 0.5 }), clip(l, 5, 0, 2, { muted: true })],
      audio: [clip(mono, 5, 0, 2, { volume: 0.4, pan: -1 }), clip(song, 5.5, 3, 4.5, { fadeOut: 1 })],
    });
    const left = await soundOf(file), right = await soundOf(file, 1);
    expect(tone(left, 440, 0.2, 1.8)).toBeCloseTo(LEVEL, 1.7);
    expect(tone(left, 660, 2.2, 3.8)).toBeCloseTo(LEVEL / 2, 1.7);
    expect(tone(left, 440, 2.2, 3.8)).toBeLessThan(0.002);
    // Encoders spread a hard edge by a few milliseconds.
    expect(loudest(left, 4.03, 4.97)).toBeLessThan(0.002);
    expect(Math.abs(onset(left, 4.5, 0.03) - 5)).toBeLessThan(0.01);
    expect(tone(left, 440, 5.2, 6.8)).toBeGreaterThan(0.19);
    expect(tone(right, 440, 5.2, 6.8)).toBeLessThan(0.01);
    // The MP3 itself is a little quieter than what it was made from.
    expect(tone(right, 220, 5.6, 5.9)).toBeCloseTo(0.237, 2);
    expect(tone(right, 220, 6.45, 6.55)).toBeCloseTo(0.237 / 2, 2);
  });

  it('is together with the picture to the sample', async () => {
    // A white flash and a click at 2 s in the source, and a separate click over a flash made by a cut.
    const source = join(e.folder, 'flash.mp4');
    await run('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', "color=black:s=640x360:r=30:d=5,format=yuv420p,geq=lum='if(eq(N,60)+eq(N,110),235,16)':cb=128:cr=128", '-f', 'lavfi', '-i', "aevalsrc='if(eq(n,96000)+eq(n,176000),0.9,0)':s=48000:d=5", '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'pcm_s16le', '-f', 'mov', source]);
    const m = await e.upload(source);
    for (const [fps, start] of [[30, 0], [29.97, 0], [25, 1]]) {
      // The first 1.5 s are cut off, so the flash comes at 0.5 s, and at 10 s in a later chunk.
      const clips = [clip(m, start, 1.5, 5), clip(m, 10, 2, 5)], file = await e.file({ fps, width: 640, height: 360, clips }), f = await framesOf(file, 32, 18), s = await soundOf(file);
      for (const at of [start + 0.5, 10]) {
        const rate = fps === 29.97 ? 30_000 / 1001 : fps;
        const lit = Array.from({ length: f.count }, (_, n) => n).find((n) => n >= Math.round(at * rate) - 5 && f.light(n) > 120)!;
        const click = Array.from(s.subarray(Math.round((at - 0.1) * 48_000), Math.round((at + 0.1) * 48_000)), Math.abs);
        const peak = (Math.round((at - 0.1) * 48_000) + click.indexOf(Math.max(...click))) / 48_000;
        expect([fps, at, Math.abs(peak - at) < 0.0002]).toEqual([fps, at, true]);
        expect([fps, at, Math.abs(lit / rate - at) <= 1.01 / rate]).toEqual([fps, at, true]);
      }
      const i = await infoOf(file);
      expect(Math.abs(i.audio - i.video)).toBeLessThan(1 / 47_000);
    }
  });

  it('is silent when there is none, and black when there is only sound', async () => {
    const [silent, photo, wav] = await Promise.all(['silent.mp4', 'photo.jpg', 'tone.wav'].map((n) => e.media(n)));
    const quiet = await e.file({ clips: [clip(silent, 0, 0, 2), clip(photo, 2, 0, 1)] }), i = await infoOf(quiet);
    expect([i.frames, i.audio]).toEqual([90, 3]);
    expect(loudest(await soundOf(quiet), 0, 3)).toBe(0);
    const dark = await e.file({ audio: [clip(wav, 1, 0, 3)] }), f = await framesOf(dark, 32, 18);
    expect([f.count, f.light(0), f.light(119)]).toEqual([120, 0, 0]);
    expect(tone(await soundOf(dark), 440, 1.1, 3.9)).toBeCloseTo(LEVEL, 2);
  });

  it('of a part is the same as in the whole', async () => {
    const wav = await e.media('voice.m4a'), p = { audio: [clip(wav, 0, 0, 12, { audioFx: { preset: 'voice' } })] };
    const [whole, part] = await Promise.all([e.file(p).then(soundOf), e.file(p, { range: { start: 6, end: 9 } }).then(soundOf)]);
    for (const [a, b] of [[0.05, 1], [1, 2], [2, 2.9]]) expect(Math.abs(loudest(whole, 6 + a, 6 + b) - loudest(part, a, b))).toBeLessThan(0.03);
  });

  it('is in its place again after damage, up to the end', async () => {
    // 440 Hz, and 1000 Hz from 12 s on.
    const whole = join(e.folder, 'interview.mp4');
    await run('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=10:d=16', '-f', 'lavfi', '-i', "aevalsrc='0.25*sin(2*PI*if(lt(t,12),440,1000)*t)':s=48000:d=16,aformat=channel_layouts=stereo", '-c:v', 'libx264', '-c:a', 'aac', '-b:a', '160k', whole]);
    const exported = async (file: string) => soundOf(await e.file({ fps: 10, width: 320, height: 180, clips: [clip(await e.upload(file), 0, 0, 16)] }));
    const want = await exported(whole);
    for (const x of [tone(want, 440, 9, 11.9), tone(want, 1000, 12.1, 15.9)]) expect(x).toBeCloseTo(LEVEL, 2);
    for (const [from, to, seed] of DAMAGE) {
      const got = await exported(damageSound(whole, join(e.folder, `damaged-${from}-${to}-${seed}.mp4`), from, to, seed)), at = `${from} to ${to} with ${seed}`;
      expect(got.length, at).toBe(want.length);
      expect(loudest(got.map((x, i) => x - want[i]), to + 0.2, 16), at).toBeLessThan(0.02);
      expect(loudest(got, Math.max(0, from) + 0.2, to - 0.2), at).toBeLessThan(0.02);
    }
  });

  it('that cannot be read is named in the message', async () => {
    const m = await e.upload('test/.fixtures/tone.wav', 'Interview.wav'), folder = join(server.dataDir, 'media', m.id);
    await e.prepared(m.id);
    for (const name of readdirSync(folder)) if (statSync(join(folder, name)).isFile()) truncateSync(join(folder, name), 0);
    for (const name of readdirSync(folder)) if (/pcm|peaks/.test(name)) rmSync(join(folder, name));
    const p = await e.create(project({ audio: [clip(m, 0, 0, 2)] })), j = await e.export(p.id);
    expect([j.status, j.error]).toEqual(['failed', 'The sound of Interview.wav cannot be read. Mute or replace it, then export again.']);
  });
});
