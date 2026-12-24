// Listening to sound: waveform, pauses, beats, loudness, ducking and timing a script to speech.
import { execFileSync, spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import {
  LoudnessMeter, PeakBuilder, buildPeaks, detectBeats, duckKeyframes, loudnessGain, silentRanges, soundRanges, speechThreshold, splitCaptions, suggestThreshold, timeTranscript, timelineActivity,
} from '@shared/audio';
import { evalKeyframes } from '@shared/timing';
import { pcm, random, sine } from './audio-helpers';
import { dir, fixtures } from './fixtures.mjs';

fixtures(['beat.wav', 'voice.m4a', 'tone.wav']);
const decode = (file: string) => {
  const b = execFileSync('ffmpeg', ['-v', 'error', '-i', dir + file, '-f', 's16le', '-ar', '48000', '-ac', '2', 'pipe:1'], { maxBuffer: 1 << 28 });
  return new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
};
/** Speech-like bursts of sound at the given times, over a little noise. */
const bursts = (seconds: number, ranges: [number, number][], noise = 0.001) => {
  const r = random(3);
  return pcm(seconds, (t) => (ranges.some(([a, b]) => t >= a && t < b) ? 0.3 * Math.sin(2 * Math.PI * 200 * t) : 0) + (r() - 0.5) * noise);
};

describe('waveform data', () => {
  it('has peak and rms of 10 ms per bucket', () => {
    const p = buildPeaks(pcm(1.005, (t) => (t < 0.5 ? 0.5 * Math.sin(2 * Math.PI * 400 * t) : 0)));
    expect(p.length).toBe(2 * 101);
    expect(p[20]).toBe(128); expect(p[21]).toBe(Math.round((0.5 / Math.SQRT2) * 255));
    expect([p[120], p[121]]).toEqual([0, 0]);
  });
  it('does not depend on the size of the chunks', () => {
    const r = random(8), x = pcm(3.333, () => [r() - 0.5, r() - 0.5]), b = new PeakBuilder(), out: number[] = [];
    for (let i = 0; i < x.length;) { const n = 2 * (1 + Math.floor(r() * 5000)); out.push(...b.push(x.subarray(i, i + n))); i += n; }
    out.push(...b.finish());
    expect(Uint8Array.from(out)).toEqual(buildPeaks(x));
  });
});

describe('pauses', () => {
  const x = bursts(10, [[1, 3], [3.2, 5], [6.5, 9]]);
  it('are found with padding next to speech', () => {
    const s = silentRanges(x, { threshold: -40, minSilence: 0.5, padding: 0.1 });
    expect(s.length).toBe(3);
    [[0, 0.9], [5.1, 6.4], [9.1, 10]].forEach(([a, b], i) => { expect(s[i].start).toBeCloseTo(a, 1); expect(s[i].end).toBeCloseTo(b, 1); });
    expect(silentRanges(buildPeaks(x), { threshold: -40, minSilence: 0.5, padding: 0.1 })).toEqual(s);
    expect(soundRanges(s, 10).map((r) => [r.start, r.end].map((v) => Math.round(v * 10) / 10))).toEqual([[0.9, 5.1], [6.4, 9.1]]);
  });
  it('can be short, and a click does not interrupt them', () => {
    expect(silentRanges(x, { minSilence: 0.15, padding: 0.02 }).length).toBe(4);
    expect(silentRanges(bursts(6, [[0, 2], [3, 3.02], [4, 6]]), { minSilence: 1.5, padding: 0 }).length).toBe(1);
  });
  it('gets a threshold between noise and speech', () => {
    const noisy = bursts(10, [[1, 3], [6.5, 9]], 0.04), t = suggestThreshold(noisy);
    expect(t).toBeGreaterThan(-38); expect(t).toBeLessThan(-18);
    expect(silentRanges(noisy, { threshold: t }).length).toBe(3);
  });
  it('finds the pauses of a real file', () => {
    const s = silentRanges(decode('voice.m4a'), { minSilence: 0.5, padding: 0 });
    expect(s.length).toBe(5);
    s.slice(0, 4).forEach((r, i) => { expect(r.start).toBeCloseTo(3 * i + 1.8, 1); expect(r.end).toBeCloseTo(3 * i + 3, 1); });
  });
});

describe('beats', () => {
  it('finds 120 bpm in beat.wav, from sound and from waveform data', () => {
    const x = decode('beat.wav');
    for (const r of [detectBeats(x), detectBeats(buildPeaks(x))]) {
      expect(r.bpm).toBeCloseTo(120, 1);
      expect(r.beats.length).toBeGreaterThanOrEqual(31);
      for (const b of r.beats) expect(Math.abs(b * 2 - Math.round(b * 2)) / 2).toBeLessThan(0.015);
    }
  });
  it.each([[87.5], [100], [128], [140]])('follows a drum pattern with bass and hi-hats at %s bpm', (bpm) => {
    const r = random(3), beat = 60 / bpm;
    const x = pcm(40, (t) => {
      const b = t % beat, k = Math.floor(t / beat), h = t % (beat / 2);
      const drum = k % 2 ? (r() - 0.5) * Math.exp(-b * 25) : Math.sin(2 * Math.PI * 55 * b) * Math.exp(-b * 12);
      return 0.4 * drum + 0.08 * (r() - 0.5) * Math.exp(-h * 60) + 0.08 * Math.sin(2 * Math.PI * 220 * 2 ** ((Math.floor(k / 4) % 4) / 12) * t);
    });
    const found = detectBeats(x);
    expect(found.bpm).toBeCloseTo(bpm, 0);
    for (const b of found.beats) expect(Math.abs(b / beat - Math.round(b / beat)) * beat).toBeLessThan(0.02);
  });
  it('finds none in a tone or in silence', () => {
    expect(detectBeats(decode('tone.wav'))).toEqual({ bpm: 0, beats: [], confidence: 0 });
    expect(detectBeats(new Int16Array(48000 * 20)).beats).toEqual([]);
    expect(detectBeats(new Int16Array(0)).bpm).toBe(0);
  });
});

describe('loudness', () => {
  const byFfmpeg = (x: Int16Array) => {
    const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-f', 's16le', '-ar', '48000', '-ac', '2', '-i', 'pipe:0', '-af', 'ebur128=framelog=quiet:peak=sample', '-f', 'null', '-'], { input: Buffer.from(x.buffer, x.byteOffset, x.byteLength), maxBuffer: 1 << 28 });
    const text = r.stderr.toString();
    return { lufs: Number(/I:\s+(-?[\d.]+) LUFS/.exec(text)![1]), peak: Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(text)![1]) };
  };
  const r = random(2);
  const samples: [string, Int16Array][] = [
    ['a tone', pcm(6, sine(997, 0.5))], ['bass', pcm(6, sine(50, 0.5))], ['stereo noise', pcm(6, () => [(r() - 0.5) * 0.3, (r() - 0.5) * 0.6])],
    ['speech with pauses', bursts(20, [[1, 3], [6, 7], [12, 15]])], ['loud and quiet parts', pcm(20, (t) => (t < 10 ? 0.5 : 0.02) * Math.sin(2 * Math.PI * 1500 * t))], ['voice.m4a', decode('voice.m4a')], ['beat.wav', decode('beat.wav')],
  ];
  it.each(samples)('%s: agrees with ffmpeg', (_, x) => {
    const m = new LoudnessMeter();
    for (let i = 0; i < x.length; i += 9998) m.push(x.subarray(i, i + 9998));
    const got = m.result(), want = byFfmpeg(x);
    expect(Math.abs(got.integrated! - want.lufs)).toBeLessThan(0.1);
    expect(Math.abs(20 * Math.log10(got.peak) - want.peak)).toBeLessThan(0.1);
  });
  it('is null for silence and turns into a volume', () => {
    const m = new LoudnessMeter();
    m.push(new Int16Array(96000 * 2));
    expect(m.result()).toEqual({ integrated: null, peak: 0 });
    expect(loudnessGain(-20, -14)).toBeCloseTo(1.995, 3);
    expect(loudnessGain(-8)).toBeCloseTo(0.501, 3);
    expect(loudnessGain(-50)).toBe(2);
  });
});

describe('ducking', () => {
  it('finds speech on the timeline, through speed and direction', () => {
    const peaks = buildPeaks(bursts(10, [[2, 4]]));
    const near = (parts: Parameters<typeof timelineActivity>[0], want: [number, number][]) => {
      const got = timelineActivity(parts);
      expect(got.length).toBe(want.length);
      want.forEach(([a, b], i) => { expect(Math.abs(got[i].start - a)).toBeLessThan(0.08); expect(Math.abs(got[i].end - b)).toBeLessThan(0.08); });
    };
    near([{ peaks, start: 5, in: 1, out: 6 }], [[6, 8]]);
    near([{ peaks, start: 5, in: 1, out: 6, speed: 2 }], [[5.5, 6.5]]);
    near([{ peaks, start: 5, in: 1, out: 6, reverse: true }], [[7, 9]]);
    near([{ peaks, start: 5, in: 3, out: 6 }, { peaks, start: 0, in: 0, out: 10 }], [[2, 4], [5, 6]]);
  });
  it('counts only the parts of a file that it is told to', () => {
    const peaks = buildPeaks(bursts(20, [[2, 6], [8, 9], [12, 18]])), within = [{ start: 1, end: 3 }, { start: 5, end: 13 }, { start: 15, end: 16 }];
    const got = (o: object) => timelineActivity([{ peaks, start: 100, in: 0, out: 20, within, ...o }], { padding: 0 }).map((r) => [r.start, r.end].map((x) => Math.round(x * 10) / 10));
    expect(got({})).toEqual([[102, 103], [105, 106], [108, 109], [112, 113], [115, 116]]);
    expect(got({ in: 5.5, out: 15.5, speed: 2, reverse: true })).toEqual([[100, 100.3], [101.3, 101.8], [103.3, 103.8], [104.8, 105]]);
    expect(got({ within: [] })).toEqual([]);
  });
  it('tells even noise from speech, but never speech in noise', () => {
    const seconds = 24, found = (x: Int16Array, threshold: (p: Uint8Array) => number) => { const peaks = buildPeaks(x); return timelineActivity([{ peaks, start: 0, in: 0, out: seconds }], { threshold: threshold(peaks) }); };
    /** Noise of this loudness (rms), hissing like air or humming like a road. */
    const noise = (rms: number, deep: boolean, seed = 5) => { const r = random(seed); let low = 0; return () => { const x = r() - 0.5; low = 0.98 * low + x; return rms * (deep ? low * 0.69 : x * 3.46); }; };
    /** Syllables of different loudness, four or five in a second, and pauses between the sentences. */
    const voice = (rms: number) => {
      const r = random(9), parts: [number, number, number][] = [];
      for (let t = 0.4; t < seconds; ) { const long = 0.12 + r() * 0.15; parts.push([t, t + long, 0.4 + r()]); t += long + (r() < 0.12 ? 0.5 + r() * 0.6 : 0.03 + r() * 0.05); }
      return (t: number) => { const p = parts.find(([a, b]) => t >= a && t < b); return p ? rms * 1.6 * p[2] * Math.sin((Math.PI * (t - p[0])) / (p[1] - p[0])) * Math.sin(2 * Math.PI * 180 * t) : 0; };
    };
    for (const deep of [false, true]) {
      for (const db of [-14, -20, -26, -31, -38, -42]) expect([db, deep, found(pcm(seconds, noise(10 ** (db / 20), deep)), speechThreshold)]).toEqual([db, deep, []]);
      for (const over of [40, 20, 10, 6, 3, 0]) {
        const n = noise(0.1 * 10 ** (-over / 20), deep), v = voice(0.1), x = pcm(seconds, (t) => v(t) + n());
        expect([over, speechThreshold(x)]).toEqual([over, suggestThreshold(x)]);
      }
      // One remark in a clip that is noise otherwise.
      const n = noise(0.028, deep), v = voice(0.1), [first, ...rest] = found(pcm(seconds, (t) => n() + (t > 10 && t < 11.5 ? v(t) : 0)), speechThreshold);
      expect([first.start > 9.9, (rest.at(-1) ?? first).end < 11.6]).toEqual([true, true]);
    }
  });
  it('lowers music around speech and bridges short pauses', () => {
    const k = duckKeyframes([{ start: 12, end: 14 }, { start: 14.5, end: 16 }, { start: 25, end: 26 }], { start: 10, length: 20, volume: 0.8, amount: 12, attack: 0.3, release: 0.5 });
    const at = (t: number) => evalKeyframes(k, t);
    const low = 0.8 * 10 ** (-12 / 20);
    expect(at(0)).toBe(0.8); expect(at(1.69)).toBeCloseTo(0.8, 2); expect(at(1.85)).toBeCloseTo((0.8 + low) / 2, 2);
    for (const t of [2, 3, 4.2, 6]) expect(at(t)).toBeCloseTo(low, 2);
    for (const t of [6.51, 10, 14.69, 16.6, 20]) expect(at(t)).toBeCloseTo(0.8, 2);
    expect(at(15.5)).toBeCloseTo(low, 2);
    k.forEach((p, i) => expect(i === 0 || p.t > k[i - 1].t).toBe(true));
  });
  it('keeps volume automation that is already there', () => {
    const k = duckKeyframes([{ start: 4, end: 6 }], { start: 0, length: 10, volume: [{ t: 0, v: 0 }, { t: 2, v: 1 }], amount: 20 });
    expect(evalKeyframes(k, 1)).toBeCloseTo(0.5, 2); expect(evalKeyframes(k, 3)).toBeCloseTo(1, 2); expect(evalKeyframes(k, 5)).toBeCloseTo(0.1, 2);
  });
  it('does nothing without speech', () => { expect(duckKeyframes([{ start: 50, end: 60 }], { start: 0, length: 10, volume: 1 })).toEqual([]); });
});

describe('timing a script', () => {
  const script = 'Hello and welcome back. Today I want to show you how to build a small table, and it will cost less than twenty dollars! Ready? Let us start.';
  it('splits at sentences and sensible places', () => {
    const lines = splitCaptions(script, { maxChars: 32 });
    expect(lines[0]).toBe('Hello and welcome back.');
    expect(lines.every((l) => l.length <= 32)).toBe(true);
    expect(lines.join(' ')).toBe(script);
    expect(lines.at(-1)).toBe('Ready? Let us start.');
    for (const l of lines) expect(l).not.toMatch(/ (a|the|to|and)$/);
  });
  it('keeps the lines of a script that is already broken into captions', () => {
    expect(splitCaptions('one two\nthree four five\n\nsix')).toEqual(['one two', 'three four five', 'six']);
  });
  it('can use two lines, very long words and languages without spaces', () => {
    for (const c of splitCaptions(script, { maxChars: 24, maxLines: 2 })) { expect(c.split('\n').length).toBeLessThanOrEqual(2); for (const l of c.split('\n')) expect(l.length).toBeLessThanOrEqual(26); }
    const japanese = '今日は小さな木のテーブルを作る方法を紹介します。とても簡単です。';
    const lines = splitCaptions(japanese, { maxChars: 12 });
    expect(lines.join('')).toBe(japanese); expect(lines.every((l) => l.length <= 13)).toBe(true);
    expect(splitCaptions('x'.repeat(100), { maxChars: 30 }).map((l) => l.length)).toEqual([30, 30, 30, 10]);
    expect(splitCaptions('  \n ')).toEqual([]);
  });
  it('puts the ends of sentences into the pauses', () => {
    const speech = [{ start: 1, end: 2.4 }, { start: 3, end: 5.1 }, { start: 5.25, end: 7.7 }, { start: 8.5, end: 9 }, { start: 9.4, end: 10.2 }];
    const c = timeTranscript(script, speech, { maxChars: 32 });
    expect(c[0]).toMatchObject({ text: 'Hello and welcome back.', start: 1 });
    expect(c[0].end).toBeGreaterThanOrEqual(2.4); expect(c[0].end).toBeLessThanOrEqual(3);
    expect(c[1].start).toBe(3);
    expect(c.at(-1)!.start).toBe(8.5); expect(c.at(-1)!.end).toBeCloseTo(10.2, 1);
    c.forEach((x, i) => { expect(x.end).toBeGreaterThan(x.start); if (i) expect(x.start).toBeGreaterThanOrEqual(c[i - 1].end); });
  });
  it('copes with long scripts, little speech, and nothing at all', () => {
    const long = Array.from({ length: 400 }, (_, i) => `This is sentence number ${i} of a long script.`).join(' ');
    const speech = Array.from({ length: 300 }, (_, i) => ({ start: i * 4, end: i * 4 + 3.6 }));
    const t = performance.now(), c = timeTranscript(long, speech);
    expect(performance.now() - t).toBeLessThan(3000);
    expect(c.length).toBeGreaterThan(395);
    c.forEach((x, i) => { if (i) expect(x.start).toBeGreaterThanOrEqual(c[i - 1].end); });
    const tight = timeTranscript(long, [{ start: 0, end: 2 }]);
    expect(tight.every((x) => x.end <= 3)).toBe(true);
    expect(timeTranscript('Hi.', [])).toEqual([]);
    expect(timeTranscript('', speech)).toEqual([]);
    expect(timeTranscript(['Hi.', 'There.'], [{ start: 1, end: 2 }]).map((x) => x.text)).toEqual(['Hi.', 'There.']);
  });
});
