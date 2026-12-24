import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkProject } from '../../shared/model/schema.ts';
import type { Adjustment, AudioItem, Clip, MediaItem, Project, Title } from '../../shared/model/types.ts';
import { clipLength, sourceTime } from '../../shared/timeline/clip.ts';
import { hasJump, softenJumps } from '../../web/src/edit/jumps.ts';
import { touchedLock } from '../../web/src/edit/locks.ts';
import { followSounds } from '../../web/src/edit/marks.ts';
import { entries, entryOf, isLocked, mainEnd, type Row } from '../../web/src/edit/model.ts';
import {
  addItem, canReplace, changeFps, changeRow, clipFrom, closeGaps, copiesOf, copyItems, detachAudio, dropCopies, duplicate, gaps, insertMain, moveItems, normalize, pasteItems, placeExactly, removeItems, removeRanges, reorderMain, replaceMedia, roll, setSpeed, settle, slide, slideFree, slip,
  soundFrom, splitItems, trim, type Mode,
} from '../../web/src/edit/ops.ts';
import { zoomOn } from '../../web/src/edit/zoom.ts';

const media: MediaItem[] = [
  { id: 'v', name: 'v.mp4', type: 'video', duration: 20, width: 1920, height: 1080, hasAudio: true },
  { id: 's', name: 's.mp3', type: 'audio', duration: 60, width: null, height: null, hasAudio: true },
  { id: 'i', name: 'i.png', type: 'image', duration: null, width: 800, height: 600, hasAudio: false },
];
const find = (id: string) => media.find((m) => m.id === id);
const MAGNET: Mode = { magnet: true, link: true };
const FREE: Mode = { magnet: false, link: true };
const clip = (id: string, start: number, from: number, to: number, more: Partial<Clip> = {}): Clip => ({ id, mediaId: 'v', start, in: from, out: to, volume: 1, fadeIn: 0, fadeOut: 0, ...more });
const title = (id: string, start: number, end: number, more: Partial<Title> = {}): Title => ({ id, text: id, start, end, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff', lane: 1, ...more });
const adjustment = (id: string, start: number, end: number, more: Partial<Adjustment> = {}): Adjustment => ({ id, start, end, lane: 1, ...more });
const project = (more: Partial<Project> = {}): Project => ({ id: 'p', version: 1, name: 'P', width: 1920, height: 1080, fps: 30, clips: [], audio: [], titles: [], ...more });
const abc = () => project({ clips: [clip('a', 0, 0, 4), clip('b', 4, 5, 8), clip('c', 7, 10, 15)] });
const starts = (p: Project) => [...p.clips].sort((a, b) => a.start - b.start).map((c) => `${c.id}@${c.start}`).join(' ');

test('deleting closes the gap and later titles follow', () => {
  const p = { ...abc(), titles: [title('t1', 1, 2), title('t2', 7.5, 9)] };
  const q = removeItems(p, new Set(['b']), MAGNET);
  assert.equal(starts(q), 'a@0 c@4');
  assert.equal(q.titles.find((t) => t.id === 't1')!.start, 1);
  assert.equal(q.titles.find((t) => t.id === 't2')!.start, 4.5);
  assert.equal(q.titles.find((t) => t.id === 't2')!.end, 6);
  assert.equal(starts(removeItems(p, new Set(['b']), MAGNET, true)), 'a@0 c@7');
  assert.equal(starts(removeItems(p, new Set(['b']), FREE)), 'a@0 c@7');
});

test('reordering keeps everything attached', () => {
  const p = { ...abc(), titles: [title('t', 8, 9)] };
  const q = reorderMain(p, new Set(['c']), 0.5, MAGNET);
  assert.equal(starts(q), 'c@0 a@5 b@9');
  assert.equal(q.titles[0].start, 1);
  assert.equal(starts(reorderMain(p, new Set(['a']), 100, MAGNET)), 'b@0 c@3 a@8');
  assert.equal(starts(reorderMain(p, new Set(['a', 'c']), 100, MAGNET)), 'b@0 a@3 c@7');
  assert.equal(starts(reorderMain(p, new Set(['b']), 4.5, MAGNET)), 'a@0 b@4 c@7');
});

test('what is grouped with a clip moves along, also where it lies on another clip', () => {
  const p = { ...abc(), titles: [title('t', 1, 2)] };
  const q = reorderMain(p, new Set(['b', 't']), 100, MAGNET);
  assert.equal(starts(q), 'a@0 c@4 b@9');
  assert.equal(q.titles[0].start, 6, 'three seconds before its clip, as before');
});

test('copies keep the order of their layers', () => {
  const box = { id: 'box', kind: 'rect' as const, start: 1, end: 3, x: 0.5, y: 0.5, w: 1, h: 0.2, lane: 1 };
  const p = project({ titles: [title('on top', 1, 3, { lane: 3 }), title('middle', 1.2, 3, { lane: 2 })], shapes: [box] });
  const order = (q: Project, from: number) => entries(q).filter((e) => e.start >= from).sort((a, b) => a.lane - b.lane).map((e) => (e.list === 'shapes' ? 'box' : (e.item as Title).text));
  const all = new Set(['on top', 'middle', 'box']);
  assert.deepEqual(order(pasteItems(project(), copyItems(p, all), 0, MAGNET).project, 0), ['box', 'middle', 'on top']);
  const busy = project({ titles: [title('there', 5, 9)] });
  assert.deepEqual(order(pasteItems(busy, copyItems(p, all), 5, MAGNET).project, 5), ['there', 'box', 'middle', 'on top']);
  assert.deepEqual(order(dropCopies(p, copiesOf(p, all), 0, 10, 0, MAGNET), 10), ['box', 'middle', 'on top']);
});

test('copies land where they are dropped, and the originals stay', () => {
  const p = { ...abc(), titles: [title('t', 4.5, 6, { group: 'g' })], audio: [soundFrom(media[1], 4, { in: 0, out: 2 }, 'effect')] };
  p.clips[1].group = 'g';
  const sound = p.audio[0].id;
  const copies = copiesOf(p, new Set(['b', 't', sound]));
  const q = dropCopies(p, copies, 100, 8, 0, MAGNET);
  assert.equal(starts(q), `a@0 b@4 c@7 ${copies.get('b')!.id}@12`);
  assert.deepEqual(q.titles.map((t) => [t.start, t.lane]), [[4.5, 1], [12.5, 1]]);
  assert.deepEqual(q.audio.map((x) => x.start), [4, 12]);
  const [first, second] = q.titles;
  assert.notEqual(first.group, second.group);
  assert.equal(second.group, q.clips.find((c) => c.id === copies.get('b')!.id)!.group);
  // In front of the originals: they make room, and their titles follow.
  const front = dropCopies(p, copies, 0, -4, 0, MAGNET);
  assert.equal(starts(front), `${copies.get('b')!.id}@0 a@3 b@7 c@10`);
  assert.deepEqual(front.titles.map((t) => t.start).sort((x, y) => x - y), [0.5, 7.5]);
  // Without the magnet a copy looks for the nearest free place.
  assert.equal(starts(dropCopies(p, copiesOf(p, new Set(['b'])), 0, 1, 0, FREE)).split(' ').at(-1)!.split('@')[1], '12');
  // Sounds go down where pictures go up.
  const lower = dropCopies(p, copiesOf(p, new Set([sound])), 0, 0, -1, MAGNET);
  assert.deepEqual(lower.audio.map((x) => x.lane), [1, 2]);
});

test('splitting keeps every picture in its place', () => {
  for (const more of [{}, { reverse: true }, { speed: 2 }, { speed: 0.5, reverse: true }, { ramp: [{ p: 0, v: 1 }, { p: 0.5, v: 3 }, { p: 1, v: 0.5 }] }]) {
    const c = clip('a', 2, 3, 9, more);
    const { project: q, ids } = splitItems(project({ clips: [c] }), 3, new Set(['a']));
    assert.equal(q.clips.length, 2);
    const right = q.clips.find((x) => x.id === ids[0])!;
    const left = q.clips.find((x) => x.id === 'a')!;
    assert.ok(Math.abs(left.start + clipLength(left) - right.start) < 1e-4);
    assert.ok(Math.abs(clipLength(left) + clipLength(right) - clipLength(c)) < 1e-4);
    for (let t = 0.05; t < clipLength(c); t += 0.17) {
      const at = c.start + t;
      const part = at < right.start ? left : right;
      assert.ok(Math.abs(sourceTime(part, at - part.start) - sourceTime(c, t)) < 2e-3, `${JSON.stringify(more)} at ${t}`);
    }
  }
});

test('fades and keyframes go to the right half', () => {
  const c = clip('a', 0, 0, 6, { fadeIn: 1, fadeOut: 2, keys: { x: [{ t: 0, v: 0 }, { t: 6, v: 1 }] }, transition: { type: 'dissolve', duration: 1 } });
  const { project: q, ids } = splitItems(project({ clips: [c] }), 2, new Set(['a']));
  const [left, right] = [q.clips.find((x) => x.id === 'a')!, q.clips.find((x) => x.id === ids[0])!];
  assert.deepEqual([left.fadeIn, left.fadeOut, right.fadeIn, right.fadeOut], [1, 0, 0, 2]);
  assert.deepEqual([!!left.transition, !!right.transition], [true, false]);
  assert.deepEqual(right.keys!.x, [{ t: -2, v: 0 }, { t: 4, v: 1 }]);
});

test('trimming with the magnet moves what comes later', () => {
  const p = { ...abc(), titles: [title('t', 7, 8)] };
  const shorter = trim(p, 'a', 'end', 3, MAGNET, find);
  assert.equal(starts(shorter), 'a@0 b@3 c@6');
  assert.equal(shorter.titles[0].start, 6);
  const front = trim(p, 'a', 'start', 1, MAGNET, find);
  assert.equal(starts(front), 'a@0 b@3 c@6');
  assert.equal(front.clips.find((c) => c.id === 'a')!.in, 1);
  // Not beyond the file, and never shorter than one picture.
  assert.equal(trim(p, 'a', 'start', -5, MAGNET, find).clips[0].in, 0);
  assert.equal(clipLength(trim(p, 'c', 'end', 100, MAGNET, find).clips.find((c) => c.id === 'c')!), 10);
  assert.ok(Math.abs(clipLength(trim(p, 'a', 'end', -9, MAGNET, find).clips.find((c) => c.id === 'a')!) - 1 / 30) < 1e-5);
});

test('trimming without the magnet stops at neighbours', () => {
  const p = project({ clips: [clip('a', 0, 0, 4), clip('b', 5, 5, 8)] });
  assert.equal(clipLength(trim(p, 'a', 'end', 9, FREE, find).clips.find((c) => c.id === 'a')!), 5);
  const early = trim(p, 'b', 'start', 2, FREE, find).clips.find((c) => c.id === 'b')!;
  assert.deepEqual([early.start, early.in], [4, 4]);
});

test('stills can last as long as wanted', () => {
  const p = insertMain(project(), [clipFrom(project(), media[2], 0)], 0, MAGNET).project;
  assert.equal(p.clips[0].out, 5);
  assert.equal(trim(p, p.clips[0].id, 'end', 42, MAGNET, find).clips[0].out, 42);
});

test('roll, slip and slide keep the total length', () => {
  const p = abc();
  const rolled = roll(p, 'a', 'b', 1, MAGNET, find);
  assert.equal(starts(rolled), 'a@0 b@5 c@7');
  assert.equal(rolled.clips.find((c) => c.id === 'b')!.in, 6);
  assert.equal(roll(p, 'a', 'b', 9, MAGNET, find).clips.find((c) => c.id === 'a')!.out > 6.9, true);
  const slipped = slip(p, 'b', 2, find).clips.find((c) => c.id === 'b')!;
  assert.deepEqual([slipped.start, slipped.in, slipped.out], [4, 7, 10]);
  assert.equal(slip(p, 'b', -50, find).clips.find((c) => c.id === 'b')!.in, 0);
  const slid = slide(p, 'b', 1, MAGNET, find);
  assert.equal(starts(slid), 'a@0 b@5 c@8');
  assert.equal(mainEnd(slid), mainEnd(p));
});

test('speed changes move later clips', () => {
  const q = setSpeed(abc(), 'a', { speed: 2 }, MAGNET);
  assert.equal(starts(q), 'a@0 b@2 c@5');
  const slow = setSpeed(abc(), 'a', { speed: 0.5 }, FREE);
  assert.equal(starts(slow), 'a@0 b@8 c@11');
  // Half a picture of a file cannot be shown at full speed.
  const brief = project({ fps: 25, clips: [clip('a', 0, 1, 1.02, { speed: 0.5 }), clip('b', 0.04, 0, 1)] });
  assert.equal(starts(setSpeed(brief, 'a', { speed: 1 }, MAGNET)), 'a@0 b@0.04');
  assert.equal(starts(setSpeed(brief, 'a', { speed: 0.25 }, MAGNET)), 'a@0 b@0.08');
});

test('removing pauses cuts all tracks together', () => {
  const p = { ...abc(), captions: { cues: [{ id: 'q1', start: 0.2, end: 0.8, text: 'one' }, { id: 'q2', start: 1.2, end: 1.8, text: 'gone' }, { id: 'q3', start: 3, end: 3.5, text: 'late' }], style: { x: 0.5, y: 0.9, size: 0.05, color: '#ffffff' } }, audio: [soundFrom(media[1], 0, undefined, 'music')] };
  const q = removeRanges(p, [{ from: 1, to: 2 }, { from: 4.5, to: 5 }], MAGNET);
  assert.ok(Math.abs(mainEnd(q) - (mainEnd(p) - 1.5)) < 1e-4);
  assert.deepEqual(q.captions!.cues.map((c) => [c.id, c.start]), [['q1', 0.2], ['q3', 2]]);
  assert.equal(clipLength(q.audio[0]), 60);
  assert.equal(gaps(q).length, 0);
});

test('items in one lane never overlap', () => {
  const p = project({ titles: [title('a', 0, 4), title('b', 2, 6), title('c', 5, 7, { lane: 5 })] });
  const q = settle(p);
  assert.deepEqual(q.titles.map((t) => t.lane), [1, 2, 3]);
  const moved = moveItems(settle(project({ titles: [title('a', 0, 4), title('b', 5, 6)] })), new Set(['b']), -3, 0);
  assert.deepEqual(moved.titles.map((t) => [t.id, t.start, t.lane]), [['a', 0, 1], ['b', 2, 2]]);
});

test('lane settings move along when lanes disappear', () => {
  const p = project({ titles: [title('a', 0, 4, { lane: 1 }), title('b', 0, 4, { lane: 3 })], tracks: { v3: { hidden: true }, main: { muted: true } } });
  assert.deepEqual(settle(p).tracks, { v2: { hidden: true }, main: { muted: true } });
});

test('from the main track to above and back', () => {
  const up = changeRow(abc(), 'b', 'new-v', 1, MAGNET);
  assert.equal(starts(up), 'a@0 c@4');
  assert.deepEqual([up.overlays![0].id, up.overlays![0].start, up.overlays![0].lane], ['b', 1, 1]);
  const down = changeRow(up, 'b', 'main', 4, MAGNET);
  assert.equal(starts(down), 'a@0 b@4 c@7');
  assert.equal(down.overlays!.length, 0);
});

test('copies, detached sound and gaps', () => {
  const p = { ...abc(), titles: [title('t', 4.5, 6)] };
  const { project: q, ids } = pasteItems(p, copyItems(p, new Set(['b', 't'])), 100, MAGNET);
  assert.equal(ids.length, 2);
  assert.equal(entryOf(q, ids[0])!.start, 12);
  assert.equal(entryOf(q, ids[1])!.start, 12.5);
  assert.equal(starts(duplicate(p, new Set(['a']), MAGNET).project).split(' ').length, 4);
  const { project: d, ids: sounds } = detachAudio(p, new Set(['b']), find);
  assert.ok(d.clips.find((c) => c.id === 'b')!.muted);
  assert.deepEqual([(entryOf(d, sounds[0])!.item as AudioItem).in, entryOf(d, sounds[0])!.start], [5, 4]);
  const loose = project({ clips: [clip('a', 1, 0, 4), clip('b', 8, 5, 8)] });
  assert.equal(gaps(loose).length, 2);
  assert.equal(starts(closeGaps(loose, MAGNET)), 'a@0 b@4');
  assert.equal(starts(slideFree(loose, new Set(['b']), -6)), 'a@1 b@5');
});

test('adjustments and zooms keep covering the same pictures', () => {
  const view = { x: 0.3, y: 0.4, by: 2 };
  /** What is left of one from `from` to `to`, after a change. */
  const after = (from: number, to: number, change: (p: Project) => Project, more: Partial<Adjustment> = { zoom: view }): string => {
    const j = change({ ...abc(), adjustments: [adjustment('j', from, to, more)] }).adjustments!.find((x) => x.id === 'j');
    return j ? `${j.start}-${j.end}` : 'gone';
  };
  const layer = { color: { exposure: 0.4 } };
  // The clips a, b and c lie at 0-4, 4-7 and 7-12.
  assert.equal(after(1, 3, (p) => removeItems(p, new Set(['a']), MAGNET)), 'gone');
  assert.equal(after(5, 6, (p) => removeItems(p, new Set(['a']), MAGNET)), '1-2');
  assert.equal(after(3, 9, (p) => removeItems(p, new Set(['b']), MAGNET)), '3-6');
  assert.equal(after(5, 9, (p) => removeItems(p, new Set(['b']), MAGNET)), '4-6');
  assert.equal(after(1, 3, (p) => removeItems(p, new Set(['a']), FREE)), '1-3');
  // Until the end of a clip, whichever that is.
  assert.equal(after(1, 4, (p) => trim(p, 'a', 'end', 2.5, MAGNET, find)), '1-2.5');
  assert.equal(after(1, 4, (p) => trim(p, 'a', 'end', 6, MAGNET, find)), '1-6');
  assert.equal(after(1, 3, (p) => trim(p, 'a', 'end', 2.5, MAGNET, find)), '1-2.5');
  assert.equal(after(1, 3, (p) => trim(p, 'a', 'end', 6, MAGNET, find)), '1-3');
  assert.equal(after(3, 3.5, (p) => trim(p, 'a', 'end', 2, MAGNET, find)), 'gone');
  assert.equal(after(5, 6, (p) => trim(p, 'b', 'start', 5.5, MAGNET, find)), '4-4.5');
  assert.equal(after(4, 6, (p) => trim(p, 'b', 'start', 3, MAGNET, find)), '4-7');
  assert.equal(after(1, 3, (p) => setSpeed(p, 'a', { speed: 2 }, MAGNET)), '0.5-1.5');
  assert.equal(after(1, 9, (p) => setSpeed(p, 'b', { speed: 2 }, MAGNET), layer), '1-7.5');
  assert.equal(after(4, 7, (p) => roll(p, 'a', 'b', 1, MAGNET, find)), '5-7');
  assert.equal(after(4, 7, (p) => slide(p, 'b', 1, MAGNET, find)), '5-8');
  // Parts that are cut out of the middle.
  assert.equal(after(1, 6, (p) => removeRanges(p, [{ from: 2, to: 3 }, { from: 5, to: 9 }], MAGNET)), '1-4');
  assert.equal(after(1, 3, (p) => removeRanges(p, [{ from: 0, to: 2 }], MAGNET)), '0-1');
  // In a new place, and with something new between them.
  assert.equal(after(5, 6, (p) => reorderMain(p, new Set(['b']), 0, MAGNET)), '1-2');
  assert.equal(after(1, 9, (p) => reorderMain(p, new Set(['b']), 0, MAGNET), layer), '0-9');
  assert.equal(after(1, 6, (p) => reorderMain(p, new Set(['b']), 20, MAGNET), layer), '1-4');
  assert.equal(after(0, 12, (p) => reorderMain(p, new Set(['b']), 0, MAGNET), layer), '0-12');
  const still = clipFrom(project(), media[2], 0);
  assert.equal(after(1, 3, (p) => insertMain(p, [still], 2, MAGNET).project), '1-2');
  assert.equal(after(1, 3, (p) => insertMain(p, [still], 2, MAGNET).project, layer), '1-8');
  assert.equal(after(0, 12, (p) => insertMain(p, [still], 7, MAGNET).project, layer), '0-17');
  assert.equal(after(0, 12, (p) => insertMain(p, [still], 12, MAGNET).project, layer), '0-12');
  // Movements stay on their pictures.
  const keys = { 'zoom:x': [{ t: 0, v: 0.3 }, { t: 1, v: 0.5 }, { t: 3, v: 0.7 }] };
  const moving = (change: (p: Project) => Project) => change({ ...abc(), adjustments: [adjustment('j', 0, 4, { zoom: view, keys })] }).adjustments![0].keys!['zoom:x'].map((k) => k.t);
  assert.deepEqual(moving((p) => trim(p, 'a', 'start', 1, MAGNET, find)), [0, 2]);
  assert.deepEqual(moving((p) => removeRanges(p, [{ from: 0.5, to: 1.5 }], MAGNET)), [0, 2]);
  assert.deepEqual(moving((p) => trim(p, 'a', 'end', 2, MAGNET, find)), [0, 1, 3]);
});

test('another frame rate fits all clips to its pictures', () => {
  const p = project({ fps: 30, clips: [clip('a', 0, 0, 1.0333333), clip('b', 1.033333, 5, 6.7), clip('c', 4, 0, 2)] });
  const q = changeFps(p, 24);
  for (const c of q.clips) for (const t of [c.start, c.start + clipLength(c)]) assert.ok(Math.abs(t * 24 - Math.round(t * 24)) < 1e-3, `${c.id} at ${t}`);
  assert.equal(checkProject(q, find), null);
});

test('any row of edits leaves a valid project', () => {
  let seed = 7;
  const rnd = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)];
  for (let round = 0; round < 60; round++) {
    let p = project({ fps: pick([24, 25, 29.97, 30, 60]) });
    // Some have captions, which often reach from one clip into the next.
    if (round % 2) p.captions = { style: { size: 0.05 } as never, cues: Array.from({ length: 20 }, (_, i) => ({ id: `q${i}`, start: i * 1.5, end: i * 1.5 + 1.4, text: `Caption ${i}` })) };
    for (let step = 0; step < 60; step++) {
      // In every third one, tracks are locked and unlocked in between.
      if (round % 3 === 0 && rnd() < 0.15) {
        const row = pick(['main', 'captions', 'v1', 'v2', 'a1'] as Row[]);
        if (entries(p).some((o) => o.row === row)) p = { ...p, tracks: { ...p.tracks, [row]: isLocked(p, row) ? {} : { locked: true } } };
      }
      if (round % 4 < 2 && rnd() < 0.2) {
        const t = rnd() * 40;
        const mark = { id: `m${round}-${step}`, t, name: 'Mark', ...(rnd() < 0.4 ? { chapter: true } : rnd() < 0.5 && p.audio.length ? { on: pick(p.audio).id } : {}) };
        p = { ...p, markers: [...(p.markers ?? []), mark].sort((a, b) => a.t - b.t) };
      }
      const mode = { magnet: rnd() < 0.7, link: rnd() < 0.8 };
      const all = entries(p);
      const e = all.length ? pick(all) : null;
      const time = rnd() * 40;
      const kind = Math.floor(rnd() * 16.3);
      const before = JSON.stringify(p);
      const old = p;
      if (kind <= 1 || !e) p = insertMain(p, [clipFrom(p, pick([media[0], media[2]]), 0, rnd() < 0.5 ? { in: 2, out: 2 + rnd() * 9 } : undefined)], time, mode).project;
      else if (kind === 2) p = addItem(p, 'titles', title(`t${round}-${step}`, time, time + 1 + rnd() * 5)).project;
      else if (kind === 3) p = addItem(p, 'audio', { ...soundFrom(media[1], time), id: `s${step}` }).project;
      else if (kind === 4) p = splitItems(p, (e.start + e.end) / 2, new Set([e.id])).project;
      else if (kind === 5) p = trim(p, e.id, pick(['start', 'end']), time, mode, find);
      else if (kind === 6) p = e.list === 'clips' ? (mode.magnet ? reorderMain(p, new Set([e.id]), time, mode) : slideFree(p, new Set([e.id]), time - 20)) : moveItems(p, new Set([e.id]), time - 20, Math.round(rnd() * 4 - 2));
      else if (kind === 7) p = removeItems(p, new Set([e.id]), mode, rnd() < 0.2);
      else if (kind === 8) p = setSpeed(p, e.id, { speed: pick([0.25, 0.5, 1, 1.7, 4]), reverse: rnd() < 0.3 }, mode);
      else if (kind === 9) p = changeRow(p, e.id, pick(['main', 'new-v', 'new-a', 'v1', 'a1']), time, mode);
      else if (kind === 10) p = pasteItems(p, copyItems(p, new Set([e.id, pick(all).id])), time, mode).project;
      else if (kind === 11) p = removeRanges(p, [{ from: time, to: time + rnd() * 3 }], mode);
      else if (kind === 12) { const list = [...p.clips].sort((a, b) => a.start - b.start); if (list.length > 1 && Math.abs(list[0].start + clipLength(list[0]) - list[1].start) < 1e-3) p = roll(p, list[0].id, list[1].id, rnd() * 4 - 2, mode, find); }
      else if (kind === 16) p = changeFps(p, pick([24, 25, 30, 50]));
      else if (kind === 14) p = addItem(p, 'adjustments', adjustment(`j${round}-${step}`, time, time + 1 + rnd() * 9, { color: { exposure: 0.3 }, keys: { exposure: [{ t: 0, v: 0 }, { t: 2, v: 0.4 }, { t: 5, v: 0.1 }] } })).project;
      else if (kind === 15) p = zoomOn(p, entries(p).filter((o) => o.start <= time && o.end > time).map((o) => ({ id: o.id, cx: rnd(), cy: rnd(), w: rnd(), h: rnd() })), time, { x: rnd(), y: rnd(), ...(rnd() < 0.5 ? { w: rnd() * 0.8, h: rnd() * 0.8 } : {}) }).project;
      else p = rnd() < 0.5 ? slip(p, e.id, rnd() * 8 - 4, find) : slide(p, e.id, rnd() * 4 - 2, mode, find);
      p = followSounds(old, normalize(p, find));
      const where = `round ${round}, step ${step}, kind ${kind}`;
      const marks = p.markers ?? [];
      assert.ok(marks.every((m, i) => m.t >= 0 && (i === 0 || marks[i - 1].t <= m.t) && (!m.on || m.on === 'time' || p.audio.some((a) => a.id === m.on))), `${where}: markers\n${before}`);
      assert.ok((old.markers ?? []).every((m) => m.chapter || marks.some((x) => x.id === m.id)), `${where}: a marker is gone\n${before}`);
      const held = kind === 16 ? null : touchedLock(old, p);
      if (held) {
        // Only what was done to that track itself is refused. Everything else goes around it.
        assert.ok(held === 'main' || (e && kind !== 2 && kind !== 3 && kind !== 11 && kind !== 14 && isLocked(old, e.row)) || (kind === 10 && held === 'captions')
          || (kind === 15 && entries(old).some((o) => o.row === held && (o.item as Adjustment).zoom && o.start <= time + 0.05 && o.end > time - 0.05)), `${where}: ${held} is in the way\n${before}`);
        p = old;
      }
      assert.equal(checkProject(JSON.parse(JSON.stringify(p)), find), null, `${where}\n${before}`);
      assert.equal(JSON.stringify(old), before, `${where} changed its input`);
      const rows = new Map<string, { start: number; end: number }[]>();
      for (const o of entries(p)) {
        const list = rows.get(o.row) ?? [];
        assert.ok(list.every((q) => q.end <= o.start + 2e-3 || o.end <= q.start + 2e-3), `${where}: overlap in ${o.row}`);
        list.push(o);
        rows.set(o.row, list);
        assert.ok(o.end - o.start > 1e-3 && o.start >= 0, where);
      }
      assert.equal(new Set(entries(p).map((o) => o.id)).size, entries(p).length, `${where}: ids`);
    }
  }
});

test('a recording is placed exactly, although clips begin with a frame', () => {
  const p = project({ clips: [clip('a', 0, 2, 12)], audio: [{ ...clip('m', 5, 0, 20), mediaId: 's', lane: 1 } as AudioItem] });
  // Its sound at 1.2345 s belongs to the start of the video.
  const q = placeExactly(p, new Map([['m', -1.2345]]));
  const m = q.audio[0];
  assert.equal(m.start, 0);
  assert.ok(Math.abs(m.in - 1.2345) < 1e-6 && m.out === 20);
  const r = placeExactly(p, new Map([['m', 3.0101]])).audio[0];
  assert.ok(Math.abs(r.start * 30 - Math.round(r.start * 30)) < 1e-3);
  assert.ok(Math.abs(r.start - r.in - 3.0101) < 1e-4 && r.in >= 0 && r.in < 1 / 30 + 1e-9);
});

test('another file takes the place of a clip, and everything else stays', () => {
  const other: MediaItem = { ...media[0], id: 'w', name: 'w.mp4', duration: 8 };
  const files = (id: string) => (id === 'w' ? other : find(id));
  const look = { look: { id: 'teal', amount: 1 }, scale: 1.3, keys: { x: [{ t: 0, v: 0.2 }, { t: 2, v: 0.8 }] }, fadeIn: 0.5, volume: 0.4, name: 'Mine', transition: { type: 'dissolve', duration: 0.5 } };
  const p = { ...abc(), titles: [title('t1', 4.5, 6), title('t2', 7.5, 9)] };
  p.clips[1] = { ...p.clips[1], ...look };
  const q = replaceMedia(p, new Set(['b']), other, files, MAGNET);
  assert.deepEqual(q.clips.find((c) => c.id === 'b'), { ...p.clips[1], mediaId: 'w', in: 0, out: 3 });
  assert.deepEqual([q.clips[0], q.clips[2], q.titles], [p.clips[0], p.clips[2], p.titles], 'nothing else changes');
  // From a chosen place. If too little comes after it, a bit earlier.
  assert.deepEqual([2, 7].map((from) => { const c = replaceMedia(p, new Set(['b']), other, files, MAGNET, from).clips[1]; return [c.in, c.out]; }), [[2, 5], [5, 8]]);
  // The other way around nothing is lost either.
  assert.equal(replaceMedia(q, new Set(['b']), media[0], files, MAGNET).clips[1].mediaId, 'v');
  assert.equal(replaceMedia(p, new Set(['b']), media[0], files, MAGNET), p, 'the same file changes nothing');
});

test('a file that is too short shortens the clip, and the main track closes up', () => {
  const brief: MediaItem = { ...media[0], id: 'w', duration: 1.51 };
  const files = (id: string) => (id === 'w' ? brief : find(id));
  const p = { ...abc(), titles: [title('t1', 4.5, 6), title('t2', 7.5, 9)] };
  const q = replaceMedia(p, new Set(['b']), brief, files, MAGNET);
  assert.equal(starts(q), 'a@0 b@4 c@5.5');
  assert.equal(clipLength(q.clips[1]), 1.5);
  assert.deepEqual(q.titles.map((t) => t.start), [4.5, 6], 'a title keeps its distance to its clip');
  assert.equal(starts(replaceMedia(p, new Set(['b']), brief, files, FREE)), 'a@0 b@4 c@7');
  // Twice as fast it needs twice as much of the file.
  const fast = project({ clips: [clip('a', 0, 0, 6, { speed: 2, reverse: true }), clip('b', 3, 0, 2)] });
  const r = replaceMedia(fast, new Set(['a', 'b']), brief, files, MAGNET);
  assert.deepEqual(r.clips.map((c) => clipLength(c)), [0.733333, 1.5]);
  assert.equal(starts(r), 'a@0 b@0.733333');
  assert.ok(r.clips[0].reverse && r.clips[0].speed === 2);
});

test('parts of one shot stay parts of one shot, and a new version keeps the cut', () => {
  const long: MediaItem = { ...media[0], id: 'w', duration: 60 };
  const again: MediaItem = { ...media[0], id: 'w', duration: 20.04 };
  const p = project({ clips: [clip('a', 0, 5, 8), clip('b', 3, 10, 12)] });
  const cuts = (m: MediaItem) => replaceMedia(p, new Set(['a', 'b']), m, (id) => (id === 'w' ? m : find(id)), MAGNET).clips.map((c) => [c.in, c.out]);
  assert.deepEqual(cuts(long), [[0, 3], [5, 7]]);
  assert.deepEqual(cuts(again), [[5, 8], [10, 12]]);
  assert.deepEqual(cuts({ ...long, duration: 6 }), [[0, 3], [0, 2]], 'where it has ended already, it begins again');
});

test('pictures, videos and sounds change places only where that makes sense', () => {
  const p = project({ clips: [clip('a', 0, 5, 8, { speed: 0.5, steady: 0.4, muted: true, look: { id: 'teal', amount: 1 } })], audio: [{ ...soundFrom(media[1], 0, { in: 0, out: 9 }, 'music'), beats: [1, 2], volume: 0.3 }] });
  const [a] = entries(p);
  const sound = entries(p).find((e) => e.list === 'audio')!;
  assert.deepEqual(media.map((m) => canReplace(a, m)), [false, false, true]);
  assert.deepEqual(media.map((m) => canReplace(sound, m)), [true, false, false]);
  const still = replaceMedia(p, new Set(['a']), media[2], find, MAGNET).clips[0];
  assert.deepEqual([still.in, still.out, clipLength(still), still.look?.id], [0, 6, 6, 'teal']);
  assert.ok(!('speed' in still) && !('steady' in still) && !('muted' in still));
  const moving = replaceMedia({ ...p, clips: [still] }, new Set(['a']), media[0], find, MAGNET).clips[0];
  assert.deepEqual([moving.in, moving.out], [0, 6]);
  const tune = replaceMedia(p, new Set([sound.id]), media[0], find, MAGNET).audio[0];
  assert.deepEqual([tune.mediaId, tune.in, tune.out, tune.volume, tune.audio?.role], ['v', 0, 9, 0.3, 'music']);
  assert.ok(!('beats' in tune), 'the beats belong to the other song');
});

test('what was followed in a file goes on in its new version, but not in another one', () => {
  const details = { size: 1, createdAt: 0, fpsNum: 30, fpsDen: 1, frames: 600 };
  const old: MediaItem = { ...media[0], details };
  const graded: MediaItem = { ...old, id: 'w', duration: 20 };
  const files = (id: string) => (id === 'w' ? graded : old);
  const thing = { id: 'face', mediaId: 'v', path: [0, 0.5, 0.5, 0.2, 0, 500, 0.7, 0.5, 0.2, 0] };
  const follow = { thing: 'face', at: [0.5, 0.5, 0.2, 0] as [number, number, number, number] };
  const p = project({ clips: [clip('a', 0, 2, 5, { hold: { thing: 'face' } }), clip('b', 3, 5, 8, { effects: [{ id: 'f', type: 'blur', p: {}, follow }] })], things: [thing] });
  const all = replaceMedia(p, new Set(['a', 'b']), graded, files, MAGNET);
  assert.deepEqual([all.things![0].mediaId, all.clips[0].hold?.thing, all.clips[1].effects![0].follow?.thing], ['w', 'face', 'face']);
  // The other clip still needs it in the old file.
  const one = replaceMedia(p, new Set(['a']), graded, files, MAGNET);
  assert.deepEqual([one.things![0].mediaId, one.clips[0].hold, one.clips[1].effects![0].follow?.thing], ['v', undefined, 'face']);
  const tall: MediaItem = { ...graded, width: 1080, height: 1920 };
  assert.equal(replaceMedia(p, new Set(['a', 'b']), tall, (id) => (id === 'w' ? tall : old), MAGNET).things![0].mediaId, 'v');
});

test('every second part gets closer, so that jump cuts look intended', () => {
  // Three parts of one shot with something missing in between, one that goes on without a jump, and another file.
  const p = project({
    clips: [clip('a', 0, 0, 4), clip('b', 4, 5, 8), clip('c', 7, 10, 12), clip('d', 9, 12, 14), clip('i', 11, 0, 3, { mediaId: 'i' }), clip('j', 14, 0, 3, { mediaId: 'i' }), clip('e', 17, 15, 18), clip('f', 20, 2, 4)],
    adjustments: [adjustment('hidden', 4.5, 6, { region: { shape: 'rect', x: 0.3, y: 0.6, w: 0.2, h: 0.1 } })],
  });
  const sizes = (q: Project) => q.clips.map((c) => `${c.id}${c.scale ? '+' : ''}`).join(' ');
  const { project: q, jumps, changed } = softenJumps(p, find);
  assert.deepEqual([sizes(q), jumps, changed], ['a b+ c d i j e f+', 3, 2]);
  const b = entryOf(q, 'b')!.item as Clip;
  // What was at the height of the eyes is still there, and nothing beside the clip is seen.
  assert.ok(Math.abs(0.38 - (b.y! + (0.38 - 0.5) * b.scale!)) < 1e-3);
  assert.ok(b.y! - b.scale! / 2 <= 0 && b.y! + b.scale! / 2 >= 1);
  // What hides something in the picture stays on it.
  const { x, y, w } = q.adjustments![0].region!;
  assert.ok(Math.abs(x - (0.5 + (0.3 - 0.5) * b.scale!)) < 1e-3 && Math.abs(y - (b.y! + (0.6 - 0.5) * b.scale!)) < 1e-3 && Math.abs(w - 0.2 * b.scale!) < 1e-3);
  // Nothing more is to be done afterwards.
  assert.equal(softenJumps(q, find).changed, 0);
  assert.deepEqual([hasJump(p, 'a', find), hasJump(p, 'd', find), hasJump(p, 'i', find), hasJump(p, 'f', find)], [true, false, false, true]);
  // Only among some of them.
  assert.equal(sizes(softenJumps(p, find, new Set(['b', 'c'])).project), 'a b c+ d i j e f');
  assert.equal(softenJumps(p, find, new Set(['a', 'c'])).jumps, 0);
});

test('what lies on a locked track stays as it is, and everything else goes around it', () => {
  const sound = (id: string, start: number, lane: number) => ({ ...clip(id, start, 0, 2), mediaId: 's', lane }) as AudioItem;
  const p = project({ ...abc(), titles: [title('t', 5, 6), title('u', 5, 6, { lane: 2 })], audio: [sound('s', 5, 1), sound('r', 5, 2)], tracks: { v1: { locked: true }, a1: { locked: true } } });
  const at = (q: Project, id: string) => { const e = entryOf(q, id)!; return `${e.row}@${e.start}`; };
  // The gap closes, and only what is free moves along.
  const q = removeItems(p, new Set(['a']), MAGNET);
  assert.deepEqual([starts(q), at(q, 't'), at(q, 'u'), at(q, 's'), at(q, 'r')], ['b@0 c@3', 'v1@5', 'v2@1', 'a1@5', 'a2@1']);
  assert.equal(touchedLock(p, q), null);
  assert.deepEqual([at(removeRanges(p, [{ from: 0, to: 2 }], MAGNET), 't'), at(removeRanges(p, [{ from: 0, to: 2 }], MAGNET), 'u')], ['v1@5', 'v2@3']);
  // Something new goes to another track, also if it was dropped or pasted there.
  const added = addItem(p, 'titles', title('new', 10, 12));
  const dropped = addItem(p, 'titles', title('new', 10, 12), 1);
  assert.deepEqual([at(added.project, 'new'), at(dropped.project, 'new'), at(addItem(p, 'audio', sound('new', 10, 1)).project, 'new')], ['v2@10', 'v2@10', 'a2@10']);
  const pasted = pasteItems(p, copyItems(p, new Set(['t'])), 10, MAGNET);
  assert.equal(at(pasted.project, pasted.ids[0]), 'v2@10');
  for (const other of [added, dropped, pasted]) assert.equal(touchedLock(p, other.project), null);
  // Whatever would change the track itself is noticed.
  assert.equal(touchedLock(p, moveItems(p, new Set(['t']), 1, 0)), 'v1');
  assert.equal(touchedLock(p, removeItems(p, new Set(['s']), MAGNET)), 'a1');
  assert.equal(touchedLock(p, { ...p, titles: p.titles.map((x) => ({ ...x, text: 'Other' })) }), 'v1');
  assert.equal(touchedLock(p, { ...p, titles: [...p.titles, title('in', 10, 12)] }), 'v1');
  assert.equal(touchedLock(p, { ...p, tracks: {} }), null);
  const main = project({ ...abc(), tracks: { main: { locked: true } } });
  assert.equal(touchedLock(main, insertMain(main, [clipFrom(main, media[0], 0)], 0, MAGNET).project), 'main');
  assert.equal(touchedLock(main, addItem(main, 'titles', title('t', 1, 2)).project), null);
  // Its number may change when a track below it disappears.
  const upper = project({ titles: [title('t', 5, 6), title('u', 5, 6, { lane: 2 })], tracks: { v2: { locked: true } } });
  const lower = removeItems(upper, new Set(['t']), MAGNET);
  assert.deepEqual([at(lower, 'u'), lower.tracks, touchedLock(upper, lower)], ['v1@5', { v1: { locked: true } }, null]);
});
