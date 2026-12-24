import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkProject, cleanProject, mediaOf } from '../../shared/model/schema.ts';
import type { Clip, MediaItem, Project, Take } from '../../shared/model/types.ts';
import { clipLength, heardOf } from '../../shared/timeline/clip.ts';
import { compileProject } from '../../shared/timeline/compile.ts';
import { seenBy } from '../../shared/timeline/takes.ts';
import { addTakes, choices, forgetTakes, hasScenes, hearFrom, likeThis, makeScene, numberOf, partAt, partsOf, sceneClips, shiftTake, soundsOf, switchTo } from '../../web/src/edit/cameras.ts';
import { joinAt, joinable, looseCuts } from '../../web/src/edit/join.ts';
import { entryOf, withoutLost } from '../../web/src/edit/model.ts';
import { detachAudio, normalize, replaceMedia, splitItems, trim, type Mode } from '../../web/src/edit/ops.ts';

// Camera b was turned on 3 seconds after a and ran for 10, c ran from 3 seconds before a. The microphone began 2.4 seconds before a.
const file = (id: string, type: MediaItem['type'], duration: number, hasAudio = true): MediaItem => ({ id, name: `${id}.mp4`, type, duration, width: type === 'audio' ? null : 1920, height: type === 'audio' ? null : 1080, hasAudio });
const files = [file('a', 'video', 15), file('b', 'video', 10), file('c', 'video', 12), file('mic', 'audio', 30), file('mute', 'video', 40, false), file('new', 'video', 60), file('song', 'audio', 60), { ...file('photo', 'image', 0, false), duration: null }];
const find = (id: string) => files.find((m) => m.id === id);
const MAGNET: Mode = { magnet: true, link: true };
const TAKES: Take[] = [{ mediaId: 'a', shift: 0 }, { mediaId: 'b', shift: -3 }, { mediaId: 'c', shift: 3 }];
const WITH_MIC: Take[] = [...TAKES, { mediaId: 'mic', shift: 2.4 }];
const clip = (id: string, start: number, from: number, to: number, more: Partial<Clip> = {}): Clip => ({ id, mediaId: 'a', start, in: from, out: to, volume: 1, fadeIn: 0, fadeOut: 0, ...more });
const project = (more: Partial<Project> = {}): Project => ({ id: 'p', version: 1, name: 'P', width: 1920, height: 1080, fps: 30, clips: [], audio: [], titles: [], ...more });
const scene = (takes = TAKES, more: Partial<Clip> = {}) => project({ clips: [clip('x', 0, 0, 15, { takes, ...more })] });
const near = (a: number, b: number, what = '') => assert.ok(Math.abs(a - b) < 1e-3, `${what} ${a} is not ${b}`);
const sorted = (p: Project) => [...p.clips].sort((x, y) => x.start - y.start);
/** What is seen: camera and time of each part. */
const seen = (p: Project) => sorted(p).map((c) => `${c.mediaId} ${+c.in.toFixed(3)}-${+c.out.toFixed(3)}@${+c.start.toFixed(3)}`).join(', ');
/** What is heard, with parts that go on without a break put together. */
function heard(p: Project): string {
  const parts: { file: string; from: number; to: number; at: number }[] = [];
  for (const c of sorted(p)) {
    const h = heardOf(c);
    const last = parts.at(-1);
    if (last && last.file === h.mediaId && Math.abs(last.to - h.in) < 2e-3 && Math.abs(last.at + last.to - last.from - c.start) < 2e-3) last.to = h.out;
    else parts.push({ file: h.mediaId, from: h.in, to: h.out, at: c.start });
  }
  return parts.map((x) => `${x.file} ${+x.from.toFixed(2)}-${+x.to.toFixed(2)}@${+x.at.toFixed(2)}`).join(', ');
}
const at = (p: Project, time: number) => partAt(p, time, find)!;
const cut = (p: Project, camera: string, time?: number) => { const { project: q, id } = switchTo(p, at(p, time ?? 0).id, camera, find, time); assert.ok(id, `camera ${camera} can be shown`); return normalize(q, find); };

test('another camera shows the same moment, and the sound stays', () => {
  const own = clip('x', 2, 4, 10, { takes: TAKES });
  const other = seenBy(own, TAKES[1]);
  assert.deepEqual([other.mediaId, other.in, other.out, other.start], ['b', 1, 7, 2]);
  assert.deepEqual(other.takes, [{ mediaId: 'a', shift: 3 }, { mediaId: 'b', shift: 0 }, { mediaId: 'c', shift: 6 }]);
  assert.deepEqual([heardOf(other).mediaId, heardOf(other).in, heardOf(other).out], ['a', 4, 10]);
  assert.deepEqual(seenBy(other, other.takes![0]), own, 'and back again nothing is left of it');
});

test('cutting to other cameras while the sound goes on', () => {
  let p = scene();
  p = cut(p, 'b', 5);
  assert.equal(seen(p), 'a 0-5@0, b 2-10@5, a 13-15@13', 'camera b stops at 13, so a goes on from there');
  p = cut(p, 'c', 7);
  assert.equal(seen(p), 'a 0-5@0, b 2-4@5, c 10-12@7, b 6-10@9, a 13-15@13', 'c ran out in the middle of the part');
  assert.equal(heard(p), 'a 0-15@0');
  assert.equal(checkProject(p, find), null);
  const clips = compileProject(p, find).main;
  assert.ok(clips.every((c) => c.heard.media?.id === 'a'));
});

test('only the part in which a camera was running changes', () => {
  const p = scene();
  assert.equal(seen(normalize(switchTo(p, 'x', 'b', find).project, find)), 'a 0-3@0, b 0-10@3, a 13-15@13');
  assert.equal(switchTo(p, 'x', 'b', find, 1).id, null, 'it was not running yet');
  assert.equal(switchTo(p, 'x', 'b', find, 13.5).id, null, 'or not any more');
  assert.equal(switchTo(p, 'x', 'a', find, 5).id, null, 'it is shown already');
  assert.equal(switchTo(p, 'x', 'b', find, 1).project, p);
});

test('cuts that are not needed any more disappear', () => {
  const once = cut(scene(), 'b', 5);
  assert.equal(seen(cut(once, 'a', 5)), 'a 0-15@0', 'back to the first camera at the same place');
  assert.equal(seen(cut(once, 'b', 4)), 'a 0-4@0, b 1-10@4, a 13-15@13', 'a little earlier');
  assert.equal(seen(cut(once, 'a', 6)), 'a 0-5@0, b 2-3@5, a 6-15@6', 'back, and joined with what follows');
  // A cut that means something stays.
  const faded = { ...once, clips: once.clips.map((c) => (c.start === 5 ? { ...c, transition: { type: 'dissolve', duration: 0.5 } } : c)) };
  assert.equal(seen(cut(faded, 'a', 5)), 'a 0-5@0, a 5-15@5');
});

test('every camera keeps its own look', () => {
  const color = { exposure: 0.4 };
  let p = cut(scene(TAKES, { color, scale: 1.3, fit: 'fit' }), 'b', 5);
  const first = at(p, 6).item as Clip;
  assert.deepEqual([first.color, first.scale, first.fit], [undefined, undefined, 'fit'], 'it begins plain, but lies in the picture like the one before');
  p = { ...p, clips: p.clips.map((c) => (c.id === first.id ? { ...c, color: { exposure: -0.2 }, scale: 1.1 } : c)) };
  p = cut(p, 'c', 7);
  p = cut(p, 'b', 8);
  const again = at(p, 8.5).item as Clip;
  assert.deepEqual([again.mediaId, again.color, again.scale], ['b', { exposure: -0.2 }, 1.1]);
  p = cut(p, 'a', 8);
  assert.deepEqual([(at(p, 8.5).item as Clip).color, (at(p, 8.5).item as Clip).scale], [color, 1.3]);
  // One look for all parts of a camera.
  const [one, two] = sorted(p).filter((c) => c.mediaId === 'a');
  p = likeThis({ ...p, clips: p.clips.map((c) => (c.id === two.id ? { ...c, look: { id: 'film', amount: 1 } } : c)) }, two.id);
  assert.equal(p.clips.find((c) => c.id === one.id)!.look?.id, 'film');
  assert.equal(p.clips.find((c) => c.mediaId === 'b')!.look, undefined);
});

test('a scene above the main track keeps its place in the picture', () => {
  const p = project({ clips: [clip('m', 0, 0, 20, { mediaId: 'new' })], overlays: [{ ...clip('x', 2, 4, 12, { takes: TAKES }), lane: 1, scale: 0.4, x: 0.8, y: 0.2, color: { exposure: 0.3 } }] });
  assert.equal(at(p, 5).id, 'x');
  const { project: q, id } = switchTo(p, 'x', 'b', find, 5);
  const c = entryOf(q, id!)!.item as Clip;
  assert.deepEqual([c.mediaId, c.in, c.scale, c.x, c.y, c.color], ['b', 4, 0.4, 0.8, 0.2, undefined]);
  assert.equal(numberOf(entryOf(q, id!)!, find), 2);
});

test('trimmed, split and slower parts still find the same moment', () => {
  let p = scene();
  p = splitItems(p, 6, new Set(['x'])).project;
  p = normalize(trim(p, sorted(p)[1].id, 'start', 7, MAGNET, find), find);
  assert.equal(seen(p), 'a 0-6@0, a 7-15@6');
  p = cut(p, 'b', 8);
  assert.equal(seen(p), 'a 0-6@0, a 7-9@6, b 6-10@8, a 13-15@12');
  // At double speed 3 seconds of the file are over after one and a half.
  const fast = cut(project({ clips: [clip('x', 0, 0, 15, { takes: TAKES, speed: 2 })] }), 'b', 2);
  assert.equal(seen(fast), 'a 0-4@0, b 1-10@2, a 13-15@6.5');
  near(clipLength(sorted(fast)[1]), 4.5);
});

test('a scene from the library runs from the first camera to the last', () => {
  const clips = sceneClips(project(), WITH_MIC, find);
  // c begins 3 seconds before a, the microphone 2.4 seconds before it.
  assert.deepEqual(clips.map((c) => [c.mediaId, +c.in.toFixed(3), +c.out.toFixed(3), heardOf(c).mediaId, +heardOf(c).in.toFixed(3)]), [['c', 0, 0.6, 'c', 0], ['c', 0.6, 3, 'mic', 0], ['a', 0, 15, 'mic', 2.4]]);
  assert.ok(clips.every((c) => c.takes!.length === 4 && c.takes!.find((t) => t.mediaId === c.mediaId)!.shift === 0));
  const plain = sceneClips(project(), TAKES, find);
  assert.deepEqual(plain.map((c) => [c.mediaId, heardOf(c).mediaId]), [['c', 'c'], ['a', 'a']]);
  // A gap between two cameras is not filled with anything.
  const apart = sceneClips(project(), [{ mediaId: 'a', shift: 0 }, { mediaId: 'b', shift: -20 }], find);
  near(apart.reduce((sum, c) => sum + clipLength(c), 0), 25);
});

test('clips on the timeline become a scene', () => {
  const p = project({
    clips: [clip('one', 0, 1, 6), clip('two', 5, 8, 14), clip('else', 11, 0, 5, { mediaId: 'new' })],
    overlays: [{ ...clip('up', 0, 0, 5, { mediaId: 'b' }), lane: 1 }], audio: [{ id: 'm', mediaId: 'mic', start: 0, in: 3.4, out: 20, volume: 1, fadeIn: 0, fadeOut: 0, lane: 1 }],
  });
  const q = makeScene(p, new Set(['one', 'two']), new Set(['up', 'm']), [{ mediaId: 'a', shift: 0 }, { mediaId: 'b', shift: -3 }, { mediaId: 'mic', shift: 2.4 }], find, MAGNET);
  assert.equal(seen(q), 'a 1-6@0, a 8-14@5, new 0-5@11');
  assert.equal(heard(q), 'mic 3.4-8.4@0, mic 10.4-16.4@5, new 0-5@11');
  assert.deepEqual([q.overlays?.length ?? 0, q.audio.length], [0, 0]);
  assert.equal(partsOf(q, q.clips.find((c) => c.id === 'one')!).length, 2);
  assert.ok(hasScenes(q, find) && !hasScenes(p, find));
  assert.equal(checkProject(q, find), null);
  // Without a microphone the camera is heard as before. One that has no sound borrows it.
  assert.equal(heard(makeScene(p, new Set(['one']), new Set(), TAKES, find, MAGNET)), 'a 1-6@0, a 8-14@5, new 0-5@11');
  const silent = project({ clips: [clip('s', 0, 5, 12, { mediaId: 'mute' })] });
  assert.equal(heard(makeScene(silent, new Set(['s']), new Set(), [{ mediaId: 'mute', shift: 0 }, { mediaId: 'a', shift: -2 }], find, MAGNET)), 'a 3-10@0');
});

test('one camera and a microphone', () => {
  const takes: Take[] = [{ mediaId: 'a', shift: 0 }, { mediaId: 'mic', shift: 2.4 }];
  const p = makeScene(project({ clips: [clip('x', 0, 0, 10)] }), new Set(['x']), new Set(), takes, find, MAGNET);
  assert.equal(heard(p), 'mic 2.4-12.4@0');
  assert.equal(choices(entryOf(p, 'x'), find).length, 0, 'there is nothing to choose from');
  assert.ok(!hasScenes(p, find));
  assert.deepEqual(soundsOf(p.clips[0], find).map((t) => t.mediaId), ['a', 'mic']);
  assert.equal(heard(hearFrom(p, p.clips[0], 'a', find)), 'a 0-10@0');
  // Also after it became an ordinary clip.
  const alone = forgetTakes(p, p.clips[0]);
  assert.deepEqual([alone.clips[0].takes, heard(alone)], [undefined, 'mic 2.4-12.4@0']);
  const back = hearFrom(alone, alone.clips[0], 'a', find);
  assert.equal(heard(back), 'a 0-10@0');
  assert.equal(heard(hearFrom(back, back.clips[0], 'mic', find)), 'mic 2.4-12.4@0');
});

test('the sound of the scene is taken from another recording, wherever that was running', () => {
  const p = cut(scene(WITH_MIC), 'b', 5);
  const q = hearFrom(p, p.clips[0], 'mic', find);
  assert.equal(heard(q), 'mic 2.4-17.4@0');
  assert.equal(seen(q), seen(p));
  const other = hearFrom(q, q.clips[0], 'b', find);
  assert.equal(heard(other), 'mic 2.4-5.4@0, b 0-10@3, mic 15.4-17.4@13', 'outside of it, everything stays as it was');
  assert.equal(heard(hearFrom(other, other.clips[0], 'a', find)), 'a 0-15@0');
  assert.equal(seen(hearFrom(other, other.clips[0], 'a', find)), seen(p), 'the extra cuts are gone again');
  const loose = detachAudio(q, new Set(q.clips.map((c) => c.id)), find).project;
  assert.deepEqual([...new Set(loose.audio.map((s) => s.mediaId))], ['mic']);
});

test('a camera that was not in step is moved against all others', () => {
  const p = cut(scene(WITH_MIC, { sound: { mediaId: 'mic', shift: 2.4 } }), 'b', 5);
  const q = shiftTake(p, p.clips[0], 'b', 0.1, find);
  assert.equal(seen(q), 'a 0-5@0, b 2.1-10@5, a 12.9-15@12.9', 'its file ends earlier now, so the next camera helps out');
  assert.equal(heard(q), 'mic 2.4-17.4@0');
  near(q.clips[0].takes!.find((t) => t.mediaId === 'b')!.shift, -2.9);
  // The same at the beginning of its file. There the one before goes on.
  const whole = normalize(switchTo(scene(WITH_MIC), 'x', 'b', find).project, find);
  assert.equal(seen(shiftTake(whole, whole.clips[0], 'b', -0.1, find)), 'a 0-3.1@0, b 0-9.9@3.1, a 13-15@13');
  const alone = scene([TAKES[0], TAKES[1]], {});
  const only = normalize(switchTo(project({ clips: [{ ...alone.clips[0], in: 4, out: 12 }] }), 'x', 'b', find).project, find);
  assert.equal(seen(shiftTake(only, only.clips[0], 'b', 2, find)), 'b 3-10@0, a 11-12@7', 'where there is no neighbour, any other camera will do');
  const early = shiftTake(p, p.clips[0], 'b', -0.1, find);
  assert.equal(seen(early), 'a 0-5@0, b 1.9-9.9@5, a 13-15@13');
  assert.equal(heard(early), 'mic 2.4-17.4@0', 'what is heard stays');
  assert.equal(partsOf(early, early.clips[0]).length, 3, 'all parts know the new relation');
  near(early.clips[0].takes!.find((t) => t.mediaId === 'b')!.shift, -3.1);
  // Moving the microphone changes what is heard, but not what is seen.
  const sound = shiftTake(p, p.clips[0], 'mic', 0.05, find);
  assert.equal(seen(sound), seen(p));
  assert.equal(heard(sound), 'mic 2.45-17.45@0');
});

test('a scene learns about another recording later', () => {
  const p = cut(scene(), 'b', 5);
  const b = at(p, 6).item as Clip;
  // Counted from camera b the microphone is 5.4 seconds ahead.
  const q = addTakes(p, b, [{ mediaId: 'mic', shift: 5.4 }, { mediaId: 'new', shift: 7 }], find);
  const first = sorted(q)[0];
  assert.deepEqual(first.takes!.map((t) => `${t.mediaId} ${+t.shift.toFixed(3)}`), ['a 0', 'b -3', 'c 3', 'new 4', 'mic 2.4'], 'microphones come last, so the cameras keep their numbers');
  assert.equal(partsOf(q, first).length, 3);
  assert.equal(heard(hearFrom(q, first, 'mic', find)), 'mic 2.4-17.4@0');
});

test('parts that were cut are joined again', () => {
  const cutAt = (q: Project, time: number) => splitItems(q, time, new Set(q.clips.map((c) => c.id))).project;
  const p = cutAt(cutAt(project({ clips: [clip('x', 0, 0, 12, { fadeIn: 1, fadeOut: 2 })] }), 4), 7);
  const ids = sorted(p).map((c) => c.id);
  assert.equal(looseCuts(p, new Set(ids)).length, 2);
  assert.equal(joinable(p, ids[1], 'after')?.id, ids[2]);
  const whole = joinAt(p, looseCuts(p, new Set(ids)));
  assert.deepEqual(whole.clips.map((c) => [c.in, c.out, c.fadeIn, c.fadeOut]), [[0, 12, 1, 2]]);
  const louder = { ...p, clips: p.clips.map((c) => (c.id === ids[1] ? { ...c, volume: 0.5 } : c)) };
  assert.equal(looseCuts(louder, new Set(ids)).length, 0);
  const pause = project({ clips: [clip('a1', 0, 0, 4), clip('a2', 4, 5, 9)] });
  assert.equal(joinable(pause, 'a1', 'after'), undefined, 'something is missing in between');
  // Backwards the later part of the file comes first.
  const back = cutAt(project({ clips: [clip('x', 0, 0, 12, { reverse: true })] }), 5);
  assert.deepEqual(joinAt(back, looseCuts(back, new Set(back.clips.map((c) => c.id)))).clips.map((c) => [c.in, c.out]), [[0, 12]]);
});

test('other footage over a scene leaves the sound running', () => {
  const p = cut(scene(WITH_MIC, { sound: { mediaId: 'mic', shift: 2.4 } }), 'b', 5);
  const b = at(p, 6);
  for (const other of ['new', 'photo']) {
    const q = normalize(replaceMedia(p, new Set([b.id]), find(other)!, find, MAGNET), find);
    assert.equal((entryOf(q, b.id)!.item as Clip).mediaId, other);
    assert.equal(heard(q), 'mic 2.4-17.4@0', other);
    assert.equal(numberOf(entryOf(q, b.id)!, find), 0, 'it is none of the cameras');
    assert.equal(seen(cut(q, 'b', 5)), seen(p), 'but the cameras are only one key away');
  }
});

test('a project tells which recordings it needs, and wrong ones are refused', () => {
  const p = scene(WITH_MIC, { sound: { mediaId: 'mic', shift: 2.4 } });
  assert.deepEqual([...mediaOf(p)].sort(), ['a', 'b', 'c', 'mic']);
  assert.deepEqual(cleanProject(p), p);
  assert.match(checkProject(scene([...TAKES, { mediaId: 'gone', shift: 0 }]), find)!, /recording that does not exist/);
  assert.match(checkProject(scene(TAKES, { sound: { mediaId: 'gone', shift: 0 } }), find)!, /recording that does not exist/);
});

test('files that were deleted leave no trace', () => {
  const p: Project = { ...scene(WITH_MIC, { sound: { mediaId: 'mic', shift: 2.4 } }), audio: [{ id: 's', mediaId: 'song', start: 0, in: 0, out: 5, volume: 1, fadeIn: 0, fadeOut: 0, lane: 1 }] };
  assert.equal(withoutLost(p, () => true), p);
  const noMic = withoutLost(p, (id) => id !== 'mic');
  assert.deepEqual([noMic.clips[0].sound, noMic.clips[0].takes!.length], [undefined, 3]);
  assert.equal(withoutLost(p, (id) => id === 'a' || id === 'song').clips[0].takes, undefined);
  assert.equal(withoutLost(p, (id) => id !== 'a').clips.length, 0);
  assert.equal(withoutLost(p, (id) => id !== 'song').audio.length, 0);
});
