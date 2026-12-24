// The sound effects, measured in real exports: noise reduction, voice
// enhancement, loudness matching and ducking. Also speech recognition.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import {
  api, basicProject, clip, decodeAudio, delay, download, ensureFixtures, fixture, freshDataDir, ROOT, startServer, TMP,
  upload, waitExport, type Server,
} from './helpers.ts';

let server: Server;
const media: Record<string, string> = {};

const sounds: Record<string, [expression: string, seconds: number]> = {
  // Two tone bursts over a steady hiss.
  'noisy.wav': ['0.3*sin(2*PI*1000*t)*(between(t\\,1\\,2)+between(t\\,3\\,4))+0.02*(random(0)*2-1)', 6],
  // Mains hum first, then a tone in the range of speech.
  'hum.wav': ['0.05*sin(2*PI*40*t)*lt(t\\,3)+0.05*sin(2*PI*1000*t)*gte(t\\,3)', 6],
  'quiet.wav': ['0.045*sin(2*PI*440*t)', 4],
  'loud.wav': ['0.56*sin(2*PI*440*t)', 4],
  'music220.wav': ['0.2*sin(2*PI*220*t)', 6],
  'burst.wav': ['0.5*sin(2*PI*1000*t)*between(t\\,2\\,3)', 6],
};

before(async () => {
  await ensureFixtures();
  server = await startServer(freshDataDir('audio'));
  const dir = path.join(TMP, 'e2e', 'sounds');
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, [expression, seconds]] of Object.entries(sounds)) {
    const file = path.join(dir, name);
    const made = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `aevalsrc=${expression}|${expression}:d=${seconds}:s=48000`, file]);
    assert.equal(made.status, 0, String(made.stderr));
    const r = await upload(server, file);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    media[name] = r.body.id;
  }
});

after(async () => {
  await server.stop();
});

async function exportSound(name: string, data: Record<string, unknown>): Promise<Float32Array> {
  const project = await api(server, 'POST', '/api/projects', basicProject({ width: 320, height: 180, ...data }));
  assert.equal(project.status, 201, JSON.stringify(project.body));
  const created = await api(server, 'POST', `/api/projects/${project.body.id}/exports`);
  assert.equal(created.status, 202, JSON.stringify(created.body));
  const done = await waitExport(server, created.body.id);
  assert.equal(done.status, 'done', JSON.stringify(done));
  const file = path.join(TMP, 'e2e', `${name}.mp4`);
  await download(server, `/api/exports/${created.body.id}/file`, file);
  return decodeAudio(file);
}

/** Amplitude of one frequency between two times (Goertzel by hand). */
function tone(a: Float32Array, hz: number, from: number, to: number): number {
  const i0 = Math.round(from * 48000);
  const i1 = Math.round(to * 48000);
  let re = 0;
  let im = 0;
  for (let i = i0; i < i1; i++) {
    const phase = (2 * Math.PI * hz * i) / 48000;
    re += a[i] * Math.cos(phase);
    im += a[i] * Math.sin(phase);
  }
  return (2 * Math.hypot(re, im)) / (i1 - i0);
}

const rms = (a: Float32Array, from: number, to: number) => {
  let s = 0;
  const i0 = Math.round(from * 48000);
  const i1 = Math.round(to * 48000);
  for (let i = i0; i < i1; i++) s += a[i] * a[i];
  return Math.sqrt(s / (i1 - i0));
};
const dB = (ratio: number) => 20 * Math.log10(ratio);

describe('sound effects in the exported video', () => {
  let audio: Float32Array;

  before(async () => {
    audio = await exportSound('effects', {
      audio: [
        clip(media['noisy.wav'], 0, 0, 6),
        clip(media['noisy.wav'], 6, 0, 6, { denoise: true }),
        clip(media['hum.wav'], 12, 0, 6),
        clip(media['hum.wav'], 18, 0, 6, { voice: true }),
        clip(media['quiet.wav'], 24, 0, 4, { normalize: true }),
        clip(media['loud.wav'], 28, 0, 4, { normalize: true }),
        clip(media['quiet.wav'], 32, 0, 4),
        clip(media['loud.wav'], 36, 0, 4),
      ],
    });
  });

  test('noise reduction removes the hiss and keeps the tone', () => {
    const hiss = dB(rms(audio, 6 + 2.3, 6 + 2.8) / rms(audio, 2.3, 2.8));
    assert.ok(hiss < -10, `hiss changed by ${hiss.toFixed(1)} dB`);
    const kept = dB(tone(audio, 1000, 6 + 3.2, 6 + 3.8) / tone(audio, 1000, 3.2, 3.8));
    assert.ok(Math.abs(kept) < 3, `tone changed by ${kept.toFixed(1)} dB`);
  });

  test('noise reduction does not move the sound against the picture', async () => {
    const onset = (from: number) => audio.findIndex((v, i) => i > from * 48000 && Math.abs(v) > 0.2) / 48000;
    for (const at of [1, 3, 7, 9]) {
      const found = onset(at - 0.5);
      assert.ok(Math.abs(found - at) < 0.005, `burst expected at ${at} s came at ${found.toFixed(4)} s`);
    }
    const length = async (fx: string) =>
      Number((await api(server, 'GET', `/api/media/${media['noisy.wav']}/pcm${fx}`)).headers.get('content-length'));
    assert.equal(await length('?fx=dn'), await length(''));
    assert.equal(await length('?fx=vx'), await length(''));
  });

  test('voice enhancement takes out the hum', () => {
    const before = dB(tone(audio, 40, 12.5, 14.5) / tone(audio, 1000, 15.5, 17.5));
    const after = dB(tone(audio, 40, 18.5, 20.5) / tone(audio, 1000, 21.5, 23.5));
    assert.ok(after - before < -8, `hum against voice: ${before.toFixed(1)} dB before, ${after.toFixed(1)} dB after`);
  });

  test('loudness matching brings quiet and loud to the same level', () => {
    const apart = dB(tone(audio, 440, 36.5, 39.5) / tone(audio, 440, 32.5, 35.5));
    assert.ok(apart > 18, `the two files differ by ${apart.toFixed(1)} dB`);
    const matched = dB(tone(audio, 440, 28.5, 31.5) / tone(audio, 440, 24.5, 27.5));
    assert.ok(Math.abs(matched) < 2, `after matching they differ by ${matched.toFixed(1)} dB`);
  });
});

describe('ducking in the exported video', () => {
  const mixed = (name: string, speech: Record<string, unknown>) =>
    exportSound(name, {
      audio: [
        clip(media['music220.wav'], 0, 0, 6, { duck: true, track: 0 }),
        clip(media['burst.wav'], 0, 0, 6, { track: 1, ...speech }),
      ],
    });

  test('lowers the music while somebody speaks, then brings it back', async () => {
    const audio = await mixed('duck', {});
    const alone = tone(audio, 220, 0.5, 1.4);
    const under = tone(audio, 220, 2.2, 2.8) / alone;
    assert.ok(under > 0.2 && under < 0.36, `music under speech: ${under.toFixed(2)} of its level`);
    const back = tone(audio, 220, 4.5, 5.5) / alone;
    assert.ok(back > 0.95 && back < 1.05, `music afterwards: ${back.toFixed(2)}`);
  });

  test('is not set off by a clip that is turned all the way down', async () => {
    const audio = await mixed('duck-silent', { volume: 0 });
    const under = tone(audio, 220, 2.2, 2.8) / tone(audio, 220, 0.5, 1.4);
    assert.ok(under > 0.95, `music next to a silent clip: ${under.toFixed(2)} of its level`);
  });
});

test('the sound effects cope with very short and completely silent files', async () => {
  const dir = path.join(TMP, 'e2e', 'sounds');
  for (const [name, source] of [['blip.wav', 'sine=frequency=600:duration=0.2'], ['silence.wav', 'anullsrc=duration=2']]) {
    const file = path.join(dir, name);
    assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', source, '-ar', '48000', '-ac', '2', file]).status, 0);
    const { body } = await upload(server, file);
    const bytes = async (fx: string) => {
      const r = await api(server, 'GET', `/api/media/${body.id}/pcm${fx}`);
      assert.equal(r.status, 200, `${name} ${fx}: ${JSON.stringify(r.body).slice(0, 200)}`);
      return Number(r.headers.get('content-length'));
    };
    const plain = await bytes('');
    for (const fx of ['?fx=dn', '?fx=vx', '?fx=dn-vx']) assert.equal(await bytes(fx), plain, `${name} ${fx}`);
    const slowed = (await bytes('?fx=t0.250-dn')) / plain;
    assert.ok(slowed > 3.2 && slowed < 5, `${name} at a quarter of the speed is ${slowed.toFixed(2)} times as long`);
  }
});

const installed = fs.existsSync(path.join(ROOT, 'models'));
test('recognises speech with a time for every word', { skip: !(installed && process.platform === 'darwin') }, async () => {
  const r = await upload(server, fixture('voice.wav'));
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const started = await api(server, 'POST', `/api/media/${r.body.id}/transcribe`, { language: 'en' });
  assert.equal(started.status, 202, JSON.stringify(started.body));
  let state: any;
  for (let i = 0; i < 1200; i++) {
    state = (await api(server, 'GET', `/api/media/${r.body.id}/transcript?language=en`)).body;
    if (state.status === 'done' || state.status === 'failed') break;
    await delay(250);
  }
  assert.equal(state.status, 'done', JSON.stringify(state));
  const text = state.words.map((w: any) => w.text).join(' ');
  for (const word of ['welcome', 'channel', 'today', 'started']) assert.match(text, new RegExp(word, 'i'));
  let previous = 0;
  for (const w of state.words) {
    assert.ok(w.start >= previous - 0.05 && w.end >= w.start && w.end <= r.body.duration + 0.5, `${w.text} ${w.start}–${w.end}`);
    previous = w.start;
  }
  // The pause of one and a half seconds shows up between the two sentences.
  const lets = state.words.findIndex((w: any) => /let/i.test(w.text));
  assert.ok(state.words[lets].start - state.words[lets - 1].end > 0.8, JSON.stringify(state.words));
});
