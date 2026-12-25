// Loudness measurement, the loudness gain and its limiter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { analyzeAudio } from '../../shared/audio/analysis.ts';
import { CEILING, LIMIT_BLOCK, limiterReduction } from '../../shared/audio/limiter.ts';
import { createLoudnessMeter, createSummary, gainCeiling, limitedLoudness } from '../../shared/audio/loudness.ts';
import { createMixer, softLimit } from '../../shared/audio/mixer.ts';
import type { AudioProvider, Mixer, PcmSource } from '../../shared/audio/types.ts';
import type { AudioClip, Clip, MediaInfo, ProjectData } from '../../shared/types.ts';
import { loudnessGain } from '../../web/src/engine/audio/measure.ts';

const SR = 48000;

function source(x: Float32Array): PcmSource {
  return {
    length: x.length,
    read(start, count, l, r) {
      l.fill(0, 0, count);
      r.fill(0, 0, count);
      const a = Math.max(0, -start), b = Math.min(count, x.length - start);
      if (b <= a) return;
      l.set(x.subarray(start + a, start + b), a);
      r.set(x.subarray(start + a, start + b), a);
    },
  };
}
const make = (seconds: number, f: (i: number) => number) => Float32Array.from({ length: Math.round(seconds * SR) }, (_, i) => f(i));
const sine = (hz: number, amp: number) => (i: number) => amp * Math.sin((2 * Math.PI * hz * i) / SR);
const db = (v: number) => 10 ** (v / 20);
function random(seed: number) {
  let s = seed;
  return () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296;
}

/** syllables of a voice: harmonics with a peaky shape, pauses, the odd loud consonant */
function speech(seconds: number, amp: number, seed = 1): Float32Array {
  const rnd = random(seed);
  const x = new Float32Array(Math.round(seconds * SR));
  for (let at = 0; at < x.length;) {
    const length = Math.round((0.08 + rnd() * 0.22) * SR);
    const hz = 100 + rnd() * 90;
    const loud = amp * (0.4 + rnd() * 0.6);
    for (let i = 0; i < length && at + i < x.length; i++) {
      let v = 0;
      for (let h = 1; h <= 8; h++) v += Math.sin((2 * Math.PI * hz * h * i) / SR) / h;
      x[at + i] = loud * v * 0.5 * Math.sin((Math.PI * i) / length) + (rnd() - 0.5) * 0.001;
    }
    at += length + Math.round(rnd() * rnd() * 0.3 * SR);
  }
  return x;
}

function library(sources: Record<string, Float32Array>): { media: Record<string, MediaInfo>; provider: AudioProvider } {
  const media: Record<string, MediaInfo> = {};
  const pcm: Record<string, PcmSource> = {};
  for (const [id, x] of Object.entries(sources)) {
    pcm[id] = source(x);
    media[id] = { id, type: 'video', duration: x.length / SR, width: 640, height: 360, fps: 30, hasAudio: true };
  }
  return { media, provider: { pcm: (id) => pcm[id] ?? null, analysis: (id) => (pcm[id] ? analyzeAudio(pcm[id]) : null) } };
}
const clip = (id: string, mediaId: string, start: number, inn: number, out: number, more: Partial<Clip> = {}): Clip =>
  ({ id, mediaId, start, in: inn, out, volume: 1, fadeIn: 0, fadeOut: 0, ...more });
const sound = (id: string, mediaId: string, start: number, inn: number, out: number, more: Partial<AudioClip> = {}): AudioClip =>
  ({ id, mediaId, start, in: inn, out, volume: 1, fadeIn: 0, fadeOut: 0, ...more });
const project = (more: Partial<ProjectData> = {}): ProjectData =>
  ({ name: 't', width: 1280, height: 720, fps: 30, clips: [], audio: [], titles: [], ...more });

function renderAll(m: Mixer) {
  const l = new Float32Array(m.length);
  const r = new Float32Array(m.length);
  m.render(0, m.length, l, r);
  return { l, r };
}
const peakOf = (x: Float32Array) => x.reduce((p, v) => Math.max(p, Math.abs(v)), 0);
function measure(l: Float32Array, r: Float32Array) {
  const m = createLoudnessMeter();
  m.push(l, r);
  return m.integrated();
}
const close = (a: number, b: number, eps: number, what = '') => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a} is not within ${eps} of ${b}`);

// ---------------------------------------------------------------- the meter

test('meter: the reference levels of the EBU test signals', () => {
  // Tech 3341 cases 1 and 2: a stereo 1 kHz sine at -23 (-33) dBFS reads -23 (-33) LUFS
  for (const level of [-23, -33]) {
    const x = make(20, sine(1000, db(level)));
    close(measure(x, x), level, 0.1, `${level}`);
  }
  // case 3: quiet, -23, quiet: the relative gate leaves the loud part only
  const x = make(80, (i) => sine(1000, db(i < 10 * SR || i >= 70 * SR ? -36 : -23))(i));
  close(measure(x, x), -23, 0.1, 'relative gate');
  // silence is gated out altogether
  const y = make(20, (i) => (i < 10 * SR ? sine(1000, db(-23))(i) : 0));
  close(measure(y, y), -23, 0.1, 'absolute gate');
  assert.equal(measure(new Float32Array(SR), new Float32Array(SR)), -Infinity);
  // one channel only is 3 dB quieter
  const one = make(5, sine(1000, db(-23)));
  close(measure(one, new Float32Array(one.length)), -26, 0.1, 'one channel');
});

test('meter: in pieces, with a count, and the peak', () => {
  const x = speech(8, 0.3);
  const m = createLoudnessMeter();
  const buffer = new Float32Array(7001);
  for (let at = 0; at < x.length; at += 7001) {
    const n = Math.min(7001, x.length - at);
    buffer.fill(0.99);
    buffer.set(x.subarray(at, at + n));
    m.push(buffer, buffer, n); // what is behind `n` must not count
  }
  assert.equal(m.integrated(), measure(x, x));
  assert.equal(m.peak(), peakOf(x));
});

test('meter: agrees with ffmpeg ebur128', (t) => {
  const l = speech(30, 0.2, 3), r = speech(30, 0.05, 9);
  for (let i = 0; i < l.length; i++) l[i] += 0.02 * Math.sin((2 * Math.PI * 55 * i) / SR) + (i % SR < 500 ? 0.3 * Math.sin(i) : 0);
  const both = new Float32Array(l.length * 2);
  for (let i = 0; i < l.length; i++) {
    both[2 * i] = l[i];
    both[2 * i + 1] = r[i];
  }
  const run = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', 'pipe:0', '-af', 'ebur128', '-f', 'null', '-'], { input: Buffer.from(both.buffer), maxBuffer: 1 << 26 });
  const summary = String(run.stderr).split('Summary:')[1];
  if (!summary) return t.skip('ffmpeg has no ebur128');
  const theirs = Number(/I:\s*(-?[\d.]+) LUFS/.exec(summary)![1]);
  close(measure(l, r), theirs, 0.15, 'against ffmpeg');
});

// ---------------------------------------------------------------- gain and limiter

test('without a loudness setting nothing changes; a small gain only multiplies', () => {
  const lib = library({ m: speech(4, 0.3) });
  const p = project({ clips: [clip('a', 'm', 0, 0, 4)] });
  const plain = renderAll(createMixer(p, lib.media, lib.provider));
  assert.deepEqual(renderAll(createMixer({ ...p, loudness: null }, lib.media, lib.provider)), plain);
  const doubled = renderAll(createMixer({ ...p, loudness: { target: -14, gain: 1.5 } }, lib.media, lib.provider));
  assert.ok(peakOf(plain.l) * 1.5 < CEILING);
  for (let i = 0; i < plain.l.length; i += 7) close(doubled.l[i], plain.l[i] * 1.5, 1e-7, `at ${i}`);
});

test('the gain may be 32, and nothing ever passes the ceiling', () => {
  const x = speech(6, 0.5, 5);
  for (let i = 0; i < x.length; i += 20011) x[i] = i % 2 ? 0.97 : -0.97; // clicks
  const lib = library({ m: x, n: make(6, sine(61, 0.6)) });
  for (const gain of [1.7, 6, 32, 1000]) {
    const p = project({ clips: [clip('a', 'm', 0, 0, 6, { volume: 2 })], audio: [sound('b', 'n', 1, 0, 4)], loudness: { target: -14, gain } });
    const { l, r } = renderAll(createMixer(p, lib.media, lib.provider));
    assert.ok(peakOf(l) <= CEILING + 1e-6 && peakOf(r) <= CEILING + 1e-6, `gain ${gain}: ${peakOf(l)}`);
    assert.ok(peakOf(l) > CEILING * 0.95, 'and it goes right up to it');
    assert.ok(l.every(Number.isFinite));
  }
  // gain 0 and nonsense are handled
  const silent = renderAll(createMixer(project({ clips: [clip('a', 'm', 0, 0, 1)], loudness: { target: -14, gain: 0 } }), lib.media, lib.provider));
  assert.equal(peakOf(silent.l), 0);
});

test('the limiter is clean: a steady tone stays a steady tone, an isolated peak is soft', () => {
  for (const hz of [45, 100, 440, 3000]) {
    const lib = library({ m: make(3, sine(hz, 0.5)) });
    const p = project({ audio: [sound('a', 'm', 0, 0, 3)], loudness: { target: -14, gain: 4 } });
    const { l } = renderAll(createMixer(p, lib.media, lib.provider));
    // after the start, the output is the input times one constant: no distortion at all
    let lo = Infinity, hi = 0;
    for (let i = SR; i < 2 * SR; i++) {
      const s = 0.5 * Math.sin((2 * Math.PI * hz * i) / SR);
      if (Math.abs(s) < 0.1) continue;
      lo = Math.min(lo, l[i] / s);
      hi = Math.max(hi, l[i] / s);
    }
    assert.ok(hi - lo < 0.02 * hi, `${hz} Hz: the gain ripples between ${lo} and ${hi}`);
    // (the highest sample of a low tone lies a hair under its crest)
    assert.ok(hi * 0.5 <= CEILING * 1.0001 && hi * 0.5 > CEILING * 0.97, `${hz} Hz at ${hi * 0.5}`);
  }
  // quiet tone with one loud burst: the gain comes down smoothly before it and recovers after
  const x = make(3, (i) => sine(500, i >= SR && i < SR + 2400 ? 0.8 : 0.1)(i));
  const lib = library({ m: x });
  const { l } = renderAll(createMixer(project({ audio: [sound('a', 'm', 0, 0, 3)], loudness: { target: -14, gain: 3 } }), lib.media, lib.provider));
  const gainAt = (i: number) => {
    // peak of one period around i, over the input's
    let out = 0, input = 0;
    for (let k = i - 48; k < i + 48; k++) {
      out = Math.max(out, Math.abs(l[k]));
      input = Math.max(input, Math.abs(x[k]));
    }
    return out / input;
  };
  close(gainAt(SR - 4000), 3, 0.01, 'long before');
  close(gainAt(SR + 1200), CEILING / 0.8, 0.02, 'inside the burst');
  close(gainAt(2 * SR), 3, 0.01, 'recovered');
  let worst = 0;
  for (let i = SR - 1000; i < SR + 16000; i += 96) worst = Math.max(worst, Math.abs(gainAt(i + 96) - gainAt(i)));
  assert.ok(worst < 1, `gain steps by ${worst}`);
});

function busy(loudness = 9) {
  const lib = library({ v: speech(20, 0.12, 2), mu: make(20, sine(330, 0.05)) });
  const p = project({
    clips: [
      clip('1', 'v', 0, 1, 5.3, { audioFx: { voice: true, denoise: 0.5 }, fadeIn: 0.5 }),
      clip('2', 'v', 4.3, 6, 12, { speed: 1.5, transition: { type: 'dissolve', duration: 1 } }),
      clip('3', 'v', 8.3, 13, 16),
    ],
    audio: [sound('m', 'mu', 0, 0, 12, { role: 'music', fadeOut: 2 })],
    ducking: { enabled: true, amount: 0.7 },
    masterVolume: 1.4,
    loudness: { target: -14, gain: loudness },
  });
  return { p, lib };
}

test('with a gain, any chunking and any start give the same samples', () => {
  const { p, lib } = busy();
  const whole = renderAll(createMixer(p, lib.media, lib.provider));
  assert.ok(peakOf(whole.l) <= CEILING + 1e-6 && peakOf(whole.l) > 0.8, 'the limiter is at work');
  const rnd = random(11);
  const seq = createMixer(p, lib.media, lib.provider);
  for (let at = 0; at < seq.length;) {
    const n = Math.min(seq.length - at, 1 + Math.floor(rnd() ** 2 * 30000));
    const l = new Float32Array(n), r = new Float32Array(n);
    seq.render(at, n, l, r);
    assert.deepEqual(l, whole.l.slice(at, at + n), `sequential at ${at}+${n}`);
    assert.deepEqual(r, whole.r.slice(at, at + n));
    at += n;
  }
  let jump = createMixer(p, lib.media, lib.provider);
  for (let k = 0; k < 60; k++) {
    if (k % 9 === 0) jump = createMixer(p, lib.media, lib.provider);
    const at = Math.floor(rnd() * jump.length);
    const n = Math.min(jump.length - at, 1 + Math.floor(rnd() * (k % 2 ? 300 : 20000)));
    const l = new Float32Array(n), r = new Float32Array(n);
    jump.render(at, n, l, r);
    assert.deepEqual(l, whole.l.slice(at, at + n), `random access at ${at}+${n}`);
  }
  const l = new Float32Array(100).fill(1), r = new Float32Array(100).fill(1);
  jump.render(jump.length + 5, 100, l, r);
  assert.ok(l.every((v) => v === 0) && r.every((v) => v === 0));
});

test('with a gain, needs() names what render() reads, and a missing file is not remembered as silent', () => {
  const { p, lib } = busy();
  let allowed: { mediaId: string; from: number; to: number }[] = [];
  const unannounced: string[] = [];
  const strict: AudioProvider = {
    analysis: lib.provider.analysis,
    pcm(id) {
      const real = lib.provider.pcm(id)!;
      return {
        length: real.length,
        read(start, count, l, r) {
          const a = Math.max(0, start), b = Math.min(real.length, start + count);
          if (b > a && !allowed.some((x) => x.mediaId === id && x.from <= a && x.to >= b)) unannounced.push(`${id} ${a}..${b}`);
          real.read(start, count, l, r);
        },
      };
    },
  };
  const rnd = random(5);
  for (let k = 0; k < 30; k++) {
    const m = createMixer(p, lib.media, strict);
    const at = Math.floor(rnd() * m.length);
    const n = 1 + Math.floor(rnd() * 9600);
    allowed = m.needs(at, n);
    m.render(at, n, new Float32Array(n), new Float32Array(n));
    assert.deepEqual(unannounced.slice(0, 3), [], `render(${at}, ${n})`);
  }
  // while the voice is missing the neighbourhood of a chunk is silent; it must be looked at again
  let available = false;
  const late = createMixer(p, lib.media, { analysis: lib.provider.analysis, pcm: (id) => (available || id !== 'v' ? lib.provider.pcm(id) : null) });
  const l = new Float32Array(4800), r = new Float32Array(4800);
  late.render(2 * SR, 4800, l, r);
  available = true;
  late.render(2 * SR + 4800, 4800, l, r);
  const right = createMixer(p, lib.media, lib.provider);
  const wantL = new Float32Array(4800), wantR = new Float32Array(4800);
  right.render(2 * SR + 4800, 4800, wantL, wantR);
  assert.deepEqual(l, wantL);
});

// ---------------------------------------------------------------- matching

/** what measureLoudness does in its worker */
function measureMix(p: ProjectData, lib: ReturnType<typeof library>) {
  const m = createMixer({ ...p, loudness: null }, lib.media, lib.provider, { unlimited: true });
  const { l, r } = renderAll(m);
  const summary = createSummary(m.length);
  summary.push(l, r, m.length);
  const meter = createLoudnessMeter();
  meter.push(l.map(softLimit), r.map(softLimit));
  return { lufs: meter.integrated(), peak: meter.peak(), detail: summary.finish() };
}

test('a quiet speech mix is brought to -14 LUFS, limiter and all', () => {
  for (const [amp, seed] of [[0.05, 1], [0.12, 4], [0.5, 8]] as const) {
    const lib = library({ v: speech(30, amp, seed) });
    const p = project({ clips: [clip('a', 'v', 0, 0, 30)] });
    const measured = measureMix(p, lib);
    const { gain, reaches } = loudnessGain(measured, -14);
    const { l, r } = renderAll(createMixer({ ...p, loudness: { target: -14, gain } }, lib.media, lib.provider));
    const got = measure(l, r);
    close(got, reaches, 0.1, `foreseen ${reaches}, got ${got}, gain ${gain}`);
    close(got, -14, 0.3, `from ${measured.lufs} with peak ${measured.peak}, gain ${gain}`);
    assert.ok(peakOf(l) <= CEILING + 1e-6);
  }
  // loud material is turned down
  const lib = library({ v: make(10, sine(1000, 0.8)) });
  const measured = measureMix(project({ clips: [clip('a', 'v', 0, 0, 10)] }), lib);
  const { gain, reaches } = loudnessGain(measured, -14);
  assert.ok(gain < 0.3);
  close(reaches, -14, 0.1);
});

test('a single click does not stop the match; constant peaks do', () => {
  const x = speech(20, 0.06, 6);
  x[5 * SR] = 0.99;
  const lib = library({ v: x });
  const p = project({ clips: [clip('a', 'v', 0, 0, 20)] });
  close(loudnessGain(measureMix(p, lib), -14).reaches, -14, 0.3, 'one click');
  // all peaks, hardly any loudness: stop short rather than crush it
  const spiky = library({ v: make(10, (i) => (i % 2400 < 24 ? 0.5 * Math.sin(i / 3) : 0.001 * Math.sin(i / 7))) });
  const measured = measureMix(project({ clips: [clip('a', 'v', 0, 0, 10)] }), spiky);
  const match = loudnessGain(measured, -14);
  assert.ok(match.reaches < -18, String(match.reaches));
  close(match.gain, gainCeiling(measured.detail), 1e-9);
  assert.ok(match.gain <= 32);
  close(limitedLoudness(measured.detail, match.gain), match.reaches, 1e-9);
  // without the details only lufs and peak are used
  const blind = loudnessGain({ lufs: -30, peak: 0.1 }, -14);
  close(blind.gain, 10 ** (16 / 20), 1e-9);
  close(blind.reaches, -14, 1e-9);
  close(loudnessGain({ lufs: -60, peak: 0.01 }, -14).gain, 32, 1e-9);
  assert.equal(loudnessGain({ lufs: -Infinity, peak: 0 }, -14).gain, 1);
});

test('the limiter grid has 75 blocks to a 100 ms step', () => {
  assert.equal(SR / 10 / LIMIT_BLOCK, 75);
});

test('the limiter reduction is what its definition says: attack, hold and release', () => {
  const rnd = random(21);
  const shape = (d: number) => (d < 0 ? 0.5 + 0.5 * Math.cos((Math.PI * -d) / 5) : d <= 16 ? 1 : (1 - (d - 16) / 151) ** 2);
  for (let round = 0; round < 100; round++) {
    const n = 50 + Math.floor(rnd() * 800);
    const flat = rnd() < 0.3;
    const need = Float32Array.from({ length: n }, () => (rnd() < 0.5 ? 0 : flat ? Math.round(rnd() * 3) : rnd() * 12));
    const from = Math.floor(rnd() * n), to = from + Math.floor(rnd() * 300);
    const out = new Float64Array(to - from + 1);
    limiterReduction(need, 0, from, to, out);
    for (let k = from; k <= to; k++) {
      let want = 0;
      for (let j = k - 166; j <= k + 4; j++) want = Math.max(want, Math.max(need[j - 1] ?? 0, need[j] ?? 0) * shape(k - j));
      assert.equal(out[k - from], want, `round ${round} at ${k}`);
    }
  }
});
