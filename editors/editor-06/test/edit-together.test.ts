// What belongs together stays together: things over a clip, markers, captions, and whole parts of the video.
import { describe, expect, it } from 'vitest';
import { projectDuration } from '@shared/timing';
import type { AudioItem, Marker, Project, Title } from '@shared/types';
import * as ops from '../src/client/edit/ops';
import { clip, get, near, off, on, over, project, show, sound, three, title, valid } from './edit-kit';

const mark = (id: string, t: number, chapter = true): Marker => ({ id, t, name: id, ...(chapter ? { chapter } : {}) });
const marks = (p: Project) => (p.markers ?? []).map((m) => `${m.name} ${near(m.t)}`).join(' | ');
const caption = (id: string, start: number, end: number, o: Partial<Title> = {}): Title => title(id, start, end - start, 1, { caption: true, ...o });
const music = (len: number, o: Partial<AudioItem> = {}) => sound('music', 0, len, 1, { pinned: true, ...o });
/** What is seen and heard, whatever the pieces are called and however often they are divided. */
const plays = (p: Project) => ['main', ...ops.trackRows(p).map((r) => r.key)].flatMap((key) => {
  const out: { from: number; to: number; what: string; at: number }[] = [];
  for (const x of ops.itemsOn(p, key)) {
    const it = x.item as AudioItem, what = `${key} ${it.mediaId ?? (x.item as Title).text}`, at = it.mediaId ? near(it.in - x.start) : 0, last = out.at(-1);
    if (last && last.what === what && last.at === at && near(last.to) === near(x.start)) last.to = x.end; else out.push({ from: x.start, to: x.end, what, at });
  }
  return out.map((x) => `${x.what} ${near(x.from)}-${near(x.to)} ${x.at}`);
}).sort();

describe('moving everything at once', () => {
  const p = three({ audio: [music(10)], titles: [title('t', 1, 2, 2)], overlays: [over('o', 6, 1, 1)] });
  const all = ['c1', 'c2', 'c3', 't', 'o', 'music'];

  it('moves nothing when the clips cannot leave their place, whatever is grabbed', () => {
    for (const primary of ['c1', 't', 'o']) {
      const from = ops.findItem(p, primary)!.start;
      expect(ops.moveItems(p, on, { ids: all, primary, time: from + 1 }).project).toBe(p);
    }
  });
  it('takes the music as far as the grabbed title really went', () => {
    const q = valid(ops.moveItems(p, on, { ids: ['c1', 't', 'music'], primary: 't', time: 5 }).project);
    expect(show(q)).toBe('c2 0-3 | c1 3-8 | c3 8-10');
    expect([show(q, 'v2'), show(q, 'a1')]).toEqual(['t 4-6', 'music 3-13']);
  });
  it('keeps copies of titles over the copies of their clips', () => {
    const { project: q, select } = ops.moveItems(p, on, { ids: ['c1', 'c2', 't', 'o'], primary: 'o', time: 11, copy: true });
    valid(q);
    const [c1, t, c2, o] = ops.findItems(q, select).sort((a, b) => a.start - b.start);
    expect([c1, t, c2, o].map((x) => x.kind)).toEqual(['clip', 'title', 'clip', 'overlay']);
    expect([near(t.start - c1.start), near(o.start - c2.start)]).toEqual([1, 1]);
  });
});

describe('cutting out a part of the video', () => {
  const p = three({
    audio: [sound('voice', 0, 10, 2, { mediaId: 'A' }), music(10)], titles: [title('t', 4, 3, 3)],
    markers: [mark('Intro', 0), mark('note', 5.5, false), mark('End', 8)],
  });

  it('cuts every track and leaves only what stays in place', () => {
    const q = valid(ops.deleteRange(p, on, 5, 7));
    expect(show(q)).toMatch(/^c1 0-5 \| \w+ 5-6 \| c3 6-8$/);
    expect(show(q, 'a1')).toBe('music 0-10');
    expect(show(q, 'a2')).toMatch(/^voice 0-5 \| \w+ 5-8$/);
    expect((ops.itemsOn(q, 'a2')[1].item as AudioItem).in).toBeCloseTo(7);
  });
  it('gives the old state back when it is pasted where it was', () => {
    for (const ctx of [on, off]) for (const [a, b] of [[5, 7], [0, 2], [4.5, 8.2], [8, 10]]) {
      const board = ops.cutPart(p, ctx, a, b)!, cut = valid(ops.deleteRange(p, ctx, a, b)), back = valid(ops.pasteItems(cut, ctx, board, a).project);
      expect(plays(back), `${a} to ${b}`).toEqual(plays(p));
      expect(marks(back)).toBe(marks(p));
    }
  });
  it('gives back gaps, what lies behind the last clip and transitions', () => {
    const dissolve = { type: 'dissolve', duration: 0.5 };
    const q = project({ clips: [clip('c1', 0, 3), clip('c2', 3, 2, { transition: dissolve }), clip('c3', 5, 2, { transition: dissolve }), clip('c4', 9, 2)], titles: [title('end', 12, 2)] });
    const cut = ops.deleteRange(q, off, 3, 5), back = valid(ops.pasteItems(cut, off, ops.cutPart(q, off, 3, 5)!, 3).project);
    expect(plays(back)).toEqual(plays(q));
    expect(back.clips.map((c) => !!c.transition)).toEqual([false, true, true, false]);
    const gap = ops.deleteRange(q, on, 6, 10);
    expect(plays(ops.pasteItems(gap, on, ops.cutPart(q, on, 6, 10)!, 6).project)).toEqual(plays(q));
  });
  it('makes everything whole again that went on outside, with its fades, animations and links', () => {
    const pop = { type: 'pop', duration: 0.3 } as const, dissolve = { type: 'dissolve', duration: 0.5 } as const;
    const q = project({
      clips: [clip('c1', 0, 5, { fadeIn: 1, speed: 1, group: 'g' }), clip('c2', 5, 3, { transition: dissolve, animIn: pop }), clip('c3', 8, 4, { transition: dissolve, fadeOut: 1 })],
      audio: [sound('d1', 0, 5, 1, { mediaId: 'A', in: 2, out: 7, group: 'g', fadeOut: 0.4 }), sound('song', 1, 11, 2, { fadeIn: 2, fadeOut: 2, keyframes: { volume: [{ t: 0, v: 0.2 }, { t: 6, v: 1 }] } })],
      titles: [title('t', 2, 9, 2, { animIn: pop, animOut: pop, fadeIn: 0.3 }), caption('say', 3, 7, { text: 'one two three four', wordTimes: [0, 1, 2, 3] })],
      overlays: [over('o', 6, 5, 3, { animIn: pop, radius: 0.1 })],
    });
    /** Items that lay wholly inside get new ids. */
    const state = (x: Project, known: Set<string>) => ops.allItems(x).sort((m, n) => m.track.localeCompare(n.track) || m.start - n.start)
      .map(({ track, id, item: { id: _, group, ...item } }, _i, all) => JSON.parse(JSON.stringify([known.has(id) ? id : '', track, item, group && all.filter((o) => o.item.group === group).map((o) => o.track)], (_k, v: unknown) => (typeof v === 'number' ? near(v) : v))) as unknown);
    for (const ctx of [on, off]) for (const [a, b] of [[3, 6], [4, 10], [2.5, 3.5], [5, 8], [0, 7], [6, 12]]) {
      const board = ops.cutPart(q, ctx, a, b)!, cut = ops.deleteRange(q, ctx, a, b), back = valid(ops.pasteItems(cut, ctx, board, a).project), there = new Set(ops.allItems(cut).map((x) => x.id));
      expect(state(back, there), `${a} to ${b}`).toEqual(state(q, there));
      // A second one is a part of its own.
      expect(projectDuration(valid(ops.pasteItems(back, ctx, board, b).project))).toBeCloseTo(12 + b - a);
      // What was changed in the meantime stays as it is now.
      const quiet = ops.setProps(cut, ['song'], { volume: 0.5 }), kept = valid(ops.pasteItems(quiet, ctx, board, a).project);
      if (there.has('song')) expect(get<AudioItem>(kept, 'song').volume).toBe(0.5);
    }
  });
  it('copies a part without fades where it goes on outside', () => {
    const q = three({ audio: [sound('song', 0, 10, 1, { fadeIn: 1, fadeOut: 2 })] }), song = (a: number, b: number) => ops.copyPart(q, on, a, b)!.items.find((x) => x.kind === 'audio')!.item;
    expect(song(2, 6)).toMatchObject({ in: 2, out: 6, fadeIn: 0, fadeOut: 0 });
    expect(song(0, 6)).toMatchObject({ fadeIn: 1, fadeOut: 0 });
    expect(song(4, 12)).toMatchObject({ fadeIn: 0, fadeOut: 2 });
  });
  it('makes room on all tracks where it is pasted elsewhere', () => {
    const q = valid(ops.pasteItems(ops.deleteRange(p, on, 0, 2), on, ops.cutPart(p, on, 0, 2)!, 8).project);
    expect(q.clips.map((c) => near(c.start))).toEqual([0, 3, 6, 8]);
    expect(show(q, 'a1')).toBe('music 0-10');
    expect(ops.itemsOn(q, 'a2').map((x) => [near(x.start), near(x.end), near((x.item as AudioItem).in)])).toEqual([[0, 8, 2], [8, 10, 0]]);
  });
  it('does not play music twice that goes on under a copied part', () => {
    const board = ops.copyItems(ops.deleteRange(p, on, 0, 2, { ripple: false }), on, ['c2', 'music'])!;
    const q = ops.pasteItems(p, on, board, 5).project;
    expect(q.audio.filter((a) => a.mediaId === 'M')).toHaveLength(1);
    expect(q.clips).toHaveLength(4);
  });
  it('keeps only the part between two points, with its music, and starts with it', () => {
    const q = valid(ops.keepRange(p, on, 4, 8.5));
    expect(show(q)).toMatch(/^\w+ 0-1 \| c2 1-4 \| c3 4-4\.5$/);
    expect(show(q, 'a1')).toMatch(/^\w+ 0-4\.5$/);
    expect(q.audio.find((a) => a.mediaId === 'M')).toMatchObject({ in: 4, pinned: true });
    expect(show(q, 'v3')).toBe('t 0-3');
    expect(marks(q)).toBe('Intro 0 | note 1.5 | End 4');
  });
  it('keeps nothing by itself when the main track is locked, and says what else stayed', () => {
    expect(ops.keepRange({ ...p, tracks: { main: { locked: true } } }, on, 4, 8)).toMatchObject({ clips: p.clips });
    const said: string[] = [];
    ops.keepRange({ ...p, tracks: { a1: { locked: true } } }, { ...on, tell: (m) => said.push(m) }, 4, 8);
    expect(said).toHaveLength(1);
  });
});

describe('markers and chapters', () => {
  const p = three({ markers: [mark('Eins', 0), mark('Zwei', 5), mark('Mitte', 6), mark('note', 7, false), mark('Drei', 8)] });

  it('go with the part they are in', () => {
    expect(marks(ops.deleteItems(p, on, ['c2']))).toBe('Eins 0 | Drei 5');
    expect(marks(ops.deleteRange(p, on, 5.5, 8))).toMatch('Eins 0 | Zwei 5 | Drei 5.5');
    expect(marks(ops.deleteItems(p, on, ['c1']))).toBe('Zwei 0 | Mitte 1 | note 2 | Drei 3');
    expect(marks(ops.deleteItems(p, on, ['c3']))).toBe('Eins 0 | Zwei 5 | Mitte 6 | note 7');
  });
  it('leave the chapter there whose part goes on behind the cut', () => {
    expect(marks(ops.deleteRange(p, on, 4, 7.5))).toBe('Eins 0 | Mitte 4 | Drei 4.5');
    expect(marks(ops.trimStart(p, on, 'c1', 2))).toBe('Eins 0 | Zwei 3 | Mitte 4 | note 5 | Drei 6');
  });
  it('stay where they are when time is not taken away', () => {
    expect(marks(ops.deleteItems(p, off, ['c2']))).toBe(marks(p));
    expect(marks(ops.deleteRange(p, on, 5, 8, { ripple: false }))).toBe(marks(p));
    const gap = project({ clips: [clip('a', 0, 2), clip('b', 4, 2)], markers: [mark('note', 3, false)] });
    expect(marks(ops.closeGaps(gap, on))).toBe('note 2');
  });
  it('travel with their clip', () => {
    expect(marks(ops.moveItems(p, on, { ids: ['c2'], time: 0 }).project)).toBe('Zwei 0 | Mitte 1 | note 2 | Eins 3 | Drei 8');
    expect(marks(ops.moveItems(p, on, { ids: ['c2'], time: 6, track: 'v1' }).project)).toBe('Eins 0 | Drei 5 | Zwei 6 | Mitte 7 | note 8');
    expect(marks(ops.setSpeed(p, on, ['c2'], 2))).toBe('Eins 0 | Zwei 5 | Mitte 5.5 | note 6 | Drei 6.5');
    expect(marks(ops.setSpeed(p, on, ['c2'], 0.5))).toBe('Eins 0 | Zwei 5 | Mitte 7 | note 9 | Drei 11');
  });
  it('are never two chapters on one frame', () => {
    expect(marks(ops.updateMarker(p, 'Zwei', { t: 6 }))).toBe('Eins 0 | Zwei 5.967 | Mitte 6 | note 7 | Drei 8');
    expect(marks(ops.updateMarker(p, 'Drei', { t: 0 }))).toBe('Eins 0 | Drei 0.033 | Zwei 5 | Mitte 6 | note 7');
    const again = ops.addMarker(p, 5, { chapter: true });
    expect(again).toEqual({ project: p, id: 'Zwei' });
    const close = ops.setFps(three({ markers: [mark('a', 4), mark('b', 4 + 1 / 30)] }), on, 10);
    expect(marks(close)).toBe('b 4');
  });
});

describe('sliding a clip', () => {
  const p = project({
    clips: [clip('a', 0, 4), clip('b', 4, 4, { in: 5, out: 9 }), clip('c', 8, 4, { in: 5, out: 9 })],
    titles: [title('name', 4.5, 2.5)], audio: [music(12)], markers: [mark('B', 4), mark('C', 8)],
  });
  it('takes along what lies over it', () => {
    for (const ctx of [on, off]) {
      const q = valid(ops.slide(p, ctx, 'b', 2.1));
      expect(show(q)).toBe('a 0-2.1 | b 2.1-6.1 | c 6.1-12');
      expect([show(q, 'v1'), show(q, 'a1'), marks(q)]).toEqual(['name 2.6-5.1', 'music 0-12', 'B 2.1 | C 8']);
    }
  });
  it('leaves what is locked or stays in place', () => {
    expect(show(ops.slide({ ...p, tracks: { v1: { locked: true } } }, on, 'b', 2.1), 'v1')).toBe('name 4.5-7');
    expect(show(ops.slide({ ...p, titles: [title('name', 4.5, 2.5, 1, { pinned: true })] }, on, 'b', 2.1), 'v1')).toBe('name 4.5-7');
  });
});

describe('captions on one layer', () => {
  // Each lasts a little longer than its clip, up to the next one.
  const p = three({ titles: [caption('one', 0.2, 5.1), caption('two', 5.1, 8.2), caption('three', 8.2, 9.9)] });
  const lane = (q: Project) => { expect(q.titles.every((t) => t.track === 1)).toBe(true); return show(valid(q), 'v1'); };

  it('get shorter instead of overlapping when a clip is moved', () => {
    expect(lane(ops.moveClipBy(p, on, 'c2', -1))).toBe('two 0.1-3.2 | one 3.2-8.1 | three 8.2-9.9');
    expect(lane(ops.moveItems(p, on, { ids: ['c1'], time: 10 }).project)).toBe('two 0.1-3.2 | three 3.2-4.9 | one 5.2-10.1');
  });
  it('never overlap after any move of a clip', () => {
    for (const id of ['c1', 'c2', 'c3']) for (const time of [0, 3, 6, 9, 12]) lane(ops.moveItems(p, on, { ids: [id], time }).project);
  });
  it('get shorter where one is dropped on another, joined or slowed down', () => {
    expect(lane(ops.moveItems(p, on, { ids: ['three'], time: 6 }).project)).toBe('one 0.2-5.1 | two 5.1-6 | three 6-7.7');
    expect(lane(ops.setSpeed(p, on, ['c1'], 0.5))).toMatch(/^one 0\.4-10/);
    expect(lane(ops.mergeCaptions(p, on, ['one', 'three']).project)).toBe('one 0.2-9.9');
    expect(get<Title>(ops.mergeCaptions(p, on, ['one', 'three']).project, 'one').text).toBe('one two three');
  });
  it('share the time when two begin at once', () => {
    expect(lane(ops.moveItems(p, on, { ids: ['three'], time: 5.1 }).project)).toBe('one 0.2-5.1 | three 5.1-6.633 | two 6.633-8.2');
  });
  it('keep their layer when a title is in the way', () => {
    const q = ops.moveClipBy({ ...p, titles: [...p.titles, title('name', 10.2, 2)], clips: [...p.clips, clip('c4', 10, 3)] }, on, 'c4', -1);
    expect(valid(q).titles.filter((t) => t.caption).every((t) => t.track === 1)).toBe(true);
  });
  it('get a layer of their own as a second language or as copies', () => {
    const second = ops.addCaptions(p, on, [{ start: 0.5, end: 5, text: 'eins' }, { start: 5.3, end: 8, text: 'zwei' }]).project;
    expect([show(second, 'v1'), show(second, 'v2')]).toEqual([show(p, 'v1'), expect.stringMatching(/0\.5-5 .* 5\.3-8$/)]);
    const copy = ops.pasteItems(p, on, ops.copyItems(p, on, ['one', 'two', 'three'])!, 0.2).project;
    expect(show(copy, 'v1')).toBe(show(p, 'v1'));
    expect(ops.itemsOn(copy, 'v2')).toHaveLength(3);
    // A few that follow on share the layer.
    expect(ops.addCaptions(p, on, [{ start: 9.8, end: 11, text: 'four' }]).project.titles.map((t) => t.track)).toEqual([1, 1, 1, 1]);
  });
  it('leave the project as it is when nothing overlaps', () => {
    expect(ops.closeGaps(p, on)).toBe(p);
  });
});
