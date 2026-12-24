import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import type { AudioItem, MediaItem, Project } from '../../shared/model/types.ts';
import { clipLength } from '../../shared/timeline/clip.ts';
import { App, clipOf, Editor, near, sleep } from './lib.ts';

/** Music, effects and own sounds. */

const app = new App();
let ed: Editor;
let video: MediaItem;
let project: Project;

before(async () => {
  await app.start();
  video = await app.upload('coded30.mp4');
  ed = await Editor.start(app);
});
after(async () => { await ed.close(); await app.stop(); });
beforeEach(async () => {
  // 144 seconds of video.
  project = await app.create({ width: 1280, height: 720, clips: Array.from({ length: 18 }, (_, i) => clipOf(video.id, `c${i}`, i * 8, 0, 8)) });
  await ed.go(`/?project=${project.id}`);
  await ed.page.click('.rail button:has-text("Audio")');
});
afterEach(() => ed.clean());

const endOf = (list: AudioItem[]) => Math.max(...list.map((a) => a.start + clipLength(a)));
const row = (name: string) => ed.page.locator('.sound', { has: ed.page.locator(`.cutoff:text-is("${name}")`) });

describe('sound', () => {
  test('music from the library becomes exactly as long as the video', async () => {
    await ed.page.click('.tools .seg button:has-text("Music")');
    await ed.shot('audio-music');
    await row('Night Drive').locator('button.add').click();
    let p = await ed.until('music', (q) => q.audio.length === 1);
    assert.equal(p.audio[0].audio?.role, 'music');
    near(p.audio[0].start, 0);
    assert.ok(endOf(p.audio) < 100);
    await ed.page.click('.toast button:has-text("Fit it to the video")');
    p = await ed.until('several pieces', (q) => q.audio.length > 1, 15000);
    near(endOf(p.audio), 144, 0.02);
    for (let i = 1; i < p.audio.length; i++) near(p.audio[i].start, p.audio[i - 1].start + clipLength(p.audio[i - 1]), 1e-4);
    assert.equal(new Set(p.audio.map((a) => a.group)).size, 1);
    await ed.shot('audio-fitted');

    // The video gets shorter, and one click makes the music fit again.
    await ed.select('c17', 'c16', 'c15', 'c14', 'c13');
    await ed.keys('Backspace');
    await ed.until('shorter', (q) => q.clips.length === 13);
    await ed.clip(p.audio[1].id).click({ position: { x: 20, y: 12 } });
    await ed.tab('Sound');
    await ed.page.click('.inspector button:has-text("Make it as long as the video")');
    p = await ed.until('fitted again', (q) => Math.abs(endOf(q.audio) - 104) < 0.02, 15000);
    await ed.shot('audio-inspector');
    // One step back is the music as it was before.
    await ed.keys('Meta+z');
    near(endOf((await ed.doc()).audio), 144, 0.02);
    await ed.keys('Meta+Shift+z');
    near(endOf((await ed.doc()).audio), 104, 0.02);
  });

  test('effects are found, heard, and dragged to their moment', async () => {
    await ed.page.click('.tools .seg button:has-text("Effects")');
    await ed.page.fill('.tools input', 'whoosh');
    assert.ok(await ed.page.locator('.sound').count() >= 2);
    await ed.shot('audio-effects');
    const first = ed.page.locator('.sound').first();
    await first.locator('.listen').click();
    await ed.page.waitForSelector('.sound.on');
    await ed.page.waitForSelector('.sound.on', { state: 'detached', timeout: 8000 });
    const from = await ed.box(first.locator('.wave'));
    await ed.drag({ x: from.x + 30, y: from.y + 8 }, { x: await ed.xOf(20), y: (await ed.laneY('main')) + 70 }, { steps: 14 });
    const p = await ed.until('effect', (q) => q.audio.length === 1, 8000);
    assert.equal(p.audio[0].audio?.role, 'effect');
    near(p.audio[0].start, 20, 0.6);
    assert.equal((await ed.state<number>('[...s.media.values()].filter((m) => m.details?.library).length')) >= 1, true);
  });

  test('a mix with built-in music sounds the same after a reload', async () => {
    await ed.page.click('.tools .seg button:has-text("Music")');
    await row('First Steps').locator('button.add').click();
    await ed.until('music', (q) => q.audio.length === 1);
    await ed.saved();
    await sleep(100);
    await ed.go(`/?project=${project.id}`);
    const p = await ed.doc();
    assert.equal(p.audio.length, 1);
    assert.ok(await ed.state(`s.media.has(${JSON.stringify(p.audio[0].mediaId)})`));
  });
});

describe('two recordings of the same moment', () => {
  test('a microphone is lined up with the camera', async () => {
    const [camera, recorder] = [await app.upload('camera.mp4'), await app.upload('recorder.m4a')];
    const other = await app.create({ width: 1280, height: 720, clips: [clipOf(camera.id, 'cam', 0, 1, 14)], audio: [{ ...clipOf(recorder.id, 'mic', 2, 0, 27), lane: 1 } as AudioItem] });
    await ed.go(`/?project=${other.id}`);
    // The recording alone is enough, it lies under its clip.
    await ed.clip('mic').click({ button: 'right', position: { x: 60, y: 12 } });
    await ed.shot('audio-menu');
    await ed.page.click('.menu button:has-text("Line up with the camera sound")');
    // The camera shows its second 1, which is second 3.345 of the microphone.
    let p = await ed.until('lined up', (q) => q.audio[0].start === 0, 15000);
    near(p.audio[0].in, 3.345, 0.003);
    await ed.page.click('.toast button:has-text("Mute the sound of the camera")');
    p = await ed.until('muted', (q) => !!q.clips[0].muted);
    assert.equal(p.audio[0].muted, undefined);
    await ed.keys('Meta+z', 'Meta+z');
    assert.equal((await ed.doc()).audio[0].start, 2);
  });
});
