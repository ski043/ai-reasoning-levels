// Awkward real-world files: variable frame rate, GIF, camera MPEG-TS and MPEG,
// pictures that start late, sound longer than the picture, guessed lengths, TIFF
// and mono sound. Frames carry their index, so exports are checked exactly.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, describe, test } from 'node:test';
import {
  api, basicProject, clip, decodeFrames, download, frameCode, freshDataDir, startServer, TMP, upload, waitExport, waitReady,
  type Server,
} from './helpers.ts';

const W = 320;
const H = 180;
const SRC = path.join(TMP, 'e2e', 'formats-src');
const at = (name: string) => path.join(SRC, name);

function ff(args: string[]): void {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
}

let server: Server;

before(async () => {
  fs.mkdirSync(SRC, { recursive: true });
  const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures.mjs');
  const { frameCodeVideo } = await import(fixtures);
  await frameCodeVideo(at('cfr30.mp4'), { width: W, height: H, fps: 30, seconds: 9 });
  await frameCodeVideo(at('cfr25.mp4'), { width: W, height: H, fps: 25, seconds: 14 });
  // Only these pictures: at 0, 4, 5, 6, 7 and 8 seconds (variable frame rate).
  const pick = [0, 120, 150, 180, 210, 240].map((n) => `eq(n\\,${n})`).join('+');
  ff(['-i', at('cfr30.mp4'), '-vf', `select='${pick}'`, '-fps_mode', 'vfr', '-an', '-c:v', 'libx264', '-crf', '12', at('vfr.mp4')]);
  ff(['-i', at('cfr30.mp4'), '-vf', "select='eq(n\\,0)+eq(n\\,90)+eq(n\\,180)'", '-fps_mode', 'vfr', at('slow.gif')]);
  ff(['-i', at('cfr25.mp4'), '-c:v', 'libx264', '-g', '250', '-bf', '3', '-c:a', 'aac', '-f', 'mpegts', at('camera.mts')]);
  ff(['-i', at('cfr25.mp4'), '-c:v', 'mpeg2video', '-q:v', '2', '-c:a', 'mp2', '-f', 'vob', at('old.mpg')]);
  ff(['-i', at('cfr30.mp4'), '-c:v', 'flv1', '-q:v', '3', '-c:a', 'libmp3lame', '-f', 'flv', at('old.flv')]);
  // The picture starts a second after the sound.
  ff(['-itsoffset', '1', '-i', at('cfr30.mp4'), '-f', 'lavfi', '-i', 'sine=duration=10', '-map', '0:v', '-map', '1:a', '-t', '10', '-c:v', 'copy', '-c:a', 'aac', at('late.mp4')]);
  // Eight seconds of picture, ten of sound.
  ff(['-i', at('cfr30.mp4'), '-f', 'lavfi', '-i', 'sine=duration=10', '-map', '0:v', '-map', '1:a', '-t', '10', '-vf', 'trim=end=8', '-c:v', 'libx264', '-c:a', 'libopus', at('longsound.mkv')]);
  // Sound whose header cannot say how long it is.
  ff(['-f', 'lavfi', '-i', "aevalsrc='if(lt(t\\,10)\\,0.5*sin(2*PI*440*t)\\,0.5*random(0))':d=30:s=44100", '-c:a', 'aac', '-b:a', '96k', '-f', 'adts', at('raw.aac')]);
  ff(['-f', 'lavfi', '-i', "aevalsrc='if(lt(t\\,5)\\,0.5*random(0)\\,0)':d=20:s=44100", '-c:a', 'libmp3lame', '-q:a', '4', '-write_xing', '0', at('noheader.mp3')]);
  ff(['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100:duration=20', '-c:a', 'libmp3lame', '-b:a', '128k', at('proper.mp3')]);
  ff(['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=2', '-af', 'volume=3.2', '-ac', '1', '-c:a', 'pcm_s16le', at('mono.wav')]);
  server = await startServer(freshDataDir('formats'));
});

after(async () => {
  await server.stop();
});

async function add(name: string): Promise<any> {
  const r = await upload(server, at(name));
  assert.equal(r.status, 201, `${name}: ${JSON.stringify(r.body)}`);
  return r.body;
}

/** Exports one clip of a video and returns the frame numbers its pictures carry. */
async function exportCodes(mediaId: string, inPoint: number, out: number): Promise<number[]> {
  const p = await api(server, 'POST', '/api/projects', basicProject({ width: W, height: H, clips: [clip(mediaId, 0, inPoint, out)] }));
  assert.equal(p.status, 201, JSON.stringify(p.body));
  const job = await api(server, 'POST', `/api/projects/${p.body.id}/exports`);
  const done = await waitExport(server, job.body.id);
  assert.equal(done.status, 'done', JSON.stringify(done));
  const file = path.join(TMP, 'e2e', `formats-${job.body.id}.mp4`);
  await download(server, `/api/exports/${job.body.id}/file`, file);
  const codes = decodeFrames(file, W, H).map((f) => frameCode(f, W, H));
  fs.rmSync(file);
  assert.equal(codes.length, Math.round((out - inPoint) * 30));
  return codes;
}

/** Checks each output frame against the source frame that should be on screen. */
function expectCodes(codes: number[], inPoint: number, want: (sourceTime: number) => number, slack = 0): void {
  const wrong = codes.map((c, n) => ({ n, c, w: want(inPoint + n / 30) })).filter(({ c, w }) => Math.abs(c - w) > slack);
  assert.deepEqual(wrong.slice(0, 5), [], `${wrong.length} of ${codes.length} frames are wrong`);
}

/** The picture on screen at time t of a file that only has these (30 fps) frames. */
const held = (frames: number[]) => (t: number) => [...frames].reverse().find((f) => f / 30 <= t + 0.01) ?? frames[0];
const frameAt = (fps: number, delay = 0) => (t: number) => Math.max(0, Math.floor((t - delay) * fps + 0.25));

describe('awkward files', () => {
  test('a variable frame rate video exports the picture that was on screen', async () => {
    const m = await add('vfr.mp4');
    expectCodes(await exportCodes(m.id, 2, 6.9), 2, held([0, 120, 150, 180, 210, 240]));
    expectCodes(await exportCodes(m.id, 0, 8), 0, held([0, 120, 150, 180, 210, 240]));
  });

  test('a slow GIF exports the picture that was on screen', async () => {
    const m = await add('slow.gif');
    expectCodes(await exportCodes(m.id, 1, 5), 1, held([0, 90, 180]));
  });

  test('camera MPEG-TS and MPEG files cut where asked', async () => {
    for (const name of ['camera.mts', 'old.mpg']) {
      const m = await add(name);
      await waitReady(server, m.id);
      expectCodes(await exportCodes(m.id, 0.55, 2), 0.55, frameAt(25), 1);
      // Far into the file, past the four second pieces the export is rendered in.
      expectCodes(await exportCodes(m.id, 7.2, 12.4), 7.2, frameAt(25), 1);
    }
  });

  test('FLV seeks to the right frame', async () => {
    const m = await add('old.flv');
    expectCodes(await exportCodes(m.id, 2.5, 7), 2.5, frameAt(30), 1);
  });

  test('a picture that starts late plays to its end', async () => {
    const m = await add('late.mp4');
    const codes = await exportCodes(m.id, 0, 10);
    expectCodes(codes.slice(30), 1, frameAt(30, 1), 1);
    const still = await api(server, 'GET', `/api/media/${m.id}/still?t=5`);
    assert.equal(still.status, 200);
  });

  test('sound longer than the picture is accepted', async () => {
    const m = await add('longsound.mkv');
    assert.equal(m.type, 'video');
    assert.ok(Math.abs(m.duration - 10) < 0.1, `duration ${m.duration}`);
  });

  test('sound with a guessed header length gets its real length', async () => {
    const aac = await add('raw.aac');
    assert.ok(Math.abs(aac.duration - 30) < 0.1, `raw AAC: ${aac.duration}`);
    const mp3 = await add('noheader.mp3');
    assert.ok(Math.abs(mp3.duration - 20) < 0.15, `MP3 without a header: ${mp3.duration}`);
    const proper = await add('proper.mp3');
    assert.ok(Math.abs(proper.duration - 20) < 0.005, `MP3 with a header: ${proper.duration}`);
  });

  test('an ordinary TIFF is a picture', { skip: process.platform !== 'darwin' }, async () => {
    const png = path.join(SRC, 'frame.png');
    ff(['-i', at('cfr30.mp4'), '-frames:v', '1', png]);
    assert.equal(spawnSync('sips', ['-s', 'format', 'tiff', png, '--out', at('photo.tiff')]).status, 0);
    const m = await add('photo.tiff');
    assert.equal(m.type, 'image');
    assert.equal(m.width, W);
    fs.writeFileSync(at('cut.tiff'), fs.readFileSync(at('photo.tiff')).subarray(0, 3000));
    assert.equal((await upload(server, at('cut.tiff'))).status, 400);
  });

  test('a mono recording keeps its level on both sides', async () => {
    const m = await add('mono.wav');
    const p = await api(server, 'POST', '/api/projects', basicProject({ width: W, height: H, audio: [clip(m.id, 0, 0, 2)] }));
    const job = await api(server, 'POST', `/api/projects/${p.body.id}/exports`);
    assert.equal((await waitExport(server, job.body.id)).status, 'done');
    const file = path.join(TMP, 'e2e', 'formats-mono.mp4');
    await download(server, `/api/exports/${job.body.id}/file`, file);
    // Each channel on its own (ffmpeg's own mono downmix would add 3 dB).
    const peak = (input: string, channel: number) => {
      const r = spawnSync('ffmpeg', ['-v', 'error', '-i', input, '-vn', '-af', `pan=mono|c0=c${channel}`, '-ar', '48000', '-f', 'f32le', 'pipe:1'], { maxBuffer: 1 << 26 });
      assert.equal(r.status, 0, String(r.stderr));
      const samples = new Float32Array(r.stdout.buffer.slice(r.stdout.byteOffset, r.stdout.byteOffset + r.stdout.length));
      return samples.subarray(4800, samples.length - 4800).reduce((max, v) => Math.max(max, Math.abs(v)), 0);
    };
    const original = peak(at('mono.wav'), 0);
    for (const channel of [0, 1]) {
      assert.ok(Math.abs(peak(file, channel) - original) < 0.02, `channel ${channel}: ${peak(file, channel)}, original ${original}`);
    }
  });

  test('a second server on the same data folder stays away', async () => {
    const r = spawnSync(path.join(TMP, '..', 'start.sh'), [], { env: { ...process.env, PORT: String(server.port), DATA_DIR: server.dataDir }, encoding: 'utf8', timeout: 30_000 });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /already using/);
    assert.equal((await api(server, 'GET', '/api/health')).status, 200);
  });
});
