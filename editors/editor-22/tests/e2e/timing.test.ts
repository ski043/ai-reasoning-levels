// Speed, reverse, pan, master volume and volume keyframes, measured in real
// exports: which source frame is on screen, and what is heard when.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import {
  api, basicProject, clip, decodeFrames, download, ensureFixtures, fixture, frameCode, freshDataDir, startServer, TMP,
  upload, waitExport, type Server,
} from './helpers.ts';

const W = 640;
const H = 360;
let server: Server;
const media: Record<string, string> = {};

before(async () => {
  await ensureFixtures();
  server = await startServer(freshDataDir('timing'));
  for (const name of ['landscape.mp4', 'beeps.wav']) {
    const r = await upload(server, fixture(name));
    assert.equal(r.status, 201, JSON.stringify(r.body));
    media[name] = r.body.id;
  }
});

after(async () => {
  await server.stop();
});

async function render(name: string, data: Record<string, unknown>): Promise<string> {
  const project = await api(server, 'POST', '/api/projects', basicProject(data));
  assert.equal(project.status, 201, JSON.stringify(project.body));
  const created = await api(server, 'POST', `/api/projects/${project.body.id}/exports`);
  assert.equal(created.status, 202, JSON.stringify(created.body));
  const done = await waitExport(server, created.body.id);
  assert.equal(done.status, 'done', JSON.stringify(done));
  const file = path.join(TMP, 'e2e', `${name}.mp4`);
  await download(server, `/api/exports/${created.body.id}/file`, file);
  return file;
}

/** The two channels of a file's sound. */
function stereo(file: string): [Float32Array, Float32Array] {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vn', '-ac', '2', '-ar', '48000', '-f', 'f32le', 'pipe:1'], { maxBuffer: 1 << 30 });
  assert.equal(r.status, 0, String(r.stderr));
  const all = new Float32Array(r.stdout.buffer.slice(r.stdout.byteOffset, r.stdout.byteOffset + r.stdout.length));
  return [all.filter((_, i) => !(i & 1)), all.filter((_, i) => i & 1)];
}

const rms = (a: Float32Array, from: number, to: number) => {
  let s = 0;
  const i0 = Math.round(from * 48000);
  const i1 = Math.round(to * 48000);
  for (let i = i0; i < i1; i++) s += a[i] * a[i];
  return Math.sqrt(s / (i1 - i0));
};
/** Dominant frequency of a clean tone, from how often it crosses zero. */
const pitch = (a: Float32Array, from: number, to: number) => {
  let crossings = 0;
  for (let i = Math.round(from * 48000) + 1; i < Math.round(to * 48000); i++) if (a[i - 1] < 0 !== a[i] < 0) crossings++;
  return crossings / 2 / (to - from);
};
/** Energy centre of the sound in a window: stretching smears a burst evenly around where it belongs. */
const centre = (a: Float32Array, at: number, reach: number) => {
  let energy = 0;
  let moment = 0;
  for (let i = Math.round((at - reach) * 48000); i < Math.min(a.length, Math.round((at + reach) * 48000)); i++) {
    energy += a[i] * a[i];
    moment += a[i] * a[i] * i;
  }
  return energy > 1 ? moment / energy / 48000 : NaN;
};

describe('speed and reverse', () => {
  let file = '';
  before(async () => {
    file = await render('speed', {
      clips: [
        clip(media['landscape.mp4'], 0, 0, 4, { speed: 2 }),
        clip(media['landscape.mp4'], 2, 1, 3, { reversed: true }),
        clip(media['landscape.mp4'], 4, 0, 4, { speed: 2, preservePitch: false }),
        clip(media['landscape.mp4'], 6, 1, 2, { speed: 0.5 }),
      ],
    });
  });

  test('shows the right source frame at every output frame', () => {
    const frames = decodeFrames(file, W, H);
    assert.equal(frames.length, 240);
    for (let f = 0; f < 60; f++) assert.equal(frameCode(frames[f], W, H), 2 * f, `double speed, frame ${f}`);
    for (let f = 0; f < 60; f++) assert.equal(frameCode(frames[60 + f], W, H), 89 - f, `reversed, frame ${f}`);
    for (let f = 0; f < 60; f++) assert.equal(frameCode(frames[180 + f], W, H), 30 + Math.floor(f / 2 + 0.25), `half speed, frame ${f}`);
  });

  test('keeps the pitch of a sped-up clip unless asked not to', () => {
    const [left] = stereo(file);
    for (const [from, to, hz] of [[0.3, 1.7, 440], [2.3, 3.7, 440], [4.3, 5.7, 880], [6.3, 7.7, 440]]) {
      const found = pitch(left, from, to);
      assert.ok(Math.abs(found - hz) < hz * 0.02, `expected ${hz} Hz at ${from} s, heard ${found.toFixed(0)}`);
    }
  });
});

describe('sound timing and level', () => {
  test('sound stays in time when sped up, slowed down and reversed', async () => {
    const file = await render('beeps', {
      audio: [
        clip(media['beeps.wav'], 0, 0, 5, { speed: 1.25 }),
        clip(media['beeps.wav'], 4, 0, 5, { speed: 0.5 }),
        clip(media['beeps.wav'], 14, 0, 5, { speed: 0.25 }),
        clip(media['beeps.wav'], 34, 0, 5, { speed: 2 }),
        clip(media['beeps.wav'], 37, 0, 5, { reversed: true }),
      ],
    });
    const sound = stereo(file)[0];
    // The file has bursts from 1.0 to 1.1 s and from 3.0 to 3.1 s.
    const expected: [at: number, reach: number][] = [
      [0.84, 0.3], [2.44, 0.3], [4 + 2.1, 0.5], [4 + 6.1, 0.5], [14 + 4.2, 0.9], [14 + 12.2, 0.9],
      [34 + 0.525, 0.2], [34 + 1.525, 0.2], [37 + 1.95, 0.2], [37 + 3.95, 0.2],
    ];
    for (const [at, reach] of expected) {
      const found = centre(sound, at, reach);
      assert.ok(Math.abs(found - at) < 0.016, `burst expected around ${at.toFixed(3)} s, came at ${found.toFixed(3)} s`);
    }
  });

  test('applies pan, master volume and volume keyframes', async () => {
    const plain = stereo(await render('plain', { clips: [clip(media['landscape.mp4'], 0, 0, 3)] }));
    const panned = stereo(await render('pan', { clips: [clip(media['landscape.mp4'], 0, 0, 3, { pan: -1 })] }));
    assert.ok(rms(panned[1], 0.5, 2.5) < rms(panned[0], 0.5, 2.5) / 100, 'the right channel should be silent');
    assert.ok(rms(panned[0], 0.5, 2.5) > rms(plain[0], 0.5, 2.5) * 0.9, 'the left channel should stay');

    const half = stereo(await render('master', { clips: [clip(media['landscape.mp4'], 0, 0, 3)], master: { volume: 0.5 } }));
    const ratio = rms(half[0], 0.5, 2.5) / rms(plain[0], 0.5, 2.5);
    assert.ok(Math.abs(ratio - 0.5) < 0.03, `master volume gave ${ratio.toFixed(2)}`);

    const ramp = stereo(await render('ramp', {
      clips: [clip(media['landscape.mp4'], 0, 0, 3, { keyframes: { volume: [{ t: 0, v: 0 }, { t: 2, v: 1 }] } })],
    }));
    for (const [from, to, level] of [[0.4, 0.6, 0.25], [1.4, 1.6, 0.75], [2.3, 2.8, 1]]) {
      const got = rms(ramp[0], from, to) / rms(plain[0], from, to);
      assert.ok(Math.abs(got - level) < 0.05, `volume ${got.toFixed(2)} at ${from} s, expected ${level}`);
    }
  });
});
