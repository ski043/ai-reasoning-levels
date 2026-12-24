// Preview segments, filmstrips and sound data, checked frame by frame and sample by sample over HTTP.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { gopFrames, mediaFrames, segmentCount, segmentFrames, stripCount, stripFrameWidth } from '@shared/segments';
import { sourceFrameIndex } from '@shared/timing';
import { dir, fixtures } from './fixtures.mjs';
import { api, until } from './helpers/api';
import { codesIn, nalsPerFrame, sourceCodes } from './helpers/frames';
import { newDataDir, startServer, type TestServer } from './helpers/server';

fixtures();
let server: TestServer, a: ReturnType<typeof api>;
const scratch = newDataDir();
beforeAll(async () => { server = await startServer(); a = api(server.url); mkdirSync(scratch, { recursive: true }); });
afterAll(() => server.stop());

const bytes = async (path: string) => {
  const r = await fetch(server.url + path);
  if (r.status !== 200) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  return Buffer.from(await r.arrayBuffer());
};
/** Barcode test video as in fixtures.mjs, for rates that are not among the fixtures. */
function barcodeFile(name: string, rate: number, seconds: number, codec: string[]): string {
  const path = join(scratch, name);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=s=640x360:r=${rate}:d=${seconds},format=yuv420p,geq=lum='if(gt(Y,H/2),if(mod(floor(N/pow(2,floor(X*16/W))),2),235,16),lum(X,Y))':cb='if(gt(Y,H/4),128,cb(X,Y))':cr='if(gt(Y,H/4),128,cr(X,Y))'`, ...codec, path]);
  return path;
}

/** Every segment of a file in both codecs, compared with the source decoded in one go. */
async function checkSegments(path: string) {
  const item = await a.upload(path);
  const fps = item.previewFps!, per = segmentFrames(fps), total = mediaFrames(item.duration!, fps), count = segmentCount(item.duration!, fps);
  const want = await sourceCodes(path, fps, total);
  expect(want.length).toBe(total);
  await Promise.all((['h264', 'mjpeg'] as const).flatMap((codec) => Array.from({ length: count }, async (_, n) => {
    const data = await bytes(`/api/media/${item.id}/preview/${codec}/${n}`);
    const file = join(scratch, `${item.id}-${n}.${codec}`);
    writeFileSync(file, data);
    expect(await codesIn(file), `${codec} segment ${n}`).toEqual(want.slice(n * per, (n + 1) * per));
    if (codec === 'mjpeg') return;
    const frames = nalsPerFrame(data);
    expect(frames.length).toBe(Math.min(per, total - n * per));
    frames.forEach((nals, i) => {
      const key = i % gopFrames(fps) === 0;
      expect([nals.includes(7), nals.includes(8), nals.includes(5), nals.includes(1)], `frame ${i} of segment ${n}`).toEqual([key, key, key, !key]);
    });
  })));
  expect((await a.get(`/api/media/${item.id}/preview/h264/${count}`)).status).toBe(404);
  return { item, want };
}

describe.concurrent('segments hold exactly the right frames', () => {
  for (const name of ['landscape.mp4', 'small25.mp4', 'film23976.mov', 'sixty.mp4', 'silent.mp4', 'web.webm', 'surround.mkv']) {
    it(name, async () => {
      const { want } = await checkSegments(dir + name);
      const last = Math.max(...want);
      expect(want).toEqual(want.map((_, i) => Math.min(i, last)));
      expect(want.length - 1 - last).toBeLessThanOrEqual(1);
    });
  }
  it('vfr.mp4 repeats the frame that stays on screen', async () => {
    const { want } = await checkSegments(dir + 'vfr.mp4');
    expect([want[59], want[60], want[149], want[150]]).toEqual([59, 59, 59, 150]);
  });
  it('late-video.mp4 shows the first picture until the video begins', async () => {
    const { want } = await checkSegments(dir + 'late-video.mp4');
    expect([want[0], want[14], want[15], want[16], want.at(-1)]).toEqual([0, 0, 0, 1, 119]);
  });
  it('camera.ts keeps its offset and holds the last picture until the sound ends', async () => {
    const { want, item } = await checkSegments(dir + 'camera.ts');
    expect(item.duration).toBeGreaterThan(5.1);
    expect(want.slice(-3)).toEqual([179, 179, 179]);
  });
  it('cut-off.mp4 has every segment up to its end', async () => { await checkSegments(dir + 'cut-off.mp4'); });
  it('halves 120 frames per second', async () => {
    const { item, want } = await checkSegments(barcodeFile('fast.mp4', 120, 3, ['-c:v', 'libx264', '-crf', '18']));
    expect([item.fps, item.previewFps]).toEqual([120, 60]);
    want.forEach((code, i) => expect(Math.abs(code - 2 * i)).toBeLessThanOrEqual(1));
  });
  it('odd rates and old formats', async () => {
    await checkSegments(barcodeFile('old.avi', 12.5, 5, ['-c:v', 'mpeg4', '-q:v', '3', '-bf', '2']));
    await checkSegments(barcodeFile('disc.mpg', 25, 5, ['-c:v', 'mpeg2video', '-q:v', '3', '-g', '15', '-bf', '2']));
    await checkSegments(barcodeFile('open-gop.mkv', 30, 5, ['-c:v', 'libx264', '-x264-params', 'keyint=48:open-gop=1', '-bf', '3']));
  });
  it('recordings as FLV, whose picture starts a little after the sound', async () => {
    // Seeking to the first keyframe of such a file finds the second one, or nothing at all.
    for (const [rate, keyframes] of [[30, 250], [60, 120]]) {
      const plain = barcodeFile('plain.mp4', rate, 7, ['-c:v', 'libx264', '-crf', '18', '-g', String(keyframes)]), path = join(scratch, `recording${rate}.flv`);
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', plain, '-f', 'lavfi', '-i', 'sine=440:d=7', '-c:v', 'copy', '-c:a', 'aac', path]);
      const { item, want } = await checkSegments(path);
      expect(item).toMatchObject({ type: 'video', width: 640, height: 360, hasAudio: true });
      expect([want[0], want[rate] >= rate - 2, new Set(want).size >= 7 * rate - 2]).toEqual([0, true, true]);
    }
  });
  it('sound longer than the picture: the last picture stays', async () => {
    const path = join(scratch, 'long-sound.mp4');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', dir + 'silent.mp4', '-f', 'lavfi', '-i', 'sine=440:d=11', '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', path]);
    const { want } = await checkSegments(path);
    expect(want.length).toBeGreaterThanOrEqual(330);
    expect(new Set(want.slice(150))).toEqual(new Set([149]));
  });
  it('a file whose second half is damaged', async () => {
    const path = join(scratch, 'damaged.mp4');
    const data = readFileSync(dir + 'landscape.mp4');
    const mdat = data.indexOf('mdat'), moov = data.indexOf('moov');
    const end = moov > mdat ? moov : data.length;
    data.fill(0, mdat + Math.floor((end - mdat) * 0.6), end - 8);
    writeFileSync(path, data);
    const { want, item } = await checkSegments(path);
    expect(item.duration).toBeCloseTo(12, 1);
    expect(want.slice(0, 200)).toEqual(Array.from({ length: 200 }, (_, i) => i));
    expect(new Set(want.slice(240)).size).toBe(1);
  });
});

describe('colours and sizes', () => {
  const info = (file: string) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', file]).toString()).streams[0];
  it('phone video in HDR and upright becomes BT.709 in the size people see', async () => {
    const hdr = await a.upload(dir + 'hlg4k.mov'), phone = await a.upload(dir + 'phone-portrait.mov');
    expect(hdr).toMatchObject({ width: 3840, height: 2160, hdr: true });
    expect(phone).toMatchObject({ width: 1080, height: 1920, hdr: false });
    for (const [item, w, h] of [[hdr, 1280, 720], [phone, 720, 1280]] as const) {
      const file = join(scratch, `${item.id}.h264`);
      writeFileSync(file, await bytes(`/api/media/${item.id}/preview/h264/0`));
      expect(info(file)).toMatchObject({ width: w, height: h, profile: 'High', pix_fmt: 'yuv420p', color_range: 'tv', color_space: 'bt709', color_transfer: 'bt709', color_primaries: 'bt709', has_b_frames: 0 });
    }
  });
  it('transparent video has its transparency below the picture', async () => {
    const item = await a.upload(dir + 'alpha.webm');
    expect(item.alpha).toBe(true);
    const file = join(scratch, `${item.id}.h264`);
    writeFileSync(file, await bytes(`/api/media/${item.id}/preview/h264/0`));
    expect(info(file)).toMatchObject({ width: 400, height: 800 });
    const px = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
    const at = (x: number, y: number) => [...px.subarray((y * 400 + x) * 3, (y * 400 + x) * 3 + 3)].map((v) => Math.round(v / 32));
    expect([at(200, 200), at(200, 600), at(20, 420)]).toEqual([[8, 0, 0], [8, 8, 8], [0, 0, 0]]);
  });
  it('red stays red in every kind of preview', async () => {
    const item = await a.prepared((await a.upload(dir + 'red.mp4')).id);
    for (const [path, ext] of [['preview/h264/1', 'h264'], ['preview/mjpeg/1', 'mjpeg'], ['poster', 'jpg'], ['strips/0', 'jpg']]) {
      const file = join(scratch, `${item.id}.${ext}`);
      writeFileSync(file, await bytes(`/api/media/${item.id}/${path}`));
      const [r, g, b] = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', 'crop=8:8:20:20', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
      // The file does not say which matrix it uses, so a little green is right.
      expect(r, path).toBeGreaterThan(245); expect(g, path).toBeLessThan(30); expect(b, path).toBeLessThan(12);
    }
  });
});

describe('filmstrips', () => {
  it('show one frame per second', async () => {
    const item = await a.upload(dir + 'landscape.mp4');
    const width = stripFrameWidth(1920, 1080);
    expect(stripCount(item.duration!)).toBe(2);
    for (const n of [0, 1]) {
      const file = join(scratch, `strip${n}.jpg`);
      writeFileSync(file, await bytes(`/api/media/${item.id}/strips/${n}`));
      const gray = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
      expect(gray.length).toBe(width * 10 * 90);
      const seen = Array.from({ length: 10 }, (_, i) => { let code = 0; for (let b = 0; b < 16; b++) if (gray[68 * width * 10 + i * width + Math.floor((b + 0.5) * width / 16)] > 128) code |= 1 << b; return code; });
      expect(seen).toEqual(Array.from({ length: 10 }, (_, i) => (n * 10 + i < 12 ? sourceFrameIndex(n * 10 + i, 30) : 0)));
    }
    expect((await a.get(`/api/media/${item.id}/strips/2`)).status).toBe(404);
  });
  it('of very wide and very tall videos stay within what a JPEG can hold', async () => {
    for (const [w, h] of [[4000, 40], [8000, 40], [40, 4000]]) {
      const path = join(scratch, `${w}x${h}.mp4`);
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=s=${w}x${h}:r=10:d=3`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', path]);
      const item = await a.prepared((await a.upload(path)).id), file = join(scratch, `strip-${w}.jpg`);
      expect(item.derived.video, path).toBe('ready');
      writeFileSync(file, await bytes(`/api/media/${item.id}/strips/0`));
      const { width, height } = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', file]).toString()).streams[0];
      expect([width, height]).toEqual([stripFrameWidth(w, h) * 10, 90]);
      expect(width).toBeLessThanOrEqual(65_500);
    }
  });
});

describe('sound data', () => {
  it('has a sample for every moment and measures loudness', async () => {
    const names = ['mono.wav', 'song.mp3', 'surround.mkv', 'cut-off.mp4', 'camera.ts'];
    const items = await Promise.all(names.map(async (n) => a.prepared((await a.upload(dir + n)).id)));
    for (const item of items) {
      const pcm = await bytes(`/api/media/${item.id}/audio`), peaks = await bytes(`/api/media/${item.id}/peaks`);
      expect(pcm.length, item.name).toBe(Math.ceil(item.duration! * 48_000) * 4);
      expect(peaks.length, item.name).toBe(Math.ceil(Math.ceil(item.duration! * 48_000) / 480) * 2);
      expect(item.loudness, item.name).toBeLessThan(-5);
    }
    // A 0.5 sine on both sides: -3.01 - 6.02 + 3.01 and a little less from the weighting filter at 440 Hz.
    expect(items[0].loudness).toBeCloseTo(-6.7, 1);
    expect(items[0].peak).toBeCloseTo(0.5, 2);
    const peaks = await bytes(`/api/media/${items[0].id}/peaks`);
    expect(peaks[100]).toBe(128);
    expect(Math.abs(peaks[101] - 255 * 0.5 * Math.SQRT1_2)).toBeLessThan(2);
  });
  it('picture and sound of a transport stream stay together', async () => {
    // The picture starts 21 ms after the sound in this file.
    const path = join(scratch, 'late.ts');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-itsoffset', '0.4', '-f', 'lavfi', '-i', "aevalsrc='0.5*sin(2*PI*440*t)*gte(t,1)':d=3:s=48000", '-i', dir + 'silent.mp4', '-map', '1:v', '-map', '0:a', '-c:v', 'copy', '-c:a', 'aac', '-f', 'mpegts', path]);
    const item = await a.prepared((await a.upload(path)).id);
    const pcm = await bytes(`/api/media/${item.id}/audio`);
    const s = new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.length));
    const onset = s.findIndex((v) => Math.abs(v) > 3000) / 2 / 48_000;
    expect(onset).toBeGreaterThan(1.37); expect(onset).toBeLessThan(1.43);
  });
});

describe('the queue', () => {
  it('shares one job between many viewers and answers what is asked for first', async () => {
    const path = join(scratch, 'long.mp4');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-stream_loop', '9', '-i', dir + 'landscape.mp4', '-c', 'copy', path]);
    const item = await a.upload(path);
    const last = segmentCount(item.duration!, 30) - 2;
    const all = await Promise.all(Array.from({ length: 20 }, () => bytes(`/api/media/${item.id}/preview/h264/${last}`)));
    expect(new Set(all.map((b) => b.length)).size).toBe(1);
    const { body } = await a.get(`/api/media/${item.id}`);
    expect(body.derived.progress).toBeLessThan(1);
    // Viewers that leave at once do no harm.
    await Promise.all(Array.from({ length: 30 }, async (_, i) => {
      const stop = new AbortController();
      const r = fetch(`${server.url}/api/media/${item.id}/preview/mjpeg/${i}`, { signal: stop.signal }).then((x) => x.arrayBuffer());
      setTimeout(() => stop.abort(), 5 * i);
      await expect(r).rejects.toThrow();
    }));
    expect((await bytes(`/api/media/${item.id}/preview/mjpeg/29`)).length).toBeGreaterThan(1000);
    const done = await a.prepared(item.id);
    expect(done.derived).toEqual({ audio: 'ready', video: 'ready', progress: 1 });
  });

  it('goes on after a kill -9 and makes missing files again', async () => {
    const s = await startServer();
    const b = api(s.url);
    const item = await b.upload(join(scratch, 'long.mp4'));
    await until(async () => ((await b.get(`/api/media/${item.id}`)).body.derived.progress > 0.2 ? true : undefined));
    await s.kill();
    const again = await s.restart();
    const c = api(again.url);
    const before = (await c.get(`/api/media/${item.id}`)).body;
    expect(before.derived.progress).toBeGreaterThan(0.1);
    await c.prepared(item.id);
    execFileSync('rm', ['-r', join(s.dataDir, 'media', item.id, 'h264'), join(s.dataDir, 'media', item.id, 'audio.pcm'), join(s.dataDir, 'media', item.id, 'poster.jpg')]);
    expect((await c.get(`/api/media/${item.id}/preview/h264/3`)).status).toBe(200);
    expect((await c.get(`/api/media/${item.id}/poster`)).status).toBe(200);
    expect((await c.get(`/api/media/${item.id}/audio`)).status).toBe(409);
    await until(async () => ((await c.get(`/api/media/${item.id}/audio`)).status === 200 ? true : undefined));
    const third = await again.restart();
    await until(async () => { const { derived } = (await api(third.url).get(`/api/media/${item.id}`)).body; return derived.video === 'ready' && derived.progress === 1 ? true : undefined; });
    expect((await api(third.url).get(`/api/media/${item.id}/preview/h264/40`)).status).toBe(200);
    await third.stop();
  });
});
