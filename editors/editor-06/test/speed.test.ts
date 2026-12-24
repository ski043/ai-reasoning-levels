// Speed that changes within an item: the formulas against plain counting, and what every edit leaves of the motion.
import { describe, expect, it } from 'vitest';
import { averageSpeed, compileProject, hasCurve, itemEnd, itemLength, legsIn, localOf, partOf, playedAt, rateValue, reachedAt, sceneAt, sourceAt, speedAt, speedRange, type CurvePoint, type Played } from '@shared/timing';
import type { AudioItem, Clip, MediaItem, Project, Title } from '@shared/types';
import { problemsOf } from '../src/client/edit/check';
import * as ops from '../src/client/edit/ops';
import type { Ctx } from '../src/client/edit/ops';
import { SPEED_SHAPES } from '../src/client/edit/speed-shapes';

function random(seed: number) {
  let s = seed;
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function randomItem(next: () => number): Played {
  const inner = Array.from({ length: Math.floor(next() * 5) }, () => 0.02 + next() * 0.96).sort((a, b) => a - b).filter((x, i, l) => !i || x - l[i - 1] > 0.01);
  const v = () => (next() < 0.2 ? 1 : 0.1 * 100 ** next()), from = next() * 10;
  return { in: from, out: from + 0.5 + next() * 20, speed: next() < 0.5 ? undefined : 0.5 + next(), reverse: next() < 0.3, speedCurve: [0, ...inner, 1].map((at) => ({ at, v: v() })) };
}
const items = (n: number, seed = 1) => { const next = random(seed); return Array.from({ length: n }, () => randomItem(next)); };
const curve = (...p: [number, number][]): CurvePoint[] => p.map(([at, v]) => ({ at, v }));

describe('the formulas', () => {
  it('are what a constant speed always was, to the last bit', () => {
    const next = random(3);
    for (let i = 0; i < 2000; i++) {
      const it: Played = { in: next() * 9, out: 9 + next() * 9, speed: 0.1 + next() * 15.9, reverse: i % 2 === 1 }, t = next() * 5, s = it.speed!;
      expect(itemLength(it)).toBe((it.out - it.in) / s);
      expect(sourceAt(it, t)).toBe(it.reverse ? it.out - t * s : it.in + t * s);
      expect(localOf(it, t)).toBe((it.reverse ? it.out - t : t - it.in) / s);
      expect([speedAt(it, t), averageSpeed(it), hasCurve(it)]).toEqual([s, s, false]);
    }
    expect(itemLength({ in: 1, out: 4 })).toBe(3);
  });
  it('give what counting in tiny steps gives', () => {
    for (const it of items(40)) {
      const steps = 20_000, len = itemLength(it), dt = len / steps;
      let played = 0, worst = 0;
      for (let i = 0; i < steps; i++) { worst = Math.max(worst, Math.abs(playedAt(it, i * dt) - played)); played += speedAt(it, (i + 0.5) * dt) * dt; }
      expect(worst).toBeLessThan(1e-3);
      expect(played).toBeCloseTo(it.out - it.in, 3);
    }
  });
  it('change speed evenly in time between two points', () => {
    const it: Played = { in: 0, out: 6, speedCurve: curve([0, 1], [1, 3]) };
    expect(itemLength(it)).toBeCloseTo(3, 12); // 2 * 6 / (1 + 3)
    expect([0, 0.75, 1.5, 2.25, 3].map((t) => speedAt(it, t))).toEqual([1, 1.5, 2, 2.5, 3].map((v) => expect.closeTo(v, 12)));
    expect(playedAt(it, 1.5)).toBeCloseTo(1.5 + 0.75, 12);
    // Halfway through the file: the root of the mean of the squares.
    expect(speedAt(it, reachedAt(it, 3))).toBeCloseTo(Math.sqrt(5), 12);
  });
  it('go forth and back exactly, also outside of the item', () => {
    const next = random(9);
    for (const it of items(400, 5)) {
      const len = itemLength(it);
      for (let i = 0; i < 20; i++) { const t = (next() * 1.4 - 0.2) * len; expect(Math.abs(reachedAt(it, playedAt(it, t)) - t)).toBeLessThan(1e-9 * (1 + len)); expect(localOf(it, sourceAt(it, t))).toBeCloseTo(t, 7); }
      expect([playedAt(it, 0), sourceAt(it, 0)]).toEqual([0, it.reverse ? it.out : it.in]);
      expect(sourceAt(it, len)).toBeCloseTo(it.reverse ? it.in : it.out, 9);
      expect(len * averageSpeed(it)).toBeCloseTo(it.out - it.in, 9);
      const [slow, fast] = speedRange(it), legs = legsIn(it);
      for (const l of legs) { expect(playedAt(it, l.local)).toBeCloseTo(l.played, 9); expect(l.speed >= slow && l.speed <= fast).toBe(true); }
    }
  });
  it('cut a curve into two that move as one, as often as you like', () => {
    const next = random(11);
    for (const it of items(300, 7)) {
      const len = itemLength(it), a = next() * 0.5 * len, b = a + (0.05 + next() * 0.45) * len, part: Played = { ...it, ...partOf(it, a, b) };
      expect(itemLength(part)).toBeCloseTo(b - a, 8);
      const again: Played = { ...part, ...partOf(part, 0, (b - a) / 3) };
      for (let i = 0; i <= 12; i++) {
        const t = ((b - a) * i) / 12;
        expect(sourceAt(part, t)).toBeCloseTo(sourceAt(it, a + t), 7);
        expect(speedAt(part, t)).toBeCloseTo(speedAt(it, a + t), 7);
        expect(sourceAt(again, t / 3)).toBeCloseTo(sourceAt(it, a + t / 3), 7);
      }
      const wider: Played = { ...it, ...partOf(it, -0.4, len + 0.3) };
      for (const t of [-0.4, 0, len * 0.4, len, len + 0.3]) expect(sourceAt(wider, t + 0.4)).toBeCloseTo(sourceAt(it, t), 7);
    }
  });
  it('need no curve and no spare points where the speed is steady', () => {
    const it: Played = { in: 0, out: 10, speedCurve: curve([0, 0.5], [0.4, 0.5], [0.6, 2], [1, 2]) }, len = itemLength(it);
    const first = partOf(it, 0, 3), wider = partOf(it, -1, len + 1);
    expect(first).toEqual({ in: 0, out: 1.5, speed: 0.5, speedCurve: undefined });
    expect(wider.speedCurve).toHaveLength(4);
  });
});

// ---------------------------------------------------------------- editing

const base = { size: 1, createdAt: '', loudness: null, peak: null, codec: 'h264', hdr: false, alpha: false, derived: { audio: 'ready', video: 'ready', progress: 1 } } as const;
const media: Record<string, MediaItem> = {
  A: { ...base, id: 'A', name: 'a.mp4', type: 'video', duration: 60, width: 1920, height: 1080, hasAudio: true, fps: 30, previewFps: 30 },
  P: { ...base, id: 'P', name: 'p.jpg', type: 'image', duration: null, width: 800, height: 600, hasAudio: false, fps: null, previewFps: null },
};
const on: Ctx = { media: (id) => media[id], magnet: true }, off: Ctx = { ...on, magnet: false };
const ramp = curve([0, 1], [0.3, 2], [0.5, 0.4], [0.8, 0.4], [1, 1.5]);
const clip = (id: string, start: number, o: Partial<Clip> = {}): Clip => ({ id, mediaId: 'A', start, in: 10, out: 20, volume: 1, fadeIn: 0, fadeOut: 0, ...o });
const project = (o: Partial<Project> = {}): Project => ({ id: 'p', version: 1, name: 'n', width: 1920, height: 1080, fps: 30, clips: [], audio: [], titles: [], ...o });
const valid = (p: Project) => { expect(problemsOf(p, (id) => media[id])).toEqual([]); return p; };
const get = <T = Clip>(p: Project, id: string) => ops.findItem(p, id)!.item as T;
/** A clip with a curve, whole frames long, and one behind it. */
const curved = (points = ramp, o: Partial<Clip> = {}): Project => {
  const p = project({ clips: [clip('c', 0, o), clip('d', (o.out ?? 20) - (o.in ?? 10), { in: 30, out: 33 })] });
  return valid(ops.setSpeedCurve(p, on, ['c'], points));
};
const shown = (it: Clip | AudioItem, t: number) => sourceAt(it, t - it.start);
/** Second of the file under a time of the timeline, whichever clip lies there. */
const seen = (p: Project, t: number) => shown(p.clips.find((x) => t >= x.start - 1e-9 && t < itemEnd(x) - 1e-9)!, t);
const times = (from: number, to: number, n = 40) => Array.from({ length: n }, (_, i) => from + ((to - from) * (i + 0.5)) / n);

describe('editing a clip with a curve', () => {
  it('takes the length the curve gives and pushes what lies behind', () => {
    const p = curved(), c = get(p, 'c');
    expect([c.speedCurve, c.speed, c.in]).toEqual([ramp, undefined, 10]);
    expect(itemEnd(c)).toBeCloseTo(Math.round(10 / averageSpeed({ speedCurve: ramp }) * 30) / 30, 9);
    expect(get(p, 'd').start).toBeCloseTo(itemEnd(c), 9);
    const back = valid(ops.setSpeedCurve(p, on, ['c'], null));
    expect([get(back, 'c').speedCurve, itemEnd(get(back, 'c')), get(back, 'd').start]).toEqual([undefined, 10, 10]);
  });
  it('keeps the motion of both halves when it is split, and joins into the same picture', () => {
    for (const reverse of [undefined, true]) for (const t of [0.5, 2.3, 6, 9.7]) {
      const p = curved(ramp, { reverse }), q = valid(ops.splitAt(p, on, t, 'clip').project), end = itemEnd(get(p, 'c'));
      expect(q.clips).toHaveLength(3);
      for (const x of times(0, end)) expect(seen(q, x)).toBeCloseTo(seen(p, x), 7);
    }
  });
  it('keeps the motion of what remains when either edge is trimmed', () => {
    for (const reverse of [undefined, true]) {
      const p = curved(ramp, { reverse }), len = itemEnd(get(p, 'c'));
      const tail = valid(ops.trimEnd(p, on, 'c', 5)), head = valid(ops.trimStart(p, on, 'c', 3)), left = valid(ops.trimStart(p, off, 'c', 3));
      for (const x of times(0, 5)) expect(seen(tail, x)).toBeCloseTo(seen(p, x), 7);
      for (const x of times(3, len)) { expect(seen(head, x - 3)).toBeCloseTo(seen(p, x), 7); expect(seen(left, x)).toBeCloseTo(seen(p, x), 7); }
      // Longer again: on at the speed of the edge.
      const longer = valid(ops.trimEnd(p, on, 'c', len + 1)), c = get(longer, 'c');
      for (const x of times(0, len)) expect(seen(longer, x)).toBeCloseTo(seen(p, x), 7);
      expect(speedAt(c, len + 0.5)).toBeCloseTo(1.5, 9);
    }
  });
  it('stops where the file ends', () => {
    const p = curved(ramp, { in: 50, out: 60 }), c = get(valid(ops.trimEnd(p, on, 'c', 90)), 'c');
    expect(c.out).toBeLessThanOrEqual(60);
    const q = curved(ramp, { in: 0.2, out: 5 }), first = get(valid(ops.trimStart(q, on, 'c', -5)), 'c');
    expect(first.in).toBeGreaterThanOrEqual(0);
    expect(first.in).toBeLessThan(1 / 30 + 1e-6);
  });
  it('slips and rolls without touching the curve or the length', () => {
    const p = curved(), c = get(p, 'c'), q = get(valid(ops.slip(p, on, 'c', 2)), 'c');
    expect(q.in - c.in).toBeCloseTo(2 * averageSpeed(c), 9);
    expect(itemLength(q)).toBeCloseTo(itemLength(c), 9);
    const edge = get(p, 'd').start, r = valid(ops.rollCut(p, on, 'd', edge - 1));
    for (const x of times(0, edge - 1)) expect(seen(r, x)).toBeCloseTo(seen(p, x), 7);
    expect(itemEnd(r.clips[1])).toBeCloseTo(itemEnd(p.clips[1]), 9);
  });
  it('keeps detached sound in step through curve, split, trim, average speed and reverse', () => {
    const d = ops.detachAudio(project({ clips: [clip('c', 2)] }), on, ['c']), id = d.select[0];
    // The sound begins a little earlier and ends earlier than the picture.
    const own = { magnet: false, media: on.media }, lap = ops.trimEnd(ops.trimStart(d.project, own, id, 1), own, id, 9);
    const inStep = (p: Project) => {
      valid(p);
      for (const s of p.audio) for (const c of p.clips) {
        for (const t of times(Math.max(s.start, c.start), Math.min(itemEnd(s), itemEnd(c)), 9)) expect(Math.abs(shown(s, t) - shown(c, t))).toBeLessThan(1e-6);
      }
      return p;
    };
    inStep(lap);
    const fast = inStep(ops.setSpeed(lap, on, ['c'], 2)), bent = inStep(ops.setSpeedCurve(lap, on, ['c'], ramp));
    expect(get<AudioItem>(fast, id).start).toBeCloseTo(1.5, 9);
    expect(get<AudioItem>(bent, id).in).toBeCloseTo(get<AudioItem>(lap, id).in, 1);
    expect(inStep(ops.setSpeedCurve(lap, on, [id], ramp))).toEqual(bent);
    inStep(ops.setAverageSpeed(bent, on, ['c'], 0.5));
    inStep(ops.toggleReverse(bent, on, ['c']));
    const cut = inStep(ops.splitAt(bent, on, 5, 'clip').project);
    expect([cut.clips.length, cut.audio.length]).toEqual([2, 2]);
    inStep(ops.trimEnd(bent, on, 'c', 6));
    expect(ops.reattachAudio(bent, on, ['c']).audio).toEqual([]);
  });
  it('carries keyframes, titles, captions and word times to the same moment of the file', () => {
    const cap: Title = { id: 'cap', text: 'one two', start: 4, end: 6, x: 0.5, y: 0.5, size: 0.05, color: '#ffffff', caption: true, wordTimes: [0, 1.2], track: 2 };
    const p = project({ clips: [clip('c', 0, { keyframes: { scale: [{ t: 0, v: 1 }, { t: 4, v: 2 }, { t: 9, v: 1 }] } })], titles: [cap, { ...cap, id: 't', caption: undefined, wordTimes: undefined, track: 1 }] });
    const q = valid(ops.setSpeedCurve(p, on, ['c'], ramp)), c = get(q, 'c'), at = (source: number) => localOf(c, source);
    expect(c.keyframes!.scale!.map((k) => k.t)).toEqual([0, 14, 19].map((s) => expect.closeTo(s ? at(s) : 0, 1)));
    const t = get<Title>(q, 'cap'), still = get<Title>(q, 't');
    expect([t.start, t.end, t.start + t.wordTimes![1]]).toEqual([14, 16, 15.2].map((s) => expect.closeTo(at(s), 1)));
    expect([still.start, still.end - still.start]).toEqual([expect.closeTo(at(14), 1), expect.closeTo(2, 9)]);
  });
  it('makes all of a curve faster or slower and stays within the limits', () => {
    const p = curved(), q = get(valid(ops.setAverageSpeed(p, on, ['c'], 2)), 'c');
    expect(averageSpeed(q)).toBeCloseTo(2, 2);
    expect(speedRange(q)[1] / speedRange(q)[0]).toBeCloseTo(5, 9);
    const top = get(valid(ops.setAverageSpeed(p, on, ['c'], 16)), 'c');
    expect(speedRange(top)[1]).toBeCloseTo(16, 9);
    const low = get(valid(ops.setAverageSpeed(p, on, ['c'], 0.01)), 'c');
    expect(speedRange(low)[0]).toBeCloseTo(0.1, 9);
    expect(get(ops.setSpeed(p, on, ['c'], 2), 'c').speedCurve).toBeUndefined();
    expect(get(ops.setSpeedCurve(p, on, ['c'], curve([0, 2], [1, 2])), 'c')).toMatchObject({ speed: 2, out: 20 });
  });
  it('splits at scenes, finds beats and cuts silence at the right place in the file', () => {
    const p = curved(ramp, { beats: [11, 13, 15, 17, 19] }), c = get(p, 'c');
    ops.beatTimes(c).forEach((t, i) => expect(shown(c, t)).toBeCloseTo(11 + 2 * i, 9));
    const cut = valid(ops.splitAtTimes(p, on, 'c', [13, 17], { source: true }).project);
    for (const [i, s] of [13, 17].entries()) expect(Math.abs(cut.clips[i].out - s)).toBeLessThan(0.05);
    const quiet = valid(ops.removeSilences(p, on, 'c', [{ start: 14, end: 16 }]).project);
    expect([quiet.clips[0].out, quiet.clips[1].in]).toEqual([expect.closeTo(14, 1), expect.closeTo(16, 1)]);
  });
  it('fills whole frames at another frame rate, also when little of the file is left', () => {
    // Slow at its end: what the file still has there lasts longer than the whole curve would need to stretch by.
    const shape = curve([0, 5.2142], [0.197, 0.7205], [0.4674, 3.4448], [1, 0.7934]);
    for (const reverse of [undefined, true]) for (let i = 0; i < 25; i++) {
      const left = i * 0.002, used: [number, number] = reverse ? [left, 2] : [58, 60 - left], it = clip('c', 4.88, { in: used[0], out: used[1], reverse, speedCurve: shape });
      for (const fps of [24, 25, 29.97, 30, 60]) {
        const next = get(valid(ops.setFps(project({ fps: 12.5, clips: [it] }), off, fps)), 'c');
        for (let t = 0; t < itemLength(next); t += 0.1) expect(Math.abs(sourceAt(next, t) - sourceAt(it, t))).toBeLessThan(0.1);
      }
    }
  });
  it('gives nothing of it to a held picture or an image', () => {
    const p = ops.setProps(curved(), ['c'], { slowMotion: 'blend' }), held = ops.freezeFrame(p, on, 'c', 3, 'P', 1);
    const still = get(valid(held.project), held.select[0]);
    expect([still.speedCurve, still.slowMotion, still.speed]).toEqual([undefined, undefined, undefined]);
    expect(get(valid(ops.replaceMedia(p, on, 'c', 'P')), 'c').speedCurve).toBeUndefined();
  });
});

describe('trying a speed and going back', () => {
  const keyed = { keyframes: { scale: [{ t: 1, v: 1 }, { t: 1.1, v: 2 }, { t: 3.5, v: 1 }] }, fadeIn: 1, fadeOut: 1.5 };
  const start = (o: Partial<Clip> = {}, fps = 30) => valid(ops.pasteItems(project({ fps }), on, { projectId: 'x', start: 0, items: [{ kind: 'clip', track: 0, item: clip('c', 0, { in: 2, out: 7, ...o }) }, { kind: 'clip', track: 0, item: clip('d', 5, { in: 30, out: 33 }) }] }, 0).project);
  const change = (p: Project, speed: number) => valid(ops.setSpeed(p, on, [p.clips[0].id], speed));

  it.each([4, 8, 16, 7, 0.3, 1.7])('leaves everything as it was: %s× and back', (speed) => {
    for (const fps of [30, 25, 23.976]) for (const o of [{}, keyed, { ...keyed, reverse: true }]) {
      const p = start(o, fps), there = change(p, speed);
      expect(change(there, 1).clips).toEqual(p.clips);
      expect(change(change(change(there, 3), 11), 1).clips).toEqual(p.clips);
    }
  });
  it('goes through every ready-made curve and back to steady', () => {
    const p = start(keyed), id = [p.clips[0].id];
    let q = p;
    for (const s of SPEED_SHAPES) q = valid(ops.setSpeedCurve(q, on, id, s.points));
    q = ops.setAverageSpeed(q, on, id, 5);
    expect(ops.setSpeedCurve(change(q, 1), on, id, null).clips).toEqual(p.clips);
  });
  it('writes down only what would be lost', () => {
    expect(change(start(), 2).clips[0].beforeSpeed).toBeUndefined();
    const fast = change(start(), 8).clips[0];
    expect(fast.beforeSpeed).toEqual({ in: 2, out: 7, now: [2, fast.out] });
    expect(change(change(start(), 8), 2).clips[0].beforeSpeed).toBeUndefined();
  });
  it('keeps what was changed in the meantime', () => {
    const p = start(keyed), id = p.clips[0].id, fast = change(p, 8);
    const faded = change(ops.setProps(fast, [id], { fadeIn: 0.2 }), 1).clips[0];
    expect([faded.fadeIn, faded.fadeOut, faded.out, faded.keyframes]).toEqual([0.2, 1.5, 7, keyed.keyframes]);
    const moved = change(ops.updateKeyframe(fast, id, 'scale', fast.clips[0].keyframes!.scale![0].t, { v: 5 }), 1).clips[0];
    expect(moved.keyframes!.scale!.map((k) => k.v)).toEqual([5, 1]);
    expect(moved.out).toBe(7);
    const cut = ops.trimEnd(fast, on, id, 0.4), back = change(cut, 1).clips[0];
    expect(cut.clips[0].beforeSpeed).toBeUndefined();
    expect([back.in, back.out]).toEqual([2, expect.closeTo(2 + 0.4 * 8, 6)]);
    const turned = change(ops.toggleReverse(fast, on, [id]), 1).clips[0];
    expect([turned.in, turned.out, turned.reverse]).toEqual([2, 7, true]);
  });
  it('keeps picture and sound together, also when the sound was detached in between or begins and ends elsewhere', () => {
    const p = start(), id = p.clips[0].id;
    const later = ops.detachAudio(change(p, 8), on, [id]), whole = change(later.project, 1);
    expect(whole.clips.map((c) => [c.in, c.out])).toEqual(p.clips.map((c) => [c.in, c.out]));
    expect([whole.audio[0].in, whole.audio[0].out, whole.audio[0].start]).toEqual([2, 7, 0]);
    const s = start({ in: 4, out: 9 }), d = ops.detachAudio(s, on, [s.clips[0].id]), lap = ops.trimEnd(ops.trimStart(d.project, off, d.select[0], 1), off, d.select[0], 6);
    for (const speed of [4, 8, 16, 7]) expect(change(change(lap, speed), 1)).toEqual(lap);
  });
});

describe('what lies over a clip whose speed is tried', () => {
  const rider = (id: string, start: number, length: number, o: Partial<Title> = {}): Title => ({ id, text: id, start, end: start + length, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff', track: 1, ...o });
  /** A clip from second 2 on, with captions one behind the other, titles, a picture, a sound and markers over it. */
  function covered(seed: number) {
    const next = random(seed), fps = [30, 25, 60, 23.976][seed % 4], r = rateValue(fps), grid = (v: number) => Math.round(v * r) / r, len = 3 + Math.floor(next() * 12), at = () => grid(2 + next() * (len - 0.2));
    const captions: Title[] = [];
    for (let t = grid(2 + next()); t < len + 1 && captions.length < 12;) {
      const length = grid(0.3 + next() * 1.7), fades = next() < 0.5 ? { fadeIn: 0.1, animIn: { type: 'pop', duration: 0.3 } } : {};
      captions.push(rider(`w${captions.length}`, t, length, { caption: true, text: 'one two three', wordTimes: [0, length / 3, length / 2], ...fades }));
      t = grid(t + length + (next() < 0.6 ? 0 : next()));
    }
    const p = project({
      fps, clips: [clip('a', 0, { in: 0, out: 2 }), clip('b', 2, { in: 1, out: 1 + len, ...(next() < 0.3 ? { reverse: true } : {}) }), clip('c', 2 + len, { in: 3, out: 6 })],
      titles: [...captions, rider('t', at(), 2, { track: 2 }), rider('u', at(), 1, { track: 2 }), rider('z', grid(3 + len), 1, { track: 4 })], overlays: [{ ...clip('o', at(), { out: 1 }), kind: 'media', track: 5 }],
      audio: [{ ...clip('s', at(), { out: 1 }), track: 1 }], markers: [{ id: 'k', t: at(), name: 'k' }, { id: 'l', t: at(), name: 'l' }],
    });
    // Puts everything on whole frames, and what is on top of each other to other tracks.
    return { next, p: valid(ops.setProps(ops.setSpeed(ops.setSpeed(p, on, ['b'], 2), on, ['b'], 1), ['a'], { volume: 0.9 })) };
  }
  const sent = (p: Project) => ops.normaliseProject(JSON.parse(JSON.stringify(p)) as Project);
  const withoutWords = (p: Project) => [p.clips, p.titles.map(({ wordTimes: _, ...t }) => t), p.overlays, p.audio, p.markers];

  it('is where it was to the frame after going back, whatever was tried (random)', () => {
    for (let seed = 0; seed < 600; seed++) {
      const { next, p: made } = covered(seed), p = sent(made), tried: string[] = [];
      let q = p;
      for (let i = 1 + Math.floor(next() * 4); i > 0; i--) {
        const speed = [0.3, 0.5, 1.1, 1.25, 2, 3, 5, 8, 16][Math.floor(next() * 9)], shape = SPEED_SHAPES[Math.floor(next() * SPEED_SHAPES.length)], isCurve = next() < 0.4;
        tried.push(isCurve ? shape.id : `${speed}x`);
        q = sent(valid(isCurve ? ops.setSpeedCurve(q, on, ['b'], shape.points) : ops.setSpeed(q, on, ['b'], speed)));
      }
      const back = valid(ops.setSpeed(ops.setSpeedCurve(q, on, ['b'], null), on, ['b'], 1)), what = `seed ${seed}: ${tried.join(', ')}`;
      expect(withoutWords(back), what).toEqual(withoutWords(p));
      p.titles.forEach((t, i) => t.wordTimes?.forEach((v, k) => expect(Math.abs(back.titles[i].wordTimes![k] - v), what).toBeLessThan(0.01)));
    }
  });
  it('is written down only while something would be lost', () => {
    const p = project({ clips: [clip('b', 0, { in: 0, out: 10 })], titles: [rider('t', 1.2, 2)] }), over = (q: Project) => q.clips[0].beforeSpeed?.over;
    expect(over(ops.setSpeed(p, on, ['b'], 2))).toBeUndefined();
    const fast = ops.setSpeed(p, on, ['b'], 8);
    expect(over(fast)).toEqual({ t: { start: 1.2, now: [expect.closeTo(5 / 30, 5)] } });
    expect(ops.setSpeed(fast, on, ['b'], 1).clips).toEqual(p.clips);
    expect(ops.trimEnd(fast, on, 'b', 0.8).clips[0].beforeSpeed).toBeUndefined();
  });
  it('goes on from where somebody has put it meanwhile', () => {
    const p = project({ clips: [clip('b', 0, { in: 0, out: 10 })], titles: [rider('t', 1.2, 2), rider('u', 4.1, 1, { track: 2 })] }), fast = ops.setSpeed(p, on, ['b'], 8);
    const back = valid(ops.setSpeed(ops.moveItems(fast, off, { ids: ['t'], time: 0.5 }).project, on, ['b'], 1));
    expect(back.titles.map((t) => t.start)).toEqual([expect.closeTo(3.93, 1), expect.closeTo(4.1, 9)]);
  });
});

describe('smooth slow motion', () => {
  const at = (o: Partial<Clip>, frame: number) => {
    const { main } = sceneAt(compileProject(project({ clips: [clip('c', 0, { slowMotion: 'blend', ...o })] })), frame, on.media);
    return (main.type === 'clip' && main.clip.mix) || undefined;
  };
  it('mixes the two pictures around the moment', () => {
    // A quarter of the speed: 7.5 pictures of the file in a second, so a new one every fourth frame.
    const parts = [0, 1, 2, 3, 4].map((f) => at({ speed: 0.25 }, f));
    expect(parts[0]).toBeUndefined();
    expect(parts.slice(1, 4).map((m) => m!.part)).toEqual([0.25, 0.5, 0.75].map((v) => expect.closeTo(v, 6)));
    expect(parts[4]).toBeUndefined();
  });
  it('does so only where a picture would be repeated, and only forwards', () => {
    expect([at({}, 31), at({ speed: 2 }, 31), at({ speed: 0.25, reverse: true }, 31), at({ speed: 0.25, slowMotion: undefined }, 31)]).toEqual([undefined, undefined, undefined, undefined]);
    const slow = { speedCurve: curve([0, 2], [0.5, 0.2], [1, 0.2]) }, c = clip('c', 0, slow), len = itemLength(c);
    expect(at(slow, 15)).toBeUndefined();
    const late = Math.round(len * 30) - 6;
    expect([0, 1, 2, 3].filter((i) => at(slow, late - i)).length).toBeGreaterThan(1);
  });
});
