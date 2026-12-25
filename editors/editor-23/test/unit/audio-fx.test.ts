// Time stretching, noise reduction, voice enhancement, equaliser and the file analysis.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMixer } from '../../shared/audio/mixer.ts';
import { analyzeAudio } from '../../shared/audio/analysis.ts';
import { FFT } from '../../shared/audio/fft.ts';
import type { PcmSource } from '../../shared/audio/types.ts';
import type { AudioFx, Clip, MediaInfo, ProjectData } from '../../shared/types.ts';

const SR = 48000;

function source(seconds: number, gen: (i: number) => number, right?: (i: number) => number): PcmSource {
  const n = Math.round(seconds * SR);
  const L = Float32Array.from({ length: n }, (_, i) => gen(i));
  const R = right ? Float32Array.from({ length: n }, (_, i) => right(i)) : L;
  return {
    length: n,
    read(start, count, l, r) {
      l.fill(0, 0, count);
      r.fill(0, 0, count);
      const a = Math.max(0, -start);
      const b = Math.min(count, n - start);
      if (b <= a) return;
      l.set(L.subarray(start + a, start + b), a);
      r.set(R.subarray(start + a, start + b), a);
    },
  };
}
const tone = (hz: number, amp = 0.5) => (i: number) => amp * Math.sin((2 * Math.PI * hz * i) / SR);
function noise(amp: number, seed = 1) {
  let s = seed;
  return () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296 - 0.5) * 2 * amp;
}

function mixOne(src: PcmSource, more: Partial<Clip> = {}, out?: number) {
  const media: Record<string, MediaInfo> = { m: { id: 'm', type: 'video', duration: src.length / SR, width: 1, height: 1, fps: 30, hasAudio: true } };
  const clip: Clip = { id: 'c', mediaId: 'm', start: 0, in: 0, out: out ?? src.length / SR, volume: 1, fadeIn: 0, fadeOut: 0, ...more };
  const p: ProjectData = { name: 't', width: 16, height: 16, fps: 30, clips: [clip], audio: [], titles: [] };
  const analysis = analyzeAudio(src);
  const mixer = createMixer(p, media, { pcm: () => src, analysis: () => analysis });
  const l = new Float32Array(mixer.length), r = new Float32Array(mixer.length);
  mixer.render(0, mixer.length, l, r);
  return { l, r, mixer };
}

function rms(x: Float32Array, from = 0, to = x.length) {
  from = Math.round(from);
  to = Math.round(to);
  let s = 0;
  for (let i = from; i < to; i++) s += x[i] * x[i];
  return Math.sqrt(s / (to - from));
}
/** strongest frequency (Hz) of 32768 samples from `from` */
function dominant(x: Float32Array, from: number) {
  const N = 32768;
  const fft = new FFT(N);
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let i = 0; i < N; i++) re[i] = x[from + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  fft.transform(re, im);
  const mag = (k: number) => Math.hypot(re[k], im[k]);
  let best = 1;
  for (let k = 1; k < N / 2; k++) if (mag(k) > mag(best)) best = k;
  const a = Math.log(mag(best - 1) + 1e-12), b = Math.log(mag(best)), c = Math.log(mag(best + 1) + 1e-12);
  return ((best + (0.5 * (a - c)) / (a - 2 * b + c)) * SR) / N;
}
function amplitude(x: Float32Array, hz: number, from: number, to: number) {
  from = Math.round(from);
  to = Math.round(to);
  let re = 0, im = 0, w = 0;
  for (let i = from; i < to; i++) {
    const h = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i - from)) / (to - from));
    re += x[i] * h * Math.cos((2 * Math.PI * hz * i) / SR);
    im += x[i] * h * Math.sin((2 * Math.PI * hz * i) / SR);
    w += h;
  }
  return (2 * Math.hypot(re, im)) / w;
}

test('speed changes the length but not the pitch', () => {
  for (const hz of [55, 110, 440, 1234]) {
    const src = source(12, tone(hz, 0.4));
    for (const speed of [0.1, 0.5, 0.8, 1.25, 2, 3.7, 8]) {
      const used = speed < 0.3 ? 0.6 : 12;
      const { l } = mixOne(src, { speed }, used);
      assert.equal(l.length, Math.round((used / speed) * SR), `length at ${speed}x`);
      if (l.length < 40000) continue;
      const found = dominant(l, Math.floor((l.length - 32768) / 2));
      assert.ok(Math.abs(found - hz) < Math.max(1.5, hz * 0.006), `${hz} Hz at ${speed}x became ${found}`);
      // no amplitude dips: every 20 ms (about one period of the lowest tone) keeps its level
      let low = Infinity, high = 0;
      const win = hz < 80 ? 2 * Math.round(SR / hz) : 960;
      for (let at = 960; at + win < l.length - 960; at += win) {
        const v = rms(l, at, at + win);
        low = Math.min(low, v);
        high = Math.max(high, v);
      }
      assert.ok(low > 0.4 * Math.SQRT1_2 * 0.8 && high < 0.4 * Math.SQRT1_2 * 1.12, `${hz} Hz at ${speed}x level ${low}..${high}`);
    }
  }
});

test('stretched speech-like sound keeps its events in place and has no clicks', () => {
  // a pitched sound with harmonics whose pitch glides, pulsing four times a second
  let phase = 0;
  const voice = source(20, (i) => {
    const t = i / SR;
    phase += (2 * Math.PI * (130 + 30 * Math.sin(t * 2))) / SR;
    const envelope = Math.max(0, Math.sin(Math.PI * ((t * 4) % 1))) ** 2;
    return envelope * (0.3 * Math.sin(phase) + 0.15 * Math.sin(2 * phase) + 0.08 * Math.sin(3 * phase));
  });
  for (const speed of [0.75, 1.5, 2.5]) {
    const { l } = mixOne(voice, { speed });
    let worst = 0;
    for (let i = 1; i < l.length; i++) worst = Math.max(worst, Math.abs(l[i] - l[i - 1]));
    assert.ok(worst < 0.04, `click at ${speed}x: ${worst}`);
    // the quiet point between pulses arrives when it should (within one video frame)
    for (let pulse = 1; pulse < 60; pulse += 7) {
      const expected = (pulse * 0.25 * SR) / speed;
      let best = 0, level = Infinity;
      const span = Math.round((0.1 * SR) / speed);
      for (let at = Math.round(expected - span); at < expected + span; at += 48) {
        const v = rms(l, at - 240, at + 240);
        if (v < level) { level = v; best = at; }
      }
      assert.ok(Math.abs(best - expected) < SR / 30, `pulse ${pulse} at ${speed}x is ${(best - expected) / SR} s off`);
    }
  }
});

test('a short sound in stretched audio stays within a frame of its place', () => {
  // 100 ms beeps once a second (time compression may legitimately drop a single-sample click)
  const src = source(10, (i) => (i % SR >= 24000 && i % SR < 28800 ? tone(1500, 0.6)(i) : 0.001 * Math.sin(i)));
  for (const speed of [0.5, 2, 4]) {
    const { l } = mixOne(src, { speed });
    for (let k = 0; k < 9; k++) {
      const expected = Math.round(((k + 0.5) * SR) / speed);
      let found = -1;
      for (let i = Math.max(0, expected - SR / 8); i < Math.min(l.length, expected + SR / 8); i++) {
        if (Math.abs(l[i]) > 0.15) { found = i; break; }
      }
      assert.ok(found >= 0, `beep ${k} lost at ${speed}x`);
      assert.ok(Math.abs(found - expected) <= SR / 30, `beep ${k} at ${speed}x is ${(found - expected) / SR} s off`);
    }
  }
});

test('noise reduction lowers the noise and keeps the tone', () => {
  const hiss = noise(0.02), hiss2 = noise(0.02, 9);
  // two seconds of noise alone, then a tone on top, then noise again
  const talk = (i: number) => (i >= 2 * SR && i < 5 * SR ? tone(440, 0.25)(i) + tone(1800, 0.05)(i) : 0);
  const src = source(7, (i) => talk(i) + hiss(), (i) => talk(i) + hiss2());
  const analysis = analyzeAudio(src);
  assert.equal(analysis.noise.length, 513);
  const clean = mixOne(src).l;
  for (const [amount, minimum] of [[1, 20], [0.5, 10]]) {
    const { l, r } = mixOne(src, { audioFx: { denoise: amount } });
    for (const [x, name] of [[l, 'left'], [r, 'right']] as const) {
      const before = rms(x, 0.3 * SR, 1.8 * SR), quiet = 20 * Math.log10(rms(clean, 0.3 * SR, 1.8 * SR) / before);
      assert.ok(quiet > minimum, `${name} noise only reduced by ${quiet.toFixed(1)} dB at ${amount}`);
      assert.ok(20 * Math.log10(rms(clean, 5.5 * SR, 6.8 * SR) / rms(x, 5.5 * SR, 6.8 * SR)) > minimum);
      assert.ok(Math.abs(20 * Math.log10(amplitude(x, 440, 3 * SR, 4 * SR) / 0.25)) < 0.5, 'tone kept');
      assert.ok(Math.abs(20 * Math.log10(amplitude(x, 1800, 3 * SR, 4 * SR) / 0.05)) < 1.5, 'harmonic kept');
    }
  }
  // zero strength changes nothing
  assert.deepEqual(mixOne(src, { audioFx: { denoise: 0 } }).l, clean);
});

test('noise reduction does not eat sound that has no noise-only pauses', () => {
  // a clean tone after digital silence: there is no noise floor, the tone must survive
  const clean = source(4, (i) => (i > SR ? tone(330, 0.3)(i) : 0));
  const a = mixOne(clean, { audioFx: { denoise: 1 } }).l;
  for (let i = 2 * SR; i < 3 * SR; i++) assert.ok(Math.abs(a[i] - tone(330, 0.3)(i)) < 2e-3);
  // steady noise under a tone that never stops: noise goes down, the tone stays
  const hiss = noise(0.02);
  const mixed = source(5, (i) => tone(330, 0.2)(i) + hiss());
  const b = mixOne(mixed, { audioFx: { denoise: 0.8 } }).l;
  assert.ok(Math.abs(20 * Math.log10(amplitude(b, 330, 2 * SR, 3 * SR) / 0.2)) < 0.5, 'tone kept');
  const residual = b.map((v, i) => v - tone(330, 0.2)(i));
  assert.ok(20 * Math.log10(rms(residual, SR, 4 * SR) / (0.02 / Math.sqrt(3))) < -10, 'noise reduced');
});

test('processed blocks join without steps', () => {
  const hiss = noise(0.01);
  const src = source(12, (i) => tone(200, 0.3)(i) + (i < SR ? 0 : tone(3000, 0.1)(i)) + hiss());
  const { l } = mixOne(src, { audioFx: { voice: true, denoise: 0.3, eq: { low: 4, mid: -3, high: 2 } } });
  // the largest sample step anywhere after the start is no larger than inside a block
  let inside = 0, edges = 0;
  for (let i = 2 * SR; i < l.length - 100; i++) {
    const step = Math.abs(l[i] - l[i - 1]);
    const near = i % 65536 < 600 || i % 65536 > 65536 - 100;
    if (near) edges = Math.max(edges, step);
    else inside = Math.max(inside, step);
  }
  assert.ok(edges < inside * 1.1, `${edges} at block edges, ${inside} inside`);
  // and the level does not pump at block boundaries
  for (let k = 2; k * 65536 + 4800 < l.length; k++) {
    const ratio = rms(l, k * 65536, k * 65536 + 4800) / rms(l, k * 65536 - 4800, k * 65536);
    assert.ok(Math.abs(20 * Math.log10(ratio)) < 0.5, `level step ${ratio} at block ${k}`);
  }
});

test('equaliser changes only its band', () => {
  const src = source(3, (i) => tone(60, 0.05)(i) + tone(1100, 0.05)(i) + tone(12000, 0.05)(i));
  const level = (eq: AudioFx['eq']) => {
    const { l } = mixOne(src, { audioFx: { eq } });
    return [60, 1100, 12000].map((hz) => 20 * Math.log10(amplitude(l, hz, SR, 2 * SR) / 0.05));
  };
  const check = (got: number[], want: number[]) => got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) < 1.5, `band ${i}: ${v} dB, wanted ${want[i]}`));
  check(level({ low: 12 }), [12, 0, 0]);
  check(level({ low: -12 }), [-12, 0, 0]);
  check(level({ mid: 9 }), [0, 9, 0]);
  check(level({ high: -18 }), [0, 0, -18]);
  check(level({ high: 6, low: 6 }), [6, 0, 6]);
});

test('voice enhancement removes rumble, lifts presence and evens out the level', () => {
  const src = source(8, (i) => tone(30, 0.1)(i) + (i < 4 * SR ? 0.04 : 0.4) * Math.sin((2 * Math.PI * 500 * i) / SR));
  const { l } = mixOne(src, { audioFx: { voice: true } });
  assert.ok(amplitude(l, 30, SR, 3 * SR) < 0.02, 'rumble');
  const quiet = amplitude(l, 500, 2 * SR, 3 * SR);
  const loud = amplitude(l, 500, 6 * SR, 7 * SR);
  assert.ok(quiet > 0.04 * 1.4, `quiet part is lifted (${quiet})`);
  assert.ok(loud / quiet < 10 * 0.6, `range is reduced (${loud / quiet})`);
});

test('analysis: loudness per 20 ms, noise floor and peak', () => {
  const hiss = noise(0.01);
  const src = source(3.001, (i) => (i >= SR && i < 2 * SR ? tone(1000, 0.5)(i) : 0) + hiss());
  const a = analyzeAudio(src);
  assert.equal(a.rms.length, Math.ceil(src.length / 960));
  assert.ok(Math.abs(a.rms[75] - 0.5 * Math.SQRT1_2) < 0.01);
  assert.ok(a.rms[10] > 0.004 && a.rms[10] < 0.008);
  assert.ok(Math.abs(a.peak - 0.51) < 0.01);
  assert.equal(a.noise.length, 513);
  // uniform noise of amplitude 0.01 has variance 1e-4/3; a Hann frame gathers 384 of it
  const expected = Math.sqrt((0.01 * 0.01 * 384) / 3);
  const mean = a.noise.slice(10, 500).reduce((s, v) => s + v, 0) / 490;
  assert.ok(mean > expected * 0.8 && mean < expected * 1.6, `${mean} for ${expected}`);
  assert.ok(a.noise[21] < expected * 2, 'the tone is not part of the noise floor');
  const silent = analyzeAudio(source(1, () => 0));
  assert.ok(silent.noise.every((v) => v === 0) && silent.peak === 0);
  assert.deepEqual(analyzeAudio(source(0, () => 0)).rms, []);
  assert.equal(analyzeAudio(source(0.005, () => 0.5)).rms.length, 1);
});

test('analysing an hour of sound takes seconds', () => {
  const second = Float32Array.from({ length: SR }, (_, i) => tone(200, 0.2)(i));
  const hour: PcmSource = {
    length: 3600 * SR,
    read(start, count, l, r) {
      for (let done = 0; done < count;) {
        const j = (((start + done) % SR) + SR) % SR;
        const n = Math.min(count - done, SR - j);
        l.set(second.subarray(j, j + n), done);
        r.set(second.subarray(j, j + n), done);
        done += n;
      }
    },
  };
  const started = process.cpuUsage();
  const a = analyzeAudio(hour);
  const used = process.cpuUsage(started);
  console.log(`# one hour analysed in ${((used.user + used.system) / 1e6).toFixed(2)} s of processor time`);
  assert.equal(a.rms.length, 3600 * 50);
  assert.ok((used.user + used.system) / 1e6 < 15);
});

test('effects and speed keep the two channels apart', () => {
  const src = source(4, tone(300, 0.2), tone(2000, 0.2));
  for (const more of [{ audioFx: { voice: true, eq: { mid: 3 } } }, { audioFx: { denoise: 0.5 } }, { speed: 1.5 }]) {
    const { l, r } = mixOne(src, more);
    assert.ok(amplitude(l, 300, SR, 2 * SR) > 0.1 && amplitude(r, 2000, SR, 2 * SR) > 0.1, JSON.stringify(more));
    assert.ok(amplitude(l, 2000, SR, 2 * SR) < 0.002 && amplitude(r, 300, SR, 2 * SR) < 0.002, JSON.stringify(more));
  }
});
