// The sound mixer: placement, gain, transitions, ducking, limiter, chunking, speed of mixing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMixer, softLimit, analysisIds } from '../../shared/audio/mixer.ts';
import { analyzeAudio } from '../../shared/audio/analysis.ts';
import type { AudioProvider, Mixer, PcmSource } from '../../shared/audio/types.ts';
import type { AudioAnalysis, AudioClip, Clip, MediaInfo, ProjectData } from '../../shared/types.ts';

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
const dc = (v: number) => () => v;

interface Lib {
  media: Record<string, MediaInfo>;
  provider: AudioProvider;
}
function library(sources: Record<string, PcmSource>, analyses: Record<string, AudioAnalysis> = {}): Lib {
  const media: Record<string, MediaInfo> = {};
  for (const [id, s] of Object.entries(sources)) {
    media[id] = { id, type: 'video', duration: s.length / SR, width: 640, height: 360, fps: 30, hasAudio: true };
  }
  return { media, provider: { pcm: (id) => sources[id] ?? null, analysis: (id) => analyses[id] ?? (sources[id] ? analyzeAudio(sources[id]) : null) } };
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
const mix = (p: ProjectData, lib: Lib) => renderAll(createMixer(p, lib.media, lib.provider));

function rms(x: Float32Array, from: number, to: number) {
  from = Math.round(from);
  to = Math.round(to);
  let s = 0;
  for (let i = from; i < to; i++) s += x[i] * x[i];
  return Math.sqrt(s / (to - from));
}
/** amplitude of the `hz` component between two samples */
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
const close = (a: number, b: number, eps: number, what = '') => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a} is not within ${eps} of ${b}`);

test('clicks land on the exact sample', () => {
  const click = source(5, (i) => (i === SR || i === 3 * SR + 7 ? 0.8 : 0));
  const lib = library({ m: click });
  for (const start of [0, 7 / 30, 1.001, 2.5, 100.5 / 29.97]) {
    const p = project({ audio: [sound('a', 'm', start, 0.5, 4)] });
    const mixer = createMixer(p, lib.media, lib.provider);
    assert.equal(mixer.length, Math.round((start + 3.5) * SR));
    const { l, r } = renderAll(mixer);
    const found = [...l.keys()].filter((i) => Math.abs(l[i]) > 0.1);
    assert.deepEqual(found, [Math.round(start * SR) + SR / 2, Math.round(start * SR) + Math.round(2.5 * SR) + 7], `start ${start}`);
    assert.ok(Math.abs(l[found[0]] - 0.8) < 1e-6 && r[found[0]] === l[found[0]]);
  }
});

test('an item sounds from its first to its last sample, gaps are silent', () => {
  const lib = library({ m: source(10, dc(0.5)) });
  const p = project({ clips: [clip('a', 'm', 1, 0, 2), clip('b', 'm', 4, 0, 1)], titles: [{ id: 't', text: 'x', start: 0, end: 6, x: 0.5, y: 0.5, size: 0.1, color: '#fff' }] });
  const { l } = mix(p, lib);
  assert.equal(l.length, 6 * SR);
  assert.equal(l[SR - 1], 0);
  assert.equal(l[SR], 0.5);
  close(l[3 * SR - 200], 0.5, 1e-7, 'before the end');
  assert.equal(l[3 * SR], 0);
  assert.equal(l[4 * SR - 1], 0);
  assert.equal(l[4 * SR], 0.5);
  assert.equal(l[5 * SR], 0);
});

test('fades are linear and match the picture envelope', () => {
  const lib = library({ m: source(10, dc(0.5)) });
  const { l } = mix(project({ clips: [clip('a', 'm', 1, 0, 4, { fadeIn: 1, fadeOut: 2 })] }), lib);
  assert.equal(l[SR], 0);
  close(l[SR + SR / 2], 0.25, 1e-6, 'half way in');
  close(l[2 * SR + 100], 0.5, 1e-6, 'full');
  close(l[3 * SR], 0.5, 1e-6, 'fade out starts');
  close(l[4 * SR], 0.25, 1e-6, 'half way out');
  close(l[5 * SR - 1], 0, 1e-4, 'end');
});

test('volume, keyframes, master volume and mute', () => {
  const lib = library({ m: source(10, dc(0.2)) });
  const base = clip('a', 'm', 0, 0, 3, { volume: 2 });
  close(mix(project({ clips: [base] }), lib).l[SR], 0.4, 1e-6);
  close(mix(project({ clips: [base], masterVolume: 0.5 }), lib).l[SR], 0.2, 1e-6);
  const keyed = clip('a', 'm', 1, 0, 3, { volume: 1, keyframes: { volume: [{ t: 0, v: 0 }, { t: 2, v: 2 }] } });
  const { l } = mix(project({ clips: [keyed] }), lib);
  close(l[SR], 0, 1e-6, 'first keyframe');
  close(l[2 * SR], 0.2, 1e-4, 'middle');
  close(l[2 * SR + 12345], 0.2 * (1 + 12345 / SR), 1e-4, 'linear in between');
  close(l[3 * SR + 100], 0.4, 1e-6, 'holds the last value');
  for (const p of [
    project({ clips: [{ ...base, muted: true }] }),
    project({ clips: [base], tracks: { main: { muted: true } } }),
    project({ overlays: [{ ...base, track: 2 }], tracks: { 'overlay-2': { muted: true } } }),
    project({ audio: [{ ...base, track: 1 }], tracks: { 'audio-1': { muted: true } } }),
  ]) assert.ok(mix(p, lib).l.every((v) => v === 0));
  const silent = { ...lib, media: { m: { ...lib.media.m, hasAudio: false } } };
  assert.ok(mix(project({ clips: [base] }), silent).l.every((v) => v === 0));
  close(mix(project({ overlays: [{ ...base, track: 2 }], tracks: { 'overlay-1': { muted: true } } }), lib).l[SR], 0.4, 1e-6);
});

test('everything overlapping is added up', () => {
  const lib = library({ a: source(5, dc(0.1)), b: source(5, dc(0.2)), c: source(5, dc(0.05)) });
  const { l } = mix(project({ clips: [clip('1', 'a', 0, 0, 3)], overlays: [{ ...clip('2', 'b', 0, 0, 3), track: 1 }], audio: [sound('3', 'c', 0, 0, 3)] }), lib);
  close(l[SR], 0.35, 1e-6);
});

test('limiter leaves everything below 0.9 untouched and never reaches 1', () => {
  for (const v of [0, 0.5, -0.5, 0.899, -0.9, 0.9]) assert.equal(softLimit(v), v);
  let last = 0.9;
  for (let v = 0.901; v < 4; v += 0.001) {
    const y = softLimit(v);
    assert.ok(y >= last && y < 1, `${v} -> ${y}`);
    assert.equal(softLimit(-v), -y);
    last = y;
  }
  close(softLimit(0.9001), 0.9001, 1e-7, 'smooth at the knee');
  const lib = library({ m: source(2, tone(300, 0.89)), n: source(2, tone(300, 0.9)) });
  const below = mix(project({ audio: [sound('a', 'm', 0, 0, 2)] }), lib).l;
  for (let i = 0; i < SR; i++) assert.equal(below[i], Math.fround(0.89 * Math.sin((2 * Math.PI * 300 * i) / SR)));
  const loud = mix(project({ audio: [sound('a', 'n', 0, 0, 2, { volume: 2 })] }), lib).l;
  let peak = 0;
  for (const v of loud) peak = Math.max(peak, Math.abs(v));
  assert.ok(peak > 0.95 && peak < 1, String(peak));
});

test('a split file sounds exactly like the unsplit one, a jump cut is ramped', () => {
  const lib = library({ m: source(6, tone(123.4, 0.5)) });
  const whole = mix(project({ clips: [clip('a', 'm', 0, 0, 4)] }), lib).l;
  const split = mix(project({ clips: [clip('a', 'm', 0, 0, 1.7), clip('b', 'm', 1.7, 1.7, 4)] }), lib).l;
  assert.deepEqual(split, whole);
  const jump = mix(project({ clips: [clip('a', 'm', 0, 0, 1.0031), clip('b', 'm', 1.0031, 2.5, 4)] }), lib).l;
  const cut = Math.round(1.0031 * SR);
  let worst = 0;
  for (let i = cut - 200; i < cut + 200; i++) worst = Math.max(worst, Math.abs(jump[i] - jump[i - 1]));
  assert.ok(worst < 0.02, `step at the cut ${worst}`);
});

test('a transition crossfades the two sounds, using material beyond in and out', () => {
  const lib = library({ a: source(6, tone(300, 0.4)), b: source(6, tone(1000, 0.4)) });
  const clips = [clip('1', 'a', 0, 0, 3), clip('2', 'b', 3, 2, 5, { transition: { type: 'dissolve', duration: 1 } })];
  const { l } = mix(project({ clips }), lib);
  close(amplitude(l, 300, 2 * SR, 2.4 * SR), 0.4, 0.004, 'a alone');
  close(amplitude(l, 1000, 2 * SR, 2.4 * SR), 0, 0.004);
  // middle of the window: both at equal power
  close(amplitude(l, 300, 2.9 * SR, 3.1 * SR), 0.4 * Math.SQRT1_2, 0.02, 'a at the cut');
  close(amplitude(l, 1000, 2.9 * SR, 3.1 * SR), 0.4 * Math.SQRT1_2, 0.02, 'b at the cut');
  assert.ok(amplitude(l, 300, 3.3 * SR, 3.45 * SR) > 0.03, 'a continues past its out point');
  assert.ok(amplitude(l, 1000, 2.55 * SR, 2.7 * SR) > 0.03, 'b starts before its in point');
  close(amplitude(l, 300, 3.6 * SR, 4 * SR), 0, 0.004);
  close(amplitude(l, 1000, 3.6 * SR, 4 * SR), 0.4, 0.004, 'b alone');
  // no jumps anywhere near the window
  for (let i = Math.round(2.4 * SR); i < Math.round(3.6 * SR); i++) assert.ok(Math.abs(l[i] - l[i - 1]) < 0.07, `jump at ${i}`);
});

test('transition with no spare material still has no click', () => {
  const lib = library({ a: source(3, tone(300, 0.4)), b: source(3, tone(1000, 0.4)) });
  const clips = [clip('1', 'a', 0, 0, 3), clip('2', 'b', 3, 0, 3, { transition: { type: 'dissolve', duration: 1 } })];
  const { l } = mix(project({ clips }), lib);
  for (let i = Math.round(2.4 * SR); i < Math.round(3.6 * SR); i++) assert.ok(Math.abs(l[i] - l[i - 1]) < 0.07, `jump at ${i}`);
  assert.ok(amplitude(l, 300, 2.6 * SR, 2.8 * SR) > 0.1);
  assert.ok(amplitude(l, 1000, 3.2 * SR, 3.4 * SR) > 0.1);
});

test('a dissolve over a plain split does not change the sound', () => {
  const lib = library({ m: source(6, tone(123.4, 0.5)) });
  const whole = mix(project({ clips: [clip('a', 'm', 0, 0, 4)] }), lib).l;
  const split = mix(project({ clips: [clip('a', 'm', 0, 0, 2), clip('b', 'm', 2, 2, 4, { transition: { type: 'dissolve', duration: 0.8 } })] }), lib).l;
  for (let i = 0; i < whole.length; i++) assert.ok(Math.abs(whole[i] - split[i]) < 2e-6, `at ${i}: ${whole[i]} ${split[i]}`);
});

test('music ducks under speech with smooth attack and release, only the music', () => {
  // "speech": loud from 2 s to 4 s, and again after a short pause from 4.4 s to 5 s
  const speech = source(8, (i) => {
    const t = i / SR;
    return (t >= 2 && t < 4) || (t >= 4.4 && t < 5) ? tone(220, 0.3)(i) : 0;
  });
  const lib = library({ v: speech, mu: source(8, tone(1000, 0.3)) });
  const base = (role: 'voice' | 'clip') => project({
    clips: role === 'clip' ? [clip('c', 'v', 0, 0, 8)] : [],
    audio: [
      sound('m', 'mu', 0, 0, 8, { role: 'music' }),
      ...(role === 'voice' ? [sound('v', 'v', 0, 0, 8, { role: 'voice' as const, track: 1 })] : []),
    ],
    ducking: { enabled: true, amount: 0.8 },
  });
  for (const kind of ['clip', 'voice'] as const) {
    const p = base(kind);
    assert.deepEqual(analysisIds(p, lib.media), ['v']);
    const { l } = mix(p, lib);
    const music = (from: number, to: number) => amplitude(l, 1000, Math.round(from * SR), Math.round(to * SR));
    close(music(0.5, 1.5), 0.3, 0.003, 'before speech');
    close(music(2.2, 3.8), 0.06, 0.003, 'ducked by 0.8');
    close(music(4.05, 4.35), 0.06, 0.003, 'stays down across a short pause');
    assert.ok(music(1.8, 1.99) < 0.25 && music(1.8, 1.99) > 0.07, 'starts to fall before the first word');
    assert.ok(music(5.3, 5.5) > 0.08 && music(5.3, 5.5) < 0.27, 'rising again');
    close(music(6.2, 7.5), 0.3, 0.003, 'back up');
    close(amplitude(l, 220, 2.5 * SR, 3.5 * SR), 0.3, 0.003, 'speech itself untouched');
    // the envelope has no steps: short-window music level changes gradually
    let prev = music(1.5, 1.51);
    for (let t = 1.51; t < 6.5; t += 0.01) {
      const now = music(t, t + 0.01);
      assert.ok(Math.abs(now - prev) < 0.05, `step at ${t}: ${prev} -> ${now}`);
      prev = now;
    }
  }
  const turnedDown = mix({ ...base('clip'), masterVolume: 0.1 }, lib).l;
  close(amplitude(turnedDown, 1000, 2.2 * SR, 3.8 * SR), 0.006, 0.0005, 'the master volume does not stop ducking');
  const off = mix({ ...base('clip'), ducking: { enabled: false, amount: 0.8 } }, lib).l;
  close(amplitude(off, 1000, 2.2 * SR, 3.8 * SR), 0.3, 0.003);
  const muted = base('clip');
  muted.clips[0].muted = true;
  close(amplitude(mix(muted, lib).l, 1000, 2.2 * SR, 3.8 * SR), 0.3, 0.003, 'a muted clip does not duck');
});

/** a project that uses every feature of the mixer at once */
function busyProject() {
  const noisy = (seed: number) => {
    let s = seed;
    return () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296 - 0.5) * 0.04;
  };
  const n1 = noisy(1), n2 = noisy(2);
  const speech = source(30, (i) => (Math.floor(i / (SR * 0.7)) % 2 ? tone(180, 0.3)(i) + tone(900, 0.1)(i) : 0) + n1());
  const other = source(30, (i) => tone(523, 0.25)(i) * (1 + 0.5 * Math.sin(i / 3000)) + n2());
  const lib = library({ v: speech, o: other, mu: source(30, tone(330, 0.4), tone(440, 0.4)) });
  const p = project({
    clips: [
      clip('1', 'v', 0, 1, 5.3, { audioFx: { denoise: 0.7, voice: true, eq: { low: -4, mid: 2, high: 3 } }, fadeIn: 0.5 }),
      clip('2', 'o', 4.3, 2, 8, { speed: 1.5, transition: { type: 'dissolve', duration: 1 } }),
      clip('3', 'v', 8.3, 10, 13, { speed: 0.6, audioFx: { voice: true }, transition: { type: 'wipeLeft', duration: 0.6 } }),
      clip('4', 'v', 13.3, 13, 16, { keyframes: { volume: [{ t: 0.2, v: 0.2, ease: 'easeInOut' }, { t: 2, v: 1.6 }, { t: 2.5, v: 0.5, ease: 'hold' }, { t: 2.8, v: 1 }] } }),
    ],
    overlays: [{ ...clip('5', 'o', 3.21, 4, 9), track: 1, volume: 0.6, fadeOut: 1 }],
    audio: [
      sound('6', 'mu', 0, 0, 17, { role: 'music', volume: 0.8, fadeIn: 1, fadeOut: 2 }),
      sound('7', 'o', 6.05, 1, 9, { speed: 3, track: 1 }),
    ],
    ducking: { enabled: true, amount: 0.7 },
    masterVolume: 1.4,
  });
  return { p, lib };
}

test('the result does not depend on how the range is cut into pieces', () => {
  const { p, lib } = busyProject();
  const whole = mix(p, lib);
  assert.ok(rms(whole.l, 0, whole.l.length) > 0.1);
  assert.ok(whole.l.every(Number.isFinite));
  let seed = 7;
  const random = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296;
  // sequential pieces of odd sizes
  const seq = createMixer(p, lib.media, lib.provider);
  for (let at = 0; at < seq.length;) {
    const n = Math.min(seq.length - at, 1 + Math.floor(random() ** 2 * 30000));
    const l = new Float32Array(n), r = new Float32Array(n);
    seq.render(at, n, l, r);
    assert.deepEqual(l, whole.l.slice(at, at + n), `sequential at ${at}+${n}`);
    assert.deepEqual(r, whole.r.slice(at, at + n));
    at += n;
  }
  // jumping around with a fresh mixer each few times
  let jump = createMixer(p, lib.media, lib.provider);
  for (let k = 0; k < 40; k++) {
    if (k % 7 === 0) jump = createMixer(p, lib.media, lib.provider);
    const at = Math.floor(random() * jump.length);
    const n = Math.min(jump.length - at, 1 + Math.floor(random() * 5000));
    const l = new Float32Array(n), r = new Float32Array(n);
    jump.render(at, n, l, r);
    assert.deepEqual(l, whole.l.slice(at, at + n), `random access at ${at}+${n}`);
    assert.deepEqual(r, whole.r.slice(at, at + n));
  }
  // past the end and before the start there is silence
  const l = new Float32Array(100).fill(1), r = new Float32Array(100).fill(1);
  jump.render(jump.length + 5, 100, l, r);
  assert.ok(l.every((v) => v === 0) && r.every((v) => v === 0));
});

test('needs() names every source sample that render() reads', () => {
  const { p, lib } = busyProject();
  let allowed: { mediaId: string; from: number; to: number }[] = [];
  const reads: string[] = [];
  const strict: AudioProvider = {
    analysis: lib.provider.analysis,
    pcm(id) {
      const real = lib.provider.pcm(id)!;
      return {
        length: real.length,
        read(start, count, l, r) {
          const a = Math.max(0, start), b = Math.min(real.length, start + count);
          // every part of the read that lies inside the file must have been announced
          if (b > a && !allowed.some((x) => x.mediaId === id && x.from <= a && x.to >= b)) reads.push(`${id} ${a}..${b}`);
          real.read(start, count, l, r);
        },
      };
    },
  };
  let seed = 99;
  const random = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296;
  for (let k = 0; k < 48; k++) {
    const m = createMixer(p, lib.media, k % 2 ? strict : { ...strict });
    const at = Math.floor(random() * m.length);
    const n = 1 + Math.floor(random() * (k % 3 ? 9600 : 96000));
    allowed = m.needs(at, n);
    for (const x of allowed) assert.ok(x.from >= 0 && x.to > x.from);
    m.render(at, n, new Float32Array(n), new Float32Array(n));
    assert.deepEqual(reads.slice(0, 3), [], `render(${at}, ${n}) with needs ${JSON.stringify(allowed)}`);
  }
});

test('media that is not there yet is silent and everything else plays', () => {
  const lib = library({ a: source(5, dc(0.3)) });
  lib.media.b = { ...lib.media.a, id: 'b' };
  const m = createMixer(project({ clips: [clip('1', 'a', 0, 0, 2), clip('2', 'b', 2, 0, 2, { speed: 2, audioFx: { voice: true } })] }), lib.media, lib.provider);
  const { l } = renderAll(m);
  close(l[SR], 0.3, 1e-6);
  assert.ok(l.subarray(2 * SR + 100).every((v) => v === 0));
});

test('a 20 minute film mixes in seconds', () => {
  const second = Float32Array.from({ length: SR }, (_, i) => tone(200, 0.2)(i));
  const long: PcmSource = {
    length: 1300 * SR,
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
  const analysis: AudioAnalysis = { rms: Array.from({ length: 1300 * 50 }, (_, w) => ((w >> 6) % 3 ? 0.14 : 0.003)), noise: new Array(513).fill(0.01), peak: 0.2 };
  const lib: Lib = {
    media: { m: { id: 'm', type: 'video', duration: 1300, width: 1, height: 1, fps: 30, hasAudio: true } },
    provider: { pcm: () => long, analysis: () => analysis },
  };
  const clips = Array.from({ length: 240 }, (_, i) => clip(`c${i}`, 'm', i * 5, i * 5, i * 5 + 5, i % 40 === 20 ? { transition: { type: 'dissolve', duration: 0.5 } } : {}));
  const p = project({
    clips,
    audio: [sound('m1', 'm', 0, 0, 1200, { role: 'music', volume: 0.3, fadeIn: 2, fadeOut: 3 })],
    ducking: { enabled: true, amount: 0.6 },
  });
  // processor time, so that a busy machine does not fail the test
  const run = (label: string, limit: number) => {
    const started = process.cpuUsage();
    const m = createMixer(p, lib.media, lib.provider);
    const l = new Float32Array(SR), r = new Float32Array(SR);
    for (let at = 0; at < m.length; at += SR) m.render(at, SR, l, r);
    const used = process.cpuUsage(started);
    const seconds = (used.user + used.system) / 1e6;
    console.log(`# 20 min ${label}: ${seconds.toFixed(2)} s of processor time`);
    assert.ok(seconds < limit, `${label} took ${seconds} s`);
  };
  run('plain', 8);
  for (const c of p.clips) c.audioFx = { denoise: 0.6, voice: true };
  run('with noise reduction and voice enhancement', 45);
});
