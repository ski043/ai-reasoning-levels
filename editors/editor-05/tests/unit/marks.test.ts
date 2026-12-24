import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AudioItem, Clip, Marker, MediaItem, Project } from '../../shared/model/types.ts';
import { clipLength, sourceTime } from '../../shared/timeline/clip.ts';
import { chaptersShown, chapterText, followSounds, groundOf, soundsAt } from '../../web/src/edit/marks.ts';
import { frame, mainEnd } from '../../web/src/edit/model.ts';
import { clipFrom, closeGaps, insertMain, moveItems, removeItems, removeRanges, reorderMain, roll, setSpeed, slide, splitItems, trim, type Mode } from '../../web/src/edit/ops.ts';

/** Markers and chapters while everything around them is edited. */

const media: MediaItem[] = [
  { id: 'v', name: 'v.mp4', type: 'video', duration: 20, width: 1920, height: 1080, hasAudio: true },
  { id: 'i', name: 'i.png', type: 'image', duration: null, width: 800, height: 600, hasAudio: false },
];
const find = (id: string) => media.find((m) => m.id === id);
const MAGNET: Mode = { magnet: true, link: true };
const clip = (id: string, start: number, from: number, to: number, more: Partial<Clip> = {}): Clip => ({ id, mediaId: 'v', start, in: from, out: to, volume: 1, fadeIn: 0, fadeOut: 0, ...more });
const song = (more: Partial<AudioItem> = {}): AudioItem => ({ id: 'song', mediaId: 's', start: 2, in: 10, out: 40, volume: 1, fadeIn: 0, fadeOut: 0, lane: 1, audio: { role: 'music' }, ...more });
const chapter = (name: string, t: number): Marker => ({ id: name, t, name, chapter: true });
const note = (name: string, t: number, on?: string): Marker => ({ id: name, t, name, ...(on ? { on } : {}) });
const project = (more: Partial<Project> = {}): Project => ({ id: 'p', version: 1, name: 'P', width: 1920, height: 1080, fps: 30, clips: [], audio: [], titles: [], ...more });
/** The clips lie at 0-4, 4-7 and 7-12, with a chapter at the start of the first two and one a second into the last. */
const abc = (more: Partial<Project> = {}) => project({ clips: [clip('a', 0, 0, 4), clip('b', 4, 5, 8), clip('c', 7, 10, 15)], markers: [chapter('A', 0), chapter('B', 4), note('n', 5), chapter('C', 8)], ...more });
const marks = (p: Project) => p.markers!.map((m) => `${m.name}@${m.t}`).join(' ');

test('chapters and markers stay on their pictures', () => {
  const p = abc();
  const still = clipFrom(p, media[1], 0);
  assert.equal(marks(removeRanges(p, [{ from: 1, to: 2 }], MAGNET)), 'A@0 B@3 n@4 C@7');
  assert.equal(marks(removeRanges(p, [{ from: 1, to: 2 }, { from: 3.5, to: 4.5 }], MAGNET)), 'A@0 B@2.5 n@3 C@6');
  assert.equal(marks(removeItems(p, new Set(['a']), MAGNET)), 'B@0 n@1 C@4', 'nothing is left of the first chapter');
  assert.equal(marks(removeItems(p, new Set(['b']), MAGNET)), 'A@0 B@4 n@4 C@5', 'the rest of the second one begins at the cut');
  assert.equal(marks(removeItems(p, new Set(['c']), MAGNET)), 'A@0 B@4 n@5 C@7');
  assert.equal(marks(insertMain(p, [still], 0, MAGNET).project), 'A@5 B@9 n@10 C@13');
  assert.equal(marks(insertMain(p, [still], 4.5, MAGNET).project), 'A@0 B@4 n@10 C@13');
  assert.equal(marks(trim(p, 'a', 'end', 3, MAGNET, find)), 'A@0 B@3 n@4 C@7');
  assert.equal(marks(trim(p, 'b', 'start', 4.5, MAGNET, find)), 'A@0 B@4 n@4.5 C@7.5', 'the beginning stays the beginning');
  assert.equal(marks(trim(p, 'b', 'start', 5.5, MAGNET, find)), 'A@0 B@4 n@4 C@6.5');
  assert.equal(marks(trim(p, 'b', 'end', 4.5, MAGNET, find)), 'A@0 B@4 n@4.5 C@5.5');
  assert.equal(marks(setSpeed(p, 'a', { speed: 2 }, MAGNET)), 'A@0 B@2 n@3 C@6');
  assert.equal(marks(setSpeed(p, 'b', { speed: 0.5 }, MAGNET)), 'A@0 B@4 n@6 C@11');
  assert.equal(marks(reorderMain(p, new Set(['c']), 0, MAGNET)), 'C@1 A@5 B@9 n@10');
  assert.equal(marks(roll(p, 'a', 'b', 0.5, MAGNET, find)), 'A@0 B@4.5 n@5 C@8');
  assert.equal(marks(slide(p, 'b', 1, MAGNET, find)), 'A@0 B@5 n@6 C@8');
});

test('a chapter without anything left of it is gone', () => {
  assert.equal(marks(removeRanges(abc(), [{ from: 4, to: 8 }], MAGNET)), 'A@0 n@4 C@4');
  assert.equal(marks(removeRanges(abc(), [{ from: 3, to: 9 }], MAGNET)), 'A@0 n@3 C@3');
  // Two at the same time that somebody put there stay, and what was not touched does, too.
  const twice = abc({ markers: [chapter('A', 4), chapter('B', 4), note('n', 9), note('m', 9)] });
  assert.equal(marks(removeRanges(twice, [{ from: 1, to: 2 }], MAGNET)), 'A@3 B@3 n@8 m@8');
});

test('they stay at their time where nothing else moves up either', () => {
  const p = abc();
  assert.equal(removeItems(p, new Set(['b']), { magnet: true, link: false }).markers, p.markers);
  assert.equal(removeItems(p, new Set(['b']), { magnet: false, link: true }).markers, p.markers);
  assert.equal(removeItems(p, new Set(['b']), MAGNET, true).markers, p.markers, 'a gap was left');
  assert.equal(splitItems(p, 5, new Set(['b'])).project.markers, p.markers);
  const late = abc({ markers: [note('end', 12), note('outro', 30)] });
  assert.equal(marks(removeItems(late, new Set(['a']), MAGNET)), 'end@8 outro@30', 'only what lies right at the end of the last clip');
  assert.equal(marks(removeItems(late, new Set(['c']), MAGNET)), 'end@7 outro@30');
  const fixed = abc({ markers: [note('beat', 8, 'time')] });
  assert.equal(marks(removeRanges(fixed, [{ from: 1, to: 2 }], MAGNET)), 'beat@8');
});

test('gaps close in front of a marker, not over it', () => {
  const p = project({ clips: [clip('a', 0, 0, 4), clip('b', 8, 5, 8)], markers: [note('in the gap', 5), note('on b', 9)] });
  assert.equal(marks(closeGaps(p, MAGNET)), 'in the gap@4 on b@5');
  assert.equal(marks(removeItems({ ...p, markers: [note('x', 7)] }, new Set(['b']), MAGNET)), 'x@4');
});

test('on a song they go along with the song', () => {
  const p = abc({ audio: [song()], markers: [note('beat', 6, 'song'), note('picture', 6), note('late', 20, 'song')] });
  const at = (q: Project) => marks(followSounds(p, q));
  assert.equal(at(removeRanges(p, [{ from: 3, to: 5 }], MAGNET)), 'picture@4 beat@6 late@20');
  assert.equal(at(removeItems(p, new Set(['a']), MAGNET)), 'picture@2 beat@6 late@20');
  assert.equal(at(moveItems(p, new Set(['song']), 1.5, 0)), 'picture@6 beat@7.5 late@21.5');
  assert.equal(at(trim(p, 'song', 'start', 8, MAGNET, () => undefined)), 'beat@6 picture@6 late@20', 'where it is shortened, they stay');
  assert.equal(at(setSpeed(p, 'song', { speed: 2 }, MAGNET)), 'beat@4 picture@6 late@11');
  const other = followSounds(p, { ...p, clips: [] });
  assert.equal(other.markers, p.markers);
  // In two halves, of which one is moved.
  const { project: cut, ids } = splitItems(p, 10, new Set(['song']));
  const halves = followSounds(p, cut);
  assert.deepEqual(halves.markers!.map((m) => [m.name, m.t, m.on]), [['beat', 6, 'song'], ['picture', 6, undefined], ['late', 20, ids[0]]]);
  assert.equal(marks(followSounds(halves, moveItems(halves, new Set(ids), 5, 0))), 'beat@6 picture@6 late@25');
  // Without the song they stay where they are.
  const alone = followSounds(p, removeItems(p, new Set(['song']), MAGNET));
  assert.deepEqual(alone.markers!.map((m) => [m.name, m.t, m.on]), [['beat', 6, 'time'], ['picture', 6, undefined], ['late', 20, 'time']]);
  // What the change itself did to a marker counts.
  const moved = { ...moveItems(p, new Set(['song']), 1, 0), markers: p.markers!.map((m) => (m.name === 'beat' ? { ...m, t: 3 } : m)) };
  assert.equal(marks(followSounds(p, moved)), 'beat@3 picture@6 late@21');
});

test('a marker belongs to music in the foreground, or to the sound that is selected', () => {
  const none = new Set<string>();
  const ground = (more: Partial<AudioItem>, t = 5, chosen = none, rest: Partial<Project> = {}) => groundOf(project({ audio: [song(more)], ...rest }), t, chosen);
  assert.equal(ground({}), 'song');
  assert.equal(ground({}, 1), undefined, 'before the song');
  assert.equal(ground({ volume: 0.2 }), undefined, 'quiet beneath a voice');
  assert.equal(ground({ audio: { role: 'music', duck: true } }), undefined);
  assert.equal(ground({ audio: { role: 'voice' } }), undefined);
  assert.equal(ground({ audio: { role: 'voice' } }, 5, new Set(['song'])), 'song');
  assert.equal(ground({}, 5, none, { tracks: { a1: { muted: true } } }), undefined);
  const several = project({ audio: [song({ id: 'voice', audio: { role: 'voice' } }), song({ lane: 2, volume: 0.6 }), song({ id: 'loud', lane: 3 })] });
  assert.deepEqual(soundsAt(several, 5).map((a) => a.id), ['loud', 'song', 'voice']);
  assert.equal(soundsAt(several, 5, new Set(['voice']))[0].id, 'voice');
});

test('the chapters for the description of the video', () => {
  const list = (markers: Marker[], more: Partial<Project> = {}) => chapterText(abc({ markers, ...more })).split('\n');
  assert.deepEqual(list([chapter('Start', 0), note('n', 3), chapter('Middle', 4.5), chapter('', 8)]), ['0:00 Start', '0:04 Middle', '0:08 Chapter']);
  assert.deepEqual(list([chapter('Middle', 4)]), ['0:00 Intro', '0:04 Middle'], 'the first one has to begin with the video');
  assert.deepEqual(list([chapter('Start', 0.4), chapter('Two', 4.1), chapter('Three', 4.8), chapter('Late', 12)]), ['0:00 Start', '0:04 Three'], 'no time twice, and nothing after the end');
  assert.deepEqual(list([note('n', 3)]), ['']);
  const long = [clip('x', 0, 0, 20, { speed: 0.005 })];
  assert.deepEqual(list([chapter('A', 0), chapter('B', 615), chapter('C', 3725)], { clips: long }), ['0:00 A', '10:15 B', '1:02:05 C']);
  // Whether YouTube shows them.
  const shown = (...times: number[]) => chaptersShown(abc({ clips: long, markers: times.map((t) => chapter(`At ${t}`, t)) }));
  assert.deepEqual([shown(0, 615, 3725), shown(15, 615), shown(0, 615), shown(0, 5, 20), shown(0, 20, 3995), shown()], [true, true, false, false, false, false]);
});

test('after any edit a marker shows the same picture as before, unless that was cut out', () => {
  let seed = 11;
  const rnd = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)];
  const under = (p: Project, t: number) => p.clips.find((c) => t > c.start - 1e-4 && t < c.start + clipLength(c) - 1e-4);
  let looked = 0;
  for (let round = 0; round < 150; round++) {
    let p = project({ fps: pick([24, 29.97, 30, 60]) });
    const fresh = () => { const from = rnd() * 8; return clipFrom(p, media[0], 0, { in: from, out: from + 1 + rnd() * 10 }); };
    for (let i = 0; i < 4; i++) p = insertMain(p, [fresh()], 100, MAGNET).project;
    for (let step = 0; step < 25; step++) {
      // Every clip has a name of its own, which its parts keep when it is cut.
      p = { ...p, clips: p.clips.map((c) => ({ ...c, name: c.id })), markers: Array.from({ length: 6 }, (_, i) => note(`m${i}`, Math.round(rnd() * mainEnd(p) * p.fps) / p.fps)).sort((a, b) => a.t - b.t) };
      const before = p;
      const order = [...p.clips].sort((a, b) => a.start - b.start);
      const c = pick(order);
      const time = rnd() * mainEnd(p);
      const kind = Math.floor(rnd() * 9);
      if (kind === 0) p = insertMain(p, [fresh()], time, MAGNET).project;
      else if (kind === 1 && order.length > 2) p = removeItems(p, new Set([c.id, pick(order).id]), MAGNET);
      else if (kind === 2) p = trim(p, c.id, pick(['start', 'end']), c.start + rnd() * clipLength(c), MAGNET, find);
      else if (kind === 3) p = setSpeed(p, c.id, { speed: pick([0.5, 1, 1.7, 3]) }, MAGNET);
      else if (kind === 4) p = reorderMain(p, new Set([c.id]), time, MAGNET);
      else if (kind === 5) p = removeRanges(p, [{ from: time, to: time + rnd() * 3 }, { from: time + 4, to: time + 5 }], MAGNET);
      else if (kind === 6) { const i = order.indexOf(c); if (i > 0) p = roll(p, order[i - 1].id, c.id, rnd() * 4 - 2, MAGNET, find); }
      else if (kind === 7) p = slide(p, c.id, rnd() * 4 - 2, MAGNET, find);
      else p = splitItems(p, time, new Set([c.id])).project;
      const where = `round ${round}, step ${step}, kind ${kind}`;
      assert.equal(p.markers!.length, 6, where);
      assert.ok(p.markers!.every((m, i, all) => m.t >= 0 && m.t <= mainEnd(p) + 1e-3 && (i === 0 || all[i - 1].t <= m.t)), where);
      for (const m of before.markers!) {
        const old = under(before, m.t);
        // The beginning of a clip stays its beginning.
        if (!old || m.t < old.start + 1e-3) continue;
        const source = sourceTime(old, m.t - old.start);
        const slack = 2 * frame(p) * (old.speed ?? 1);
        const holds = (x: Clip) => source > x.in + slack && source < x.out - slack;
        const part = p.clips.find((x) => x.name === old.id && holds(x));
        if (!part) continue;
        const now = p.markers!.find((x) => x.id === m.id)!;
        const seen = sourceTime(part, now.t - part.start);
        assert.ok(Math.abs(seen - source) < frame(p) * (part.speed ?? 1), `${where}: ${m.id} showed ${source}, now ${seen}`);
        looked++;
      }
      if (p.clips.length < 3) p = insertMain(p, [fresh()], 100, MAGNET).project;
    }
  }
  assert.ok(looked > 10000, String(looked));
});
