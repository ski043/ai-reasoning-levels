// Sound taken from another file (soundFrom), and the spans the music is ducked under.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeAudio } from '../../shared/audio/analysis.ts';
import { duckLevel, duckSpans } from '../../shared/audio/duck.ts';
import { analysisIds, createMixer, soundIds } from '../../shared/audio/mixer.ts';
import type { AudioProvider, Mixer, PcmSource } from '../../shared/audio/types.ts';
import type { AudioClip, Clip, MediaInfo, ProjectData } from '../../shared/types.ts';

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
const tone = (hz: number, amp = 0.3) => (i: number) => amp * Math.sin((2 * Math.PI * hz * i) / SR);
/** every sample different, so that a wrong position shows */
const ramp = (scale: number) => (i: number) => scale * (((i * 7919) % 100003) / 100003 - 0.5);

function library(sources: Record<string, Float32Array>, silent: string[] = []) {
  const media: Record<string, MediaInfo> = {};
  const pcm: Record<string, PcmSource> = {};
  for (const [id, x] of Object.entries(sources)) {
    pcm[id] = source(x);
    media[id] = { id, type: 'video', duration: x.length / SR, width: 640, height: 360, fps: 30, hasAudio: !silent.includes(id) };
  }
  const provider: AudioProvider = { pcm: (id) => (silent.includes(id) ? null : (pcm[id] ?? null)), analysis: (id) => (pcm[id] ? analyzeAudio(pcm[id]) : null) };
  return { media, provider };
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
const mix = (p: ProjectData, lib: ReturnType<typeof library>) => renderAll(createMixer(p, lib.media, lib.provider)).l;

/** what a file would sound like if its own track were the other recording, moved by `offset` */
function moved(x: Float32Array, offset: number, seconds: number): Float32Array {
  const at = Math.round(offset * SR);
  return Float32Array.from({ length: Math.round(seconds * SR) }, (_, i) => x[i + at] ?? 0);
}
const same = (a: Float32Array, b: Float32Array, what: string) => {
  assert.equal(a.length, b.length, what);
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 1e-6) assert.fail(`${what}: differs at ${i}: ${a[i]} ${b[i]}`);
};

test('an item with soundFrom plays the other file at source time + offset, silent outside it', () => {
  const mic = make(6, ramp(0.5));
  for (const offset of [1.25, -1.5, 0, 4.5]) {
    const lib = library({ cam: make(10, ramp(0.2)), mic, ref: moved(mic, offset, 10) });
    const clips = [clip('a', 'cam', 0.5, 2, 7, { soundFrom: { mediaId: 'mic', offset }, fadeIn: 0.3, fadeOut: 0.4 })];
    const got = mix(project({ clips }), lib);
    // the reference: a file that holds the microphone already moved into the camera's time
    const want = mix(project({ clips: [clip('a', 'ref', 0.5, 2, 7, { fadeIn: 0.3, fadeOut: 0.4 })] }), lib);
    // (cut edges are ramped where the sound file is cut into, not where it simply begins)
    for (let i = 0; i < got.length; i++) if (Math.abs(got[i] - want[i]) > 1e-6) assert.fail(`offset ${offset} at ${i}: ${got[i]} ${want[i]}`);
    // nothing outside the microphone file
    const t = (s: number) => Math.round((0.5 + (s - offset) - 2) * SR);
    if (offset < 0) assert.ok(got.subarray(0, Math.max(0, t(0))).every((v) => v === 0));
    if (offset > 1) assert.ok(got.subarray(Math.max(0, t(6))).every((v) => v === 0));
  }
});

test('soundFrom follows speed, effects, transitions, splits and needs()', () => {
  const mic = make(12, (i) => tone(233, 0.3)(i) * (1 + Math.sin(i / 7000)) + ramp(0.02)(i));
  const offset = 0.737;
  const lib = library({ cam: make(10, ramp(0.2)), mic, ref: moved(mic, offset, 10) });
  const soundFrom = { mediaId: 'mic', offset };
  const items = (mediaId: string, more: Partial<Clip>) => [
    clip('1', mediaId, 0, 1, 3, { audioFx: { voice: true, denoise: 0.5 }, ...more }),
    clip('2', mediaId, 2, 4, 6, { speed: 1.6, ...more }),
    clip('3', mediaId, 3.25, 6, 8, { speed: 0.5, ...more, transition: { type: 'dissolve', duration: 0.6 } }),
  ];
  // the analysis of the moved file differs in its quiet tail, so both use the microphone's
  const provider: AudioProvider = { pcm: lib.provider.pcm, analysis: () => lib.provider.analysis('mic') };
  const real = createMixer(project({ clips: items('cam', { soundFrom }) }), lib.media, provider);
  const want = createMixer(project({ clips: items('ref', {}) }), lib.media, provider);
  same(renderAll(real).l, renderAll(want).l, 'speed, effects and a transition');
  // what needs() names covers what is read from the microphone, and the camera is not read at all
  let allowed: { mediaId: string; from: number; to: number }[] = [];
  const strict: AudioProvider = {
    analysis: provider.analysis,
    pcm(id) {
      assert.equal(id, 'mic');
      const file = lib.provider.pcm(id)!;
      return {
        length: file.length,
        read(start, count, l, r) {
          const a = Math.max(0, start), b = Math.min(file.length, start + count);
          if (b > a) assert.ok(allowed.some((x) => x.mediaId === id && x.from <= a && x.to >= b), `${a}..${b}`);
          file.read(start, count, l, r);
        },
      };
    },
  };
  for (let at = 0; at < real.length; at += 7000) {
    const m = createMixer(project({ clips: items('cam', { soundFrom }) }), lib.media, strict);
    allowed = m.needs(at, 4000);
    m.render(at, 4000, new Float32Array(4000), new Float32Array(4000));
  }
  // a split sounds like the whole
  const whole = mix(project({ clips: [clip('a', 'cam', 0, 0, 4, { soundFrom })] }), lib);
  const split = mix(project({ clips: [clip('a', 'cam', 0, 0, 1.7, { soundFrom }), clip('b', 'cam', 1.7, 1.7, 4, { soundFrom, transition: { type: 'dissolve', duration: 0.5 } })] }), lib);
  same(split, whole, 'split');
});

test('a video without sound of its own has sound through soundFrom; muted stays muted', () => {
  const lib = library({ cam: make(5, () => 0), mic: make(5, tone(440)) }, ['cam']);
  const c = clip('a', 'cam', 0, 0, 3);
  assert.ok(mix(project({ clips: [c] }), lib).every((v) => v === 0));
  const synced = { ...c, soundFrom: { mediaId: 'mic', offset: 0.5 } };
  const out = mix(project({ clips: [synced] }), lib);
  assert.ok(Math.abs(out[SR] - tone(440)(SR + SR / 2)) < 1e-6);
  assert.deepEqual(soundIds(project({ clips: [synced] }), lib.media), ['mic']);
  assert.ok(mix(project({ clips: [{ ...synced, muted: true }] }), lib).every((v) => v === 0));
  // a sound file that is not there (any more) is silence
  assert.ok(mix(project({ clips: [{ ...synced, soundFrom: { mediaId: 'gone', offset: 0 } }] }), lib).every((v) => v === 0));
  // a stretched item does not repeat the edge of the file where there is nothing
  const late = mix(project({ clips: [{ ...c, speed: 0.5, soundFrom: { mediaId: 'mic', offset: -2 } }] }), lib);
  assert.ok(late.subarray(0, 4 * SR - 2000).every((v) => v === 0));
  assert.ok(Math.abs(late[5 * SR]) + Math.abs(late[5 * SR + 37]) > 0.01);
});

// ---------------------------------------------------------------- ducking

/** talking from 2 s to 4 s */
const talk = make(8, (i) => (i >= 2 * SR && i < 4 * SR ? tone(220)(i) : 0));

test('duckSpans gives exactly what the mixer ducks under', () => {
  const lib = library({ cam: make(8, () => 0), mic: talk, mu: make(8, tone(1000)), v: talk });
  const music = sound('m', 'mu', 0, 0, 8, { role: 'music' });
  const cases: [string, ProjectData][] = [
    ['talking clip', project({ clips: [clip('a', 'v', 0, 0, 8)], audio: [music], ducking: { enabled: true, amount: 0.8 } })],
    ['synced microphone', project({ clips: [clip('a', 'cam', 1, 0, 6, { soundFrom: { mediaId: 'mic', offset: 0.5 } })], audio: [music], ducking: { enabled: true, amount: 0.8 } })],
    ['trimmed, faster', project({ clips: [clip('a', 'v', 0.5, 1, 7, { speed: 2 })], audio: [music], ducking: { enabled: true, amount: 0.8 } })],
    ['voice on an audio track', project({ audio: [music, sound('s', 'v', 1, 0, 5, { role: 'voice', track: 1 })], ducking: { enabled: true, amount: 0.8 } })],
  ];
  for (const [name, p] of cases) {
    const spans = duckSpans(p, lib.media, lib.provider.analysis);
    assert.ok(spans.length, name);
    const withMusic = mix(p, lib);
    const without = mix({ ...p, audio: p.audio.filter((a) => a.id !== 'm'), titles: [{ id: 't', text: '', start: 0, end: 8, x: 0, y: 0, size: 0.1, color: '#fff' }] }, lib);
    const plain = tone(1000);
    // what is left after taking the speech away is the music at the level duckSpans predicts
    for (let i = 3000; i < 8 * SR - 3000; i += 997) {
      const level = 1 - 0.8 * duckLevel(spans, i / SR);
      const got = withMusic[i] - (without[i] ?? 0);
      assert.ok(Math.abs(got - plain(i) * level) < 0.004, `${name} at ${i / SR} s: ${got} instead of ${plain(i) * level}`);
    }
  }
  assert.deepEqual(analysisIds(cases[1][1], lib.media), ['mic']);
  const synced = duckSpans(cases[1][1], lib.media, lib.provider.analysis);
  // microphone 2..4 s is camera time 1.5..3.5 s, on the timeline 2.5..4.5 s
  assert.equal(synced.length, 1);
  assert.ok(Math.abs(synced[0].from - 2.5) < 0.03 && Math.abs(synced[0].to - 4.5) < 0.03, JSON.stringify(synced));
});

test('duckSpans is empty when nothing is ducked', () => {
  const lib = library({ v: talk, mu: make(8, tone(1000)) });
  const p = project({ clips: [clip('a', 'v', 0, 0, 8)], audio: [sound('m', 'mu', 0, 0, 8, { role: 'music' })], ducking: { enabled: true, amount: 0.8 } });
  assert.equal(duckSpans(p, lib.media, lib.provider.analysis).length, 1);
  for (const q of [
    { ...p, ducking: null },
    { ...p, ducking: { enabled: false, amount: 0.8 } },
    { ...p, ducking: { enabled: true, amount: 0 } },
    { ...p, audio: [] },
    { ...p, audio: [{ ...p.audio[0], muted: true }] },
    { ...p, audio: [{ ...p.audio[0], role: 'sfx' as const }] },
  ]) assert.deepEqual(duckSpans(q, lib.media, lib.provider.analysis), []);
  assert.deepEqual(duckSpans(p, new Map(Object.entries(lib.media)), lib.provider.analysis).length, 1);
});
