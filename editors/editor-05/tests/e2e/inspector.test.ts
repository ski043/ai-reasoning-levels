import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import path from 'node:path';
import type { MediaItem, Project } from '../../shared/model/types.ts';
import { clipLength } from '../../shared/timeline/clip.ts';
import { Tracker } from '../../server/media/tracker.ts';
import { grayFrames } from '../lib/look.ts';
import { App, clipOf, Editor, near, sleep } from './lib.ts';

/** Every group of settings changes the project, can be taken back, and is used by the picture. */

const app = new App();
let ed: Editor;
let a: MediaItem;
let b: MediaItem;
let music: MediaItem;
let project: Project;

before(async () => {
  await app.start();
  [a, b, music] = [await app.upload('landscape.mp4'), await app.upload('coded30.mp4'), await app.upload('music.mp3')];
  ed = await Editor.start(app);
});
after(async () => { await ed.close(); await app.stop(); });
beforeEach(async () => {
  project = await app.create({
    width: 1280, height: 720, clips: [clipOf(a.id, 'one', 0, 1, 5), clipOf(b.id, 'two', 4, 0, 4)],
    titles: [{ id: 't', text: 'Title', start: 0, end: 4, x: 0.5, y: 0.5, size: 0.12, color: '#ffffff' }],
    audio: [{ ...clipOf(music.id, 'm', 0, 0, 8), audio: { role: 'music' } }],
  });
  await ed.go(`/?project=${project.id}`);
});
afterEach(() => ed.clean());

const one = (p: Project) => p.clips.find((c) => c.id === 'one')!;
const part = async (value: number, min: number, max: number) => (value - min) / (max - min);

describe('inspector', () => {
  test('a slider is one step back, however long it was dragged', async () => {
    await ed.select('one');
    await ed.tab('Picture');
    await ed.slide('Opacity', 0.4);
    const p = await ed.until('fainter', (q) => (one(q).opacity ?? 1) < 0.9);
    near(one(p).opacity, 0.4, 0.02);
    await ed.keys('Meta+z');
    assert.equal(one(await ed.doc()).opacity, undefined);
    await ed.keys('Meta+Shift+z');
    near(one(await ed.doc()).opacity, 0.4, 0.02);
    await ed.type('Opacity value', '75');
    near(one(await ed.until('typed', (q) => one(q).opacity === 0.75)).opacity, 0.75);
    await ed.page.dblclick('input[type=range][aria-label="Opacity"]');
    await ed.until('reset', (q) => (one(q).opacity ?? 1) === 1);
  });

  test('keyframes: set, jump between them, remove', async () => {
    await ed.select('one');
    await ed.tab('Picture');
    await ed.page.click('[aria-label="Add keyframe for Opacity"]');
    await ed.seek(2);
    await ed.type('Opacity value', '20');
    let p = await ed.until('two keyframes', (q) => one(q).keys?.opacity?.length === 2);
    near(one(p).keys!.opacity![1].v, 0.2);
    await ed.page.click('[aria-label="Previous keyframe of Opacity"]');
    near(await ed.time(), 0, 0.01);
    await ed.page.click('[aria-label="Next keyframe of Opacity"]');
    near(await ed.time(), 2, 0.04);
    await ed.page.click('[aria-label="Remove keyframe for Opacity"]');
    p = await ed.until('one left', (q) => one(q).keys?.opacity?.length === 1);
    assert.equal(one(p).keys!.opacity![0].t, 0);
  });

  test('stabiliser: the preview shows what the finished video will show', async () => {
    const shaky = await app.upload('shaky.mp4');
    const film = await app.create({ clips: [clipOf(shaky.id, 'one', 0, 1, 4), clipOf(shaky.id, 'two', 3, 5, 9, { speed: 2 })] });
    await ed.go(`/?project=${film.id}`);
    const raw = await grayFrames(await ed.picture(1.01), 640, 360);
    await ed.select('one', 'two');
    await ed.tab('Picture');
    const section = await ed.section('Stabilise');
    await section.locator('[role=switch]').click();
    await ed.until('steady', (q) => q.clips.every((c) => c.steady === 0.5));
    await section.locator('text=/Enlarged by [\\d.]+ % at most/').waitFor({ timeout: 20000 });
    await ed.type('Smoothness value', '80');
    await ed.until('smoother', (q) => q.clips.every((c) => c.steady === 0.8));
    await ed.saved();
    const file = await app.render(await ed.doc(), path.join(app.dataDir, 'steady.mp4'));
    const { frames } = await grayFrames(file, 640, 360);
    assert.equal(frames.length, 150);
    // How far two pictures of the same moment are apart, in pixels.
    const apart = (x: Uint8Array, y: Uint8Array) => { const t = new Tracker(640, 360); t.next(x); const m = t.next(y); return Math.hypot(m.dx, m.dy) * 360 + (Math.abs(m.turn) + Math.abs(m.zoom)) * 320; };
    for (const n of [0, 30, 89, 90, 120, 149]) {
      const shown = (await grayFrames(await ed.picture((n + 0.5) / 30), 640, 360)).frames[0];
      assert.ok(apart(shown, frames[n]) < 0.35, `picture ${n}: ${apart(shown, frames[n])} px apart`);
    }
    assert.ok(apart(raw.frames[0], frames[30]) > 3, 'nothing was changed');
    // The menu takes it away again.
    await ed.page.keyboard.press('Escape');
    await ed.clip('one').click({ button: 'right', position: { x: 60, y: 30 } });
    await ed.page.click('.menu [role^=menuitem]:has-text("Stabilise")');
    await ed.until('as filmed', (q) => q.clips[0].steady === undefined && q.clips[1].steady === 0.8);
  });

  test('colour: light, wheels, curves, look and effects', async () => {
    const before = await ed.picture(1, 90);
    await ed.select('one');
    await ed.tab('Colour');
    await ed.slide('Exposure', await part(0.5, -1, 1));
    let p = await ed.until('brighter', (q) => (one(q).color?.exposure ?? 0) > 0.3);
    assert.notDeepEqual(await ed.picture(1, 90), before);
    const wheels = await ed.section('Colour wheels');
    await wheels.scrollIntoViewIfNeeded();
    const wheel = await ed.box('.wheel >> nth=0');
    await ed.drag({ x: wheel.x + wheel.width / 2, y: wheel.y + wheel.height / 2 }, { x: wheel.x + wheel.width * 0.9, y: wheel.y + wheel.height / 2 });
    p = await ed.until('wheel', (q) => !!one(q).color?.lift);
    assert.ok(one(p).color!.lift![0] > one(p).color!.lift![1] + 0.05, 'to the right means red');
    const curves = await ed.section('Curves');
    await curves.scrollIntoViewIfNeeded();
    const field = await ed.box('.curve');
    await ed.drag({ x: field.x + field.width / 2, y: field.y + field.height / 2 }, { x: field.x + field.width / 2, y: field.y + field.height * 0.3 });
    p = await ed.until('curve', (q) => !!one(q).color?.curves?.m);
    near(one(p).color!.curves!.m![1][1], 0.7, 0.03);

    await ed.page.click('.rail button:has-text("Looks")');
    await ed.page.locator('.panel .card .pic').nth(3).click();
    p = await ed.until('look', (q) => !!one(q).look);
    await ed.page.click('.rail button:has-text("Effects")');
    await ed.page.fill('input[placeholder="Search effects"]', 'blur');
    await ed.page.locator('.panel .card .pic').first().click();
    p = await ed.until('effect', (q) => one(q).effects?.length === 1);
    await ed.page.fill('input[placeholder="Search effects"]', '');
    await ed.page.locator('.panel .card .pic').nth(6).click();
    p = await ed.until('second effect', (q) => one(q).effects?.length === 2);
    const first = one(p).effects![0].id;
    await ed.page.locator('[aria-label="Move down"]').first().click();
    p = await ed.until('order', (q) => one(q).effects![1].id === first);
    await ed.page.locator('[aria-label="Remove effect"]').first().click();
    p = await ed.until('removed', (q) => one(q).effects!.length === 1);
    assert.equal(one(p).effects![0].id, first);
  });

  test('speed: faster, a ramp, backwards', async () => {
    await ed.select('one');
    await ed.tab('Speed');
    await ed.page.click('.chip:text-is("2×")');
    let p = await ed.until('twice as fast', (q) => one(q).speed === 2);
    near(clipLength(one(p)), 2, 0.001);
    near(p.clips[1].start, 2, 0.001, 'the next clip follows');
    await ed.page.click('.chip:text-is("Hero")');
    p = await ed.until('ramp', (q) => !!one(q).ramp);
    near(p.clips[1].start, clipLength(one(p)), 0.002);
    await ed.page.click('[role=switch][aria-label="Backwards"]');
    await ed.until('reverse', (q) => !!one(q).reverse);
    await ed.keys('Meta+z', 'Meta+z', 'Meta+z');
    assert.deepEqual((await ed.doc()).clips, project.clips);
  });

  test('sound: volume, tone, cleaning and loudness', async () => {
    await ed.select('m');
    await ed.slide('Volume', 0.25);
    let p = await ed.until('quieter', (q) => q.audio[0].volume < 0.6);
    near(p.audio[0].volume, 0.5, 0.03);
    await ed.slide('Bass', 0.75);
    p = await ed.until('bass', (q) => !!q.audio[0].audio?.low);
    assert.equal(p.audio[0].audio!.role, 'music');
    await ed.page.click('button:has-text("Set to YouTube lo")');
    p = await ed.until('loudness', (q) => Math.abs(q.audio[0].volume - 0.5) > 0.02, 15000);
    await ed.page.click('button:has-text("Find the beats")');
    p = await ed.until('beats', (q) => !!q.audio[0].beats && q.audio[0].beats.length > 4, 15000);
    await ed.select('one');
    await ed.tab('Sound');
    await ed.page.click('[role=switch][aria-label="Remove noise"]');
    p = await ed.until('denoise', (q) => !!one(q).audio?.denoise);
    await ed.page.click('button:has-text("Detach the sound")');
    p = await ed.until('detached', (q) => q.audio.length === 2);
    assert.equal(one(p).muted, true);
  });

  test('titles: font, colour, box, quick styles and movement', async () => {
    await ed.select('t');
    await ed.tab('Text');
    await ed.page.locator('.inspector textarea[aria-label="Text"]').fill('Big news');
    await ed.until('text', (q) => q.titles[0].text === 'Big news');
    const font = await ed.section('Font');
    await font.locator('button').nth(1).click();
    await ed.page.fill('input[placeholder="Search fonts"]', 'anton');
    await ed.page.click('.fontrow:has-text("Anton")');
    let p = await ed.until('font', (q) => q.titles[0].font === 'Anton');
    await ed.keys('Escape');
    await ed.page.click('[aria-label="Capital letters"]');
    p = await ed.until('capitals', (q) => q.titles[0].upper === true);
    const quick = await ed.section('Quick styles');
    await quick.locator('button').nth(3).click();
    p = await ed.until('style', (q) => JSON.stringify(q.titles[0]) !== JSON.stringify(p.titles[0]));
    assert.equal(p.titles[0].text, 'Big news');
    await ed.tab('Motion');
    await ed.page.locator('.inspector .motion, .inspector .chip').nth(2).click();
    p = await ed.until('movement', (q) => !!q.titles[0].anim);
  });

  test('several clips are changed together', async () => {
    await ed.select('one', 'two');
    await ed.tab('Picture');
    await ed.type('Opacity value', '50');
    await ed.until('both', (q) => q.clips.every((c) => c.opacity === 0.5));
    await ed.select('one');
    await ed.type('Opacity value', '80');
    await ed.select('one', 'two');
    assert.equal(await ed.page.inputValue('input[aria-label="Opacity value"]'), '–');
  });

  test('transitions: from the library, changed, on every cut', async () => {
    await ed.seek(4);
    await ed.page.click('.rail button:has-text("Transitions")');
    await ed.page.click('.panel .card .pic >> nth=2');
    let p = await ed.until('transition', (q) => !!q.clips[1].transition);
    const kind = p.clips[1].transition!.type;
    await ed.page.waitForSelector('.inspector .head:has-text("Transition")');
    await ed.slide('Length', 0.6);
    p = await ed.until('longer', (q) => q.clips[1].transition!.duration > 1);
    assert.equal(p.clips[1].transition!.type, kind);
    await ed.page.click('.inspector button:has-text("Remove")');
    await ed.until('removed', (q) => !q.clips[1].transition);
  });

  test('the project: format, frame rate, background, mix and chapters', async () => {
    await ed.select();
    const upright = await ed.page.locator('.inspector select[aria-label="Format"] option', { hasText: '9:16' }).getAttribute('value');
    await ed.page.selectOption('.inspector select[aria-label="Format"]', upright!);
    let p = await ed.until('upright', (q) => q.height > q.width);
    near(p.width / p.height, 9 / 16, 0.01);
    await ed.page.selectOption('.inspector select[aria-label="Frame rate"]', '60');
    p = await ed.until('60 pictures', (q) => q.fps === 60);
    await ed.type('Main value', '50');
    p = await ed.until('mix', (q) => q.tracks?.main?.volume === 0.5);
    await ed.page.click('[aria-label="Mute Sound 1"]');
    p = await ed.until('muted', (q) => q.tracks?.a1?.muted === true);
    await ed.seek(3);
    await ed.keys('Alt+m');
    await ed.page.waitForSelector('.markeredit');
    await ed.page.keyboard.type('The start');
    await ed.keys('Enter');
    p = await ed.until('chapter', (q) => q.markers?.[0]?.name === 'The start');
    assert.equal(p.markers![0].chapter, true);
  });

  test('shapes, stickers and captions', async () => {
    await ed.page.click('.rail button:has-text("Shapes")');
    await ed.page.locator('.tiles .tile').first().click();
    let p = await ed.until('shape', (q) => q.shapes?.length === 1);
    const wide = p.shapes![0].w;
    await ed.type('Width value', '62');
    p = await ed.until('wider', (q) => q.shapes![0].w !== wide);
    near(p.shapes![0].w, 0.62, 0.001);
    await ed.keys('Escape');
    // The words can be typed at once, with the list of captions and without it.
    await ed.seek(1);
    await ed.keys('c');
    await ed.page.keyboard.type('What I say');
    p = await ed.until('caption', (q) => q.captions?.cues[0]?.text === 'What I say');
    near(p.captions!.cues[0].start, 1, 0.05);
    await ed.page.click('.rail button:has-text("Captions")');
    await ed.seek(5);
    await ed.keys('c');
    await ed.page.keyboard.type('and more');
    p = await ed.until('second caption', (q) => q.captions?.cues[1]?.text === 'and more');
    assert.deepEqual(p.clips, project.clips, 'the letters did not cut anything');
    // Enter splits at the cursor, Backspace at the start joins again.
    for (let i = 0; i < 5; i++) await ed.keys('ArrowLeft');
    await ed.keys('Enter');
    p = await ed.until('split', (q) => q.captions?.cues.length === 3);
    assert.deepEqual(p.captions!.cues.slice(1).map((x) => x.text.trim()), ['and', 'more']);
    await sleep(80);
    await ed.keys('Backspace');
    await ed.until('joined', (q) => q.captions?.cues.length === 2);
  });
});
