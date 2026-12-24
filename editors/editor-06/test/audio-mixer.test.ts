// The mixer decides whether the exported video sounds like the preview: exact samples, seamless pieces, true positions.
import { describe, expect, it } from 'vitest';
import { compileProject } from '@shared/timing';
import type { AudioFx, AudioItem, Project } from '@shared/types';
import { Mixer, SAMPLE_RATE as S } from '@shared/audio';
import { clip, db, difference, frequency, mediaOf, pcm, peak, peakAt, project, random, readerOf, render, rms, sine, sound, toneLevel, type Files } from './audio-helpers';

const noiseFile = (seconds: number, seed = 1, amp = 0.3) => { const r = random(seed); return pcm(seconds, () => [(r() * 2 - 1) * amp, (r() * 2 - 1) * amp]); };
/** Something like speech: a voiced sound with a moving pitch, hissing consonants and pauses. */
const speechFile = (seconds: number, amp = 0.3) => {
  const r = random(9);
  let phase = 0;
  return pcm(seconds, (t) => {
    const part = t % 0.42, pause = t % 2.6 > 2.2;
    phase += (2 * Math.PI * (120 + 25 * Math.sin(2 * Math.PI * 0.7 * t))) / S;
    if (pause) return (r() - 0.5) * 0.0006;
    if (part < 0.09) return (r() * 2 - 1) * amp * 0.25;
    let v = 0;
    for (let k = 1; k < 14; k++) v += (Math.sin(phase * k + k * k) / k) * (1 + Math.cos(k * 1.3 + Math.floor(t / 0.42)));
    return v * amp * 0.3 * Math.sin((Math.PI * (part - 0.09)) / 0.33);
  });
};
const files: Files = {
  noise: noiseFile(8), noise2: noiseFile(8, 2), speech: speechFile(14), tone: pcm(10, sine(440)), loud: pcm(6, sine(100, 0.95)),
  low: pcm(10, (t) => [0.2 * Math.sin(2 * Math.PI * 300 * t), 0.2 * Math.sin(2 * Math.PI * 300 * t)]),
};
const at = (file: string, ch: 0 | 1, i: number) => files[file][2 * i + ch] / 32768;
const one = (p: Partial<AudioItem> & { mediaId: string; out: number }, more: Partial<Project> = {}) => project({ audio: [sound(p)], ...more });

describe('plain sounds', () => {
  it('are the samples of the file, bit for bit', () => {
    const p = one({ mediaId: 'noise', start: 1.25, in: 2, out: 6 });
    const o = render(p, files, 0, 6 * S, [4800]);
    const from = 1.25 * S, shift = 2 * S - from;
    let wrong = 0;
    for (let i = 0; i < 6 * S; i++) {
      if (i < from || i >= from + 4 * S) { if (o.left[i] !== 0 || o.right[i] !== 0) wrong++; continue; }
      // The first and last 2 ms are softened because the cut is in the middle of a sound.
      if (i < from + 96 || i >= from + 4 * S - 96) continue;
      if (o.left[i] !== at('noise', 0, i + shift) || o.right[i] !== at('noise', 1, i + shift)) wrong++;
    }
    expect(wrong).toBe(0);
  });

  it('touch nothing at the very start and end of a file', () => {
    const o = render(one({ mediaId: 'noise', start: 0.5, out: 8 }), files, 0, 9 * S);
    expect(o.left[0.5 * S]).toBe(at('noise', 0, 0));
    expect(o.left[8.5 * S - 1]).toBe(at('noise', 0, 8 * S - 1));
    expect(o.left[8.5 * S]).toBe(0);
  });

  it('start at the nearest sample', () => {
    const o = render(one({ mediaId: 'noise', start: 0.70001, out: 8 }), files, 0, S);
    const n = Math.round(0.70001 * S);
    expect(o.left[n - 1]).toBe(0);
    expect(o.left[n]).toBe(at('noise', 0, 0));
  });

  it('add up', () => {
    const p = project({ audio: [sound({ id: 'a', mediaId: 'noise', out: 8 }), sound({ id: 'b', mediaId: 'noise2', out: 8, volume: 0.5 })] });
    const o = render(p, files, 0, S);
    for (const i of [0, 100, 47000]) expect(o.left[i]).toBeCloseTo(at('noise', 0, i) + 0.5 * at('noise2', 0, i), 6);
  });

  it('play backwards sample by sample', () => {
    const o = render(one({ mediaId: 'noise', start: 0, in: 1, out: 3, reverse: true }), files, 0, 2 * S);
    let wrong = 0;
    for (let i = 96; i < 2 * S - 96; i++) if (o.left[i] !== at('noise', 0, 3 * S - 1 - i)) wrong++;
    expect(wrong).toBe(0);
  });

  it('are silent where nothing is loaded', () => {
    const p = one({ mediaId: 'noise', out: 8 }), mixer = new Mixer(compileProject(p), mediaOf(files));
    const full = readerOf(files), l = new Float32Array(S), r = new Float32Array(S);
    mixer.render(0, S, { get: (id, start, count) => (start + count > 0.5 * S ? null : full.get(id, start, count)) }, l, r);
    expect(rms(l, 0, 23000)).toBeGreaterThan(0.1);
    expect(peak(l, 24100)).toBe(0);
  });
});

describe('cuts', () => {
  it('softens a hard cut for 2 ms only', () => {
    const o = render(one({ mediaId: 'low', in: 1.0003, out: 3 }), files, 0, 3 * S);
    expect(Math.abs(o.left[0])).toBeLessThan(0.001);
    expect(difference(o.left.subarray(96, 48000), Float32Array.from({ length: 47904 }, (_, i) => at('low', 0, i + 96 + Math.round(1.0003 * S))))).toBeLessThan(-150);
  });

  it('does not touch the sound where a clip was only split', () => {
    const whole = render(one({ mediaId: 'noise', in: 1, out: 7 }), files, 0, 6 * S);
    const p = project({ clips: [clip({ id: 'x', mediaId: 'noise', in: 1, out: 2.7 }), clip({ id: 'y', mediaId: 'noise', start: 1.7, in: 2.7, out: 4.1003 }), clip({ id: 'z', mediaId: 'noise', start: 3.1003, in: 4.1003, out: 7 })] });
    expect(render(p, files, 0, 6 * S).left).toEqual(whole.left);
  });

  it.each([['speed', { speed: 1.4 }], ['effects', { audioFx: { voice: 0.7, denoise: 0.5, reverb: 0.4 } }]] as const)('a split cannot be heard with %s either', (_, extra) => {
    const speed = 'speed' in extra ? extra.speed : 1;
    const whole = render(one({ mediaId: 'speech', in: 1, out: 9, ...extra }), files, 0, 5 * S);
    const p = project({ audio: [sound({ id: 'x', mediaId: 'speech', in: 1, out: 4.2, ...extra }), sound({ id: 'y', mediaId: 'speech', start: 3.2 / speed, in: 4.2, out: 9, ...extra })] });
    expect(difference(whole.left, render(p, files, 0, 5 * S).left)).toBeLessThan(-150);
  });

  it('changes the volume at a split without a dip', () => {
    const p = project({ clips: [clip({ id: 'x', mediaId: 'low', out: 2 }), clip({ id: 'y', mediaId: 'low', start: 2, in: 2, out: 4, volume: 0.5 })] });
    const o = render(p, files, 0, 3 * S);
    expect(rms(o.left, S, 2 * S) / rms(o.left, 2.1 * S, 3 * S)).toBeCloseTo(2, 2);
    let jump = 0;
    for (let i = 1; i < o.left.length; i++) jump = Math.max(jump, Math.abs(o.left[i] - o.left[i - 1]));
    expect(jump).toBeLessThan(0.2 * 2 * Math.PI * 300 / S * 1.3);
  });
});

const fxCases: [string, Partial<AudioItem>][] = [
  ['plain', {}], ['voice', { audioFx: { voice: 0.8 } }], ['denoise', { audioFx: { denoise: 0.8 } }], ['equaliser', { audioFx: { bass: 6, mid: -3, treble: 4 } }],
  ['compressor', { audioFx: { compressor: 0.8 } }], ['reverb', { audioFx: { reverb: 0.6 } }], ['echo', { audioFx: { echo: 0.6 } }], ['everything', { speed: 1.2, audioFx: { voice: 0.5, denoise: 0.5, bass: 2, compressor: 0.3, reverb: 0.3, echo: 0.2, pitch: -3 } }],
  ['telephone', { audioFx: { preset: 'telephone' } }], ['radio', { audioFx: { preset: 'radio' } }], ['megaphone', { audioFx: { preset: 'megaphone' } }], ['underwater', { audioFx: { preset: 'underwater' } }], ['robot', { audioFx: { preset: 'robot' } }],
  ['faster', { speed: 1.7 }], ['slower', { speed: 0.4 }], ['tape speed', { speed: 1.31, keepPitch: false }], ['backwards', { speed: 1.5, reverse: true }], ['pitch', { audioFx: { pitch: 5 } }],
];

describe('rendering in pieces', () => {
  it.each(fxCases)('%s: calls of any size give the same samples as one call', (_, extra) => {
    const p = one({ mediaId: 'speech', start: 0.2, in: 1, out: 6, fadeIn: 0.3, fadeOut: 0.4, ...extra }), n = Math.round(4.5 * S);
    const rnd = random(5), sizes = Array.from({ length: 40 }, () => 1 + Math.floor(rnd() * rnd() * 9000));
    const whole = render(p, files, 0, n, [n]), pieces = render(p, files, 0, n, sizes);
    expect(pieces.left).toEqual(whole.left);
    expect(pieces.right).toEqual(whole.right);
  });

  // How far a jump may differ from playing through: the level of the difference in dB.
  const limits: Record<string, number> = { denoise: -18, everything: -14, echo: -35, reverb: -45 };
  it.each(fxCases)('%s: jumping into the middle gives the same sound as playing up to it', (name, extra) => {
    const p = one({ mediaId: 'speech', start: 0.2, in: 0, out: 14, ...extra });
    const n = Math.round(3 * S), whole = render(p, files, 0, 5 * S), jumped = render(p, files, n, S);
    expect(difference(whole.left.subarray(n, n + S), jumped.left)).toBeLessThan(limits[name] ?? -60);
  });

  it('never reads more than it announced, wherever it starts', () => {
    const rnd = random(11);
    const p = project({
      clips: [
        clip({ id: 'c1', mediaId: 'speech', out: 3, audioFx: { denoise: 0.5, reverb: 0.5 } }),
        clip({ id: 'c2', mediaId: 'noise', start: 3, in: 2, out: 5, speed: 1.5, transition: { type: 'fade', duration: 0.8 } }),
        clip({ id: 'c3', mediaId: 'speech', start: 5, in: 4, out: 9, speed: 2, reverse: true, audioFx: { pitch: -4, voice: 0.4 } }),
      ],
      audio: [sound({ id: 'a1', mediaId: 'noise2', start: 1.1, in: 0.5, out: 7, speed: 1.3, keepPitch: false }), sound({ id: 'a2', mediaId: 'tone', start: 2, out: 3, audioFx: { echo: 0.8, preset: 'robot' } })],
    });
    const mixer = new Mixer(compileProject(p), mediaOf(files));
    // render() checks every read against needs().
    for (let i = 0; i < 40; i++) render(p, files, Math.floor(rnd() * 8 * S), 1 + Math.floor(rnd() * 12000), [3000, 777], mixer);
  });
});

describe('levels', () => {
  const quarters = (x: Float32Array, from: number, to: number) => [0, 1, 2, 3].map((i) => rms(x, from + ((to - from) * i) / 4, from + ((to - from) * (i + 1)) / 4));

  it('fades in and out linearly', () => {
    const o = render(one({ mediaId: 'tone', in: 1, out: 5, fadeIn: 1, fadeOut: 2 }), files, 0, 4 * S);
    const full = 0.25 / Math.SQRT2;
    const mean = (a: number, b: number) => full * Math.sqrt((b ** 3 - a ** 3) / 3 / (b - a));
    quarters(o.left, 0, S).forEach((v, i) => expect(v / mean(i / 4, (i + 1) / 4)).toBeCloseTo(1, 1));
    quarters(o.left, 2 * S, 4 * S).forEach((v, i) => expect(v / mean(1 - (i + 1) / 4, 1 - i / 4)).toBeCloseTo(1, 1));
  });

  it('keeps the power constant in a transition between different sounds', () => {
    const p = project({ clips: [clip({ id: 'x', mediaId: 'noise', in: 0, out: 4 }), clip({ id: 'y', mediaId: 'noise2', start: 4, in: 3, out: 7, transition: { type: 'fade', duration: 1 } })] });
    const o = render(p, files, 0, 7 * S), full = rms(o.left, S, 3 * S);
    for (let t = 3.4; t < 4.6; t += 0.1) expect(db(rms(o.left, Math.round(t * S), Math.round((t + 0.1) * S)) / full)).toBeCloseTo(0, 0);
    // The first clip plays on past its end, the second begins early.
    expect(o.left[Math.round(3.5 * S) + 5]).toBeCloseTo(at('noise', 0, 3.5 * S + 5), 2);
    const i = Math.round(4.45 * S), x = 0.95 * (Math.PI / 2);
    expect(o.left[i]).toBeCloseTo(Math.cos(x) * at('noise', 0, i) + Math.sin(x) * at('noise2', 0, i - S), 3);
  });

  it('keeps the level in a transition between two parts of the same recording', () => {
    const p = project({ clips: [clip({ id: 'x', mediaId: 'low', in: 0, out: 3 }), clip({ id: 'y', mediaId: 'low', start: 3, in: 3, out: 6, transition: { type: 'fade', duration: 1 } })] });
    const o = render(p, files, 0, 5 * S);
    for (let t = 2.4; t < 3.6; t += 0.1) expect(rms(o.left, t * S, (t + 0.1) * S) / (0.2 / Math.SQRT2)).toBeCloseTo(1, 2);
  });

  it('follows volume and pan keyframes', () => {
    const p = one({ mediaId: 'tone', out: 6, keyframes: { volume: [{ t: 1, v: 1 }, { t: 3, v: 0 }, { t: 4, v: 2, ease: 'hold' }, { t: 5, v: 1 }], pan: [{ t: 0, v: 0 }, { t: 1, v: 0 }] } });
    const o = render(p, files, 0, 6 * S), full = 0.25 / Math.SQRT2;
    const level = (t: number) => rms(o.left, Math.round((t - 0.02) * S), Math.round((t + 0.02) * S)) / full;
    expect(level(0.5)).toBeCloseTo(1, 2); expect(level(2)).toBeCloseTo(0.5, 2); expect(level(3.5)).toBeCloseTo(1, 1); expect(level(4.8)).toBeCloseTo(2, 1); expect(level(5.5)).toBeCloseTo(1, 2);
  });

  it('pans with constant power and leaves the centre alone', () => {
    const levels = (pan: number) => { const o = render(one({ mediaId: 'low', out: 1, pan }), files, 0, S / 2); return [rms(o.left, 4800), rms(o.right, 4800)]; };
    const [c] = levels(0), power = 2 * c * c;
    for (const pan of [-1, -0.5, 0.3, 1]) { const [l, r] = levels(pan); expect((l * l + r * r) / power).toBeCloseTo(1, 5); expect(Math.sign(r - l)).toBe(Math.sign(pan)); }
    expect(levels(1)[0]).toBeLessThan(1e-6);
  });

  it('obeys track volume, mute, solo and master volume', () => {
    const base = { audio: [sound({ id: 'a', mediaId: 'tone', out: 5, track: 1 }), sound({ id: 'b', mediaId: 'low', out: 5, track: 2 })] };
    const tones = (more: Partial<Project>) => { const o = render(project({ ...base, ...more }), files, 0, S); return [toneLevel(o.left, 440), toneLevel(o.left, 300)].map((v) => Math.round(v * 1000) / 1000); };
    expect(tones({})).toEqual([0.25, 0.2]);
    expect(tones({ tracks: { a1: { volume: 0.5 } } })).toEqual([0.125, 0.2]);
    expect(tones({ tracks: { a1: { muted: true } } })).toEqual([0, 0.2]);
    expect(tones({ tracks: { a1: { solo: true } } })).toEqual([0.25, 0]);
    expect(tones({ master: { volume: 0.5 } })).toEqual([0.125, 0.1]);
  });

  it('limits peaks without distortion and leaves everything below alone', () => {
    const two = project({ audio: [sound({ id: 'a', mediaId: 'loud', out: 2 }), sound({ id: 'b', mediaId: 'loud', out: 2, volume: 2 }), sound({ id: 'c', mediaId: 'noise', start: 3, out: 3 })] });
    const o = render(two, files, 0, 6 * S);
    expect(peak(o.left)).toBeLessThanOrEqual(10 ** (-0.3 / 20) + 1e-6);
    expect(peak(o.left, S, 2 * S)).toBeGreaterThan(0.93);
    // Harmonics of a tone pushed 9 dB over the limit stay far below it.
    expect(db(toneLevel(o.left, 300, S, 1.9 * S) / toneLevel(o.left, 100, S, 1.9 * S))).toBeLessThan(-40);
    for (const i of [3 * S, 4 * S, 5 * S]) expect(o.left[i]).toBe(at('noise', 0, i - 3 * S));
    const near = pcm(2, sine(200, 0.965)), quiet = render(one({ mediaId: 'near', out: 2 }), { near }, 0, 2 * S);
    for (let i = 0; i < 2 * S; i += 331) expect(quiet.left[i]).toBe(near[2 * i] / 32768);
  });
});

describe('speed and pitch', () => {
  it.each([[0.25, 440], [0.5, 440], [1.25, 440], [2, 440], [3.7, 440]])('at %sx keeps the pitch and has the right length', (speed) => {
    const o = render(one({ mediaId: 'tone', out: 6, speed }), files, 0, Math.round((6 / speed + 0.5) * S));
    const end = (6 / speed) * S;
    expect(frequency(o.left, 0.1 * end, 0.9 * end)).toBeCloseTo(440, 0);
    expect(db(rms(o.left, 0.1 * end, 0.9 * end) / (0.25 / Math.SQRT2))).toBeCloseTo(0, 1);
    expect(rms(o.left, end - 4800, end - 200)).toBeGreaterThan(0.1);
    expect(peak(o.left, Math.ceil(end) + 1)).toBe(0);
  });

  it('changes the pitch with the speed when asked to', () => {
    const o = render(one({ mediaId: 'tone', out: 8, speed: 2, keepPitch: false }), files, 0, 4 * S);
    expect(frequency(o.left, S, 3 * S)).toBeCloseTo(880, 1);
    expect(toneLevel(o.left, 880, S, 3 * S)).toBeCloseTo(0.25, 3);
  });

  it('does not let high tones fold back', () => {
    const high = pcm(4, sine(15000)), o = render(one({ mediaId: 'high', out: 4, speed: 2, keepPitch: false }), { high }, 0, S);
    expect(db(rms(o.left, 4800, 40000) / 0.177)).toBeLessThan(-60);
  });

  it.each([[7], [-5], [12]])('shifts the pitch by %s semitones and keeps the length', (pitch) => {
    const o = render(one({ mediaId: 'tone', out: 5, audioFx: { pitch } }), files, 0, 5 * S);
    expect(frequency(o.left, S, 4 * S)).toBeCloseTo(440 * 2 ** (pitch / 12), 0);
    expect(db(rms(o.left, S, 4 * S) / 0.177)).toBeCloseTo(0, 0);
  });

  it.each([[0.5], [1.5], [3], [10]])('at %sx every sound is where it belongs, also after a jump', (speed) => {
    // Short beeps once per second of the finished timeline.
    const beeps = pcm(Math.min(60, 9 * speed), (t) => { const x = t % speed; return x < 0.06 * speed ? 0.4 * Math.sin(2 * Math.PI * 700 * t) * Math.sin((Math.PI * x) / (0.06 * speed)) : 0; });
    const p = one({ mediaId: 'beeps', out: Math.min(60, 9 * speed), speed }), f = { beeps };
    const centre = (x: Float32Array, from: number) => { let e = 0, m = 0; for (let i = from; i < from + 0.3 * S; i++) { const v = x[i] ** 2; e += v; m += v * (i - from); } return m / e / S; };
    const o = render(p, f, 0, Math.round(5.5 * S));
    for (const second of [1, 2, 4]) expect(Math.abs(centre(o.left, second * S - 4800) - 0.1 - 0.03)).toBeLessThan(0.015);
    const jumped = render(p, f, Math.round(3.9 * S), S);
    expect(Math.abs(centre(jumped.left, 0) - 0.1 - 0.03)).toBeLessThan(0.015);
  });

  it('plays backwards at another speed', () => {
    const rising = pcm(4, (t) => 0.25 * Math.sin(2 * Math.PI * (300 * t + 100 * t * t)));
    const o = render(one({ mediaId: 'rising', out: 4, speed: 2, reverse: true }), { rising }, 0, 2 * S);
    expect(frequency(o.left, 0.2 * S, 0.3 * S)).toBeCloseTo(300 + 200 * 3.5, -2);
    expect(frequency(o.left, 1.7 * S, 1.8 * S)).toBeCloseTo(300 + 200 * 0.5, -2);
  });
});

describe('effects', () => {
  const FX: [string, AudioFx, number][] = [
    ['voice', { voice: 1 }, 48], ['denoise', { denoise: 1 }, 24], ['equaliser', { bass: 6, mid: 6, treble: 6 }, 24], ['compressor', { compressor: 1 }, 2], ['reverb', { reverb: 1 }, 2], ['echo', { echo: 1 }, 2],
    ['telephone', { preset: 'telephone' }, 48], ['radio', { preset: 'radio' }, 48], ['megaphone', { preset: 'megaphone' }, 48], ['underwater', { preset: 'underwater' }, 200], ['robot', { preset: 'robot' }, 480], ['denoise and robot', { denoise: 0.6, preset: 'robot' }, 480],
  ];
  it.each(FX)('%s does not shift the sound in time', (_, audioFx, tolerance) => {
    const click = pcm(3, (_t, i) => (i === 72000 ? 0.9 : 0));
    const o = render(one({ mediaId: 'click', out: 3, audioFx }), { click }, 0, 3 * S);
    expect(Math.abs(peakAt(o.left) - 72000)).toBeLessThanOrEqual(tolerance);
  });

  const level = (audioFx: AudioFx, freq: number) => { const f = { x: pcm(3, sine(freq, 0.05)) }; const o = render(one({ mediaId: 'x', out: 3, audioFx }), f, 0, 2 * S); return db(toneLevel(o.left, freq, S, 2 * S) / 0.05); };
  it('turns bass, middle and treble by the dB asked for', () => {
    expect(level({ bass: 9 }, 40)).toBeCloseTo(9, 0); expect(level({ bass: 9 }, 3000)).toBeCloseTo(0, 0);
    expect(level({ mid: -8 }, 1100)).toBeCloseTo(-8, 0); expect(level({ treble: 7 }, 14000)).toBeCloseTo(7, 0); expect(level({ treble: 7 }, 200)).toBeCloseTo(0, 0);
  });
  it('gives the telephone a narrow band', () => {
    expect(level({ preset: 'telephone' }, 1000) - level({ preset: 'telephone' }, 100)).toBeGreaterThan(25);
    expect(level({ preset: 'telephone' }, 1000) - level({ preset: 'telephone' }, 9000)).toBeGreaterThan(25);
  });
  it('removes rumble from a voice and evens out its level', () => {
    expect(level({ voice: 1 }, 25)).toBeLessThan(-20);
    const loudAndQuiet = { x: pcm(10, (t) => (t < 5 ? 0.4 : 0.04) * Math.sin(2 * Math.PI * 200 * t) * Math.max(0.05, Math.sin(2 * Math.PI * 3 * t))) };
    const o = render(one({ mediaId: 'x', out: 10, audioFx: { voice: 1 } }), loudAndQuiet, 0, 10 * S);
    const before = 20, after = db(rms(o.left, 3 * S, 5 * S) / rms(o.left, 8 * S, 10 * S));
    expect(after).toBeLessThan(before - 7); expect(after).toBeGreaterThan(3);
  });
  it('lowers background noise and keeps the voice', () => {
    const r = random(4), clean = files.speech;
    const noisy = pcm(14, (_t, i) => clean[2 * i] / 32768 + (r() - 0.5) * 0.02);
    const o = render(one({ mediaId: 'noisy', out: 14, audioFx: { denoise: 0.8 } }), { noisy }, 0, 13 * S);
    const pause = (k: number): [number, number] => [Math.round((2.6 * k + 2.3) * S), Math.round((2.6 * k + 2.55) * S)];
    for (const k of [1, 2, 3]) expect(db(rms(o.left, ...pause(k)) / (0.01 / Math.sqrt(3)))).toBeLessThan(-20);
    const speech = Float32Array.from({ length: 2 * S }, (_, i) => clean[2 * (i + Math.round(2.6 * 2 * S))] / 32768);
    expect(difference(speech, o.left.subarray(Math.round(5.2 * S), Math.round(7.2 * S)))).toBeLessThan(-14);
  });
  it('lets reverb and echo ring on after the end, and die away', () => {
    for (const audioFx of [{ reverb: 0.7 }, { echo: 0.7 }]) {
      const o = render(one({ mediaId: 'speech', in: 0.1, out: 2, audioFx }), files, 0, 8 * S);
      expect(rms(o.left, 2 * S, 2.3 * S)).toBeGreaterThan(0.002);
      expect(peak(o.left, 7 * S)).toBeLessThan(0.0005);
    }
  });
});

describe('live changes', () => {
  /** Largest step between neighbouring samples. */
  const step = (x: Float32Array, from: number, to: number) => { let m = 0; for (let i = from + 1; i < to; i++) m = Math.max(m, Math.abs(x[i] - x[i - 1])); return m; };
  const natural = (0.2 * 2 * Math.PI * 300) / S;
  const change = (before: Project, after: Project, t = 1) => {
    const mixer = new Mixer(compileProject(before), mediaOf(files)), n = Math.round(t * S);
    const a = render(before, files, 0, n, [1111], mixer);
    mixer.update(compileProject(after), mediaOf(files));
    const b = render(after, files, n, S, [777], mixer), left = new Float32Array(n + S);
    left.set(a.left); left.set(b.left, n);
    return left;
  };
  const base = { id: 'v', mediaId: 'low', out: 9 };
  const cases: [string, Project, Project, number][] = [
    ['volume', one(base), one({ ...base, volume: 0.2 }), 0.2], ['pan', one(base), one({ ...base, pan: 1 }), 0], ['track volume', one(base), one(base, { tracks: { a1: { volume: 0.5 } } }), 0.5], ['master volume', one(base), one(base, { master: { volume: 0.5 } }), 0.5],
    ['mute', one(base), one({ ...base, muted: true }), 0], ['unmute', one({ ...base, muted: true }), one(base), 1], ['delete', one(base), project({}), 0], ['split', one(base), project({ audio: [sound({ ...base, out: 1.001 }), sound({ ...base, id: 'w', start: 1.001, in: 1.001 })] }), 1],
    ['an effect that is switched on', one(base), one({ ...base, audioFx: { denoise: 0.0001 } }), 1], ['a new speed', one(base), one({ ...base, speed: 1.5 }), 1], ['moving the item', one(base), one({ ...base, start: 0.0123 }), 1],
  ];
  it.each(cases)('%s does not click', (_, before, after, level) => {
    const x = change(before, after);
    expect(step(x, 0.9 * S, 1.2 * S)).toBeLessThan(natural * 1.6);
    expect(rms(x, 1.3 * S, 1.9 * S) / (0.2 / Math.SQRT2)).toBeCloseTo(level, 1);
  });

  it('keeps what did not change exactly as it was', () => {
    const p = (volume: number) => project({ audio: [sound({ id: 'k', mediaId: 'speech', out: 10, audioFx: { voice: 0.6, denoise: 0.5, reverb: 0.3 } }), sound({ id: 'm', mediaId: 'tone', out: 10, volume })] });
    const quiet = (x: Project) => ({ ...x, audio: x.audio.map((a) => (a.id === 'm' ? { ...a, muted: true } : a)) });
    const mixer = new Mixer(compileProject(quiet(p(1))), mediaOf(files)), n = 2 * S;
    render(quiet(p(1)), files, 0, n, [4800], mixer);
    for (let i = 0; i < 5; i++) mixer.update(compileProject(quiet(p(i / 5))), mediaOf(files));
    const after = render(quiet(p(0.5)), files, n, S, [4800], mixer), whole = render(quiet(p(1)), files, 0, 3 * S);
    expect(after.left).toEqual(whole.left.slice(n, n + S));
  });

  it('is at the new value at once after a jump', () => {
    const mixer = new Mixer(compileProject(one(base)), mediaOf(files));
    render(one(base), files, 4 * S, 4800, [4800], mixer);
    const louder = one({ ...base, volume: 1.5 });
    mixer.update(compileProject(louder), mediaOf(files));
    const o = render(louder, files, 2 * S, 4800, [4800], mixer);
    expect(o.left[0]).toBeCloseTo(1.5 * at('low', 0, 2 * S), 6);
    expect(o.left[50]).toBeCloseTo(1.5 * at('low', 0, 2 * S + 50), 6);
  });
});

it('is much faster than real time', () => {
  const time = (p: Project, seconds: number) => {
    const reader = { get: (id: string, start: number, count: number) => files[id].subarray(start * 2, (start + count) * 2) };
    const l = new Float32Array(4800), r = new Float32Array(4800);
    const run = () => { const m = new Mixer(compileProject(p), mediaOf(files)); for (let i = 0; i < seconds * 10; i++) m.render(i * 4800, 4800, reader, l, r); };
    // Processor time and the best of a few runs, because other work may be going on while tests run.
    const cost = () => { const t = process.cpuUsage(); run(); return process.cpuUsage(t).user / 1e6; };
    return seconds / Math.min(cost(), cost(), cost(), cost());
  };
  expect(time(project({ audio: Array.from({ length: 10 }, (_, i) => sound({ id: `v${i}`, mediaId: 'noise', out: 8, volume: 0.1 })) }), 8)).toBeGreaterThan(100);
  expect(time(one({ mediaId: 'speech', out: 12, audioFx: { voice: 0.7, denoise: 0.7, reverb: 0.4 } }), 12)).toBeGreaterThan(20);
});
