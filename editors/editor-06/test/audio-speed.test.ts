// The sound of clips with a speed curve: in step with the picture, without clicks, the same however it is cut or rendered.
import { describe, expect, it } from 'vitest';
import { compileProject, itemLength, localOf, partOf, sourceAt, type CurvePoint } from '@shared/timing';
import type { AudioItem, Project } from '@shared/types';
import { Mixer, SAMPLE_RATE as S } from '@shared/audio';
import { clip, db, difference, frequency, mediaOf, pcm, peak, project, random, render, rms, sine, sound, type Files } from './audio-helpers';

/** A soft beep every quarter of a second, loudest in its middle. */
const EVERY = 0.25, LONG = 0.1;
const beep = (t: number) => { const x = ((t + LONG / 2) % EVERY) / LONG; return x < 1 ? 0.6 * Math.sin(2 * Math.PI * 600 * t) * Math.sin(Math.PI * x) ** 2 : 0; };
const voice = (seconds: number) => {
  let phase = 0;
  return pcm(seconds, (t) => {
    phase += (2 * Math.PI * (130 + 20 * Math.sin(2 * Math.PI * 0.6 * t))) / S;
    let v = 0;
    for (let k = 1; k < 12; k++) v += Math.sin(phase * k + k * k) / k;
    return v * 0.12 * (0.55 + 0.45 * Math.sin(2 * Math.PI * 1.7 * t));
  });
};
const hiss = random(3);
const files: Files = { beeps: pcm(12, beep), tone: pcm(12, sine(440)), voice: voice(12), hiss: pcm(12, () => (hiss() * 2 - 1) * 0.2) };

const points = (...p: [number, number][]): CurvePoint[] => p.map(([at, v]) => ({ at, v }));
const CURVES: Record<string, CurvePoint[]> = {
  'into slow motion': points([0, 1], [0.35, 1], [0.65, 0.3], [1, 0.3]), 'fast in the middle': points([0, 1], [0.15, 1], [0.35, 5], [0.65, 5], [0.85, 1], [1, 1]),
  'one long way': points([0, 0.5], [1, 2.5]), pulse: points([0, 0.5], [0.16, 3], [0.33, 0.5], [0.5, 3], [0.67, 0.5], [0.84, 3], [1, 0.5]),
};
const item = (mediaId: string, speedCurve: CurvePoint[], o: Partial<AudioItem> = {}): AudioItem => sound({ id: 'x', mediaId, start: 0.5, in: 1, out: 11, speedCurve, ...o });
const samples = (it: AudioItem, tail = 0.2) => Math.ceil((it.start + itemLength(it) + tail) * S);
const heard = (it: AudioItem, sizes?: number[]) => render(project({ audio: [it] }), files, 0, samples(it), sizes).left;

/** How far off (ms) the middle of each beep is heard from where the picture shows it. */
function errors(it: AudioItem): number[] {
  const x = heard(it), out: number[] = [];
  for (let k = Math.ceil(it.in / EVERY) + 1; k < Math.floor(it.out / EVERY); k++) {
    const local = localOf(it, k * EVERY), at = (it.start + local) * S;
    // The same moments of the file on both sides of the middle, so that a change of speed on the way does not count.
    const lo = Math.round((it.start + localOf(it, k * EVERY - EVERY / 2)) * S), hi = Math.round((it.start + localOf(it, k * EVERY + EVERY / 2)) * S);
    let sum = 0, energy = 0;
    for (let i = Math.min(lo, hi); i < Math.max(lo, hi); i++) { const e = x[i] ** 2; energy += e; sum += e * i; }
    out.push(((sum / energy - at) / S) * 1000);
  }
  return out;
}
const worst = (list: number[]) => Math.max(...list.map(Math.abs));

// A kept pitch means that pieces of the sound are put together anew, and each may lie up to a few milliseconds beside
// its true place so that the waves fit, at a constant speed just as along a curve.
describe('a speed curve', () => {
  for (const [name, curve] of Object.entries(CURVES)) {
    it(`keeps the pitch and stays in step with the picture: ${name}`, () => {
      const off = errors(item('beeps', curve));
      expect(worst(off)).toBeLessThan(12);
      expect(off.reduce((a, b) => a + Math.abs(b), 0) / off.length).toBeLessThan(5);
      const it = item('tone', curve), x = heard(it), from = it.start * S + 2000, to = samples(it, 0) - 2000;
      expect(frequency(x, from, to)).toBeCloseTo(440, -0.5);
    });
    it(`is exact to the sample when the pitch goes along, like on a tape: ${name}`, () => {
      for (const reverse of [false, true]) {
        const it = item('tone', curve, { keepPitch: false, reverse }), x = heard(it), from = Math.ceil(it.start * S) + 200, to = samples(it, 0) - 200;
        // What the file holds at the moment that the picture shows.
        const wanted = Float32Array.from({ length: to }, (_, n) => sine(440)(sourceAt(it, n / S - it.start) - (reverse ? 1 / S : 0)));
        expect(difference(wanted, x, from, to)).toBeLessThan(-50);
      }
    });
  }
  it('has no clicks: a steady tone stays smooth and at its level', () => {
    for (const keepPitch of [true, false]) for (const [name, curve] of Object.entries(CURVES)) {
      const it = item('tone', curve, { keepPitch }), x = heard(it), from = Math.ceil(it.start * S) + 200, to = samples(it, 0) - 400;
      // The steepest that a tone of 440 Hz (times the speed) with this level can be.
      const steepest = 0.25 * 2 * Math.PI * 440 * (keepPitch ? 1 : 1.02 * Math.max(...curve.map((p) => p.v))) / S;
      let step = 0;
      for (let i = from + 1; i < to; i++) step = Math.max(step, Math.abs(x[i] - x[i - 1]));
      expect(step / steepest, `${name} ${keepPitch}`).toBeLessThan(1.15);
      for (let i = from; i + 4800 < to; i += 4800) expect(Math.abs(db(rms(x, i, i + 4800) / (0.25 / Math.SQRT2))), `${name} ${keepPitch} ${i / S}`).toBeLessThan(1);
    }
  });
  it('sounds the same whatever the pieces it is rendered in, and from wherever playback starts', () => {
    const next = random(5);
    for (const o of [{}, { keepPitch: false }, { reverse: true }] as Partial<AudioItem>[]) {
      const it = item('voice', CURVES.pulse, o), p = project({ audio: [it] }), whole = heard(it), pieces = heard(it, [128, 5000, 777, 1024]);
      expect(difference(whole, pieces)).toBeLessThan(-100);
      for (let i = 0; i < 4; i++) {
        const from = Math.round((0.6 + next() * (itemLength(it) - 2)) * S), late = render(p, files, from, S).left, same = whole.subarray(from, from + S);
        // With the pitch kept, other pieces of the same moment may fit together after another beginning.
        if (o.keepPitch === false) expect(difference(same, late)).toBeLessThan(-60);
        else for (let n = 0; n < S; n += 4800) expect(Math.abs(db(rms(late, n, n + 4800) / rms(same, n, n + 4800)))).toBeLessThan(3);
      }
    }
  });
  it('cannot be heard to have been split', () => {
    for (const o of [{}, { keepPitch: false }, { reverse: true }] as Partial<AudioItem>[]) {
      const it = item('voice', CURVES['into slow motion'], o), len = itemLength(it), cuts = [0, 1.1, 4.3, 6.7, len];
      const audio = cuts.slice(1).map((to, i): AudioItem => { const { speed, speedCurve, ...part } = partOf(it, cuts[i], to), { speedCurve: _, ...rest } = it; return { ...rest, ...part, ...(speed ? { speed } : {}), ...(speedCurve ? { speedCurve } : {}), id: `x${i}`, start: it.start + cuts[i] }; });
      const whole = heard(it), split = render(project({ audio }), files, 0, whole.length).left;
      expect(difference(whole, split)).toBeLessThan(-60);
    }
  });
  it('crosses over in a transition without a hole', () => {
    const slow = clip({ id: 'a', mediaId: 'hiss', in: 1, out: 4, speedCurve: points([0, 1], [1, 0.4]) }), len = itemLength(slow);
    const fast = clip({ id: 'b', mediaId: 'hiss', start: len, in: 6, out: 10, speedCurve: points([0, 0.4], [1, 1.5]), transition: { type: 'dissolve', duration: 0.6 } });
    const x = render(project({ clips: [slow, fast] } as Partial<Project>), files, 0, Math.round((len + 2) * S)).left;
    const usual = rms(x, S, 2 * S);
    for (let t = len - 0.5; t < len + 0.5; t += 0.1) expect(Math.abs(db(rms(x, t * S, (t + 0.1) * S) / usual))).toBeLessThan(1.5);
  });
  it('announces what it will read', () => {
    const it = item('voice', CURVES['fast in the middle']), mixer = new Mixer(compileProject(project({ audio: [it] })), mediaOf(files));
    // render() fails when something is read that needs() has not named.
    expect(() => { for (let from = 0; from < samples(it); from += 7001) render(project({ audio: [it] }), files, from, 512, [512], mixer); }).not.toThrow();
  });
});
