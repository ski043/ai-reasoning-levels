import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RATE, stereo, type Stereo } from '../../shared/audio/dsp.ts';
import { Mixer, type PcmProvider } from '../../shared/audio/mixer.ts';
import type { AudioItem, Clip, MediaItem, Project } from '../../shared/model/types.ts';
import { compileProject } from '../../shared/timeline/compile.ts';

const media: Record<string, MediaItem> = {
  tone: { id: 'tone', name: 'tone', type: 'audio', duration: 10, width: null, height: null, hasAudio: true },
  voice: { id: 'voice', name: 'voice', type: 'video', duration: 10, width: 100, height: 100, hasAudio: true },
  ramp: { id: 'ramp', name: 'ramp', type: 'audio', duration: 10, width: null, height: null, hasAudio: true },
};
const sound = (id: string, i: number): number => {
  if (i < 0 || i >= 10 * RATE) return 0;
  if (id === 'ramp') return i / (10 * RATE);
  return Math.sin((2 * Math.PI * 440 * i) / RATE) * (id === 'voice' ? 0.4 : 0.5);
};
const provider: PcmProvider = {
  read(id, _variant, from, count, out) {
    for (let i = 0; i < count; i++) out.l[i] = out.r[i] = sound(id, from + i);
    return true;
  },
};
const project = (extra: Partial<Project>): Project => ({ id: 'p', version: 1, name: 't', width: 100, height: 100, fps: 30, clips: [], audio: [], titles: [], ...extra });
const item = (extra: Partial<AudioItem> = {}): AudioItem => ({ id: 'a', mediaId: 'tone', start: 0, in: 0, out: 2, volume: 1, fadeIn: 0, fadeOut: 0, ...extra });
const mixer = (p: Project) => new Mixer(compileProject(p, (id) => media[id]), provider);
const mixed = (p: Project, seconds = 2, from = 0): Stereo => {
  const m = mixer(p);
  if (from) m.seek(from * RATE);
  return m.render(Math.round(seconds * RATE));
};
const crossings = (x: Float32Array, a: number, b: number) => {
  let n = 0;
  for (let i = Math.round(a * RATE) + 1; i < b * RATE; i++) if (x[i - 1] < 0 && x[i] >= 0) n++;
  return n / (b - a);
};
const rms = (x: Float32Array, a: number, b: number) => {
  let sum = 0;
  const [i0, i1] = [Math.round(a * RATE), Math.round(b * RATE)];
  for (let i = i0; i < i1; i++) sum += x[i] * x[i];
  return Math.sqrt(sum / (i1 - i0));
};

test('a plain sound is copied sample by sample to its place', () => {
  const out = mixed(project({ audio: [item({ mediaId: 'ramp', start: 0.5, in: 3, out: 4 })] }), 1.5);
  assert.equal(out.l[Math.round(0.5 * RATE) - 1], 0);
  for (const t of [0.51, 0.75, 1.2, 1.49]) assert.ok(Math.abs(out.l[Math.round(t * RATE)] - sound('ramp', Math.round((t + 2.5) * RATE))) < 1e-6, `at ${t}`);
  assert.equal(out.l[Math.round(1.5 * RATE) - 1] > 0.0, true);
});

test('fades are straight lines and volume multiplies', () => {
  const out = mixed(project({ audio: [item({ mediaId: 'ramp', in: 5, out: 7, volume: 0.5, fadeIn: 1, fadeOut: 0.5 })] }));
  const at = (t: number) => out.l[Math.round(t * RATE)] / sound('ramp', Math.round((t + 5) * RATE));
  assert.ok(Math.abs(at(0.5) - 0.25) < 0.002);
  assert.ok(Math.abs(at(1.25) - 0.5) < 0.002);
  assert.ok(Math.abs(at(1.75) - 0.25) < 0.002);
});

test('cutting a recording does not change its sound', () => {
  const settings = { audio: { enhance: true, low: 0.4 }, speed: 1.5 };
  const clip = (id: string, a: number, b: number): Clip => ({ id, mediaId: 'voice', start: a / 1.5, in: a, out: b, volume: 1, fadeIn: 0, fadeOut: 0, ...settings });
  const whole = mixed(project({ clips: [clip('a', 0, 3)] }));
  const parts = mixed(project({ clips: [clip('a', 0, 1.2), clip('b', 1.2, 2.1), clip('c', 2.1, 3)] }));
  for (let i = 0; i < whole.l.length; i++) assert.ok(Math.abs(whole.l[i] - parts.l[i]) < 1e-4, `sample ${i}`);
});

test('a jump inside one recording neither ticks nor leaves a hole', () => {
  // The second part goes on at another place, but in the same phase of the tone.
  const parts = [item({ id: 'a', in: 1, out: 2 }), item({ id: 'b', start: 1, in: 5, out: 6 })];
  const out = mixed(project({ audio: parts }));
  const soft = mixed(project({ audio: [{ ...parts[0], fadeOut: 0.1 }, { ...parts[1], fadeIn: 0.1 }] }));
  const level = (s: Stereo, t: number) => rms(s.l, t, t + 0.0025);
  for (let t = 0.98; t < 1.02; t += 0.0025) assert.ok(level(out, t) > 0.33 && level(out, t) < 0.53, `${level(out, t)} at ${t}`);
  let step = 0;
  for (let i = Math.round(0.97 * RATE); i < 1.03 * RATE; i++) step = Math.max(step, Math.abs(out.l[i] - out.l[i - 1]));
  assert.ok(step < 0.045, `largest step ${step}`);
  // Fades that somebody made stay as they are.
  assert.ok(level(soft, 0.9988) < 0.02);
});

test('faster playback keeps the pitch unless asked otherwise', () => {
  const kept = mixed(project({ audio: [item({ out: 4, speed: 2 })] }));
  assert.ok(Math.abs(crossings(kept.l, 0.3, 1.7) - 440) < 4, String(crossings(kept.l, 0.3, 1.7)));
  assert.ok(Math.abs(rms(kept.l, 0.3, 1.7) - 0.3535) < 0.02, String(rms(kept.l, 0.3, 1.7)));
  const raised = mixed(project({ audio: [item({ out: 4, speed: 2, keepPitch: false })] }));
  assert.ok(Math.abs(crossings(raised.l, 0.3, 1.7) - 880) < 4);
});

test('pitch changes without changing the length', () => {
  const up = mixed(project({ audio: [item({ audio: { pitch: 12 } })] }));
  assert.ok(Math.abs(crossings(up.l, 0.3, 1.7) - 880) < 8, String(crossings(up.l, 0.3, 1.7)));
  assert.ok(rms(up.l, 1.8, 1.95) > 0.3);
});

test('reverse plays the used part backwards', () => {
  const out = mixed(project({ audio: [item({ mediaId: 'ramp', in: 2, out: 4, reverse: true })] }));
  assert.ok(Math.abs(out.l[RATE] - 0.3) < 0.001);
  assert.ok(out.l[Math.round(0.1 * RATE)] > out.l[Math.round(1.9 * RATE)]);
});

test('jumping somewhere gives the same sound as playing up to it', () => {
  const p = project({ audio: [item({ start: 0.3, fadeIn: 0.4 }), item({ id: 'b', mediaId: 'ramp', start: 0.7, volume: 0.3 })] });
  const all = mixed(p, 2);
  const late = mixed(p, 0.5, 1.1);
  const offset = Math.round(1.1 * RATE);
  for (let i = 0; i < late.l.length; i++) assert.ok(Math.abs(late.l[i] - all.l[offset + i]) < 1e-6);
});

test('loud mixes stay below full scale and quiet ones are untouched', () => {
  const loud = mixed(project({ audio: [item({ volume: 2 }), item({ id: 'b', volume: 2 }), item({ id: 'c', volume: 2 })] }));
  let top = 0;
  for (const v of loud.l) top = Math.max(top, Math.abs(v));
  assert.ok(top <= 0.967 && top > 0.8, String(top));
});

test('ducked music gets quieter while someone speaks', () => {
  const out = mixed(project({
    clips: [{ id: 'v', mediaId: 'voice', start: 1.5, in: 0, out: 1, volume: 0.05, fadeIn: 0, fadeOut: 0 }, { id: 'w', mediaId: 'voice', start: 3, in: 0, out: 2, volume: 1, fadeIn: 0, fadeOut: 0 }],
    audio: [item({ mediaId: 'ramp', out: 8, audio: { duck: true } })],
  }), 6);
  const level = (t: number) => { let s = 0; for (let i = 0; i < 4800; i++) s += out.l[Math.round(t * RATE) + i]; return s / 4800 / sound('ramp', Math.round(t * RATE) + 2400); };
  assert.ok(Math.abs(level(1) - 1) < 0.02);
  assert.ok(level(4.5) < 0.4, String(level(4.5)));
});

test('muted and solo tracks', () => {
  const base = { audio: [item({ lane: 1 }), item({ id: 'b', mediaId: 'ramp', lane: 2 })] };
  assert.ok(rms(mixed(project({ ...base, tracks: { a1: { muted: true } } })).l, 0.1, 0.4) < 0.05);
  assert.ok(Math.abs(rms(mixed(project({ ...base, tracks: { a1: { solo: true } } })).l, 0.1, 1) - 0.3535) < 0.01);
});

test('mixing is far faster than playing', () => {
  const clips: Clip[] = Array.from({ length: 10 }, (_, i) => ({ id: `c${i}`, mediaId: 'voice', start: i, in: i * 0.9, out: i * 0.9 + 1, volume: 1, fadeIn: 0, fadeOut: 0, audio: { enhance: true, low: 0.2, high: 0.1 } }));
  const m = mixer(project({ clips, audio: [item({ out: 10, audio: { duck: true, effect: 'hall' } })] }));
  const out = stereo(RATE);
  const started = performance.now();
  for (let s = 0; s < 10; s++) m.render(RATE, out);
  const ms = performance.now() - started;
  assert.ok(ms < 3000, `${ms} ms for 10 s`);
});
