import assert from 'node:assert/strict';
import path from 'node:path';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import type { MediaItem, Project } from '../../shared/model/types.ts';
import { MEDIA } from '../lib/app.ts';
import { App, clipOf, Editor, near, sleep } from './lib.ts';

/** Cutting on the timeline with the pointer and the keyboard. */

const app = new App();
let ed: Editor;
let a: MediaItem;
let b: MediaItem;
let c: MediaItem;
let music: MediaItem;
let project: Project;

const starts = (p: Project): number[] => p.clips.map((x) => Math.round(x.start * 1000) / 1000);
const order = (p: Project): string[] => p.clips.map((x) => x.id);

before(async () => {
  await app.start();
  [a, b, c, music] = [await app.upload('landscape.mp4'), await app.upload('coded30.mp4'), await app.upload('silent60.mp4'), await app.upload('music.mp3')];
  ed = await Editor.start(app);
});
after(async () => { await ed.close(); await app.stop(); });
beforeEach(async () => {
  project = await app.create({ width: 1280, height: 720, clips: [clipOf(a.id, 'one', 0, 1, 5), clipOf(b.id, 'two', 4, 0, 4), clipOf(c.id, 'three', 8, 0, 4)] });
  await ed.go(`/?project=${project.id}`);
  await ed.keys('Shift+Z');
});
afterEach(() => ed.clean());

describe('timeline', () => {
  test('a file goes from the library to the timeline by dragging', async () => {
    await ed.go('/');
    const card = await ed.box('.card.media .pic >> nth=2');
    await ed.drag({ x: card.x + 40, y: card.y + 30 }, { x: 700, y: await ed.laneY('main') });
    const p = await ed.until('one clip', (q) => q.clips.length === 1);
    assert.equal(p.clips[0].start, 0);
    // A new project takes over the format of its first video.
    const first = [a, b, c].find((m) => m.id === p.clips[0].mediaId)!;
    near(p.width / p.height, first.width! / first.height!, 0.01);
  });

  test('files are chosen in a window and dropped onto the page', async () => {
    const count = Number(await ed.state('s.media.size'));
    const chooser = ed.page.waitForEvent('filechooser');
    await ed.page.click('.panel .btn:has-text("Import")');
    await (await chooser).setFiles([path.join(MEDIA, 'photo.jpg'), path.join(MEDIA, 'tiny.mp4'), path.join(MEDIA, 'notes.txt')]);
    await ed.page.waitForFunction((n) => (window as never as { kerf: { editor: { store: { get: () => { media: Map<string, unknown> } } } } }).kerf.editor.store.get().media.size === n, count + 2, { timeout: 15000 });
    const failed = ed.page.locator('.uploads .failed');
    await failed.waitFor();
    assert.match(await failed.innerText(), /notes\.txt/);
    await failed.locator('button').click();
  });

  test('a clip is moved to another place of the order', async () => {
    const box = await ed.box(ed.clip('one'));
    await ed.drag({ x: box.x + 60, y: box.y + 20 }, { x: (await ed.xOf(11.6)), y: box.y + 20 });
    const p = await ed.until('new order', (q) => order(q).join() === 'two,three,one');
    assert.deepEqual(starts(p), [0, 4, 8]);
  });

  test('both ends can be trimmed, and the rest follows', async () => {
    const box = await ed.box(ed.clip('one'));
    await ed.drag({ x: box.x + box.width - 3, y: box.y + 20 }, { x: await ed.xOf(3), y: box.y + 20 }, { hold: ['Meta'] });
    let p = await ed.until('shorter', (q) => q.clips[0].out < 4.5);
    near(p.clips[0].out, 4, 0.05, 'out');
    near(p.clips[1].start, 3, 0.05, 'next');
    const two = await ed.box(ed.clip('two'));
    await ed.drag({ x: two.x + 3, y: two.y + 20 }, { x: two.x + 3 + (await ed.xOf(1)) - (await ed.xOf(0)), y: two.y + 20 }, { hold: ['Meta'] });
    p = await ed.until('start trimmed', (q) => q.clips[1].in > 0.5);
    near(p.clips[1].in, 1, 0.05, 'in');
    near(p.clips[1].start, 3, 0.05, 'start stays');
    near(p.clips[2].start, 6, 0.05, 'third follows');
  });

  test('keys split, trim, delete and undo everything', async () => {
    const first = await ed.doc();
    await ed.seek(2);
    await ed.keys('s');
    let p = await ed.until('split', (q) => q.clips.length === 4);
    near(p.clips[1].start, 2);
    near(p.clips[1].in, 3);
    await ed.seek(3);
    await ed.keys('w');
    p = await ed.until('trimmed', (q) => Math.abs(q.clips[2].start - 3) < 0.01);
    await ed.select('two');
    await ed.keys('Backspace');
    p = await ed.until('deleted', (q) => q.clips.length === 3);
    near(p.clips[2].start, 3, 0.02, 'gap is closed');
    await ed.select(p.clips[0].id);
    await ed.keys('Shift+Backspace');
    p = await ed.until('lifted', (q) => q.clips.length === 2);
    near(p.clips[0].start, 2, 0.02, 'gap stays');
    const last = p;
    for (let i = 0; i < 4; i++) await ed.keys('Meta+z');
    p = await ed.doc();
    assert.deepEqual({ ...p, version: 0 }, { ...first, version: 0 });
    for (let i = 0; i < 4; i++) await ed.keys('Meta+Shift+z');
    assert.deepEqual({ ...(await ed.doc()), version: 0 }, { ...last, version: 0 });
  });

  test('the blade cuts where it is clicked', async () => {
    await ed.keys('b');
    const box = await ed.box(ed.clip('two'));
    await ed.page.mouse.click(await ed.xOf(5.5), box.y + 25);
    const p = await ed.until('cut', (q) => q.clips.length === 4);
    near(p.clips[2].start, 5.5, 0.06);
    await ed.keys('a');
    assert.equal(await ed.state('s.tool'), 'select');
  });

  test('copies: by ⌥ drag, by keys and by duplicating', async () => {
    const box = await ed.box(ed.clip('three'));
    await ed.drag({ x: box.x + 60, y: box.y + 20 }, { x: await ed.xOf(0.3), y: box.y + 20 }, { hold: ['Alt'] });
    let p = await ed.until('copied', (q) => q.clips.length === 4);
    assert.equal(p.clips[0].mediaId, c.id);
    assert.deepEqual(order(p).slice(1), ['one', 'two', 'three'], 'the originals stay in their order');
    assert.deepEqual(starts(p), [0, 4, 8, 12]);
    assert.deepEqual(await ed.state('[...s.selection]'), [p.clips[0].id], 'the copy is selected');
    await ed.select('one');
    await ed.keys('Meta+d');
    p = await ed.until('duplicated', (q) => q.clips.length === 5);
    await ed.select('one');
    await ed.keys('Meta+c');
    await ed.keys('End');
    await ed.keys('Meta+v');
    p = await ed.until('pasted', (q) => q.clips.length === 6);
    assert.equal(p.clips.at(-1)!.mediaId, a.id);
  });

  test('fades and volume are set on the clip itself', async () => {
    await ed.clip('one').hover();
    const box = await ed.box(ed.clip('one'));
    const fade = await ed.box(ed.clip('one').locator('.fade').first());
    await ed.drag({ x: fade.x + fade.width / 2, y: fade.y + fade.height / 2 }, { x: await ed.xOf(1), y: fade.y + 4 });
    let p = await ed.until('fade in', (q) => q.clips[0].fadeIn > 0.5);
    near(p.clips[0].fadeIn, 1, 0.12);
    const line = await ed.box(ed.clip('one').locator('.volume i'));
    await ed.drag({ x: box.x + 150, y: line.y + line.height / 2 }, { x: box.x + 150, y: line.y + line.height / 2 + 8 });
    p = await ed.until('quieter', (q) => q.clips[0].volume < 0.9);
    assert.ok(p.clips[0].volume > 0);
  });

  test('music gets a track of its own and stays there', async () => {
    await ed.page.click('.rail button:has-text("Audio")');
    await ed.page.click('.panel button:has-text("Your files")');
    const row = await ed.box('.sound >> nth=0');
    const main = await ed.box('.lane[data-row="main"]');
    await ed.drag({ x: row.x + 80, y: row.y + 15 }, { x: await ed.xOf(2), y: main.y + main.height + 30 });
    const p = await ed.until('music', (q) => q.audio.length === 1);
    assert.equal(p.audio[0].mediaId, music.id);
    near(p.audio[0].start, 2, 0.3);
  });

  test('titles follow the clip they lie on', async () => {
    await ed.seek(5);
    await ed.keys('t');
    await ed.page.keyboard.type('Hello');
    await ed.keys('Escape');
    let p = await ed.until('title', (q) => q.titles[0]?.text === 'Hello');
    near(p.titles[0].start, 5, 0.04);
    await ed.select('one');
    await ed.keys('Backspace');
    p = await ed.until('gone', (q) => q.clips.length === 2);
    near(p.titles[0].start, 1, 0.04, 'the title moved with its clip');
  });

  test('a frame around clips selects them, and together they are one group', async () => {
    const one = await ed.box(ed.clip('one'));
    const lane = await ed.box('.lane[data-row="main"]');
    await ed.drag({ x: await ed.xOf(12.2), y: lane.y + lane.height + 12 }, { x: await ed.xOf(6), y: lane.y + 10 });
    assert.deepEqual((await ed.state<string[]>('[...s.selection]')).sort(), ['three', 'two']);
    await ed.keys('Meta+g');
    await ed.page.mouse.click(one.x + 50, one.y + 20);
    assert.deepEqual(await ed.state('[...s.selection]'), ['one']);
    await ed.page.mouse.click(await ed.xOf(9), one.y + 20);
    assert.deepEqual((await ed.state<string[]>('[...s.selection]')).sort(), ['three', 'two']);
  });

  test('a clip is lifted above the main track, and a copy too', async () => {
    const box = await ed.box(ed.clip('two'));
    await ed.drag({ x: box.x + 60, y: box.y + 30 }, { x: (await ed.xOf(1)) + 60, y: box.y - 40 });
    let p = await ed.until('lifted', (q) => q.overlays?.length === 1);
    near(p.overlays![0].start, 1, 0.1);
    assert.deepEqual(order(p), ['one', 'three']);
    const one = await ed.box(ed.clip('one'));
    await ed.drag({ x: one.x + 60, y: one.y + 30 }, { x: (await ed.xOf(4)) + 90, y: one.y - 100 }, { hold: ['Alt'] });
    p = await ed.until('copied', (q) => q.overlays?.length === 2);
    assert.deepEqual(order(p), ['one', 'three']);
    assert.equal(p.overlays!.at(-1)!.mediaId, a.id);
  });

  test('sounds change their track', async () => {
    const sound = (id: string, start: number) => ({ id, mediaId: music.id, start, in: 0, out: 4, volume: 1, fadeIn: 0, fadeOut: 0, lane: 1 });
    const q = await app.create({ width: 1280, height: 720, clips: [clipOf(a.id, 'one', 0, 1, 9)], audio: [sound('m1', 0), sound('m2', 4)] });
    await ed.go(`/?project=${q.id}`);
    const box = await ed.box(ed.clip('m2'));
    // On the volume line in the middle: sideways moves the clip, up and down changes the volume.
    const line = await ed.box(ed.clip('m2').locator('.volume i'));
    await ed.drag({ x: box.x + 60, y: line.y + line.height / 2 }, { x: (await ed.xOf(4.6)) + 60, y: line.y + line.height / 2 });
    near((await ed.until('moved', (x) => x.audio.find((s) => s.id === 'm2')!.start > 4.3)).audio.find((s) => s.id === 'm2')!.volume, 1);
    await ed.keys('Meta+z');
    await sleep(300);
    await ed.drag({ x: box.x + 60, y: box.y + 37 }, { x: (await ed.xOf(1)) + 60, y: box.y + 82 });
    let p = await ed.until('second track', (x) => x.audio.find((s) => s.id === 'm2')!.lane === 2);
    near(p.audio.find((s) => s.id === 'm2')!.start, 1, 0.1);
    const now = await ed.box(ed.clip('m2'));
    await ed.drag({ x: now.x + 60, y: now.y + 37 }, { x: (await ed.xOf(5)) + 60, y: now.y - 20 });
    p = await ed.until('back on the first', (x) => x.audio.find((s) => s.id === 'm2')!.lane === 1);
    near(p.audio.find((s) => s.id === 'm2')!.start, 5, 0.1);
  });

  test('the edges stay in reach under a transition', async () => {
    const q = await app.create({ width: 1280, height: 720, clips: [clipOf(a.id, 'one', 0, 1, 5), clipOf(b.id, 'two', 4, 1, 5, { transition: { type: 'dissolve', duration: 1 } })] });
    await ed.go(`/?project=${q.id}`);
    const box = await ed.box(ed.clip('one'));
    await ed.drag({ x: box.x + box.width - 3, y: box.y + 20 }, { x: await ed.xOf(3), y: box.y + 20 }, { hold: ['Meta'] });
    let p = await ed.until('trimmed', (x) => x.clips[0].out < 4.5);
    assert.equal(p.clips[1].transition!.duration, 1);
    const grip = await ed.box('.cutmark.has .grip b >> nth=1');
    await ed.drag({ x: grip.x + 3, y: grip.y + 12 }, { x: grip.x + 3 + ((await ed.xOf(0.5)) - (await ed.xOf(0))), y: grip.y + 12 });
    p = await ed.until('longer', (x) => x.clips[1].transition!.duration > 1.5);
    near(p.clips[1].transition!.duration, 2, 0.11);
    await ed.keys('Backspace');
    p = await ed.until('removed', (x) => !x.clips[1].transition);
    assert.equal(p.clips.length, 2);
  });

  test('a range is marked and deleted from all tracks', async () => {
    await ed.seek(3);
    await ed.keys('i');
    await ed.seek(6);
    await ed.keys('o');
    await ed.keys('Meta+Backspace');
    const p = await ed.until('range gone', (q) => q.clips.reduce((n, x) => n + x.out - x.in, 0) < 9.2);
    near(p.clips.reduce((n, x) => n + x.out - x.in, 0), 9, 0.05);
    near(p.clips.at(-1)!.start, 5, 0.05);
  });

  test('chapters go along with the pictures, and marks on the beat with the music', async () => {
    const at = (p: Project) => (p.markers ?? []).map((m) => Math.round(m.t * 100) / 100);
    const flag = (n: number) => ed.page.locator('[data-marker]').nth(n);
    for (const t of [4, 9]) {
      await ed.seek(t);
      await ed.keys('Alt+m');
      await ed.page.waitForSelector('.markeredit');
      await ed.keys('Escape');
    }
    await ed.keys('Escape');
    // A second is cut out before both of them.
    await ed.select('one');
    await ed.seek(3);
    await ed.keys('w');
    assert.deepEqual(at(await ed.until('shorter', (q) => q.clips[1].start < 3.5)), [3, 8]);
    await ed.keys('Meta+z');
    assert.deepEqual(at(await ed.until('back', (q) => q.clips[1].start === 4)), [4, 9]);
    // While the end is dragged, it does not stop at anything that goes along with it.
    const box = await ed.box(ed.clip('one'));
    const edge = { x: box.x + box.width - 2, y: box.y + 20 };
    const steps: number[] = [];
    await ed.drag(edge, { x: await ed.xOf(3), y: edge.y }, { drop: false });
    for (const t of [3.91, 3.95, 4.05, 4.09]) { await ed.page.mouse.move(await ed.xOf(t) - 2, edge.y); await sleep(60); steps.push((await ed.doc()).clips[1].start); }
    await ed.page.mouse.move(await ed.xOf(2.5) - 2, edge.y);
    await ed.page.mouse.up();
    assert.equal(new Set(steps).size, 4, String(steps));
    near(at(await ed.until('trimmed', (q) => q.clips[1].start < 3))[0], 2.5, 0.05);
    await ed.keys('Meta+z');
    await ed.until('back', (q) => q.clips[1].start === 4);
    // Music in the foreground keeps its marks, whatever is cut above it.
    await ed.go(`/?project=${(await app.create({ width: 1280, height: 720, clips: project.clips, audio: [{ ...clipOf(music.id, 'song', 0, 0, 20), audio: { role: 'music' } }] })).id}`);
    await ed.keys('Shift+Z');
    for (const t of [2, 6]) {
      await ed.seek(t);
      await ed.keys('m');
      await ed.keys('Escape');
    }
    let p = await ed.until('two marks', (q) => q.markers?.length === 2);
    assert.deepEqual(p.markers!.map((m) => m.on), ['song', 'song']);
    await ed.select('one');
    await ed.keys('Backspace');
    assert.deepEqual(at(await ed.until('deleted', (q) => q.clips.length === 2)), [2, 6]);
    await ed.keys('Meta+z');
    await ed.until('back', (q) => q.clips.length === 3);
    // One of them is put onto the picture instead.
    await flag(1).dblclick();
    const window = ed.page.locator('.markeredit');
    await window.waitFor();
    assert.deepEqual(await window.locator('[aria-label="Goes along with"] button[aria-pressed=true]').allInnerTexts(), ['Sound']);
    await sleep(250);
    await ed.shot('marker');
    await window.locator('[aria-label="Goes along with"] button').first().click();
    p = await ed.until('on the picture', (q) => !q.markers![1].on);
    await ed.keys('Escape');
    await ed.select('one');
    await ed.keys('Backspace');
    assert.deepEqual(at(await ed.until('deleted', (q) => q.clips.length === 2)), [2, 2]);
  });

  test('a locked track stays as it is, until it is unlocked', async () => {
    const track = (name: string) => ed.page.locator('.track', { hasText: name });
    await track('Main').hover();
    await ed.page.click('button[aria-label="Lock Main"]');
    const p = await ed.until('locked', (q) => !!q.tracks?.main?.locked);
    const told = async () => { await ed.page.locator('.toast:has-text("locked")').first().waitFor(); };
    // Neither a file from the library, nor keys, nor sliders change anything.
    const card = await ed.box('.card.media .pic >> nth=2');
    await ed.drag({ x: card.x + 40, y: card.y + 30 }, { x: await ed.xOf(2), y: await ed.laneY('main') });
    await told();
    await ed.select('two');
    await ed.keys('Backspace');
    await ed.slide('Size', 0.9);
    await ed.keys('Shift+R');
    assert.deepEqual((await ed.doc()).clips, p.clips);
    // Things on other tracks can still be added and changed.
    await ed.seek(1);
    await ed.keys('t');
    await ed.keys('Escape', 'Escape');
    assert.equal((await ed.until('title', (q) => q.titles.length === 1)).clips.length, 3);
    await ed.select('two');
    await ed.page.click('.inspector .head button[aria-label*="unlock"]');
    await ed.until('unlocked', (q) => !q.tracks?.main?.locked);
    await ed.keys('Backspace');
    assert.deepEqual(order(await ed.until('deleted', (q) => q.clips.length === 2)), ['one', 'three']);
  });
});
