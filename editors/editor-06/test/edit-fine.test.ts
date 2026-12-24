// Fine cutting: single edges, what stays in place, gaps, the magnet switched off, and sound that goes back into its clip.
import { describe, expect, it } from 'vitest';
import { evalKeyframes, fadeAt } from '@shared/timing';
import type { AudioItem, Clip, Project } from '@shared/types';
import * as ops from '../src/client/edit/ops';
import type { Ctx } from '../src/client/edit/ops';
import { clip, get, near, off, on, over, project, show, sound, three, title, valid } from './edit-kit';

const linked = (o: Partial<AudioItem> = {}) => project({
  clips: [clip('c1', 0, 5), clip('c2', 5, 3, { group: 'g', muted: true }), clip('c3', 8, 2)],
  audio: [sound('s2', 5, 3, 1, { mediaId: 'A', in: 2, out: 5, group: 'g', ...o })],
});
/** What an operation says about its result. */
const told = (ctx: Ctx, run: (c: Ctx) => unknown): string[] => { const out: string[] = []; run({ ...ctx, tell: (m) => out.push(m) }); return out; };

describe('edges', () => {
  it('move only the sound when the sound is taken, both when the picture is, and the other way round with Alt', () => {
    expect([show(valid(ops.trim(linked(), on, 's2', 'end', 7)), 'a1'), show(ops.trim(linked(), on, 's2', 'end', 7))]).toEqual(['s2 5-7', 'c1 0-5 | c2 5-8 | c3 8-10']);
    expect([show(valid(ops.trim(linked(), on, 'c2', 'end', 7)), 'a1'), show(ops.trim(linked(), on, 'c2', 'end', 7))]).toEqual(['s2 5-7', 'c1 0-5 | c2 5-7 | c3 7-9']);
    expect([show(ops.trim(linked(), on, 's2', 'end', 7, { swap: true }), 'a1'), show(ops.trim(linked(), on, 's2', 'end', 7, { swap: true }))]).toEqual(['s2 5-7', 'c1 0-5 | c2 5-7 | c3 7-9']);
    expect([show(ops.trim(linked(), off, 'c2', 'end', 7, { swap: true }), 'a1'), show(ops.trim(linked(), off, 'c2', 'end', 7, { swap: true }))]).toEqual(['s2 5-8', 'c1 0-5 | c2 5-7 | c3 8-10']);
    expect(ops.edgePartners(linked(), on, { id: 's2', edge: 'end' })).toEqual(['c2']);
    expect(ops.edgePartners(ops.trim(linked(), on, 's2', 'end', 7), on, { id: 's2', edge: 'end' })).toEqual([]);
  });
  it('are listed with the cut between two that meet', () => {
    const p = project({ clips: [clip('a', 0, 2), clip('b', 2, 2), clip('c', 5, 1)] });
    expect(ops.edgesOn(p, 'main').map((e) => `${e.id} ${e.edge}`)).toEqual(['a start', 'a end', 'b cut', 'b start', 'b end', 'c start', 'c end']);
    expect([ops.hasEdge(p, { id: 'b', edge: 'cut' }), ops.hasEdge(p, { id: 'c', edge: 'cut' }), ops.hasEdge(p, { id: 'x', edge: 'end' })]).toEqual([true, false, false]);
  });
  it('move by frames: a cut keeps the length, an edge ripples with the magnet and stops at its neighbour without', () => {
    expect(show(valid(ops.nudgeEdge(three(), on, { id: 'c2', edge: 'cut' }, 3)))).toBe('c1 0-5.1 | c2 5.1-8 | c3 8-10');
    expect(show(valid(ops.nudgeEdge(three(), on, { id: 'c2', edge: 'end' }, -3)))).toBe('c1 0-5 | c2 5-7.9 | c3 7.9-9.9');
    const start = valid(ops.nudgeEdge(three(), on, { id: 'c2', edge: 'start' }, 3));
    expect([show(start), near(get(start, 'c2').in)]).toEqual(['c1 0-5 | c2 5-7.9 | c3 7.9-9.9', 2.1]);
    expect(ops.nudgeEdge(three(), off, { id: 'c2', edge: 'end' }, 1)).toMatchObject({ clips: three().clips });
    expect(show(ops.moveEdge(three(), on, { id: 'c1', edge: 'end' }, 6))).toBe('c1 0-6 | c2 6-9 | c3 9-11');
  });
});

describe('items that stay in place', () => {
  const pinned = { pinned: true };
  const p = () => three({
    audio: [sound('music', 0, 30, 1, pinned), sound('hit', 8.5, 0.5, 2)], titles: [title('fixed', 8, 1, 2, pinned), title('rides', 8.2, 0.5, 3)],
    overlays: [over('logo', 5.5, 2, 1, pinned)],
  });
  const where = (q: Project) => [show(q, 'a1'), show(q, 'v1'), show(q, 'v2')];
  it('do so whatever happens to the clips before them, while the rest travels along', () => {
    const before = where(p()), changes: Record<string, Project> = {
      insert: ops.addMedia(p(), on, { mediaIds: ['S'], time: 0 }).project, trim: ops.trimEnd(p(), on, 'c1', 3), delete: ops.deleteItems(p(), on, ['c1']),
      reorder: ops.moveItems(p(), on, { ids: ['c1'], time: 9 }).project, faster: ops.setSpeed(p(), on, ['c1'], 2), under: ops.setSpeed(p(), on, ['c2'], 0.5), gaps: ops.closeGaps(ops.deleteItems(p(), off, ['c1']), on),
    };
    for (const [name, q] of Object.entries(changes)) expect([name, ...where(valid(q))]).toEqual([name, ...before]);
    expect(show(changes.trim, 'v3')).toBe('rides 6.2-6.7');
  });
  it('are still cut out with a stretch of the video that holds all of them, and only then', () => {
    expect(where(valid(ops.deleteRange(p(), on, 5, 8)))).toEqual(['music 0-30', '', 'fixed 8-9']);
    expect(where(valid(ops.deleteRange(p(), on, 6, 8.5)))).toEqual(['music 0-30', 'logo 5.5-7.5', 'fixed 8-9']);
    // The voice itself is what is cut.
    expect(show(ops.deleteRanges(p(), on, [{ start: 1, end: 3 }], { tracks: ['a1'] }), 'a1')).toMatch(/^music 0-1 \| \w+ 1-28$/);
  });
  it('make others look for another track', () => {
    const q = valid(ops.trimEnd(project({ clips: [clip('c1', 0, 5), clip('c2', 5, 5)], titles: [title('fixed', 4, 1, 1, pinned), title('t', 5.5, 1, 1)] }), on, 'c1', 4));
    expect([show(q, 'v1'), show(q, 'v2')]).toEqual(['fixed 4-5', 't 4.5-5.5']);
  });
  it('are not those linked to a clip, which belong to it', () => {
    const q = linked(pinned);
    expect(show(ops.trimEnd(q, on, 'c1', 4), 'a1')).toBe('s2 4-7');
    expect([ops.canPin(q, 's2'), ops.canPin(q, 'c1'), ops.canPin(p(), 'hit')]).toEqual([false, false, true]);
  });
  it('are chosen for music under most of the video when it is added', () => {
    const add = (o: Partial<ops.AddMedia>, q = three()) => { const r = ops.addMedia(q, on, { mediaIds: ['M'], ...o }); return !!get<AudioItem>(r.project, r.select[0]).pinned; };
    expect([add({}), add({ time: 6 }), add({ parts: { M: { in: 0, out: 3 } } }), add({ pinned: false }), add({}, project())]).toEqual([true, false, false, false, false]);
    const both = ops.addMedia(project(), on, { mediaIds: ['M', 'A'] }).project;
    expect([both.audio[0].pinned, both.clips[0].id.length > 0]).toEqual([true, true]);
    const { project: alone, select } = ops.addMedia(project(), on, { mediaIds: ['M'] });
    expect(get<AudioItem>(ops.pinBackground(ops.addMedia(alone, on, { mediaIds: ['A'] }).project, on, select), select[0]).pinned).toBe(true);
  });
});

describe('gaps', () => {
  /** a 0-5, b 5-9, gap of 6, d 15-20, with a title over the gap */
  const p = () => project({ clips: [clip('a', 0, 5), clip('b', 5, 4), clip('d', 15, 5)], titles: [title('t', 10, 1), title('u', 16, 1)] });
  it('stay as long as they are when the clip before them is dropped where it was', () => {
    for (const time of [5.5, 6.9, 4]) expect(ops.moveItems(p(), on, { ids: ['b'], time }).project).toMatchObject(p());
  });
  it('are kept on both sides of a clip that stands alone', () => {
    const q = project({ clips: [clip('a', 0, 2), clip('b', 5, 2), clip('d', 12, 2)] });
    expect(show(ops.moveItems(q, on, { ids: ['b'], time: 5.4 }).project)).toBe('a 0-2 | b 5-7 | d 12-14');
    expect(ops.insertionTime(q, 5.4, ['b'])).toBe(5);
  });
  it('are used up when a clip is put there from elsewhere', () => {
    expect(show(valid(ops.moveItems(p(), on, { ids: ['d'], time: 8.7 }).project))).toBe('a 0-5 | b 5-9 | d 9-14');
  });
});

describe('without the magnet', () => {
  it('copies write over what is behind them', () => {
    expect(show(valid(ops.duplicateItems(three(), off, ['c1']).project))).toMatch(/^c1 0-5 \| \w+ 5-10$/);
    const q = project({ clips: [clip('a', 0, 2), clip('b', 4, 2), clip('d', 12, 2)] });
    expect(show(valid(ops.duplicateItems(q, off, ['a', 'b']).project))).toMatch(/^a 0-2 \| b 4-6 \| \w+ 6-8 \| \w+ 10-12 \| d 12-14$/);
  });
  it('a slower clip takes the free room first and says when it was not enough', () => {
    const p = project({ clips: [clip('a', 0, 2), clip('b', 5, 2)] });
    expect([show(valid(ops.setSpeed(p, off, ['a'], 0.5))), told(off, (c) => ops.setSpeed(p, c, ['a'], 0.5))]).toEqual(['a 0-4 | b 5-7', []]);
    expect(show(valid(ops.setSpeed(p, off, ['a'], 0.25)))).toBe('a 0-8 | b 8-10');
    expect(told(off, (c) => ops.setSpeed(p, c, ['a'], 0.25))).toEqual(['There was not enough room, so later clips moved by 3 seconds.']);
    expect(told(on, (c) => ops.setSpeed(p, c, ['a'], 0.25))).toEqual([]);
  });
  it('a held picture does the same', () => {
    const p = project({ clips: [clip('a', 0, 4), clip('b', 5, 2)], titles: [title('t', 3, 0.5), title('u', 5, 1)] });
    const q = valid(ops.freezeFrame(p, off, 'a', 2, 'P', 1).project);
    expect([show(q), show(q, 'v1')]).toEqual([expect.stringMatching(/^a 0-2 \| \w+ 2-3 \| \w+ 3-5 \| b 5-7$/), 't 4-4.5 | u 5-6']);
    expect(show(ops.freezeFrame(p, off, 'a', 2, 'P', 3).project)).toMatch(/ 5-7 \| b 7-9$/);
    expect(told(off, (c) => ops.freezeFrame(p, c, 'a', 2, 'P', 3))).toHaveLength(1);
  });
});

describe('finding a picture again', () => {
  const find = (p: Project, source: number, near = 5) => ops.findPicture(p, { id: 'c2', mediaId: 'A', source, near });
  it('works after the clip was moved, divided or slowed down', () => {
    const p = project({ clips: [clip('c1', 0, 5, { in: 10, out: 15 }), clip('c2', 5, 4)] });
    expect(find(p, 3)).toEqual({ id: 'c2', time: 6 });
    expect(find(ops.deleteItems(p, on, ['c1']), 3)).toEqual({ id: 'c2', time: 1 });
    const cut = ops.splitAt(p, on, 5.5).project;
    expect(find(cut, 3)).toEqual({ id: cut.clips[2].id, time: 6 });
    expect(find(ops.setSpeed(p, on, ['c2'], 0.5), 3)?.time).toBe(7);
    expect(find(ops.trimStart(p, on, 'c2', 7), 3)).toBeNull();
  });
});

describe('putting sound back', () => {
  /** Loudness of the clip or of the sounds together at a moment. */
  const heard = (p: Project, t: number) => [...p.clips.filter((c) => !c.muted), ...p.audio.filter((a) => a.mediaId === 'A')].reduce((sum, it) => {
    const local = t - it.start, len = it.out - it.in, list = it.keyframes?.volume;
    return local < 0 || local >= len ? sum : sum + (list ? evalKeyframes(list, local) : it.volume) * fadeAt(local, len, it.fadeIn, it.fadeOut);
  }, 0);
  const same = (p: Project, q: Project, from: number, to: number) => { for (let t = from + 0.05; t < to; t += 0.1) expect([near(t), heard(q, t)]).toEqual([near(t), expect.closeTo(heard(p, t), 1)]); };
  const curve = { volume: [{ t: 0.5, v: 1, ease: 'easeInOut' as const }, { t: 1.5, v: 0.2 }, { t: 2, v: 0.8 }], pan: [{ t: 0, v: -1 }, { t: 3, v: 1 }] };

  it('keeps volume and balance over time', () => {
    const p = linked({ keyframes: curve, volume: 0.7, keepPitch: false }), q = valid(ops.reattachAudio(p, on, ['c2']));
    expect([q.audio, get(q, 'c2').keyframes, get(q, 'c2').keepPitch, get(q, 'c2').muted, get(q, 'c2').group]).toEqual([[], curve, false, undefined, undefined]);
  });
  it('keeps the movement of the picture', () => {
    const p = linked({ keyframes: { volume: curve.volume } });
    const q = ops.reattachAudio({ ...p, clips: p.clips.map((c) => (c.id === 'c2' ? { ...c, keyframes: { scale: [{ t: 0, v: 1 }, { t: 1, v: 2 }] } } : c)) }, on, ['c2']);
    expect(Object.keys(get(q, 'c2').keyframes!)).toEqual(['scale', 'volume']);
  });
  it('sounds the same after the sound was trimmed, cut into pieces and faded', () => {
    const p = linked({ start: 5.2, in: 2.2, out: 3.4, keyframes: { volume: curve.volume } });
    p.audio.push(sound('s3', 6.8, 1.2, 1, { mediaId: 'A', in: 3.8, out: 5, group: 'g', volume: 0.9, fadeIn: 0.5, fadeOut: 0.6 }));
    valid(p);
    const q = valid(ops.reattachAudio(p, on, ['c2']));
    expect([q.audio, get(q, 'c2').muted, get(q, 'c2').fadeOut]).toEqual([[], undefined, 0]);
    same(p, q, 5.1, 7.95);
  });
  it('says what is lost, and leaves a muted sound muted', () => {
    const longer = linked({ start: 4, in: 1, out: 7 });
    expect(told(on, (c) => ops.reattachAudio(longer, c, ['c2']))).toEqual([expect.stringContaining('longer than its picture')]);
    same(longer, ops.reattachAudio(longer, on, ['c2']), 5, 8);
    expect(told(on, (c) => ops.reattachAudio(linked(), c, ['c2']))).toEqual([]);
    const silent = ops.reattachAudio(linked({ muted: true }), on, ['c2']);
    expect([silent.audio, get<Clip>(silent, 'c2').muted]).toEqual([[], true]);
  });
});
