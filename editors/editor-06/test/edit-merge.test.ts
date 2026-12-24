// Two people change the same project at once. What they did to different things is put together; only what stands
// against each other is reported.
import { describe, expect, it } from 'vitest';
import { averageSpeed, evalKeyframes, itemLength, localOf, projectDuration, speedAt } from '@shared/timing';
import type { AudioItem, Clip, Project, Title } from '@shared/types';
import { addChanges, describeChanges, noChanges } from '../src/client/edit/changes';
import { mergeProjects, sharing } from '../src/client/edit/merge';
import { usedPart } from '../src/client/edit/merge/pieces';
import * as ops from '../src/client/edit/ops';
import { SPEED_SHAPES } from '../src/client/edit/speed-shapes';
import { catchUp, replacePresent } from '../src/client/state/history';
import type { HistoryEntry } from '../src/client/state/store';
import { clip, get, media, near, off, on, over, project, show, sound, three, title, valid } from './edit-kit';

type Change = (p: Project) => Project;
const lookup = (id: string) => media[id];
const base = (o: Partial<Project> = {}) => ops.normaliseProject(three({ titles: [title('t1', 1, 1), title('t2', 6, 1), title('t3', 8.5, 1)], audio: [sound('m', 0, 10, 1, { pinned: true })], ...o }));
/** What comes out of two changes, whoever counts as the first. */
function together(a: Change, b: Change, p = base()) {
  const x = a(p), y = b(p), one = mergeProjects(p, x, y, lookup), two = mergeProjects(p, y, x, lookup);
  expect([one, two].map((x) => x.contradictions)).toEqual([[], []]);
  // Nobody can say what the id of a new piece will be when both made the same one.
  expect(show(one.project).replace(/\b\w{12}\b/g, 'n')).toBe(show(two.project).replace(/\b\w{12}\b/g, 'n'));
  return valid(one.project);
}
const against = (a: Change, b: Change, p = base()) => mergeProjects(p, a(p), b(p), lookup);
const insert = (time: number, name: string): Change => (p) => { const r = ops.addMedia(p, on, { mediaIds: ['S'], time }); return ops.setProps(r.project, r.select, { name }); };

describe('changes of two people', () => {
  it('to different items, and to different settings of one item, are all there', () => {
    const q = together((p) => ops.setProps(p, ['c1'], { volume: 0.5, color: { exposure: 10 } }), (p) => ops.setProps(ops.setProps(p, ['c1'], { opacity: 0.4, color: { contrast: 5 } }), ['t1'], { text: 'New' }));
    expect(get(q, 'c1')).toMatchObject({ volume: 0.5, opacity: 0.4, color: { exposure: 10, contrast: 5 } });
    expect(get<Title>(q, 't1').text).toBe('New');
  });
  it('to the main track: cut, removed, inserted and put in another order', () => {
    expect(show(together((p) => ops.trimEnd(p, on, 'c1', 4), (p) => ops.trimEnd(p, on, 'c2', 7)))).toBe('c1 0-4 | c2 4-6 | c3 6-8');
    expect(show(together((p) => ops.deleteItems(p, on, ['c1']), (p) => ops.trimEnd(p, on, 'c2', 7)))).toBe('c2 0-2 | c3 2-4');
    expect(show(together((p) => ops.moveItems(p, on, { ids: ['c1'], time: 9.9 }).project, (p) => ops.trimEnd(p, on, 'c2', 7)))).toBe('c2 0-2 | c3 2-4 | c1 4-9');
    const both = together(insert(5, 'a'), insert(8, 'b'));
    expect([both.clips.map((c) => c.name ?? c.id), show(both).endsWith('c3 12-14')]).toEqual([['c1', 'a', 'c2', 'b', 'c3'], true]);
    expect(together(insert(5, 'a'), insert(5, 'b')).clips).toHaveLength(5);
  });
  it('that are the same count once', () => {
    for (const ctx of [on, off]) {
      const cut = (p: Project) => ops.deleteItems(p, ctx, ['c2']), rename: Change = (p) => ops.setProps(cut(p), ['c1'], { name: 'x' });
      expect(show(together(cut, rename))).toBe(show(cut(base())));
    }
  });
  it('keep titles over their pictures and music in its place', () => {
    const q = together((p) => ops.deleteItems(p, on, ['c1', 't1']), (p) => ops.moveItems(insert(8, 'n')(p), on, { ids: ['t2'], time: 7 }).project);
    expect([show(q).replace(/\w{12}/, 'n'), show(q, 'v1'), show(q, 'a1')]).toEqual(['c2 0-3 | n 3-5 | c3 5-7', 't2 2-3 | t3 5.5-6.5', 'm 0-10']);
    const slower = together((p) => ops.setSpeed(p, on, ['c2'], 0.5), (p) => ops.addTitle(p, on, { time: 9, length: 0.5, props: { text: 'late' } }).project);
    expect(ops.itemsOn(slower, 'main')[2].start).toBe(11);
    expect(slower.titles.find((t) => t.text === 'late')!.start).toBe(12);
  });
  it('leave empty stretches as each of them made them', () => {
    expect(show(together((p) => ops.deleteItems(p, off, ['c2']), (p) => ops.trimEnd(p, on, 'c1', 4)))).toBe('c1 0-4 | c3 7-9');
    expect(show(together((p) => ops.trimEnd(p, off, 'c1', 4), (p) => ops.trimStart(p, off, 'c2', 6)))).toBe('c1 0-4 | c2 6-8 | c3 8-10');
    expect(show(together((p) => ops.trimEnd(p, off, 'c1', 4), (p) => ops.deleteItems(p, on, ['c2', 't2'])))).toBe('c1 0-4 | c3 5-7');
  });
  it('to a clip that the other one divided reach all pieces', () => {
    const q = together((p) => ops.splitAt(p, on, 6).project, (p) => ops.setProps(ops.addKeyframe(p, ['c2'], 'scale', 5.5, { v: 2 }), ['c2'], { look: { id: 'warm', amount: 1 } }));
    expect(q.clips.map((c) => [c.look?.id, near(c.start), near(c.in)])).toEqual([[undefined, 0, 2], ['warm', 5, 2], ['warm', 6, 3], [undefined, 8, 2]]);
    const half = together((p) => ops.deleteItems(ops.splitAt(p, on, 6).project, on, ['c2']), (p) => ops.setProps(p, ['c2'], { look: { id: 'warm', amount: 1 } }));
    expect([show(half).replace(/\w{12}/, 'n'), half.clips[1].look?.id]).toEqual(['c1 0-5 | n 5-7 | c3 7-9', 'warm']);
    // What the other one puts behind the clip comes behind all of it.
    const names = together((p) => ops.splitAt(p, on, 6).project, insert(8, 'n')).clips.map((c) => c.name ?? c.mediaId + near(c.in));
    expect(names).toEqual(['A2', 'A2', 'A3', 'n', 'A2']);
  });
  describe('to a whole clip that the other one divided', () => {
    const cut: Change = (p) => ops.splitAt(p, on, 2, ['c1']).project, looks = (p: Project) => p.clips.slice(0, -2).map((c) => [near(c.in), near(c.out), c.speed ?? 1, near(itemLength(c))]);
    it('reach every piece: speed, a speed curve, volume and animation', () => {
      const fast = together(cut, (p) => ops.setSpeed(p, on, ['c1'], 2));
      expect([looks(fast), show(fast, 'v1')]).toEqual([[[2, 4, 2, 1], [4, 7, 2, 1.5]], 't1 0.5-1.5 | t2 3.5-4.5 | t3 6-7']);
      const end = SPEED_SHAPES.find((s) => s.id === 'fast-end')!.points!, bent = (p: Project) => ops.setSpeedCurve(p, on, ['c1'], end), whole = get(bent(base()), 'c1');
      const parts = together(cut, bent).clips.slice(0, 2);
      expect(parts.reduce((n, c) => n + itemLength(c), 0)).toBeCloseTo(itemLength(whole), 1);
      for (const c of parts) for (const at of [0.2, 0.5, 0.8].map((x) => c.in + (c.out - c.in) * x)) expect(speedAt(c, localOf(c, at)) / speedAt(whole, localOf(whole, at))).toBeCloseTo(1, 0.8);
      const keyed = together(cut, (p) => ops.setProps(ops.addKeyframe(ops.addKeyframe(p, ['c1'], 'scale', 1, { v: 1 }), ['c1'], 'scale', 4, { v: 2 }), ['c1'], { fadeIn: 0.5, fadeOut: 1, volume: 0.3 }));
      expect(keyed.clips.slice(0, 2).map((c) => [c.volume, c.fadeIn, c.fadeOut])).toEqual([[0.3, 0.5, 0], [0.3, 0, 1]]);
      const scale = (p: Project, t: number) => { const c = p.clips.find((x) => t >= x.start && t < x.start + itemLength(x))!; return evalKeyframes(c.keyframes!.scale!, t - c.start); };
      for (const [t, v] of [[0.5, 1], [1.9, 1.3], [2.5, 1.5], [4.5, 2]]) expect(scale(keyed, t)).toBeCloseTo(v, 6);
    });
    it('take all pieces away, unless they were worked on', () => {
      expect(show(together(cut, (p) => ops.deleteItems(p, on, ['c1'])))).toBe('c2 0-3 | c3 3-5');
      const [a, b] = [(p: Project) => { const q = cut(p); return ops.setProps(q, [q.clips[1].id], { opacity: 0.5 }); }, (p: Project) => ops.deleteItems(p, on, ['c1'])];
      expect([against(a, b), against(b, a)].map((r) => [r.contradictions, r.project.clips.length])).toEqual([[['“a.mp4” was removed by one and changed by the other'], 4], [['“a.mp4” was removed by one and changed by the other'], 2]]);
    });
    it('ask when it is not clear what they mean for the pieces', () => {
      const turn: Change = (p) => ops.setProps(ops.toggleReverse(p, on, ['c1']), ['c1'], { opacity: 0.5 }), look = (p: Project) => p.clips.slice(0, -2).map((c) => [near(c.in), near(c.out), !!c.reverse, c.opacity]);
      const mine = against(cut, turn), theirs = against(turn, cut);
      expect([mine.contradictions, look(valid(mine.project))]).toEqual([['Direction of “a.mp4”'], [[2, 4, false, 0.5], [4, 7, false, 0.5]]]);
      expect([theirs.contradictions, look(valid(theirs.project))]).toEqual([['Direction of “a.mp4”'], [[2, 7, true, 0.5]]]);
      const slip: Change = (p) => ops.slip(p, on, 'c1', 1);
      expect([against(cut, slip), against(slip, cut)].map((r) => [r.contradictions, looks(r.project).map(([from, to]) => `${from}-${to}`)])).toEqual([[['Length of “a.mp4”'], ['2-4', '4-7']], [['Length of “a.mp4”'], ['3-8']]]);
      expect(against(cut, (p) => ops.replaceMedia(p, on, 'c1', 'B')).contradictions).toEqual(['File of “a.mp4”']);
      expect(against(cut, (p) => ops.moveItems(p, on, { ids: ['c1'], time: 0, track: 'v1' }).project).contradictions).toEqual(['Place on the timeline of “a.mp4”']);
    });
    it('trim its outer edges and take all of it to another place', () => {
      expect(looks(together(cut, (p) => ops.trimEnd(p, on, 'c1', 4)))).toEqual([[2, 4, 1, 2], [4, 6, 1, 2]]);
      expect(looks(together(cut, (p) => ops.trimStart(p, on, 'c1', 1)))).toEqual([[3, 4, 1, 1], [4, 7, 1, 3]]);
      expect(against(cut, (p) => ops.trimEnd(p, on, 'c1', 1)).contradictions).toEqual(['Length of “a.mp4”']);
      const moved = together(cut, (p) => ops.moveItems(p, on, { ids: ['c1'], time: 9.9 }).project);
      expect(moved.clips.map((c) => [near(c.start), near(c.in), near(c.out)])).toEqual([[0, 2, 5], [3, 2, 4], [5, 2, 4], [7, 4, 7]]);
    });
    it('count once when both cut at the same place', () => {
      const q = together((p) => { const x = cut(p); return ops.setProps(x, [x.clips[1].id], { opacity: 0.5 }); }, (p) => { const x = cut(p); return ops.setProps(x, [x.clips[1].id], { radius: 0.1 }); });
      expect(q.clips.map((c) => [near(c.start), c.opacity, c.radius])).toEqual([[0, undefined, undefined], [2, 0.5, 0.1], [5, undefined, undefined], [8, undefined, undefined]]);
      expect(show(together((p) => ops.deleteItems(cut(p), on, ['c1']), cut)).replace(/\w{12}/, 'n')).toBe('n 0-3 | c2 3-6 | c3 6-8');
      const later: Change = (p) => ops.splitAt(p, on, 3, ['c1']).project;
      expect([against(cut, later), against(later, cut)].map((r) => [r.contradictions, looks(r.project).map(([from, to]) => `${from}-${to}`)])).toEqual([[['Length of “a.mp4”'], ['2-4', '4-7']], [['Length of “a.mp4”'], ['2-5', '5-7']]]);
    });
    it('reach pieces of pictures, titles and things on other tracks, too', () => {
      const p = base({ clips: [clip('c1', 0, 5, { mediaId: 'P', in: 0, out: 5 }), clip('c2', 5, 3)], overlays: [over('o', 1, 4, 3)], titles: [title('t1', 1, 3), title('k', 1, 4, 2, { text: 'one two three four', caption: true })], audio: [] });
      const all: Change = (x) => ops.splitAt(x, on, 2.5, 'all').project;
      const q = together(all, (x) => ops.setProps(x, ['c1', 'o', 't1', 'k'], { opacity: 0.5 }), p);
      expect([q.clips, q.overlays!, q.titles].map((l) => l.map((x) => x.opacity))).toEqual([[0.5, 0.5, undefined], [0.5, 0.5], [0.5, 0.5, 0.5, 0.5]]);
      expect(q.titles.filter((t) => t.caption).map((t) => t.text).sort()).toEqual(['one two', 'three four']);
      const none = together(all, (x) => ops.deleteItems(x, on, ['c1', 'o', 't1', 'k']), p);
      expect([none.clips.length, none.overlays?.length ?? 0, none.titles.length]).toEqual([1, 0, 0]);
      const quick = together(all, (x) => ops.setSpeed(x, on, ['o'], 2), p);
      expect(show(quick, 'v3').replace(/\w{12}/, 'n')).toBe('o 1-1.767 | n 1.767-3.033');
    });
  });
  it('to its format: what is new with the other one is fitted to it', () => {
    const tall: Change = (p) => ops.setProjectSize(p, 1080, 1920, on.media), add: Change = (p) => ({ ...p, titles: [...p.titles, title('n', 3, 1, 2)], clips: p.clips.map((c) => (c.id === 'c2' ? { ...c, border: { width: 0.1, color: '#ffffff' } } : c)) });
    const p = base(), q = together(tall, add, p), after = tall(add(p));
    expect([get<Title>(q, 'n').size, get(q, 'c2').border, q.width, q.height]).toEqual([get<Title>(after, 'n').size, get(after, 'c2').border, 1080, 1920]);
    expect(get<Title>(q, 'n').size).not.toBe(0.1);
    expect(get(together(tall, (x) => ops.setProps(x, ['t1'], { color: '#ff0000' })), 't1')).toEqual({ ...get(tall(p), 't1'), color: '#ff0000' });
  });
  it('to an animation: keyframes at other moments, and a clip trimmed at its start', () => {
    const p = ops.addKeyframe(ops.addKeyframe(base(), ['c1'], 'scale', 1, { v: 1 }), ['c1'], 'scale', 4, { v: 2 });
    const q = together((x) => ops.trimStart(x, on, 'c1', 0.5), (x) => ops.addKeyframe(x, ['c1'], 'scale', 2, { v: 3 }), p);
    expect(get(q, 'c1').keyframes!.scale!.map((k) => [near(k.t), k.v])).toEqual([[0.5, 1], [1.5, 3], [3.5, 2]]);
    const slow = together((x) => ops.setSpeed(x, on, ['c1'], 0.5), (x) => ops.removeKeyframe(x, 'c1', 'scale', 4), p);
    expect(get(slow, 'c1').keyframes!.scale!.map((k) => [near(k.t), k.v])).toEqual([[2, 1]]);
  });
  it('to effects, markers, tracks and the project', () => {
    const p = { ...ops.addEffect(ops.addEffect(base(), ['c1'], 'glow'), ['c1'], 'blur'), markers: [{ id: 'k', t: 6, name: 'here' }] };
    const [glow, blur] = get(p, 'c1').effects!;
    const q = together(
      (x) => ops.setTrack(ops.updateMarker(ops.updateEffect(x, ['c1'], glow.id, { params: { amount: 1 } }), 'k', { name: 'there' }), 'v1', { locked: true }),
      (x) => ({ ...ops.setTrack(ops.trimEnd(ops.addEffect(ops.removeEffect(x, ['c1'], blur.id), ['c1'], 'vhs'), on, 'c1', 4), 'v1', { name: 'Texts' }), name: 'Holiday', width: 1080, height: 1920 }), p);
    expect(get(q, 'c1').effects!.map((e) => [e.type, e.params])).toEqual([['glow', { amount: 1 }], ['vhs', undefined]]);
    expect([q.markers, q.tracks!.v1, q.name, q.width, q.height]).toEqual([[{ id: 'k', t: 5, name: 'there' }], { locked: true, name: 'Texts' }, 'Holiday', 1080, 1920]);
  });
  it('to a sound that one of them replaced leave out what the other heard in the old file', () => {
    const q = together((p) => ops.replaceMedia(p, on, 'm', 'A'), (p) => ops.setProps(p, ['m'], { beats: [1, 2], pan: 0.5 }));
    expect(get<AudioItem>(q, 'm')).toMatchObject({ mediaId: 'A', pan: 0.5 });
    expect(get<AudioItem>(q, 'm').beats).toBeUndefined();
  });
  it('to a clip lifted above the others, and to sound that was detached', () => {
    const q = together((p) => ops.moveItems(p, on, { ids: ['c2'], time: 5, track: 'v2' }).project, (p) => ops.setProps(p, ['c2'], { radius: 0.2 }));
    expect([show(q), show(q, 'v2'), get(q, 'c2').radius]).toEqual(['c1 0-5 | c3 5-7', 'c2 5-8', 0.2]);
    const sync = together((p) => ops.detachAudio(p, on, ['c2']).project, insert(0, 'n'));
    expect([sync.audio.find((a) => a.mediaId === 'A')!.start, get(sync, 'c2').start]).toEqual([7, 7]);
  });
});

describe('real contradictions', () => {
  it('are named, and decided for the first one', () => {
    const r = against((p) => ops.setProps(p, ['c1'], { volume: 0.5, radius: 0.1 }), (p) => ops.setProps(p, ['c1'], { volume: 0.8 }));
    expect([r.contradictions, get(r.project, 'c1').volume, get(r.project, 'c1').radius]).toEqual([['Volume of “a.mp4”'], 0.5, 0.1]);
  });
  it('are the same item moved to different places, by hand', () => {
    expect(against((p) => ops.moveItems(p, on, { ids: ['t1'], time: 2 }).project, (p) => ops.moveItems(p, on, { ids: ['t1'], time: 3 }).project).contradictions).toEqual(['Place on the timeline of “t1”']);
    const to = (time: number): Change => (p) => ops.moveItems(p, on, { ids: ['c1'], time }).project, four = base({ clips: [0, 2, 4, 6].map((t, i) => clip(`c${i + 1}`, t, 2)) });
    expect(against(to(4), to(7.9), four).contradictions).toHaveLength(1);
    expect(against((p) => ops.moveItems(p, off, { ids: ['c3'], time: 12 }).project, (p) => ops.moveItems(p, off, { ids: ['c3'], time: 15 }).project).contradictions).toHaveLength(1);
  });
  it('are two ways to run: speed, curve and direction are one thing', () => {
    const bent: Change = (p) => ops.setSpeedCurve(p, on, ['c1'], SPEED_SHAPES.find((s) => s.id === 'fast-end')!.points), fast: Change = (p) => ops.setSpeed(p, on, ['c1'], 2), back: Change = (p) => ops.toggleReverse(p, on, ['c1']);
    const r = against(fast, bent), other = against(bent, fast);
    expect([r.contradictions, get(r.project, 'c1').speed, get(r.project, 'c1').speedCurve]).toEqual([['Speed of “a.mp4”'], 2, undefined]);
    expect([other.contradictions, itemLength(get(other.project, 'c1'))]).toEqual([['Speed of “a.mp4”'], itemLength(get(bent(base()), 'c1'))]);
    expect([against(fast, back).contradictions, get(against(back, fast).project, 'c1').speed]).toEqual([['Speed of “a.mp4”'], undefined]);
    expect(against(back, (p) => p).contradictions).toEqual([]);
    // Only the length was rounded to frames: that is no change of the edge that somebody else moved.
    const trimmed = together((p) => ops.setSpeed(p, on, ['c1'], 8), (p) => ops.trimEnd(p, on, 'c1', 4));
    expect([get(trimmed, 'c1').speed, near(get(trimmed, 'c1').in), Math.abs(get(trimmed, 'c1').out - 6) < 0.15]).toEqual([8, 2, true]);
  });
  it('are items removed by one and worked on by the other, but not ones that were only moved', () => {
    const drop: Change = (p) => ops.deleteItems(p, on, ['c2']);
    expect(show(against((p) => ops.setProps(p, ['c2'], { opacity: 0.5 }), drop).project)).toBe('c1 0-5 | c2 5-8 | c3 8-10');
    expect(show(against(drop, (p) => ops.setProps(p, ['c2'], { opacity: 0.5 })).project)).toBe('c1 0-5 | c3 5-7');
    expect(against(drop, (p) => ops.setProps(p, ['c2'], { opacity: 0.5 })).contradictions).toEqual(['“a.mp4” was removed by one and changed by the other']);
    expect(show(together(drop, (p) => ops.moveItems(p, on, { ids: ['c2'], time: 0 }).project))).toBe('c1 0-5 | c3 5-7');
    expect(show(together(drop, (p) => ops.trimEnd(p, on, 'c2', 7)))).toBe('c1 0-5 | c3 5-7');
  });
  it('are the names and the format of the project', () => {
    const to = (name: string, width: number): Change => (p) => ({ ...ops.setProjectSize(p, width, 1080, on.media), name }), text: Change = (p) => ops.setProps(p, ['t1'], { text: 'New' });
    const r = against(to('a', 608), (p) => text(to('b', 1080)(p)));
    expect(r.contradictions.sort()).toEqual(['Name of the project', 'Size of the video']);
    // What the other one did not touch is exactly as in the format that counts.
    expect(get(r.project, 't2')).toEqual(get(to('a', 608)(base()), 't2'));
    expect([r.project.width, get<Title>(r.project, 't1').text]).toEqual([608, 'New']);
  });
});

describe('what is said about the changes of others', () => {
  const said = (...steps: Change[]) => { let p = base(); const c = noChanges(); for (const step of steps) { const q = step(p); addChanges(c, p, q); p = q; } return describeChanges(c); };
  it('counts what was removed, added and changed, and tells a move only when nothing else happened', () => {
    expect(said((p) => ops.deleteItems(p, on, ['c1', 'c2']))).toBe('2 clips removed');
    expect(said((p) => ({ ...p, overlays: ['o1', 'o2'].map((id) => over(id, 1, 2)) }))).toBe('2 items on top added');
    expect(said((p) => ops.trimEnd(p, on, 'c1', 4), (p) => ops.setProps(p, ['c1', 't1'], { opacity: 0.5 }))).toBe('1 clip changed, 1 title changed');
    expect(said((p) => ops.moveItems(p, on, { ids: ['t1'], time: 3 }).project)).toBe('1 item moved');
    expect(said((p) => ({ ...p, name: 'Trip' }))).toBe('the project is now called “Trip”');
  });
  it('takes several versions together', () => {
    expect(said(insert(5, 'a'), (p) => ops.deleteItems(p, on, [p.clips.find((c) => c.name === 'a')!.id]))).toBeNull();
    expect(said((p) => ops.setProps(p, ['c1'], { opacity: 0.5 }), (p) => ops.deleteItems(p, on, ['c1']))).toBe('1 clip removed');
    expect(said((p) => p)).toBeNull();
  });
  it('keeps the very objects of what is the same', () => {
    const p = base(), q = ops.normaliseProject(JSON.parse(JSON.stringify(ops.setProps(p, ['c2'], { opacity: 0.5 }))) as Project), r = sharing(p, q);
    expect([r.clips.map((c, i) => c === p.clips[i]), r.titles.every((t, i) => t === p.titles[i]), r.audio[0] === p.audio[0]]).toEqual([[true, false, true], true, true]);
  });
});

// ---------------------------------------------------------------- random edits

/** mulberry32 */
function random(seed: number) {
  let s = seed;
  const next = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { next, int: (a: number, b: number) => Math.floor(a + next() * (b - a + 1)), pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)], chance: (p: number) => next() < p };
}
type Rng = ReturnType<typeof random>;
let count = 0;

/** An edit that says what it is about by id, so it means the same before and after somebody else's edits. */
function edit(r: Rng, clips: string[], titles: string[]): { name: string; run: Change } {
  const id = r.pick(clips), t = r.pick(titles), ctx = r.chance(0.7) ? on : off, by = r.int(1, 20) / 30, tag = `new${count++}`;
  const has = (p: Project, x: string, fn: (x: ops.Placed) => Project): Project => { const f = ops.findItem(p, x); return f ? fn(f) : p; };
  const all: { name: string; run: Change }[] = [
    { name: `trimEnd ${id} ${by} ${ctx.magnet}`, run: (p) => has(p, id, (x) => ops.trimEnd(p, ctx, id, x.end - by)) },
    { name: `trimStart ${id} ${by} ${ctx.magnet}`, run: (p) => has(p, id, (x) => ops.trimStart(p, ctx, id, x.start + by)) },
    { name: `longer ${id} ${by}`, run: (p) => has(p, id, (x) => ops.trimEnd(p, on, id, x.end + by)) },
    { name: `delete ${id} ${ctx.magnet}`, run: (p) => ops.deleteItems(p, ctx, [id]) },
    { name: `insert after ${id}`, run: (p) => has(p, id, (x) => { const q = ops.addMedia(p, on, { mediaIds: ['S'], time: x.end, mode: 'insert' }); return ops.setProps(q.project, q.select, { name: tag }); }) },
    { name: `look ${id}`, run: (p) => ops.setProps(p, [id], { opacity: by, radius: by / 10 }) },
    { name: `speed ${id}`, run: (p) => ops.setSpeed(p, on, [id], 0.5) },
    { name: `split ${id} ${by}`, run: (p) => has(p, id, (x) => ops.splitAt(p, on, x.start + by, [id]).project) },
    { name: `key ${id} ${by}`, run: (p) => has(p, id, (x) => ops.addKeyframe(p, [id], 'scale', x.start + by, { v: by })) },
    { name: `text ${t}`, run: (p) => ops.setProps(p, [t], { text: tag, rotation: 3 }) },
    { name: `shift ${t} ${by}`, run: (p) => ops.nudge(p, on, [t], Math.round(by * 30)) },
    { name: `delete ${t}`, run: (p) => ops.deleteItems(p, on, [t]) },
    { name: `title over ${id}`, run: (p) => has(p, id, (x) => { const q = ops.addTitle(p, on, { time: x.start + by, length: 0.4, track: 'v5' }); return ops.setProps(q.project, q.select, { text: tag }); }) },
  ];
  return r.pick(all);
}
/** Everything about a project but the ids of new items and the tracks they ended up on. */
function content(p: Project): string[] {
  const key = (x: { id: string; name?: string }) => (/^[ct]\d$/.test(x.id) ? x.id : x.name ?? 'piece');
  const curve = (c: Clip) => (c.keyframes?.scale ?? []).filter((k) => k.t >= 0 && k.t <= itemLength(c)).map((k) => `${near(k.t)}=${near(k.v)}`).join();
  return [
    ...p.clips.map((c) => `${key(c)} ${near(c.start)} ${near(c.in)}-${near(c.out)} ${c.speed ?? 1} ${c.opacity ?? 1} ${c.radius ?? 0} ${curve(c)}`),
    ...p.titles.map((t) => `${key(t).replace('piece', t.text)} ${t.text} ${t.start.toFixed(2)}-${t.end.toFixed(2)} ${t.rotation ?? 0}`).sort(),
  ];
}

describe('random edits of two people', () => {
  it('come out as if they had been made one after the other', () => {
    let compared = 0;
    const seeds = 1500, wrong: string[] = [];
    for (let seed = 0; seed < seeds; seed++) {
      const r = random(seed), clips = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'];
      const start = ops.normaliseProject(project({
        clips: clips.map((id, i) => clip(id, i * 3 + (i > 3 ? 2 : 0), 3, { in: 5, out: 8 })), titles: clips.map((id, i) => title(`t${id[1]}`, i * 3 + (i > 3 ? 2 : 0) + 1, 1, 1)),
      }));
      const mine = Array.from({ length: r.int(1, 3) }, () => edit(r, ['c1', 'c3', 'c5'], ['t1', 't3', 't5'])), theirs = Array.from({ length: r.int(1, 3) }, () => edit(r, ['c2', 'c4', 'c6'], ['t2', 't4', 't6']));
      const run = (p: Project, list: typeof mine) => list.reduce((q, e) => e.run(q), p), what = `seed ${seed}: ${mine.map((e) => e.name).join(', ')} // ${theirs.map((e) => e.name).join(', ')}`;
      const a = run(start, mine), b = run(start, theirs), { project: q, contradictions } = mergeProjects(start, a, b, lookup), swapped = mergeProjects(start, b, a, lookup);
      if (contradictions.length) { wrong.push(`${what}\n  ${contradictions.join('; ')}`); continue; }
      valid(q);
      expect(content(swapped.project), what).toEqual(content(q));
      const one = content(run(a, theirs)).join('\n'), two = content(run(b, mine)).join('\n');
      // Two edits at the same cut may come in either order; then there is nothing to compare with.
      if (one !== two) continue;
      compared++;
      if (content(q).join('\n') !== one) wrong.push(`${what}\n--- expected\n${one}\n--- merged\n${content(q).join('\n')}`);
    }
    expect(wrong.slice(0, 3).join('\n\n'), `${wrong.length} of ${compared}`).toBe('');
    expect(compared).toBeGreaterThan(seeds * 0.6);
  });
  it('to one clip that one of them divides: every piece gets what the other one did to the whole', () => {
    const wrong: string[] = [], seen = new Map<string, number>();
    for (let seed = 0; seed < 3000; seed++) {
      const r = random(seed), back = r.chance(0.3), kind = r.pick(['clip', 'over'] as const), key = kind === 'clip' ? 'c2' : 'o';
      const start = ops.normaliseProject(project({
        ...(r.chance(0.2) ? { width: 1080, height: 1920 } : {}), clips: ['c1', 'c2', 'c3'].map((id, i) => clip(id, i * 3, 3, { in: 5, out: 8, ...(id === 'c2' && back ? { reverse: true } : {}) })), titles: [title('t1', 4, 1)],
        overlays: [over('o', 1, 6, 3, { in: 4, out: 10, ...(back ? { reverse: true } : {}) })],
      }));
      // Far enough apart that a piece has more than one frame at any speed.
      const whole = get(start, key), moments = Array.from({ length: r.int(1, 3) }, () => whole.in + r.int(1, Math.round((whole.out - whole.in) * 2) - 1) / 2), size = r.chance(0.2);
      const partAt = (p: Project, at: number) => ([...p.clips.slice(1, -1), ...(p.overlays ?? [])] as Clip[]).filter((c) => ('kind' in c) === (kind === 'over')).find((c) => at > c.in + 0.02 && at < c.out - 0.02);
      const lost = r.chance(0.25) ? r.pick(moments) + 0.25 : null;
      const divide: Change = (p) => {
        let q = p;
        for (const at of moments) { const c = partAt(q, at); if (c) q = ops.splitAt(q, on, c.start + localOf(c, at), [c.id]).project; }
        const gone = lost === null ? undefined : partAt(q, lost);
        return gone ? ops.deleteItems(q, on, [gone.id]) : q;
      };
      const by = r.int(1, 12) / 30, name = r.pick(['speed', 'curve', 'volume', 'look', 'fades', 'keys', 'delete', 'reverse', 'end', 'format']);
      const other: Change = (p) => {
        const x = get(p, key);
        switch (name) {
          case 'speed': return ops.setSpeed(p, on, [key], r.pick([0.5, 2, 4, 7]));
          case 'curve': return ops.setSpeedCurve(p, on, [key], r.pick(SPEED_SHAPES.slice(1)).points);
          case 'volume': return ops.setProps(p, [key], { volume: by, pan: 0.5 });
          case 'look': return ops.setProps(p, [key], { opacity: by, color: { exposure: 10 } });
          case 'fades': return ops.setProps(p, [key], { fadeIn: 0.2, fadeOut: 0.3 });
          case 'keys': return ops.addKeyframe(ops.addKeyframe(p, [key], 'scale', x.start + 0.2, { v: 1 }), [key], 'scale', x.start + 2.8, { v: 2 });
          case 'delete': return ops.deleteItems(p, on, [key]);
          case 'reverse': return ops.toggleReverse(p, on, [key]);
          case 'end': return ops.trimEnd(p, on, key, x.start + itemLength(x) - by / 2);
          default: return ops.setProjectSize(p, 720, 720, on.media);
        }
      };
      const b = other(start), a = divide(size ? ops.setProps(start, ['t1'], { size: 0.2 }) : start), m = mergeProjects(start, a, b, lookup), t = mergeProjects(start, b, a, lookup), what = `seed ${seed}: ${key} ${name}${back ? ' of a reversed one' : ''} // cut at ${moments.map(near).join(', ')}${lost === null ? '' : ', without one'}`;
      seen.set(name, (seen.get(name) ?? 0) + 1);
      valid(m.project); valid(t.project);
      const parts = (p: Project) => ([...p.clips, ...(p.overlays ?? [])] as Clip[]).filter((c) => ('kind' in c) === (kind === 'over') && c.id !== 'c1' && c.id !== 'c3').sort((x, y) => x.start - y.start);
      // One piece alone is a clip that was trimmed.
      if (parts(a).length < 2) continue;
      const pace = (c: Clip) => (c.speedCurve ? averageSpeed(c) : c.speed ?? 1);
      const show = (p: Project) => parts(p).map((c) => [c.volume, c.pan, c.opacity, c.color?.exposure, c.fadeIn, c.fadeOut, !!c.reverse, c.border?.width].join(' '));
      if (name === 'reverse') {
        if (m.contradictions[0] !== 'Direction of “a.mp4”' || parts(m.project).some((c) => !!c.reverse !== back) || parts(t.project).length !== 1 || !!parts(t.project)[0].reverse === back) wrong.push(`${what}\n  ${m.contradictions.join()} ${show(m.project).join(' | ')} // ${show(t.project).join(' | ')}`);
        continue;
      }
      const one = divide(b), slack = (c: Clip) => 1.6 * Math.max(1, ...(c.speedCurve ?? [{ v: 1 }]).map((k) => k.v * (c.speed ?? 1))) / 30;
      const isRight = (p: Project) => {
        const x = parts(p), y = parts(one);
        return show(p).join() === show(one).join() && x.every((c, i) => Math.abs(pace(c) / pace(y[i]) - 1) < 0.2 && Math.abs(c.in - y[i].in) <= slack(c) && Math.abs(c.out - y[i].out) <= slack(c) && Math.abs(c.start - y[i].start) <= 0.11);
      };
      if (m.contradictions.length || t.contradictions.length || !isRight(m.project) || !isRight(t.project)) wrong.push(`${what}\n  ${m.contradictions.join()}\n  ${[one, m.project, t.project].map((p) => parts(p).map((c, i) => `${near(c.start)} ${near(c.in)}-${near(c.out)} ${near(pace(c))} ${show(p)[i]}`).join(' | ')).join('\n  ')}`);
    }
    expect(wrong.slice(0, 4).join('\n\n'), `${wrong.length} wrong`).toBe('');
    expect(seen.size).toBe(10);
  });
  it('change nothing when only one of them did something', () => {
    for (let seed = 0; seed < 200; seed++) {
      const r = random(seed), p = base({ clips: [clip('c1', 0, 5), clip('c2', 5, 3), clip('c3', 9, 2)] });
      let q = p;
      for (let i = r.int(1, 5); i > 0; i--) q = edit(r, ['c1', 'c2', 'c3'], ['t1', 't2', 't3']).run(q);
      for (const m of [mergeProjects(p, q, p, lookup), mergeProjects(p, p, q, lookup)]) { expect(m.contradictions).toEqual([]); expect(content(m.project)).toEqual(content(q)); }
    }
  });
});

// ---------------------------------------------------------------- undo and redo after the work of others came in

const entry = (project: Project, nr: number): HistoryEntry => ({ label: '', project, nr, turn: 0, at: 0, selection: {} } as unknown as HistoryEntry);
/** `own` is a step that somebody made from `before`; then `present` came in. What an undo gives, after a redo gave `present` again. */
function undone(before: Project, own: Project, present: Project): Project {
  const back = catchUp(replacePresent([entry(before, 1), entry(own, 2)], 1, present, lookup), 1, 0, lookup);
  expect(catchUp(back, 0, 1, lookup)[1].project).toBe(present);
  return valid(back[0].project);
}

interface Step { name: string; run: Change }
type Span = [from: number, to: number];
const JOIN = 1e-3;
/** The items that play `a.mp4`, in the order of the file, and which of its seconds are in the video. */
const partsIn = (p: Project) => ([...p.clips, ...(p.overlays ?? []), ...p.audio] as Clip[]).filter((c) => c.mediaId === 'A').sort((x, y) => x.in - y.in);
const union = (spans: Span[]): Span[] => [...spans].sort((x, y) => x[0] - y[0]).reduce<Span[]>((out, [from, to]) => {
  const last = out.at(-1);
  if (last && from <= last[1] + JOIN) last[1] = Math.max(last[1], to); else out.push([from, to]);
  return out;
}, []);
const footage = (p: Project) => union(partsIn(p).map(usedPart));
const without = (a: Span[], b: Span[]): Span[] => b.reduce((rest, [x, y]) => rest.flatMap(([from, to]) => ([[from, Math.min(to, x)], [Math.max(from, y), to]] as Span[]).filter(([f, t]) => t > f + 1e-9)), a);
const longest = (a: Span[]) => Math.max(0, ...a.map(([from, to]) => to - from));
/** One frame of the timeline, in seconds of the file. */
const frame = (...ps: Project[]) => (1.1 * Math.max(1, ...ps.flatMap(partsIn).map(averageSpeed))) / 30;
const told = (p: Project) => `${partsIn(p).map((c) => `${near(c.start)}: ${near(c.in)}-${near(c.out)} ${near(averageSpeed(c))}x`).join(' | ')} = ${near(projectDuration(p))}`;

/** One of the edits that decide what is left of a clip, at a moment of the file that needs rounding once the clip runs at another speed. */
function cutting(r: Rng): Step {
  const moment = () => 2 + r.int(3, 57) / 10 + r.pick([0, 1 / 30]), at = moment(), to = moment(), speed = r.pick([0.3, 0.5, 1.5, 2, 3, 4, 7]), shape = r.pick(SPEED_SHAPES.slice(1)), ctx = r.chance(0.7) ? on : off;
  const having = (p: Project, t: number, fn: (c: Clip, time: number) => Project) => { const c = partsIn(p).find((x) => t > x.in + 0.02 && t < x.out - 0.02); return c ? fn(c, c.start + localOf(c, t)) : p; };
  const each = (p: Project, fn: (p: Project, id: string) => Project) => partsIn(p).reduce((q, c) => fn(q, c.id), p), split = (p: Project, t: number) => having(p, t, (c, time) => ops.splitAt(p, on, time, [c.id]).project);
  return r.pick<Step>([
    { name: `split at ${near(at)}`, run: (p) => split(p, at) },
    { name: `split at ${near(at)} and ${near(to)}`, run: (p) => split(split(p, at), to) },
    { name: `W at ${near(at)}`, run: (p) => having(p, at, (c, time) => ops.trimEnd(p, ctx, c.id, time)) },
    { name: `Q at ${near(at)}`, run: (p) => having(p, at, (c, time) => ops.trimStart(p, ctx, c.id, time)) },
    { name: `speed ${speed}`, run: (p) => each(p, (q, id) => ops.setSpeed(q, on, [id], speed)) },
    { name: `curve ${shape.id}`, run: (p) => each(p, (q, id) => ops.setSpeedCurve(q, on, [id], shape.points)) },
    { name: 'delete', run: (p) => ops.deleteItems(p, ctx, partsIn(p).map((c) => c.id)) },
    { name: `take out what is at ${near(at)}`, run: (p) => having(p, at, (c) => ops.deleteItems(p, ctx, [c.id])) },
    { name: 'volume', run: (p) => ops.setProps(p, partsIn(p).map((c) => c.id), { volume: 0.5 }) },
  ]);
}
/** Six seconds of `a.mp4` on the main track, above it or as a sound, between other clips. */
function sixSeconds(r: Rng): Project {
  const kind = r.pick(['clip', 'clip', 'over', 'sound']), it = { mediaId: 'A', in: 2, out: 8, ...(r.chance(0.2) ? { reverse: true } : {}) };
  return ops.normaliseProject(project({
    clips: [clip('c1', 0, 2, { mediaId: 'S', in: 0, out: 2 }), kind === 'clip' ? clip('k', 2, 6, it) : clip('c2', 2, 6, { mediaId: 'B' }), clip('c3', 8, 2, { mediaId: 'B' })], titles: [title('t', 2 + r.int(1, 58) / 10, 0.5, 3)],
    ...(kind === 'over' ? { overlays: [over('k', 2, 6, 1, it)] } : {}), ...(kind === 'sound' ? { audio: [sound('k', 2, 6, 1, it)] } : {}),
  }));
}
/** The project as the server gives it back. */
const sent = (p: Project) => ops.normaliseProject(JSON.parse(JSON.stringify(p)) as Project);

describe('undo after a merge', () => {
  const start = ops.normaliseProject(project({ clips: [clip('a', 0, 4, { in: 0, out: 4 }), clip('b', 4, 3, { in: 1, out: 4 }), clip('c', 7, 3, { in: 8, out: 11 })], titles: [title('t', 6, 0.5)] }));
  const fastEnd = SPEED_SHAPES.find((s) => s.id === 'fast-end')!.points;
  const split: Change = (p) => ops.splitAt(p, on, 5.5, ['b']).project, trim: Change = (p) => ops.trimEnd(p, on, 'b', 5.5), trimStart: Change = (p) => ops.trimStart(p, on, 'b', 5.5);
  const speed = (v: number): Change => (p) => ops.setSpeed(p, on, ['b'], v), curve: Change = (p) => ops.setSpeedCurve(p, on, ['b'], fastEnd);

  it.each<[string, Change, Change]>([
    ['a split, sped up by the other one', split, speed(2)], ['a split, with a curve from the other one', split, curve],
    ['W, sped up', trim, speed(2)], ['W, with a curve', trim, curve], ['Q, sped up', trimStart, speed(2)],
    ['a speed, divided by the other one', speed(2), split], ['a speed that needs rounding, divided', speed(1.5), split], ['a curve, divided', curve, split],
  ])('gives exactly what only the other one did: %s', (_, own, other) => {
    const wanted = other(start), mine = own(start);
    for (const m of [mergeProjects(start, wanted, mine, lookup), mergeProjects(start, mine, wanted, lookup)]) {
      expect(m.contradictions).toEqual([]);
      const u = undone(start, mine, m.project);
      expect([told(u), u.titles[0].start]).toEqual([told(wanted), wanted.titles[0].start]);
    }
  });
  it('of a split leaves out the piece that somebody removed, and only that', () => {
    const own = split(start), second = own.clips[2].id;
    expect(told(undone(start, own, ops.deleteItems(own, on, ['b'])))).toBe('0: 0-4 1x | 4: 2.5-4 1x | 5.5: 8-11 1x = 8.5');
    expect(told(undone(start, own, ops.deleteItems(own, on, [second])))).toBe('0: 0-4 1x | 4: 1-2.5 1x | 5.5: 8-11 1x = 8.5');
  });
  it('of a split keeps every word of a caption that somebody divided or wrote anew meanwhile', () => {
    const spoken = ops.normaliseProject(three({ titles: [title('t', 1, 4, 1, { text: 'one two three four', caption: true, wordTimes: [0, 1, 2, 3] })] })), own = ops.splitAt(spoken, on, 3, ['t']).project;
    const words = (p: Project) => p.titles.map((t) => `${near(t.start)}-${near(t.end)} ${t.text} ${t.wordTimes}`);
    expect(words(undone(spoken, own, ops.setProps(own, ['c1'], { volume: 0.5 })))).toEqual(['1-5 one two three four 0,1,2,3']);
    expect(words(undone(spoken, own, ops.splitAt(own, on, 2, ['t']).project))).toEqual(['1-2 one 0', '2-5 two three four 0,1,2']);
    expect(words(undone(spoken, own, ops.setProps(own, ['t'], { text: 'ONE two' })))).toEqual(['1-5 ONE two three four 0,1,2,3']);
    expect(words(undone(spoken, own, ops.deleteItems(own, on, ['t'])))).toEqual(['3-5 three four 0,1']);
  });

  it('gives back the footage that a step took, whoever merged and in whatever order, and takes nothing (random)', () => {
    const wrong: string[] = [], seen = { apart: 0, after: 0 };
    for (let seed = 0; seed < 1500; seed++) {
      const r = random(seed), p = sixSeconds(r), a = cutting(r), b = cutting(r), own = a.run(p), other = b.run(p), what = `seed ${seed}: ${a.name} // ${b.name}`;
      if (own === p) continue;
      // At the same time. Two edits of one kind are one thing done by both, or a contradiction.
      if (a.name.split(' ')[0] !== b.name.split(' ')[0]) for (const m of [mergeProjects(p, other, own, lookup), mergeProjects(p, own, other, lookup)]) {
        if (m.contradictions.length) continue;
        seen.apart++;
        const u = undone(p, own, valid(m.project)), slack = frame(own, other, m.project, u), isMore = longest(without(footage(u), footage(other))) > slack;
        // What the other one did to a clip that is gone is not known any more: then the clip comes back as it was, with more of the film.
        if (longest(without(footage(other), footage(u))) > slack || (isMore && !/^(delete|take)/.test(a.name))) wrong.push(`${what}\n  own    ${told(own)}\n  merged ${told(m.project)}\n  undone ${told(u)}\n  wanted ${told(other)}`);
      }
      // One after the other.
      const now = b.run(own);
      if (now === own || !partsIn(own).length || !partsIn(now).length) continue;
      seen.after++;
      const u = undone(p, own, now), slack = frame(own, now, u), wanted = without(footage(p), without(footage(own), footage(now)));
      const lost = without(wanted, footage(u)).filter(([from, to]) => footage(now).some(([x, y]) => x < to && y > from));
      if (longest(lost) > slack || longest(without(footage(u), wanted)) > slack) wrong.push(`${what}, one after the other\n  own    ${told(own)}\n  now    ${told(now)}\n  undone ${told(u)}\n  wanted ${wanted.map((x) => x.map(near).join('-')).join(' | ')}`);
    }
    expect(wrong.slice(0, 3).join('\n\n'), `${wrong.length} wrong`).toBe('');
    expect(Math.min(seen.apart, seen.after)).toBeGreaterThan(700);
  });
  it('goes back through several steps, also when both took turns, and forward to the very same project (random)', () => {
    const wrong: string[] = [];
    let compared = 0;
    const check = (what: string, steps: readonly HistoryEntry[], wanted: (i: number, above: Project, own: Project) => Span[]) => {
      let h = steps;
      for (let i = steps.length - 2; i >= 0; i--) {
        const above = h[i + 1].project, own = h[i].project;
        h = catchUp(h, i + 1, i, lookup);
        const u = valid(h[i].project), lost = without(wanted(i, above, own), footage(u));
        if (longest(lost) > frame(u, above, own)) { wrong.push(`${what}\n${steps.map((s) => `  ${told(s.project)}`).join('\n')}\n  undone to ${i}: ${told(u)}\n  lost ${lost.map((x) => x.map(near).join('-')).join(' | ')}`); return; }
      }
      if (catchUp(h, 0, steps.length - 1, lookup).at(-1)!.project !== steps.at(-1)!.project) wrong.push(`${what}: redo gives something else`);
      compared++;
    };
    for (let seed = 0; seed < 1500; seed++) {
      const r = random(seed + 1e6), p = sixSeconds(r), edits = Array.from({ length: r.int(2, 5) }, () => cutting(r)), names = edits.map((e) => e.name).join(', ');
      // Several steps while the other one was away.
      const own = edits.reduce<Project[]>((all, e) => { const q = e.run(all.at(-1)!); return q === all.at(-1) ? all : [...all, q]; }, [p]), b = cutting(r), other = b.run(p), merged = own.map((s) => mergeProjects(p, other, s, lookup));
      if (own.length > 2 && merged.every((m) => !m.contradictions.length)) check(`seed ${seed}: ${names} // ${b.name}`, replacePresent(own.map(entry), own.length - 1, sent(merged.at(-1)!.project), lookup), (i) => footage(merged[i].project));
      // Both by turns: what was there before the undo and also before the step has to stay.
      let turns: HistoryEntry[] = [entry(p, 1)];
      for (const e of edits) {
        const now = turns.at(-1)!.project, q = e.run(now);
        if (q !== now) turns = r.chance(0.5) ? [...turns, { ...entry(q, turns.length + 1), turn: turns.at(-1)!.turn }] : replacePresent(turns, turns.length - 1, sent(q), lookup);
      }
      check(`seed ${seed}: ${names}, by turns`, turns, (_, above, before) => without(footage(above), without(footage(above), footage(before))));
    }
    expect(wrong.slice(0, 3).join('\n\n'), `${wrong.length} wrong`).toBe('');
    expect(compared).toBeGreaterThan(1500);
  });
});
