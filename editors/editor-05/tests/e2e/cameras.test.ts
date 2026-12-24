import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { after, afterEach, before, describe, test } from 'node:test';
import type { AudioItem, Clip, ExportDetails, MediaItem, Project } from '../../shared/model/types.ts';
import { grayFrames, level, readCode, samples } from '../lib/look.ts';
import { App, clipOf, Editor, near, sleep } from './lib.ts';

/** Several cameras that filmed the same moment, and a microphone. */

const app = new App();
let ed: Editor;
let one: MediaItem;
let two: MediaItem;
let three: MediaItem;
let mic: MediaItem;

/** When each recording began, in the time of the moment they share, and its frame rate. */
const BEGAN = { 1: [5, 30], 2: [8, 25], 3: [2, 30] } as const;
/** The number of the picture a camera shows at a moment. How late it began was found by ear, so it may just be the one before. */
const code = (camera: 1 | 2 | 3, moment: number): number => Math.floor((moment - BEGAN[camera][0]) * BEGAN[camera][1] + 0.01);
const isCode = (found: number | null, camera: 1 | 2 | 3, moment: number): boolean => found !== null && Math.abs(found - code(camera, moment)) <= 1;
const inOrder = (p: Project): Clip[] => [...p.clips].sort((a, b) => a.start - b.start);
const cameras = (p: Project): string => inOrder(p).map((c) => [one, two, three].findIndex((m) => m.id === c.mediaId) + 1).join(' ');
const shown = async (time: number): Promise<number | null> => { const { frames } = await grayFrames(await ed.picture(time), 640, 360); return readCode(frames[0], 640, 360); };

/** The numbers in the small pictures of all cameras. */
async function tiles(count: number): Promise<(number | null)[]> {
  const png = await ed.page.locator('.wall canvas').screenshot();
  const [w, h] = [900, 150];
  const { frames } = await grayFrames(png, w, h);
  const all = await ed.box('.wall canvas');
  const boxes = await Promise.all(Array.from({ length: count }, (_, i) => ed.box(ed.page.locator('.angles button').nth(i))));
  return boxes.map((b) => readCode(frames[0], w, h, { x: ((b.x - all.x) / all.width) * w, y: ((b.y - all.y) / all.height) * h, w: (b.width / all.width) * w, h: (b.height / all.height) * h }));
}
async function untilTiles(moment: number): Promise<void> {
  let last: (number | null)[] = [];
  for (let i = 0; i < 60; i++) { last = await tiles(3); if (([1, 2, 3] as const).every((c) => isCode(last[c - 1], c, moment))) return; await sleep(80); }
  assert.deepEqual(last, ([1, 2, 3] as const).map((c) => code(c, moment)), 'all cameras show the same moment');
}
async function exported(p: Project, name: string): Promise<string> {
  const { body } = await app.call<ExportDetails>('POST', `/api/projects/${p.id}/exports`);
  const done = await app.finished(body.id);
  assert.equal(done.status, 'done', done.error ?? '');
  const file = path.join(app.dataDir, name);
  await writeFile(file, (await app.bytes(`/api/exports/${done.id}/file`)).data);
  return file;
}

/** Changes the colours of one part. */
const saturate = (part: string, saturation: number): Promise<void> => ed.page.evaluate(([id, value]) => {
  const { editor } = (window as never as { kerf: { editor: { edit: (label: string, change: (p: Project) => Project) => void } } }).kerf;
  editor.edit('Colour', (p) => ({ ...p, clips: p.clips.map((c) => (c.id === id ? { ...c, color: { saturation: value } } : c)) }));
}, [part, saturation] as const);

before(async () => {
  await app.start();
  [one, two, three, mic] = [await app.upload('camera.mp4'), await app.upload('camera2.mp4'), await app.upload('camera3.mp4'), await app.upload('recorder.m4a')];
  ed = await Editor.start(app);
});
after(async () => { await ed.close(); await app.stop(); });
afterEach(() => ed.clean());

describe('a scene with several cameras', () => {
  test('files from the library are brought in step, and all of them are seen together', async () => {
    const project = await app.create({ width: 640, height: 360 });
    await ed.go(`/?project=${project.id}`);
    const card = (m: MediaItem) => ed.page.locator('.card.media', { has: ed.page.locator(`button[aria-label^="${m.name}."]`) }).locator('.pic');
    await card(one).click();
    await card(two).click({ modifiers: ['ControlOrMeta'] });
    await card(three).click({ modifiers: ['ControlOrMeta'] });
    await card(two).click({ button: 'right' });
    await ed.page.click('.menu button:has-text("Edit as one scene with several cameras")');
    const p = await ed.until('the scene', (q) => q.clips.length > 0, 15000);
    // Camera 3 was turned on first. From the moment camera 1 runs, that one is seen.
    assert.equal(cameras(p), '3 1');
    const [first, second] = inOrder(p);
    near(first.out, 3, 0.04);
    assert.deepEqual([second.start, second.in], [first.out - first.in, second.in]);
    near(second.start + second.out - second.in, 18, 0.04);
    assert.deepEqual(first.takes!.map((t) => t.mediaId), [one.id, two.id, three.id]);
    near(first.takes![0].shift, -3, 0.004);
    near(first.takes![1].shift, -6, 0.004);
    assert.equal(await ed.page.locator('.angles button').count(), 3);
    await ed.shot('cameras');
    // At 8 seconds it is second 10 of the moment.
    await ed.seek(8);
    await untilTiles(10);
    assert.ok(isCode(await shown(8), 1, 10));
    // At 1 second only camera 3 was running.
    await ed.seek(1);
    await ed.page.locator('.angles button.off').nth(1).waitFor();
    assert.ok(isCode((await tiles(3))[2], 3, 3));
    await ed.keys('2');
    await ed.page.locator('.toast', { hasText: 'Camera 2 was not running at this moment.' }).waitFor();
    assert.equal(cameras(await ed.doc()), '3 1');
  });

  test('keys cut to another camera, also while it plays', async () => {
    await ed.seek(8);
    await ed.keys('2');
    let p = await ed.until('camera 2', (q) => q.clips.length === 4);
    assert.equal(cameras(p), '3 1 2 1', 'where camera 2 stopped, the one before goes on');
    near(inOrder(p)[2].start, 8, 1e-6);
    near(inOrder(p)[3].start, 16, 0.04);
    assert.ok(isCode(await shown(8), 2, 10) && isCode(await shown(7.9), 1, 9.9));
    assert.ok(await ed.page.locator('.angles button').nth(1).getAttribute('aria-pressed') === 'true');
    // The sound goes on without a break: every part is heard by the same recording.
    const [, a, b, c] = inOrder(p);
    assert.deepEqual([a.sound, b.sound?.mediaId, c.sound], [undefined, one.id, undefined]);
    near(b.in + b.sound!.shift, a.out, 1e-3);
    await ed.keys('Meta+z');
    assert.equal(cameras(await ed.until('undone', (q) => q.clips.length === 2)), '3 1');

    await ed.seek(6.5);
    await ed.keys('Space');
    for (const key of ['3', '2', '1']) { await sleep(500); await ed.keys(key); }
    assert.ok(await ed.state<boolean>('player.state.get().playing'), 'it goes on playing');
    await sleep(300);
    await ed.keys('Space');
    p = await ed.doc();
    assert.equal(cameras(p), '3 1 3 2 1');
    assert.ok(inOrder(p).slice(1, 4).every((x) => x.out - x.in > 0.2 && x.out - x.in < 4), JSON.stringify(inOrder(p)));
    // The tools are reached with their letters, and with numbers when the cameras are hidden.
    assert.equal(await ed.state('s.tool'), 'select');
    await ed.page.click('[aria-label="All cameras of the scene"]');
    assert.equal(await ed.page.locator('.cameras').count(), 0);
    await ed.keys('3');
    assert.equal(await ed.state('s.tool'), 'blade');
    await ed.keys('a', 'Shift+K');
    assert.equal(await ed.page.locator('.angles button').count(), 3);
  });

  test('a click cuts, with Alt the whole part changes, and needless cuts go', async () => {
    const before = inOrder(await ed.doc());
    const [part, next] = [before[2], before[3]];
    await ed.seek(part.start + 0.1);
    await ed.page.locator('.angles button').nth(0).click({ modifiers: ['Alt'] });
    let p = await ed.until('the whole part', (q) => q.clips.length === 4);
    assert.equal(cameras(p), '3 1 2 1', 'it is one with the part before it');
    assert.equal(inOrder(p)[2].start, next.start);
    await ed.keys('Meta+z');
    await ed.until('back', (q) => q.clips.length === 5);
    await ed.page.locator('.angles button').nth(1).click();
    p = await ed.until('camera 2 from here', (q) => inOrder(q)[3]?.start < next.start);
    assert.equal(cameras(p), '3 1 3 2 1', 'and with the part behind it');
    near(inOrder(p)[3].start, part.start + 0.1, 0.035);
    await ed.saved();
    await ed.go(`/?project=${p.id}`);
    assert.deepEqual((await ed.doc()).clips, p.clips);
    assert.equal(await ed.page.locator('.angles button').count(), 3);
  });

  test('clips on the timeline become a scene, with the sound of the microphone', async () => {
    const project = await app.create({
      width: 640, height: 360, clips: [clipOf(one.id, 'a', 0, 2, 14)], overlays: [{ ...clipOf(two.id, 'b', 2, 1, 6), lane: 1 }], audio: [{ ...clipOf(mic.id, 'm', 1, 5, 14), lane: 1 } as AudioItem],
    });
    await ed.go(`/?project=${project.id}`);
    await ed.select('a', 'b', 'm');
    await ed.clip('a').click({ button: 'right', position: { x: 60, y: 12 } });
    await ed.page.click('.menu button:has-text("Use as cameras of one scene")');
    let p = await ed.until('the scene', (q) => !!q.clips[0].takes, 15000);
    assert.deepEqual([p.clips.length, p.overlays?.length ?? 0, p.audio.length], [1, 0, 0]);
    const [c] = p.clips;
    assert.deepEqual([c.mediaId, c.start, c.in, c.out, c.sound?.mediaId], [one.id, 0, 2, 14, mic.id]);
    // The camera began at second 5, the microphone at 2.655.
    near(c.sound!.shift, 2.345, 0.003);
    assert.deepEqual(c.takes!.map((t) => t.mediaId), [one.id, two.id, mic.id]);

    await ed.seek(4);
    await ed.keys('2');
    p = await ed.until('camera 2', (q) => q.clips.length === 3);
    await ed.saved();
    // The finished video shows and plays the same as the preview.
    const file = await exported(p, 'scene.mp4');
    const { frames } = await grayFrames(file, 640, 360);
    assert.equal(frames.length, 360);
    for (const [k, camera] of [[0, 1], [119, 1], [120, 2], [200, 2], [329, 2], [330, 1], [359, 1]] as const) assert.ok(isCode(readCode(frames[k], 640, 360), camera, 7 + k / 30), `picture ${k}`);
    for (const time of [3.9, 4, 10.9, 11]) assert.equal(readCode(frames[Math.round(time * 30)], 640, 360), await shown(time), `at ${time} s`);
    const loud = level(await samples(file), 0, 12);

    // The camera's own sound is much quieter than the microphone.
    await ed.clip('a').click({ position: { x: 60, y: 12 } });
    await ed.tab('Sound');
    await ed.page.locator('select[aria-label="Heard from"]').selectOption({ label: 'camera' });
    p = await ed.until('the sound of the camera', (q) => q.clips.every((x) => (x.sound?.mediaId ?? x.mediaId) === one.id));
    assert.equal(p.clips.length, 3, 'the picture stays as it is');
    await ed.saved();
    const quiet = level(await samples(await exported(p, 'camera.mp4')), 0, 12);
    assert.ok(loud > quiet * 2, `microphone ${loud}, camera ${quiet}`);
    await ed.keys('Meta+z');
  });

  test('one camera moves by a picture, and looks the same everywhere', async () => {
    let p = await ed.doc();
    const second = inOrder(p)[1];
    await ed.clip(second.id).click({ position: { x: 60, y: 12 } });
    await ed.tab('Picture');
    await ed.page.click('.takes [aria-label="camera2 one picture earlier"]');
    p = await ed.until('moved', (q) => inOrder(q)[1].in !== second.in);
    near(inOrder(p)[1].in, second.in + 1 / 30, 1e-4);
    const between = (c: Clip) => c.takes!.find((t) => t.mediaId === two.id)!.shift - c.takes!.find((t) => t.mediaId === one.id)!.shift;
    inOrder(p).forEach((c) => near(between(c), -3 + 1 / 30, 0.004, 'all parts know it'));
    near(inOrder(p)[1].in + inOrder(p)[1].sound!.shift, inOrder(p)[0].out + inOrder(p)[0].sound!.shift, 1e-3);

    // Colours of a camera come back when it is shown again.
    await saturate(second.id, -1);
    await ed.seek(6);
    await ed.keys('1');
    await ed.seek(7);
    await ed.keys('2');
    p = await ed.until('back again', (q) => q.clips.length === 5);
    assert.equal(cameras(p), '1 2 1 2 1');
    assert.deepEqual(inOrder(p).map((c) => c.color?.saturation), [undefined, -1, undefined, -1, undefined]);
    // It is given to the other parts with one click after it was changed.
    const later = inOrder(p)[3];
    await ed.clip(later.id).click({ position: { x: 60, y: 12 } });
    await saturate(later.id, 0.5);
    await ed.page.click('.inspector button:has-text("Same look for the other part of this camera")');
    p = await ed.until('same look', (q) => inOrder(q)[1].color?.saturation === 0.5);
    assert.equal(inOrder(p)[0].color, undefined);

    await ed.page.click('.inspector button:has-text("Make ordinary clips of the scene")');
    p = await ed.until('ordinary clips', (q) => q.clips.every((c) => !c.takes));
    assert.ok(p.clips.every((c) => c.sound?.mediaId === mic.id), 'the sound stays');
    assert.equal(await ed.page.locator('.cameras').count(), 0);
  });

  test('a microphone becomes the sound of a single camera', async () => {
    const project = await app.create({ width: 640, height: 360, clips: [clipOf(one.id, 'a', 0, 0, 6), clipOf(one.id, 'b', 6, 8, 12)], audio: [{ ...clipOf(mic.id, 'm', 0, 0, 14), lane: 1 } as AudioItem] });
    await ed.go(`/?project=${project.id}`);
    await ed.select('a', 'b', 'm');
    await ed.clip('m').click({ button: 'right', position: { x: 60, y: 8 } });
    await ed.page.click('.menu button:has-text("Use the recording as the sound of the video")');
    const p = await ed.until('the sound', (q) => q.clips.every((c) => c.sound?.mediaId === mic.id), 15000);
    assert.deepEqual([p.audio.length, p.clips.length], [0, 2]);
    p.clips.forEach((c) => near(c.sound!.shift, 2.345, 0.003));
    assert.equal(await ed.page.locator('.cameras').count(), 0, 'there is no other camera to choose');
    await ed.clip('b').click({ position: { x: 60, y: 12 } });
    await ed.tab('Sound');
    assert.equal(await ed.page.locator('select[aria-label="Heard from"] option').count(), 2);
    // Taken apart, the sound that is heard lies on its own track.
    await ed.keys('Shift+D');
    const q = await ed.until('detached', (x) => x.audio.length === 1);
    assert.equal(q.audio[0].mediaId, mic.id);
    near(q.audio[0].in, 8 + 2.345, 0.003);
  });

  test('parts that were cut are joined with a key', async () => {
    const project = await app.create({ width: 640, height: 360, clips: [clipOf(one.id, 'a', 0, 0, 4), clipOf(one.id, 'b', 4, 4, 9), clipOf(one.id, 'c', 9, 11, 14)] });
    await ed.go(`/?project=${project.id}`);
    await ed.select('a', 'b', 'c');
    await ed.keys('Shift+J');
    const p = await ed.until('joined', (q) => q.clips.length === 2);
    assert.deepEqual(inOrder(p).map((c) => [c.start, c.in, c.out]), [[0, 0, 9], [9, 11, 14]]);
    await ed.select('c');
    await ed.keys('Shift+J');
    await ed.page.locator('.toast', { hasText: 'can be joined' }).waitFor();
    assert.equal((await ed.doc()).clips.length, 2);
  });
});
