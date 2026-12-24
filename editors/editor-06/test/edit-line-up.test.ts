// Lining up recordings by their sound: made-up speech, heard by two microphones that hardly sound alike.
import { describe, expect, it } from 'vitest';
import { PeakBuilder } from '@shared/audio/peaks';
import { itemLength, sourceAt } from '@shared/timing';
import type { AudioItem, Clip, Overlay, Project } from '@shared/types';
import { findMatch, offsetAt, RATE, type Match, type Recording } from '../src/client/edit/line-up/match';
import { lineUp, lineUpAndLink, partnersOf, type Pair } from '../src/client/edit/line-up/op';
import { problemsOf } from '../src/client/edit/check';
import * as ops from '../src/client/edit/ops';
import { clip, get, media, near, off, on, over, project, show, sound, valid } from './edit-kit';

function random(seed: number) { let s = seed; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** Something like speech: syllables of a gliding pitch with overtones, hisses, and pauses. As a function of time, so it can be heard at any moment. */
function speaker(seed: number, seconds: number): (t: number) => number {
  const r = random(seed), parts: { a: number; b: number; f: number; g: number; hiss: number; v: number }[] = [];
  for (let t = r(); t < seconds; ) { const long = 0.08 + r() * 0.25; parts.push({ a: t, b: t + long, f: 100 + r() * 120, g: (r() - 0.5) * 200, hiss: r() < 0.3 ? 1 : 0, v: 0.3 + r() * 0.7 }); t += long + (r() < 0.15 ? 0.3 + r() : r() * 0.08); }
  const noise = Float32Array.from({ length: 1 << 16 }, () => r() * 2 - 1);
  let i = 0;
  return (t) => {
    if (i >= parts.length || t < (parts[i - 1]?.b ?? -1)) i = 0;
    while (i < parts.length && parts[i].b < t) i++;
    const p = parts[i];
    if (!p || t < p.a) return 0;
    const x = t - p.a, shape = Math.sin((Math.PI * x) / (p.b - p.a)) * p.v, phase = 2 * Math.PI * (p.f * x + (p.g * x * x) / 2);
    let y = p.hiss ? noise[Math.floor(t * 9000) & 0xffff] : 0;
    if (!p.hiss) for (let h = 1; h < 12; h++) y += Math.sin(phase * h) / h ** 0.7;
    return y * shape * 0.25;
  };
}
interface Microphone { /** The moment it was switched on. */ from: number; seconds: number; level?: number; noise?: number; /** A second path of the sound. */ echo?: number; dull?: number; /** Its clock runs faster. */ fast?: number; used?: [number, number] }
/** What a microphone makes of it. */
function record(voice: (t: number) => number, m: Microphone, seed = 1): Recording {
  const r = random(seed), n = Math.round(m.seconds * RATE), x = new Float32Array(n);
  let low = 0;
  for (let i = 0; i < n; i++) {
    const t = m.from + (i / RATE) * (1 - (m.fast ?? 0));
    const y = voice(t) + (m.echo ? 0.6 * voice(t - m.echo) : 0);
    low += (y - low) * (1 - (m.dull ?? 0));
    x[i] = (m.level ?? 1) * low + (m.noise ?? 0) * (r() * 2 - 1);
  }
  const peaks = new PeakBuilder(), s16 = new Int16Array(n * 12);
  for (let i = 0; i < n; i++) for (let k = 0; k < 12; k++) s16[i * 12 + k] = Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767)));
  const a = peaks.push(s16), b = peaks.finish(), all = new Uint8Array(a.length + b.length);
  all.set(a); all.set(b, a.length);
  return { peaks: all, read: async (from, to) => { const f = Math.round(from * RATE); return Float32Array.from({ length: Math.round((to - from) * RATE) }, (_, i) => x[f + i] ?? 0); }, used: m.used ?? [0, m.seconds] };
}

describe('lining up by sound', () => {
  const voice = speaker(3, 200);
  it.each<[string, Microphone, Microphone]>([
    ['the second one switched on earlier', { from: 20, seconds: 40 }, { from: 7.3331, seconds: 90 }],
    ['the second one switched on later', { from: 5, seconds: 60 }, { from: 31.0127, seconds: 60 }],
    ['a quiet, dull camera with an echo, and a close microphone', { from: 12, seconds: 50, level: 0.08, dull: 0.7, echo: 0.021, noise: 0.004 }, { from: 9.4567, seconds: 70 }],
    ['as much noise as voice', { from: 30, seconds: 45, level: 0.3, noise: 0.09 }, { from: 22.2221, seconds: 80, noise: 0.02 }],
    ['only a few seconds in common', { from: 10, seconds: 30 }, { from: 34.0049, seconds: 40 }],
    ['very short ones', { from: 40, seconds: 5 }, { from: 38.7654, seconds: 8 }],
  ])('works with %s', async (_, a, b) => {
    const m = (await findMatch(record(voice, a), record(voice, b, 2)))!;
    expect(m).not.toBeNull();
    // An echo is a second place that is nearly as good; anything within it is right.
    expect(Math.abs(offsetAt(m, (a.used?.[0] ?? 0) + 5) - (a.from - b.from))).toBeLessThan(0.0015);
  });
  it('follows clocks that do not run alike', async () => {
    const long = speaker(8, 700), a = record(long, { from: 40, seconds: 600 }), b = record(long, { from: 10, seconds: 660, fast: 8e-5 }, 2), m = (await findMatch(a, b))!;
    for (const t of [30, 300, 570]) expect(Math.abs(offsetAt(m, t) - ((t + 30) / (1 - 8e-5) - t))).toBeLessThan(0.003);
  });
  it('refuses what has nothing in common', async () => {
    for (let seed = 0; seed < 5; seed++) expect(await findMatch(record(speaker(100 + seed, 80), { from: 0, seconds: 60, noise: 0.01 }), record(speaker(200 + seed, 80), { from: 0, seconds: 60 + seed, noise: 0.01 }, 2))).toBeNull();
    expect(await findMatch(record(voice, { from: 0, seconds: 40 }), record(voice, { from: 60, seconds: 40 }))).toBeNull();
    expect(await findMatch(record(() => 0, { from: 0, seconds: 40 }), record(voice, { from: 0, seconds: 40 }))).toBeNull();
    expect(await findMatch(record(() => 0, { from: 0, seconds: 40, noise: 0.2 }), record(() => 0, { from: 0, seconds: 40, noise: 0.2 }, 5))).toBeNull();
  });
});

describe('moving items to where they fit', () => {
  /** What the camera (A) has at t, the microphone (M) has at t + by. */
  const by = (seconds: number): Match => ({ by: seconds, at: 0, drift: 0 });
  /** Camera and microphone play the same moment of the recording; how far off that is, in seconds. */
  const off_ = (p: Project, a: string, b: string, offset: number) => { const x = get(p, a), y = get<AudioItem>(p, b); return Math.abs((y.start - y.in) - (x.start - x.in - offset)); };
  const row = (o: Partial<Project> = {}) => ops.normaliseProject(project({ clips: [clip('c1', 0, 5), clip('c2', 5, 3, { mediaId: 'B' }), clip('c3', 8, 2)], audio: [sound('m', 20, 40)], ...o }));

  it('is exact between frames for sounds and pictures, and leaves the main track alone', () => {
    const p = row({ overlays: [over('b', 12, 4, 1, { mediaId: 'B' })] });
    const q = valid(lineUp(p, on, [{ id: 'm', to: 'c1', match: by(-3.0123) }, { id: 'b', to: 'c3', match: by(0.7071) }]).project);
    expect([off_(q, 'c1', 'm', -3.0123) < 1e-6, off_(q, 'c3', 'b', 0.7071) < 1e-6, show(q)]).toEqual([true, true, show(p)]);
    expect(near(get(q, 'm').start)).toBe(1.033);
  });
  it('leaves out what lies before the beginning of the video, and refuses what lies there as a whole', () => {
    const q = valid(lineUp(row(), on, [{ id: 'm', to: 'c1', match: by(12.3456) }]).project);
    expect([get(q, 'm').start, near(get(q, 'm').in), off_(q, 'c1', 'm', 12.3456) < 1e-6]).toEqual([0, 14.346, true]);
    const p = row({ audio: [sound('m', 20, 5)] });
    expect(lineUp(p, on, [{ id: 'm', to: 'c1', match: by(30) }])).toEqual({ project: p, select: [] });
  });
  it('puts one of two clips of the main track above the other', () => {
    const q = valid(lineUp(row(), on, [{ id: 'c2', to: 'c1', match: by(-1.5) }]).project);
    expect([show(q), show(q, 'v1'), get<Overlay>(q, 'c2').kind]).toEqual(['c1 0-5 | c3 5-7', 'c2 1.5-4.5', 'media']);
  });
  it('makes one thing of each clip and its piece of a long recording, which then is cut as one', () => {
    const p = row({ clips: [clip('c1', 0, 5), clip('c2', 5, 3, { in: 10, out: 13 }), clip('c3', 8, 2, { mediaId: 'B' })] });
    const { project: q, select } = lineUpAndLink(p, on, [{ id: 'm', to: 'c1', match: by(4.01) }, { id: 'm', to: 'c2', match: by(4.0133) }, { id: 'm', to: 'c3', match: by(30) }]);
    valid(q);
    const spans = (x: Project) => ops.itemsOn(x, 'a1').map((s) => `${near(s.start)}-${near(s.end)}`).join(' ');
    expect([spans(q), q.clips.map((c) => c.muted), select.length]).toEqual(['0-5 5-8 8-10', [true, true, true], 6]);
    const parts = ops.itemsOn(q, 'a1').map((s) => s.item as AudioItem);
    expect(parts.map((s, i) => s.group === q.clips[i].group && !!s.group)).toEqual([true, true, true]);
    expect(q.clips.map((c, i) => near(parts[i].in - c.in))).toEqual([4.01, 4.013, 30]);
    // Splitting, removing a part, trimming and slipping keep them together.
    const cut = valid(ops.deleteRanges(ops.splitAt(q, on, 2).project, on, [{ start: 3, end: 4 }]));
    expect([show(cut).replace(/\w{12}/g, 'n'), spans(cut)]).toEqual(['c1 0-2 | n 2-3 | n 3-4 | c2 4-7 | c3 7-9', '0-2 2-3 3-4 4-7 7-9']);
    expect(spans(valid(ops.trimEnd(q, on, 'c1', 4)))).toBe('0-4 4-7 7-9');
    const slipped = valid(ops.slip(q, on, 'c2', 1)), piece = ops.itemsOn(slipped, 'a1')[1].item as AudioItem;
    expect(near(piece.in - get(slipped, 'c2').in)).toBe(4.013);
    // The better sound does not belong to the file of the clip, so it cannot go back into it.
    expect(ops.reattachAudio(q, on, ['c1'])).toBe(q);
  });
  it('mutes only the second camera when there is no separate sound, and says when a sound is too short', () => {
    const said: string[] = [], p = row({ overlays: [over('b', 12, 4, 1, { mediaId: 'B' })] });
    const q = valid(lineUpAndLink(p, off, [{ id: 'b', to: 'c1', match: by(1) }]).project);
    expect([get(q, 'c1').muted, get(q, 'b').muted, get(q, 'c1').group === get(q, 'b').group]).toEqual([undefined, true, true]);
    const short = valid(lineUpAndLink(row({ audio: [sound('m', 20, 3)] }), { ...on, tell: (x) => said.push(x) }, [{ id: 'm', to: 'c1', match: by(-3) }]).project);
    expect([show(short, 'a1'), said.length]).toEqual(['m 1-4', 1]);
  });
  it('keeps picture and separate sound at the same moment when the speed changes, backwards and without silences', () => {
    // The clip plays seconds 2 to 7 of its file, the sound covers 3 to 6 of them, 7 seconds later in its own file.
    const p = valid(lineUpAndLink(row({ audio: [sound('m', 20, 3, 1, { in: 10, out: 13 })] }), on, [{ id: 'm', to: 'c1', match: by(7) }]).project);
    /** How far they are apart, in seconds of the file, wherever both play. */
    const apart = (q: Project) => Math.max(...ops.itemsOn(q, 'a1').flatMap((x) => {
      const s = x.item as AudioItem, c = q.clips.find((k) => k.group === s.group)!, end = Math.min(x.end, c.start + itemLength(c)), from = Math.max(x.start, c.start);
      return [0, 0.3, 0.7, 1].map((at) => { const t = from + at * (end - from); return Math.abs(sourceAt(s, t - s.start) - 7 - sourceAt(c, t - c.start)); });
    }));
    const curve = [{ at: 0, v: 1 }, { at: 0.5, v: 3 }, { at: 1, v: 0.5 }];
    const changed = { fast: ops.setSpeed(p, on, ['c1'], 2), slow: ops.setSpeed(p, on, ['m'], 0.5), curve: ops.setSpeedCurve(p, on, ['c1'], curve), back: ops.toggleReverse(p, on, ['c1']), backOnCurve: ops.toggleReverse(ops.setSpeedCurve(p, on, ['c1'], curve), on, ['m']) };
    for (const [name, q] of Object.entries(changed)) expect([name, apart(valid(q)) < 0.06, get<AudioItem>(q, 'm').synced?.by]).toEqual([name, true, 7]);
    expect([near(get<AudioItem>(changed.back, 'm').in), near(get<AudioItem>(changed.back, 'm').out)]).toEqual([10, 13]);
    // Silence found in the separate sound: seconds 11 to 12 of its file are 4 to 5 of the clip's.
    const quiet = valid(ops.removeSilences(p, on, 'm', [{ start: 11, end: 12 }]).project);
    expect([ops.itemsOn(quiet, 'main').slice(0, 2).map((x) => [near(x.start), near(x.end), near((x.item as Clip).in)]), apart(quiet) < 0.04]).toEqual([[[0, 2, 2], [2, 4, 5]], true]);
  });

  describe('against a main video of which parts were taken out', () => {
    // Left of a recording: 0-5, 9-15, 24-30 and 40-52. The other camera (B) is 0.1 s behind it: what A has at t, B has at t - 0.1.
    const parts = [[0, 5], [9, 15], [24, 30], [40, 52]];
    const files = (id: string) => ({ ...media[id], duration: 80 }), magnet = { ...on, media: files }, free = { ...off, media: files };
    const sane = (p: Project) => { expect(problemsOf(p, files)).toEqual([]); return p; };
    const rough = (o: Partial<Project> = {}) => {
      let at = 0;
      return ops.normaliseProject(project({ clips: parts.map(([a, b], i) => clip(`p${i}`, (at += b - a) - (b - a), b - a, { in: a, out: b })), ...o }));
    };
    const all = (id: string, match = by(-0.1)): Pair[] => parts.map((_, i) => ({ id, to: `p${i}`, match }));
    /** The clip on top plays these seconds of its file. */
    const top = (from: number, to: number, start: number) => over('b', start, to - from, 1, { mediaId: 'B', in: from, out: to });
    const place = (q: Project) => { const x = get<Overlay & Clip>(q, 'b'); return [near(x.start), near(x.in), near(x.out)]; };

    it('goes to its own moment, wherever it was dropped', () => {
      for (const drop of [0, 3, 6, 10, 16.3, 30.2, 60]) {
        // It begins in the first piece, in one in the middle, in what was taken out, and in the last one.
        for (const [from, to, start, piece] of [[3.1, 23.1, 3.2, 'p0'], [10.9, 13.9, 7, 'p1'], [17.9, 27.9, 5, 'p2'], [45.9, 60.9, 23, 'p3']] as const) {
          const p = rough({ overlays: [top(from, to, drop)] }), { project: q, select } = lineUp(p, magnet, all('b'));
          expect([drop, from, place(sane(q)), off_(q, piece, 'b', -0.1) < 1e-6, select, show(q)]).toEqual([drop, from, [start, from, to], true, ['b'], show(p)]);
          // Once it is there, it stays there.
          expect(lineUp(q, magnet, all('b')).project).toBe(q);
        }
      }
    });
    it('leaves out what lies before the video, but never nearly everything', () => {
      const p = ops.deleteItems(rough({ overlays: [top(5.9, 11.9, 20)] }), magnet, ['p0']);
      expect(place(sane(lineUp(p, magnet, all('b')).project))).toEqual([0, 8.9, 11.9]);
      // The first piece still shows a tenth of a second of it.
      const q = ops.deleteItems(rough({ overlays: [top(3, 9, 20)] }), magnet, ['p0']);
      expect(lineUp(q, magnet, all('b'))).toEqual({ project: q, select: [] });
    });
    it('changes nothing when its moment was taken out', () => {
      for (const [from, to] of [[5.2, 8.7], [16, 23], [31, 39], [60, 70]]) for (const drop of [0, 9, 40]) {
        const p = rough({ overlays: [top(from, to, drop)] });
        for (const op of [lineUp, lineUpAndLink]) for (const ctx of [magnet, free]) expect(op(p, ctx, all('b'))).toEqual({ project: p, select: [] });
      }
      const main = rough();
      expect(lineUp(main, magnet, [{ id: 'p3', to: 'p0', match: by(-0.1) }]).project).toBe(main);
    });
    it('prefers a piece with more than a glimpse of it, and of two showings the closer one', () => {
      // 0.4 s of the first piece, then all of the second.
      expect(partnersOf(rough({ overlays: [top(4.5, 14.5, 0)] }), all('b'), 'b').map((x) => x.to)).toEqual(['p1']);
      expect(partnersOf(rough({ overlays: [top(4.2, 14.2, 0)] }), all('b'), 'b').map((x) => x.to)).toEqual(['p1', 'p0']);
      const twice = rough({ overlays: [top(9.9, 12.9, 0)] }), again = { ...twice, clips: [...twice.clips, clip('again', 29, 6, { in: 9, out: 15 })] };
      const pairs = [...all('b'), { id: 'b', to: 'again', match: by(-0.1) }];
      expect([0, 12, 25, 50].map((start) => place(lineUp({ ...again, overlays: [top(9.9, 12.9, start)] }, magnet, pairs).project)[0])).toEqual([6, 6, 30, 30]);
    });
    it('gives each piece its own part of a separate sound, and leaves pieces without any alone', () => {
      const p = rough({ audio: [sound('m', 50, 30, 1, { in: 10, out: 40 })] }), q = sane(lineUpAndLink(p, magnet, all('m', by(0))).project);
      expect(ops.itemsOn(q, 'a1').map((x) => [near(x.start), near(x.end), near((x.item as AudioItem).in)])).toEqual([[6, 11, 10], [11, 17, 24]]);
      expect([q.clips.map((c) => !!c.muted), show(q)]).toEqual([[false, true, true, false], show(p)]);
    });
  });
});
