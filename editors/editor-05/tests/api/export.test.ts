import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import type { MediaItem, Project } from '../../shared/model/types.ts';
import { App } from '../lib/app.ts';
import { average, facts, grayFrames, level, onsets, readCode, rgbFrames, samples, tool } from '../lib/look.ts';

/** Finished videos are opened again and compared with what the project says. */

const app = new App();
const out = (name: string) => path.join(app.dataDir, 'test-output', name);
const files: Record<string, MediaItem> = {};

before(async () => {
  await app.start();
  mkdirSync(path.join(app.dataDir, 'test-output'));
  const names = ['coded30.mp4', 'coded25.mp4', 'coded60.mp4', 'coded2997.mov', 'landscape.mp4', 'phone.mov', 'photo.jpg', 'logo.png', 'beeps.wav', 'music.mp3', 'alpha.webm', 'silent60.mp4', 'broken-tail.mp4', 'variable.mp4', 'square.webm', 'old.avi', 'broadcast.ts', 'hlg.mov'];
  await Promise.all(names.map(async (name) => { files[name] = await app.upload(name); }));
});
after(() => app.stop());

const clip = (file: string, id: string, start: number, from: number, to: number, more = {}) => ({ id, mediaId: files[file].id, start, in: from, out: to, volume: 1, fadeIn: 0, fadeOut: 0, ...more });

describe('exports', { concurrency: 4 }, () => {
  test('cuts between files of different frame rates hit the exact picture', async () => {
    const cuts = [['coded30.mp4', 0, 1.5, 3.5], ['coded25.mp4', 2, 0.4, 2.4], ['coded60.mp4', 4, 1, 2.5], ['coded2997.mov', 5.5, 2, 4], ['coded30.mp4', 8.5, 0, 1]] as const;
    const file = await app.render({ clips: cuts.map(([f, at, a, b], i) => clip(f, `c${i}`, at, a, b)) }, out('cuts.mp4'));
    const info = await facts(file);
    assert.deepEqual([info.video!.codec, info.video!.width, info.video!.height, info.video!.rate, info.video!.pixels], ['h264', 640, 360, '30/1', 'yuv420p']);
    assert.deepEqual([info.audio!.codec, info.audio!.rate, info.audio!.channels], ['aac', 48000, 2]);
    assert.equal(info.video!.frames, 285);
    info.video!.times.forEach((t, i) => assert.ok(Math.abs(t - i / 30) < 2e-5, `picture ${i} at ${t}`));
    assert.ok(Math.abs(info.duration - 9.5) < 0.03, `duration ${info.duration}`);
    const { frames } = await grayFrames(file, 640, 360);
    frames.forEach((f, k) => {
      const t = k / 30;
      const cut = cuts.find(([, at, a, b]) => t >= at - 1e-6 && t < at + (b - a) - 1e-6);
      if (!cut) {
        assert.ok(average(f) < 18, `picture ${k} must be black`);
        return;
      }
      const m = files[cut[0]].details!;
      const wanted = Math.floor((t - cut[1] + cut[2]) * (m.fpsNum! / m.fpsDen!) + 1e-3);
      assert.equal(readCode(f, 640, 360), wanted, `picture ${k} of ${cut[0]}`);
    });
  });

  test('sound stays in sync with the picture', async () => {
    // The beeps mark every full second of the file.
    const file = await app.render({ clips: [clip('coded30.mp4', 'a', 0, 0.5, 3.5), clip('coded30.mp4', 'b', 3.25, 5.75, 7.75)], audio: [clip('beeps.wav', 'c', 6.4, 0, 2)] }, out('sync.mp4'));
    const x = await samples(file);
    const starts = onsets(x, 0.03);
    const wanted = [0.5, 1.5, 2.5, 3.5, 4.5, 6.4, 7.4];
    assert.equal(starts.length, wanted.length, starts.join(' '));
    starts.forEach((t, i) => assert.ok(Math.abs(t - wanted[i]) < 0.006, `beep at ${t}, wanted ${wanted[i]}`));
  });

  test('a scene is heard by another recording, without a break where the camera changes', async () => {
    // The beeps are half a second later in the other file. The second part shows another camera, but the same recording goes on.
    const sound = (shift: number) => ({ sound: { mediaId: files['beeps.wav'].id, shift } });
    const file = await app.render({ clips: [clip('coded30.mp4', 'a', 0, 1, 3, sound(0.5)), clip('coded25.mp4', 'b', 2, 2, 4.7, sound(1.5)), clip('silent60.mp4', 'c', 4.7, 0, 1.3, { ...sound(6.2), volume: 0.5 })] }, out('heard.mp4'));
    const x = await samples(file);
    const starts = onsets(x, 0.03);
    const wanted = [0.5, 1.5, 2.5, 3.5, 4.5, 5.5];
    assert.equal(starts.length, wanted.length, starts.join(' '));
    starts.forEach((t, i) => assert.ok(Math.abs(t - wanted[i]) < 0.006, `beep at ${t}, wanted ${wanted[i]}`));
    assert.ok(Math.abs(level(x, 5.5, 5.55) / level(x, 0.5, 0.55) - 0.5) < 0.03);
    const { frames } = await grayFrames(file, 640, 360);
    assert.deepEqual([readCode(frames[0], 640, 360), readCode(frames[60], 640, 360)], [30, 50]);
  });

  test('volume, fades and gaps', async () => {
    const file = await app.render({
      width: 320, height: 180,
      clips: [clip('landscape.mp4', 'a', 1, 0, 4, { fadeIn: 1, fadeOut: 2, volume: 0 })],
      audio: [clip('music.mp3', 'm', 0, 2, 8, { volume: 0.5 })],
    }, out('fades.mp4'));
    const { frames } = await rgbFrames(file, 32, 18);
    assert.equal(frames.length, 180);
    const light = frames.map((f) => average(f));
    assert.ok(light[10] < 2 && light[29] < 2 && light[160] < 2, 'gaps are black');
    const full = light[75];
    assert.ok(Math.abs(light[45] / full - 0.5) < 0.08, `half way in: ${light[45] / full}`);
    assert.ok(Math.abs(light[120] / full - 0.5) < 0.08, `half way out: ${light[120] / full}`);
    const x = await samples(file);
    const source = await samples(path.join(process.env.TEST_MEDIA ?? 'tests/.media', 'music.mp3'));
    const ratio = level(x, 1, 5) / level(source, 3, 7);
    assert.ok(Math.abs(ratio - 0.5) < 0.02, `volume ${ratio}`);
  });

  test('titles appear at their time and place', async () => {
    const file = await app.render({
      titles: [
        { id: 't1', text: 'HELLO', start: 0.5, end: 1.5, x: 0.5, y: 0.25, size: 0.2, color: '#ffffff' },
        { id: 't2', text: 'BYE', start: 1, end: 2, x: 0.25, y: 0.75, size: 0.1, color: '#ff0000' },
      ],
    }, out('titles.mp4'));
    const { frames } = await rgbFrames(file, 640, 360);
    assert.equal(frames.length, 60);
    const ink = (f: Buffer, test: (r: number, g: number, b: number) => boolean) => {
      let n = 0; let l = 640; let r = 0; let t = 360; let b = 0;
      for (let y = 0; y < 360; y++) for (let x = 0; x < 640; x++) {
        const i = (y * 640 + x) * 3;
        if (!test(f[i], f[i + 1], f[i + 2])) continue;
        n++; l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y);
      }
      return { n, cx: (l + r + 1) / 2 / 640, cy: (t + b + 1) / 2 / 360, h: (b - t + 1) / 360 };
    };
    const white = (r: number, g: number, b: number) => r > 150 && g > 150 && b > 150;
    const red = (r: number, g: number, b: number) => r > 120 && g < 80 && b < 80;
    assert.equal(ink(frames[14], white).n, 0);
    const hello = ink(frames[15], white);
    assert.ok(hello.n > 500 && Math.abs(hello.cx - 0.5) < 0.01 && Math.abs(hello.cy - 0.25) < 0.02, JSON.stringify(hello));
    assert.ok(hello.h > 0.12 && hello.h < 0.2, `height ${hello.h}`);
    assert.ok(ink(frames[44], white).n > 500);
    assert.equal(ink(frames[45], white).n, 0);
    assert.equal(ink(frames[29], red).n, 0);
    const bye = ink(frames[30], red);
    assert.ok(bye.n > 60 && Math.abs(bye.cx - 0.25) < 0.01 && Math.abs(bye.cy - 0.75) < 0.02, JSON.stringify(bye));
    assert.ok(ink(frames[59], red).n > 60);
  });

  test('clips that do not fill the picture are centred on black', async () => {
    const file = await app.render({ width: 640, height: 360, clips: [clip('phone.mov', 'p', 0, 0, 1), clip('photo.jpg', 'i', 1, 0, 1)] }, out('centre.mp4'));
    const { frames } = await rgbFrames(file, 640, 360);
    const column = (f: Buffer, x: number) => { let s = 0; for (let y = 0; y < 360; y++) s += f[(y * 640 + x) * 3] + f[(y * 640 + x) * 3 + 1] + f[(y * 640 + x) * 3 + 2]; return s / 360 / 3; };
    // 1080x1920 becomes 202.5 pixels wide, 4000x3000 becomes 480.
    const [phone, photo] = [frames[10], frames[45]];
    assert.ok(column(phone, 215) < 3 && column(phone, 424) < 3 && column(phone, 222) > 30 && column(phone, 417) > 30);
    assert.ok(column(photo, 77) < 3 && column(photo, 562) < 3 && column(photo, 83) > 20 && column(photo, 556) > 20);
  });

  test('odd sizes, other rates and only sound', async () => {
    const [odd, film, sound] = await Promise.all([
      app.render({ width: 333, height: 251, fps: 24, clips: [clip('landscape.mp4', 'a', 0, 0, 1)] }, out('odd.mp4')),
      app.render({ width: 720, height: 1280, fps: 29.97, clips: [clip('coded2997.mov', 'a', 0, 0, 2)] }, out('film.mp4')),
      app.render({ audio: [clip('beeps.wav', 'b', 1, 0, 2)] }, out('sound.mp4')),
    ]);
    const [a, b, c] = await Promise.all([facts(odd), facts(film), facts(sound)]);
    assert.deepEqual([a.video!.width, a.video!.height, a.video!.rate, a.video!.frames], [333, 251, '24/1', 24]);
    assert.deepEqual([b.video!.width, b.video!.height, b.video!.rate, b.video!.frames], [720, 1280, '30000/1001', 60]);
    b.video!.times.forEach((t, i) => assert.ok(Math.abs(t - (i * 1001) / 30000) < 2e-5));
    assert.deepEqual([c.video!.frames, c.audio!.codec], [90, 'aac']);
  });

  test('damaged and unusual files still export', async () => {
    const file = await app.render({
      width: 320, height: 180,
      clips: ['broken-tail.mp4', 'variable.mp4', 'square.webm', 'old.avi', 'broadcast.ts', 'hlg.mov', 'silent60.mp4', 'alpha.webm'].map((name, i) => clip(name, `c${i}`, i, Math.max(0, files[name].duration! - 1), files[name].duration!)),
    }, out('zoo.mp4'));
    const info = await facts(file);
    assert.ok(Math.abs(info.video!.frames - 240) <= 1);
    const { frames } = await rgbFrames(file, 32, 18);
    for (let i = 0; i < 8; i++) for (const k of [3, 15, 26]) assert.ok(average(frames[i * 30 + k]) > 12, `second ${i} is not black`);
  });

  test('extensions are part of the video', async () => {
    const project: Partial<Project> = {
      width: 640, height: 360,
      clips: [clip('coded30.mp4', 'a', 0, 0, 2), clip('coded30.mp4', 'b', 2, 4, 6, { transition: { type: 'dissolve', duration: 1 }, speed: 2, reverse: true })],
      overlays: [{ ...clip('logo.png', 'o', 0.5, 0, 1), x: 0.85, y: 0.15, scale: 0.3, lane: 1 }],
      shapes: [{ id: 's', kind: 'rect', start: 0, end: 1, x: 0.1, y: 0.9, w: 0.1, h: 0.1, fill: '#00ff00' }],
      background: '#000000',
    };
    const file = await app.render(project, out('more.mp4'));
    const { frames } = await rgbFrames(file, 640, 360);
    assert.equal(frames.length, 90);
    const at = (f: Buffer, x: number, y: number) => [...f.subarray((y * 640 + x) * 3, (y * 640 + x) * 3 + 3)];
    const [r, g, b] = at(frames[10], 64, 324);
    assert.ok(g > 200 && r < 60 && b < 60, 'the green shape');
    assert.ok(average(Buffer.from(at(frames[40], 64, 324))) < 60, 'the shape is gone');
    // Played backwards at double speed: 6 s - 2 * 0.75 s at the end.
    const gray = await grayFrames(file, 640, 360);
    assert.equal(readCode(gray.frames[82], 640, 360), Math.ceil((6 - 2 * (82 / 30 - 2)) * 30 - 1e-3) - 1);
  });

  test('other formats', async () => {
    const project = { width: 320, height: 180, clips: [clip('landscape.mp4', 'a', 0, 0, 2)], markers: [{ id: 'm', t: 0, name: 'Intro', chapter: true }, { id: 'n', t: 1, name: 'Part = 2', chapter: true }] };
    const [mp3, wav, gif, hevc, prores, big, part] = await Promise.all([
      app.render(project, out('x.mp3'), { format: 'mp3' }), app.render(project, out('x.wav'), { format: 'wav' }), app.render(project, out('x.gif'), { format: 'gif' }),
      app.render(project, out('hevc.mp4'), { format: 'hevc', quality: 'draft' }), app.render(project, out('x.mov'), { format: 'prores' }), app.render(project, out('big.mp4'), { height: 720 }),
      app.render(project, out('part.mp4'), { range: { from: 0.5, to: 1.5 } }),
    ].map((p) => p.then(facts)));
    assert.equal(mp3.audio!.codec, 'mp3');
    assert.equal(wav.audio!.codec, 'pcm_s16le');
    assert.ok(Math.abs(wav.duration - 2) < 0.001);
    assert.equal(gif.video!.codec, 'gif');
    assert.deepEqual([hevc.video!.codec, hevc.video!.frames], ['hevc', 60]);
    assert.deepEqual([prores.video!.codec, prores.video!.frames, prores.audio!.codec], ['prores', 60, 'pcm_s24le']);
    assert.deepEqual([big.video!.width, big.video!.height], [1280, 720]);
    assert.equal(part.video!.frames, 30);
  });

  test('colours are those of the file, for pictures and for videos with and without a label', async () => {
    const bars = [[200, 30, 30], [30, 200, 30], [30, 30, 200], [128, 128, 128]];
    const hex = bars.map((c) => `0x${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`);
    const draw = (w: number, h: number) => `color=black:s=${w}x${h}:d=1:r=25,format=gbrp${hex.map((c, i) => `,drawbox=x=${(i * w) / 4}:y=0:w=${w / 4}:h=${h}:color=${c}:t=fill`).join('')}`;
    const make = (name: string, w: number, h: number, args: string[]) => tool('ffmpeg', ['-y', '-f', 'lavfi', '-i', draw(w, h), ...args, out(name)]);
    await Promise.all([
      make('bars.png', 640, 360, ['-frames:v', '1', '-pix_fmt', 'rgb24']),
      make('bars-hd.mp4', 1280, 720, ['-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv', '-c:v', 'libx264', '-crf', '4']),
      make('bars-full.mp4', 1280, 720, ['-vf', 'scale=out_color_matrix=bt709:out_range=pc,format=yuvj420p,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=pc', '-c:v', 'libx264', '-crf', '4']),
      make('bars-sd.mp4', 640, 360, ['-vf', 'scale=out_color_matrix=bt601:out_range=tv,format=yuv420p,setparams=colorspace=unknown:color_primaries=unknown:color_trc=unknown', '-c:v', 'libx264', '-crf', '4']),
    ]);
    const names = ['bars.png', 'bars-hd.mp4', 'bars-full.mp4', 'bars-sd.mp4'];
    const sent = await Promise.all(names.map((name) => app.upload(out(name))));
    const file = await app.render({ width: 640, height: 360, clips: sent.map((m, i) => ({ id: `c${i}`, mediaId: m.id, start: i, in: 0, out: 1, volume: 1, fadeIn: 0, fadeOut: 0 })) }, out('bars.mp4'));
    const { frames, width, height } = await rgbFrames(file, 64, 36);
    names.forEach((name, i) => bars.forEach((wanted, bar) => {
      const at = ((height / 2) * width + bar * 16 + 8) * 3;
      const got = [...frames[i * 30 + 15].subarray(at, at + 3)];
      assert.ok(got.every((v, c) => Math.abs(v - wanted[c]) <= 4), `${name}, bar ${bar}: ${got} instead of ${wanted}`);
    }));
  });
});
