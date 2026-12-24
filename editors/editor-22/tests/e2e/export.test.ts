// Renders real exports and checks them frame by frame and sample by sample.
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { after, before, describe, test } from 'node:test';
import {
  api, basicProject, clip, decodeAudio, decodeFrames, delay, download, ensureFixtures, ffprobeJson, fixture, frameCode,
  freshDataDir, startServer, TMP, upload, waitExport, type Server,
} from './helpers.ts';

const W = 640;
const H = 360;
let server: Server;
const media: Record<string, string> = {};

before(async () => {
  await ensureFixtures();
  server = await startServer(freshDataDir('export'));
  for (const name of ['landscape.mp4', 'second.mp4', 'noaudio-60.mp4', 'phone.mov', 'scene.png', 'beeps.wav', 'music.mp3', 'alpha.webm']) {
    const r = await upload(server, fixture(name));
    assert.equal(r.status, 201, JSON.stringify(r.body));
    media[name] = r.body.id;
  }
});

after(async () => {
  await server.stop();
});

async function exportAndFetch(project: any, name: string): Promise<{ file: string; info: any }> {
  const created = await api(server, 'POST', `/api/projects/${project.id}/exports`);
  assert.equal(created.status, 202, JSON.stringify(created.body));
  const done = await waitExport(server, created.body.id);
  assert.equal(done.status, 'done', JSON.stringify(done));
  assert.equal(done.progress, 1);
  const file = path.join(TMP, 'e2e', `${name}.mp4`);
  await download(server, `/api/exports/${created.body.id}/file`, file);
  return { file, info: done };
}

async function createProject(data: Record<string, unknown>): Promise<any> {
  const r = await api(server, 'POST', '/api/projects', basicProject(data));
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}

const pixel = (frame: Buffer, x: number, y: number) => [frame[(y * W + x) * 3], frame[(y * W + x) * 3 + 1], frame[(y * W + x) * 3 + 2]];
const brightness = (frame: Buffer) => {
  let sum = 0;
  for (let i = 0; i < frame.length; i += 97) sum += frame[i];
  return sum / Math.ceil(frame.length / 97);
};
const reddish = (frame: Buffer) => {
  let n = 0;
  for (let y = 40; y < 110; y++) {
    for (let x = 120; x < 520; x++) {
      const [r, g, b] = pixel(frame, x, y);
      if (r > 180 && g < 80 && b < 80) n++;
    }
  }
  return n;
};
const rms = (a: Float32Array, from: number, to: number) => {
  let s = 0;
  const i0 = Math.round(from * 48000);
  const i1 = Math.round(to * 48000);
  for (let i = i0; i < i1; i++) s += a[i] * a[i];
  return Math.sqrt(s / Math.max(1, i1 - i0));
};
const onset = (a: Float32Array, from: number, threshold = 0.2) => {
  for (let i = Math.round(from * 48000); i < a.length; i++) if (Math.abs(a[i]) > threshold) return i / 48000;
  return Infinity;
};

test('every quality level makes a playable file, higher ones with more data', async () => {
  const sizes: number[] = [];
  for (const quality of ['draft', 'standard', 'high', 'max']) {
    const project = await createProject({
      name: quality,
      clips: [clip(media['landscape.mp4'], 0, 0, 2)],
      exportSettings: { quality },
    });
    const { file, info } = await exportAndFetch(project, `quality-${quality}`);
    assert.equal(info.quality, quality);
    assert.equal(decodeFrames(file, W, H).length, 60);
    sizes.push(info.size);
  }
  assert.ok(sizes[0] < sizes[3], `sizes from draft to max: ${sizes.join(', ')}`);
});

describe('export', () => {
  let file = '';
  let frames: Buffer[] = [];
  let audio: Float32Array;

  before(async () => {
    const project = await createProject({
      name: 'Accuracy / "test"',
      clips: [
        clip(media['landscape.mp4'], 0, 1.0, 3.0, { fadeIn: 0.5 }),
        clip(media['second.mp4'], 2.5, 0.4, 2.4, { volume: 0, fadeOut: 0.5 }),
        clip(media['scene.png'], 4.5, 0, 1),
        clip(media['noaudio-60.mp4'], 5.5, 0, 1),
        clip(media['phone.mov'], 6.5, 0, 1),
      ],
      audio: [clip(media['beeps.wav'], 2.0, 0.5, 4.5)],
      titles: [{ id: 't1', text: 'TITLE', start: 1.0, end: 2.0, x: 0.5, y: 0.2, size: 0.15, color: '#ff0000' }],
    });
    ({ file } = await exportAndFetch(project, 'accuracy'));
    frames = decodeFrames(file, W, H);
    audio = decodeAudio(file);
  });

  test('writes H.264 and AAC at the project size and rate', () => {
    const info = ffprobeJson(file);
    const v = info.streams.find((s: any) => s.codec_type === 'video');
    const a = info.streams.find((s: any) => s.codec_type === 'audio');
    assert.equal(v.codec_name, 'h264');
    assert.equal(v.width, W);
    assert.equal(v.height, H);
    assert.equal(v.r_frame_rate, '30/1');
    assert.equal(v.avg_frame_rate, '30/1');
    assert.equal(a.codec_name, 'aac');
    assert.equal(Number(v.nb_read_frames), 225);
    assert.equal(frames.length, 225);
    assert.ok(Math.abs(Number(info.format.duration) - 7.5) < 0.05, info.format.duration);
  });

  test('shows exactly the chosen source frames at every cut', () => {
    for (let f = 10; f < 60; f++) {
      // The first frames are still fading in from black.
      assert.equal(frameCode(frames[f], W, H), 30 + f, `frame ${f} of the first clip`);
    }
    for (let f = 60; f < 75; f++) assert.ok(brightness(frames[f]) < 3, `frame ${f} in the gap should be black`);
    for (let f = 75; f < 120; f++) {
      const expected = Math.floor((0.4 + f / 30 - 2.5) * 25 + 0.25);
      assert.equal(frameCode(frames[f], W, H), expected, `frame ${f} of the 25 fps clip`);
    }
    for (let f = 165; f < 195; f++) {
      assert.equal(frameCode(frames[f], W, H, 0, H, 80, 560), 2 * (f - 165), `frame ${f} of the 60 fps clip`);
    }
    // A 4:3 clip is centred on black.
    assert.deepEqual(pixel(frames[170], 20, 180).map((c) => c < 8), [true, true, true]);
  });

  test('keeps a rotated phone clip upright and centred', () => {
    const column = (frame: Buffer) => {
      let code = 0;
      for (let b = 0; b < 16; b++) {
        const [r, g, bl] = pixel(frame, 229, Math.floor(((b + 0.5) * H) / 16));
        if ((r + g + bl) / 3 > 128) code |= 1 << b;
      }
      return code;
    };
    for (let f = 196; f < 225; f++) {
      const expected = Math.floor((f / 30 - 6.5) * (30000 / 1001) + 0.25);
      assert.equal(column(frames[f]), expected, `frame ${f}`);
    }
    assert.ok(pixel(frames[210], 100, 180).every((c) => c < 8), 'pillarbox is black');
    const [r, g, b] = pixel(frames[210], 320, 60);
    assert.ok(b > 150 && r > 60 && g < 100, `purple phone picture, got ${r},${g},${b}`);
  });

  test('fades from and to black', () => {
    assert.ok(brightness(frames[0]) < 3);
    assert.ok(brightness(frames[7]) > 10 && brightness(frames[7]) < brightness(frames[20]) * 0.8);
    assert.ok(brightness(frames[134]) < brightness(frames[100]) * 0.25);
  });

  test('puts the title on screen for exactly its time', () => {
    assert.ok(reddish(frames[29]) < 5, 'not before 1 s');
    assert.ok(reddish(frames[30]) > 500, 'from 1 s');
    assert.ok(reddish(frames[59]) > 500, 'until 2 s');
    assert.ok(reddish(frames[60]) < 5, 'not after 2 s');
  });

  test('places sound to the frame', () => {
    assert.ok(rms(audio, 0.02, 0.06) < rms(audio, 1.0, 1.4) * 0.3, 'the first clip fades in');
    assert.ok(rms(audio, 1.0, 1.9) > 0.05, 'the first clip is heard');
    assert.ok(rms(audio, 2.05, 2.45) < 0.002, 'silence in the gap');
    const first = onset(audio, 2.2);
    assert.ok(Math.abs(first - 2.5) < 1 / 30, `first beep at ${first}`);
    const second = onset(audio, 3.0);
    assert.ok(Math.abs(second - 4.5) < 1 / 30, `second beep at ${second}`);
    assert.ok(rms(audio, 3.0, 4.4) < 0.002, 'a muted clip stays silent');
    assert.ok(rms(audio, 6.6, 7.4) > 0.05, 'the phone clip has sound');
  });
});

test('a clip with transparency lets the picture below show through', async () => {
  const project = await createProject({
    clips: [clip(media['scene.png'], 0, 0, 1)],
    overlays: [clip(media['alpha.webm'], 0, 0, 1, { track: 1 })],
  });
  const { file } = await exportAndFetch(project, 'alpha');
  const frame = decodeFrames(file, W, H)[15];
  // The disc sits at (120, 135) of 480x270 in frame 15, drawn at 4/3 here.
  const [r, g, b] = pixel(frame, 160, 180);
  assert.ok(g > 150 && r < 90 && b < 140, `green disc, got ${r},${g},${b}`);
  // Outside it the 4:3 photo shows (blue to orange gradient), not black.
  const [or, og, ob] = pixel(frame, 450, 280);
  assert.ok(or > 120 && og > 80 && ob > 20 && !(og > 180 && or < 90), `photo, got ${or},${og},${ob}`);
});

describe('export jobs', () => {
  let big: any;

  before(async () => {
    big = await createProject({
      name: 'Long',
      width: 1280,
      height: 720,
      clips: Array.from({ length: 6 }, (_, i) => clip(media['landscape.mp4'], i * 5, 0, 5)),
      audio: [clip(media['music.mp3'], 0, 0, 20)],
    });
  });

  test('the file is refused while unfinished, and cancelling works once', async () => {
    const created = (await api(server, 'POST', `/api/projects/${big.id}/exports`)).body;
    assert.ok(['queued', 'running'].includes(created.status));
    assert.equal(created.projectId, big.id);
    assert.equal(created.error, null);
    const early = await api(server, 'GET', `/api/exports/${created.id}/file`);
    assert.equal(early.status, 409);
    assert.equal(typeof early.body.error, 'string');
    const cancelled = await api(server, 'DELETE', `/api/exports/${created.id}`);
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.status, 'cancelled');
    assert.equal((await api(server, 'DELETE', `/api/exports/${created.id}`)).status, 409);
    await delay(1500);
    assert.equal((await api(server, 'GET', `/api/exports/${created.id}`)).body.status, 'cancelled');
    assert.equal((await api(server, 'GET', `/api/exports/${created.id}/file`)).status, 409);
  });

  test('an export keeps the project as it was, even if it is changed or deleted', async () => {
    const project = await createProject({ clips: [clip(media['landscape.mp4'], 0, 0, 1)] });
    const created = (await api(server, 'POST', `/api/projects/${project.id}/exports`)).body;
    const changed = await api(server, 'PUT', `/api/projects/${project.id}`, { ...project, clips: [clip(media['second.mp4'], 0, 0, 3)] });
    assert.equal(changed.status, 200);
    assert.equal((await api(server, 'DELETE', `/api/projects/${project.id}`)).status, 204);
    assert.equal((await api(server, 'DELETE', `/api/media/${media['noaudio-60.mp4']}`)).status, 409, 'still used by another project');
    const done = await waitExport(server, created.id);
    assert.equal(done.status, 'done', JSON.stringify(done));
    const out = path.join(TMP, 'e2e', 'snapshot.mp4');
    await download(server, `/api/exports/${created.id}/file`, out);
    const frames = decodeFrames(out, W, H);
    assert.equal(frames.length, 30);
    assert.equal(frameCode(frames[10], W, H), 10);
  });

  test('several exports at once all finish', async () => {
    const projects = await Promise.all(
      [0, 1, 2, 3, 4].map((i) => createProject({ clips: [clip(media['second.mp4'], 0, i * 0.4, i * 0.4 + 1.2)] })),
    );
    const started = await Promise.all(projects.map((p) => api(server, 'POST', `/api/projects/${p.id}/exports`)));
    for (const s of started) assert.equal(s.status, 202);
    const results = await Promise.all(started.map((s) => waitExport(server, s.body.id)));
    for (const r of results) assert.equal(r.status, 'done', JSON.stringify(r));
  });

  test('survives a killed server and finishes after the next start', async () => {
    const created = (await api(server, 'POST', `/api/projects/${big.id}/exports`)).body;
    let progress = 0;
    for (let i = 0; i < 600 && progress < 0.15; i++) {
      await delay(100);
      progress = (await api(server, 'GET', `/api/exports/${created.id}`)).body.progress;
    }
    assert.ok(progress >= 0.15 && progress < 1, `progress ${progress}`);
    const port = server.port;
    await server.stop('SIGKILL');
    await delay(500);
    server = await startServer(server.dataDir, port);
    const after = (await api(server, 'GET', `/api/exports/${created.id}`)).body;
    assert.ok(['queued', 'running', 'done'].includes(after.status), JSON.stringify(after));
    assert.ok(after.progress >= progress - 0.3, `kept most progress: ${progress} then ${after.progress}`);
    const done = await waitExport(server, created.id);
    assert.equal(done.status, 'done', JSON.stringify(done));
    const out = path.join(TMP, 'e2e', 'resumed.mp4');
    await download(server, `/api/exports/${created.id}/file`, out);
    const info = ffprobeJson(out);
    const v = info.streams.find((s: any) => s.codec_type === 'video');
    assert.equal(Number(v.nb_read_frames), 900);
    const frames = decodeFrames(out, W, H);
    for (const f of [0, 149, 150, 151, 299, 300, 449, 450, 700, 899]) {
      assert.equal(frameCode(frames[f], W, H), f % 150, `frame ${f} after resuming`);
    }
    // No encoder of the killed server is left running.
    const ps = spawnSync('pgrep', ['-fl', server.dataDir], { encoding: 'utf8' }).stdout;
    assert.ok(!ps.split('\n').some((l) => l.includes('ffmpeg')), ps);
  });
});

