import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import type { MediaItem } from '../../shared/model/types.ts';
import { App, clipOf, MEDIA, sleep } from '../lib/app.ts';
import { facts, grayFrames, level, onsets, readCode, tool } from '../lib/look.ts';

/** Preview copies have to show exactly the pictures of the original. */

const app = new App();
before(() => app.start());
after(() => app.stop());

function split(data: Buffer): Buffer[] {
  const count = data.readUInt32LE(0);
  const units: Buffer[] = [];
  let at = 4 + count * 4;
  for (let i = 0; i < count; i++) {
    const size = data.readUInt32LE(4 + i * 4);
    units.push(data.subarray(at, at + size));
    at += size;
  }
  assert.equal(at, data.length);
  return units;
}

async function numbers(units: Buffer[], tier = 'hi'): Promise<(number | null)[]> {
  const { frames } = await grayFrames(new Uint8Array(Buffer.concat(units)), 240, 134, tier === 'jpeg' ? ['-f', 'mjpeg'] : ['-f', 'h264']);
  assert.equal(frames.length, units.length);
  return frames.map((f) => readCode(f, 240, 134));
}

async function codes(m: MediaItem, tier: string, piece: number, from = app): Promise<(number | null)[]> {
  const { status, data } = await from.bytes(`/api/media/${m.id}/proxy/${tier}/${piece}`);
  assert.equal(status, 200);
  return numbers(split(data), tier);
}

/** Asks for a piece like the editor does, which shows every picture as soon as it arrives. */
async function live(m: MediaItem, tier: string, piece: number, arrived: (count: number) => void = () => undefined): Promise<{ live: boolean; units: Buffer[] }> {
  const res = await fetch(`${app.url}/api/media/${m.id}/proxy/${tier}/${piece}?live`);
  assert.equal(res.status, 200);
  if (!res.headers.has('X-Live')) return { live: false, units: split(Buffer.from(await res.arrayBuffer())) };
  const units: Buffer[] = [];
  let rest = Buffer.alloc(0);
  for await (const chunk of res.body!) {
    rest = Buffer.concat([rest, chunk as Uint8Array]);
    while (rest.length >= 4 && rest.length >= 4 + rest.readUInt32LE(0)) {
      const size = rest.readUInt32LE(0);
      units.push(rest.subarray(4, 4 + size));
      rest = rest.subarray(4 + size);
    }
    arrived(units.length);
  }
  assert.equal(rest.length, 0);
  return { live: true, units };
}

describe('previews', { concurrency: 4 }, () => {
for (const file of ['coded30.mp4', 'coded25.mp4', 'coded60.mp4', 'coded2997.mov', 'codedhd.mp4', 'codeduhd.mov']) {
  test(`every preview picture of ${file} is the right one`, async () => {
    const m = await app.upload(file);
    const p = m.details!.proxy!;
    const pieces = Math.ceil(p.frames / p.segmentFrames);
    const order = Array.from({ length: pieces }, (_, i) => i).reverse();
    // The large ones only show that the graphics chip delivers the same.
    for (const tier of m.width! < 1920 ? ['hi', 'lo', 'jpeg'] : ['hi']) {
      const all = await Promise.all(order.map(async (i) => ({ i, list: await codes(m, tier, i) })));
      for (const { i, list } of all) {
        const first = i * p.segmentFrames;
        assert.equal(list.length, Math.min(p.segmentFrames, p.frames - first), `${tier} ${i}`);
        list.forEach((code, k) => assert.equal(code, first + k, `${file} ${tier} piece ${i} picture ${k}`));
      }
    }
  });
}

test('a damaged large file shows the same pictures as without the graphics chip', async () => {
  const m = await app.upload('damagedhd.mp4');
  const p = m.details!.proxy!;
  const count = Math.ceil(p.frames / p.segmentFrames);
  const plain = await tool('ffmpeg', ['-v', 'quiet', '-i', `${MEDIA}/damagedhd.mp4`, '-map', '0:v:0', '-vf', 'fps=30:start_time=0:round=near,tpad=stop=-1:stop_mode=clone,scale=240:134:flags=area', '-frames:v', String(p.frames), '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1']);
  const real = Array.from({ length: p.frames }, (_, i) => readCode(plain.subarray(i * 240 * 134, (i + 1) * 240 * 134), 240, 134));
  assert.ok(real.filter((code, i) => code === i).length > 100, 'most pictures are fine');
  assert.ok(real.some((code, i) => code !== i), 'some pictures are damaged');
  const shown = (await Promise.all(Array.from({ length: count }, (_, i) => codes(m, 'hi', i)))).flat();
  const same = shown.filter((code, i) => code === real[i] || (real[i] !== i && code !== i)).length;
  assert.equal(same, p.frames);
  // The finished video goes on behind the damaged part as well.
  const file = await app.render({ width: 640, height: 360, fps: 30, clips: [clipOf(m.id, 'c', 0, 0, 7.9)] }, `${app.dataDir}/damaged-out.mp4`);
  const { frames } = await grayFrames(file, 240, 134);
  const seen = frames.map((f) => readCode(f, 240, 134));
  assert.equal(seen.length, 237);
  assert.equal(seen.filter((code, i) => code === real[i] || (real[i] !== i && code !== i)).length, 237);
});

test('single pictures come before their piece and show the right moment', async () => {
  for (const file of ['codeduhd.mov', 'coded60.mp4']) {
    const m = await app.upload(file, `single-${file}`);
    const p = m.details!.proxy!;
    // The beginning is made for every new file, so it may be there already.
    const wanted = [p.segmentFrames, p.segmentFrames + 1, p.segmentFrames + 37, p.frames - 1];
    for (const tier of ['hi', 'lo']) {
      const got = await Promise.all(wanted.map(async (n) => {
        const { status, data, headers } = await app.bytes(`/api/media/${m.id}/frame/${tier}/${n}`);
        assert.deepEqual([status, headers.get('content-type')], [200, 'image/jpeg']);
        const { frames } = await grayFrames(new Uint8Array(data), 240, 134, ['-f', 'mjpeg']);
        return readCode(frames[0], 240, 134);
      }));
      assert.deepEqual(got, wanted, `${file} ${tier}`);
    }
    assert.equal((await app.bytes(`/api/media/${m.id}/frame/hi/${p.frames}`)).status, 404);
    assert.equal((await app.bytes(`/api/media/${m.id}/frame/hi/-1`)).status, 404);
    assert.equal((await app.bytes(`/api/media/${m.id}/frame/other/0`)).status, 404);
    // Once the piece is there, it is the better choice.
    assert.equal((await app.bytes(`/api/media/${m.id}/proxy/hi/0`)).status, 200);
    assert.equal((await app.bytes(`/api/media/${m.id}/frame/hi/5`)).status, 204);
  }
});

test('a picture in full size shows the same moment, also if the piece is there already', async () => {
  for (const file of ['codeduhd.mov', 'coded2997.mov', 'phone.mov']) {
    const m = await app.upload(file, `full-${file}`);
    const { frames } = m.details!.proxy!;
    assert.equal((await app.bytes(`/api/media/${m.id}/proxy/hi/0`)).status, 200);
    for (const n of [0, 7, frames - 1]) {
      const { status, data, headers } = await app.bytes(`/api/media/${m.id}/frame/full/${n}`);
      assert.deepEqual([status, headers.get('content-type')], [200, 'image/jpeg']);
      const picture = path.join(app.dataDir, `full-${n}.jpg`);
      await writeFile(picture, data);
      const { video } = await facts(picture);
      assert.deepEqual([video!.width, video!.height], [m.width, m.height]);
      if (file.startsWith('coded')) assert.equal(readCode((await grayFrames(picture, 240, 134)).frames[0], 240, 134), n, file);
    }
    for (const n of [frames, -1, 'x']) assert.equal((await app.bytes(`/api/media/${m.id}/frame/full/${n}`)).status, 404);
  }
});

test('the pictures of a piece are sent while it is being made', async () => {
  for (const [file, tier] of [['codeduhd.mov', 'hi'], ['codedhd.mp4', 'lo'], ['coded30.mp4', 'jpeg']]) {
    const m = await app.upload(file, `live-${file}`);
    const { segmentFrames } = m.details!.proxy!;
    let others: Promise<{ live: boolean; units: Buffer[] }[]> | undefined;
    const steps: number[] = [];
    const one = await live(m, tier, 1, (count) => {
      steps.push(count);
      // Whoever comes later gets the pictures so far as well. One of them wants the whole piece.
      others ??= Promise.all([live(m, tier, 1), app.bytes(`/api/media/${m.id}/proxy/${tier}/1`).then(({ data }) => ({ live: false, units: split(data) }))]);
    });
    assert.ok(one.live);
    assert.ok(steps.length > 1, 'not all pictures come at once');
    assert.deepEqual(await numbers(one.units, tier), Array.from({ length: segmentFrames }, (_, i) => segmentFrames + i));
    for (const other of await others!) assert.deepEqual(other.units, one.units);
    // Afterwards it is a file like any other.
    const again = await live(m, tier, 1);
    assert.equal(again.live, false);
    assert.deepEqual(again.units, one.units);
  }
});

test('pieces that are sent while they are made are right in damaged files, too', async () => {
  const m = await app.upload('damagedhd.mp4', 'live-damaged.mp4');
  const p = m.details!.proxy!;
  const count = Math.ceil(p.frames / p.segmentFrames);
  for (let i = 0; i < count; i++) {
    // The graphics chip gives up at the first damaged picture. Then the piece is made again.
    let got: { units: Buffer[] } | undefined;
    for (let tries = 0; !got && tries < 3; tries++) got = await live(m, 'hi', i).catch(() => undefined);
    assert.deepEqual(got?.units, split((await app.bytes(`/api/media/${m.id}/proxy/hi/${i}`)).data), `piece ${i}`);
  }
});

test('nobody works on for a browser that has left', async () => {
  const own = new App();
  await own.start();
  try {
    const m = await own.upload('codeduhd.mov');
    const busy = () => new Promise<number>((resolve) => {
      let out = '';
      const list = spawn('pgrep', ['-P', String(own.pid), 'ffmpeg']);
      list.stdout.on('data', (d: Buffer) => { out += d.toString(); });
      list.on('close', () => resolve(out.split('\n').filter(Boolean).length));
    });
    const settle = async (n: number, seconds: number) => {
      for (const until = Date.now() + seconds * 1000; Date.now() < until; await sleep(30)) if ((await busy()) === n) return true;
      return false;
    };
    await Promise.all([own.bytes(`/api/media/${m.id}/thumb`), own.bytes(`/api/media/${m.id}/strip/0`)]);
    assert.ok(await settle(0, 20), 'nothing is running at first');
    const leave = new AbortController();
    const asked = ['proxy/hi/1?live', 'frame/hi/100'].map((what) => fetch(`${own.url}/api/media/${m.id}/${what}`, { signal: leave.signal }).then(() => 'answered', () => 'left'));
    assert.ok(await settle(2, 5), 'both are being made');
    leave.abort();
    await Promise.all(asked);
    assert.ok(await settle(0, 1), 'both are stopped');
    // Whoever comes later still gets it.
    assert.deepEqual((await codes(m, 'hi', 1, own)).slice(0, 3), [60, 61, 62]);
    assert.doesNotMatch(own.log, /WARN/);
  } finally {
    await own.stop();
  }
});

test('small pictures have the colours of the video', async () => {
  const [video, image] = await Promise.all([app.upload('bars.mp4'), app.upload('bars.png')]);
  /** Colours of the first five bars, in the upper part of a picture. */
  const bars = async (data: Buffer, kind: string[], part = '') => {
    const raw = await tool('ffmpeg', [...kind, '-i', 'pipe:0', '-frames:v', '1', '-vf', `${part}scale=in_color_matrix=${kind.includes('h264') ? 'bt709' : 'bt601'}:flags=accurate_rnd+full_chroma_int,format=rgb24,scale=700:100:flags=area`, '-f', 'rawvideo', 'pipe:1'], new Uint8Array(data));
    return [50, 150, 250, 350, 450].map((x) => [...raw.subarray((20 * 700 + x) * 3, (20 * 700 + x) * 3 + 3)]);
  };
  // Asked for first, because all pieces are made soon after one of them is needed.
  const single = (await app.bytes(`/api/media/${video.id}/frame/hi/100`)).data;
  const real = await bars(Buffer.concat(split((await app.bytes(`/api/media/${video.id}/proxy/hi/0`)).data)), ['-f', 'h264']);
  assert.ok(Math.abs(real[3][1] - 191) < 4 && real[3][0] < 5 && real[3][2] < 5, `green is ${real[3]}`);
  const near = (found: number[][], what: string, far = 4) => found.forEach((c, i) => c.forEach((v, k) => assert.ok(Math.abs(v - real[i][k]) <= far, `${what}: bar ${i} is ${c} and not ${real[i]}`)));
  const strip = video.details!.strip!;
  const jpeg = ['-f', 'mjpeg'];
  near(await bars(single, jpeg), 'single picture');
  near(await bars(split((await app.bytes(`/api/media/${video.id}/proxy/jpeg/0`)).data)[0], jpeg), 'picture of the JPEG copy');
  near(await bars((await app.bytes(`/api/media/${video.id}/thumb`)).data, jpeg), 'thumbnail');
  near(await bars((await app.bytes(`/api/media/${video.id}/strip/0`)).data, jpeg, `crop=${strip.width}:${strip.height}:0:0,`), 'filmstrip', 7);
  for (const which of ['thumb', 'view', 'image']) near(await bars((await app.bytes(`/api/media/${image.id}/${which}`)).data, jpeg), which);
});

test('a file with a changing frame rate keeps its timing', async () => {
  const m = await app.upload('variable.mp4');
  const p = m.details!.proxy!;
  const list = (await Promise.all(Array.from({ length: Math.ceil(p.frames / p.segmentFrames) }, (_, i) => codes(m, 'hi', i)))).flat();
  const { data } = await app.bytes(`/api/media/${m.id}/file`);
  assert.ok(data.length > 1000);
  const packets = (await tool('ffprobe', ['-select_streams', 'v:0', '-show_entries', 'frame=pts_time', '-of', 'csv=p=0', `${process.env.TEST_MEDIA ?? 'tests/.media'}/variable.mp4`])).toString().trim().split('\n').map(Number);
  const shown = await grayFrames(`${process.env.TEST_MEDIA ?? 'tests/.media'}/variable.mp4`, 240, 134);
  const real = shown.frames.map((f) => readCode(f, 240, 134));
  const fps = m.details!.fpsNum! / m.details!.fpsDen!;
  let wrong = 0;
  list.forEach((code, k) => {
    // The picture that is on screen in the middle of this step.
    const t = (k + 0.5) / fps;
    let i = packets.findIndex((pts) => pts > t) - 1;
    if (i < -1) i = packets.length - 1;
    const allowed = [real[Math.max(0, i)], real[Math.max(0, i + 1)], real[Math.max(0, i - 1)]];
    if (!allowed.includes(code)) wrong++;
  });
  assert.equal(wrong, 0);
});

test('sound samples start at the right moment', async () => {
  const m = await app.upload('coded30.mp4');
  const { data } = await app.bytes(`/api/media/${m.id}/pcm?from=0&count=${48000 * 8}`);
  const raw = new Int16Array(data.buffer, data.byteOffset, data.length >> 1);
  const mono = Float32Array.from({ length: raw.length >> 1 }, (_, i) => raw[i * 2] / 32768);
  const starts = onsets(mono);
  assert.equal(starts.length, 8);
  starts.forEach((t, i) => assert.ok(Math.abs(t - i) < 0.004, `beep ${i} at ${t}`));
  const part = await app.bytes(`/api/media/${m.id}/pcm?from=96000&count=4800`);
  assert.deepEqual(part.data, data.subarray(96000 * 4, 100800 * 4));
});

test('waveforms grow while the sound is read and are complete in the end', async () => {
  const m = await app.upload('music.mp3');
  let bytes = 0;
  // Every answer comes as soon as there is something new, so there may be many.
  for (const until = Date.now() + 20000; Date.now() < until;) {
    const { data, headers } = await app.bytes(`/api/media/${m.id}/peaks?from=${bytes / 2}`);
    bytes += data.length;
    if (headers.get('x-done') === '1') break;
  }
  assert.ok(Math.abs(bytes / 2 - 20 * 200) <= 12, `${bytes / 2} values`);
});

test('strips, thumbnails and stills are delivered', async () => {
  const [video, image, sound] = await Promise.all([app.upload('landscape.mp4'), app.upload('photo.jpg'), app.upload('beeps.wav')]);
  const strip = video.details!.strip!;
  const size = async (where: string) => {
    const { status, data } = await app.bytes(where);
    assert.equal(status, 200, where);
    return (await tool('ffprobe', ['-show_entries', 'stream=width,height', '-of', 'csv=p=0', '-f', 'image2pipe', 'pipe:0'], new Uint8Array(data))).toString().trim();
  };
  assert.equal(await size(`/api/media/${video.id}/strip/0`), `${strip.width * strip.columns},${strip.height * strip.rows}`);
  assert.equal(await size(`/api/media/${video.id}/thumb`), '400,225');
  assert.equal(await size(`/api/media/${image.id}/thumb`), '400,300');
  assert.equal(await size(`/api/media/${image.id}/view`), '2560,1920');
  assert.equal((await app.bytes(`/api/media/${sound.id}/thumb`)).status, 404);
  assert.equal((await app.bytes(`/api/media/${video.id}/strip/99`)).status, 404);
  assert.equal((await app.bytes(`/api/media/${video.id}/proxy/hi/9999`)).status, 404);
  assert.equal((await app.bytes(`/api/media/${video.id}/proxy/other/0`)).status, 404);
});

test('loudness and beats of a sound', async () => {
  const m = await app.upload('beeps.wav');
  const { status, body } = await app.call<{ lufs: number; beats: number[]; bpm: number }>('GET', `/api/media/${m.id}/analysis`);
  assert.equal(status, 200);
  assert.ok(body.lufs < 0 && body.lufs > -60, `lufs ${body.lufs}`);
  assert.ok(Math.abs(body.bpm - 60) < 2 || Math.abs(body.bpm - 120) < 3, `bpm ${body.bpm}`);
  assert.ok(level(new Float32Array(10), 0, 1) === 0);
});

test('a moment of a video becomes a picture', async () => {
  const video = await app.upload('coded25.mp4');
  const { status, body } = await app.call<MediaItem>('POST', `/api/media/${video.id}/still`, { time: 2.5 });
  assert.equal(status, 201);
  assert.deepEqual([body.type, body.width, body.height, body.duration, body.hasAudio], ['image', video.width, video.height, null, false]);
  assert.equal(body.name, 'coded25 at 0.02.50.png');
  const { data } = await app.bytes(`/api/media/${body.id}/file`);
  const { frames } = await grayFrames(new Uint8Array(data), 640, 360, ['-f', 'image2pipe']);
  assert.equal(readCode(frames[0], 640, 360), 62);
  // Behind the end the last picture is taken.
  const late = await app.call<MediaItem>('POST', `/api/media/${video.id}/still`, { time: 500 });
  assert.equal(late.status, 201);
  const sound = await app.upload('beeps.wav');
  assert.equal((await app.call('POST', `/api/media/${sound.id}/still`, { time: 1 })).status, 400);
  assert.equal((await app.call('POST', `/api/media/${video.id}/still`, { time: -1 })).status, 400);
  assert.equal((await app.call('POST', `/api/media/${video.id}/still`, {})).status, 400);
  assert.equal((await app.call('POST', '/api/media/nothing/still', { time: 1 })).status, 404);
});
});
