import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { after, afterEach, before, describe, test } from 'node:test';
import type { MediaItem, Project, Saved, Title } from '../../shared/model/types.ts';
import { rgbFrames } from '../lib/look.ts';
import { App, clipOf, Editor, near } from './lib.ts';

/** What people keep for all of their projects, and what happens to it in another format. */

const app = new App();
let ed: Editor;
let video: MediaItem;
let logo: MediaItem;

before(async () => {
  await app.start();
  [video, logo] = await Promise.all([app.upload('landscape.mp4'), app.upload('photo.jpg')]);
  ed = await Editor.start(app);
});
after(async () => { await ed.close(); await app.stop(); });
afterEach(() => ed.clean());

const WIDE = { width: 1280, height: 720, fps: 30 };
const title = (id: string, text: string, more: Partial<Title> = {}): Title => ({ id, text, start: 1, end: 4, x: 0.2, y: 0.8, size: 0.07, color: '#ffffff', align: 'left', anchor: 'left', lane: 1, ...more });
const sender = (): Partial<Project> => ({
  ...WIDE, clips: [{ ...clipOf(video.id, 'c', 0, 0, 6), look: { id: 'teal', amount: 0.8 }, effects: [{ id: 'g', type: 'grain', p: { amount: 0.4 } }] }],
  titles: [title('name', 'Kerf Studio'), title('sub', 'Every week, new cuts', { y: 0.87, size: 0.04, start: 1.5, lane: 2 })],
  overlays: [{ ...clipOf(logo.id, 'logo', 1, 0, 3), x: 0.12, y: 0.83, scale: 0.15, lane: 3 }],
  captions: { cues: [{ id: 'q', start: 0, end: 4, text: 'These are the captions' }], style: { x: 0.5, y: 0.86, size: 0.06, color: '#ffe14d', font: 'Bangers' } },
});

async function open(body: Partial<Project>): Promise<Project> {
  const project = await app.create({ name: 'Test', ...body });
  await ed.go(`/?project=${project.id}`);
  await ed.keys('Shift+Z');
  return project;
}
const panel = (name: string): Promise<void> => ed.page.click(`.rail button:has-text("${name}")`);
const card = (name: string) => ed.page.locator('.panel .card', { hasText: name });
const kept = async (): Promise<Saved[]> => (await (await fetch(`${app.url}/api/saved`)).json() as { saved: Saved[] }).saved;
async function name(text: string): Promise<void> {
  const field = ed.page.locator('.naming input');
  await field.fill(text);
  await field.press('Enter');
  await ed.page.locator('.naming').waitFor({ state: 'detached' });
}
/** Where things lie in the picture, in pixels of the project. */
const boxes = (): Promise<Record<string, { cx: number; cy: number; w: number; h: number }>> => ed.state('Object.fromEntries(player.shown.value.boxes.map((b) => [b.id, { cx: b.cx, cy: b.cy, w: b.w, h: b.h }]))');

describe('for all projects', () => {
  test('a design: saved once, and used by a click, on the timeline and in the picture', async () => {
    await open(sender());
    await panel('Text');
    const save = ed.page.locator('.panel button:has-text("Save selection")');
    assert.ok(await save.isDisabled());
    await ed.select('name', 'sub', 'logo');
    await save.click();
    await name('My sender');
    await card('My sender').waitFor();
    const [saved] = await kept();
    assert.deepEqual([saved.kind, saved.name, saved.project.titles.length, saved.project.overlays?.length], ['design', 'My sender', 2, 1]);

    // Another project, with another shape and frame rate, after a new start of the page.
    await open({ width: 1080, height: 1920, fps: 25, clips: [{ ...clipOf(video.id, 'c', 0, 0, 6), fit: 'fill' }] });
    await panel('Text');
    await ed.seek(2);
    await card('My sender').locator('.pic').click();
    const p = await ed.until('the design', (q) => q.titles.length === 2 && q.overlays?.length === 1);
    near(p.titles[0].start, 2);
    assert.ok(p.titles[0].size < 0.07 * 0.6, 'it is smaller in an upright picture');
    const chosen = await ed.state<string[]>('[...s.selection]');
    assert.equal(chosen.length, 3, 'all of it is selected');
    // The picture shows the logo to the left of the name, and nothing sticks out.
    await ed.page.waitForFunction(() => (window as never as { kerf: { player: { shown: { value: { boxes: unknown[] } } } } }).kerf.player.shown.value.boxes.length >= 3);
    const seen = await boxes();
    const [mark, text] = [seen[p.overlays![0].id], seen[p.titles[0].id]];
    assert.ok(mark.cx + mark.w / 2 <= text.cx - text.w / 2 + 2, 'the logo does not cover the name');
    const wide = await ed.state<number>('player.shown.value.boxes.find((b) => b.kind === "clip").h');
    const scale = wide / 1920;
    for (const b of [mark, text]) assert.ok(b.cx - b.w / 2 >= 0 && b.cx + b.w / 2 <= 1080 * scale + 1);
    await ed.shot('saved-upright');

    // Dragged to a certain track and time.
    const from = await ed.box(card('My sender').locator('.pic'));
    const pick = { x: from.x + 40, y: from.y + 40 };
    await ed.drag(pick, { x: await ed.xOf(5.5) + 20, y: await ed.laneY('main') - 60 });
    await ed.until('a second one', (q) => q.titles.length === 4);
    await ed.keys('Meta+z');
    await ed.until('only the first', (q) => q.titles.length === 2);
    // Dropped on the picture, its middle lies there.
    const stage = await ed.box('.viewer .stage');
    await ed.drag(pick, { x: stage.x + stage.width * 0.5, y: stage.y + stage.height * 0.3 });
    const q = await ed.until('one in the picture', (r) => r.titles.length === 4);
    const again = q.titles.filter((t) => !p.titles.some((o) => o.id === t.id));
    near((again[0].y + again[1].y) / 2, 0.3, 0.03);
    await ed.keys('Meta+z');
    await ed.until('one step', (r) => r.titles.length === 2);
  });

  test('renaming and deleting', async () => {
    await open(sender());
    await panel('Text');
    await card('My sender').hover();
    await card('My sender').locator('.more').click();
    await ed.page.click('.menu button:has-text("Rename…")');
    await name('Sender 2');
    await card('Sender 2').waitFor();
    assert.deepEqual((await kept()).map((s) => s.name), ['Sender 2']);
    await card('Sender 2').hover();
    await card('Sender 2').locator('.more').click();
    await ed.page.click('.menu button:has-text("Delete…")');
    await ed.page.click('.sheet .btn:has-text("Delete")');
    await card('Sender 2').waitFor({ state: 'detached' });
    assert.deepEqual(await kept(), []);
  });

  test('a look with its effects', async () => {
    await open(sender());
    await ed.clip('c').click();
    await panel('Looks');
    await ed.page.click('.panel .head button:has-text("Save")');
    await name('Studio');
    await card('Studio').waitFor();
    assert.ok((await card('Studio').getAttribute('class'))!.includes('on'), 'the clip it was made of has it');

    await open({ ...WIDE, clips: [{ ...clipOf(video.id, 'x', 0, 0, 3), effects: [{ id: 'own', type: 'vignette', p: {} }] }, clipOf(video.id, 'y', 3, 3, 6)] });
    await ed.clip('x').click();
    await panel('Looks');
    const plain = await ed.picture(1);
    await card('Studio').locator('.pic').click();
    const p = await ed.until('the look', (q) => q.clips[0].look?.id === 'teal');
    assert.deepEqual(p.clips[0].effects!.map((f) => f.type), ['vignette', 'grain']);
    assert.equal(p.clips[1].look, undefined);
    assert.ok(!plain.equals(await ed.picture(1)));
    // “None” takes away what came with it, and nothing else.
    await ed.page.click('.panel .head button:has-text("None")');
    const q = await ed.until('no look', (r) => !r.clips[0].look);
    assert.deepEqual(q.clips[0].effects!.map((f) => f.type), ['vignette']);
    assert.ok(plain.equals(await ed.picture(1)));
  });

  test('a caption style', async () => {
    await open(sender());
    await panel('Captions');
    await ed.page.click('.panel .seg button:has-text("Style")');
    await ed.page.click('.panel button:has-text("Save this style")');
    await name('Comic');
    await card('Comic').first().waitFor();
    await open({ width: 1080, height: 1920, clips: [clipOf(video.id, 'c', 0, 0, 6)], captions: { cues: [{ id: 'q', start: 0, end: 4, text: 'Other words' }], style: { x: 0.5, y: 0.72, size: 0.03, color: '#ffffff' } } });
    await panel('Captions');
    await ed.page.click('.panel .seg button:has-text("Style")');
    await ed.page.locator('.panel .card', { hasText: 'Comic' }).first().locator('.pic').click();
    const p = await ed.until('the style', (q) => q.captions?.style.font === 'Bangers');
    assert.equal(p.captions!.cues[0].text, 'Other words');
    assert.ok(p.captions!.style.size < 0.04);
    assert.equal(p.captions!.style.y, 0.72);
  });
});

describe('another format', () => {
  const format = async (id: string): Promise<void> => {
    await ed.keys('Escape');
    await ed.select();
    await ed.section('Video');
    await ed.page.locator('select[aria-label="Format"]').selectOption(id);
  };

  test('upright: everything fits, and the clips can fill the picture', async () => {
    const before = await open({ ...sender(), titles: [...sender().titles!, title('long', 'This is one long line across the whole picture', { x: 0.5, y: 0.2, size: 0.08, align: 'center', anchor: undefined, lane: 4 })] });
    await ed.seek(2);
    await format('9:16');
    const p = await ed.until('another size', (q) => q.height === 1280);
    assert.deepEqual([p.width, p.clips[0].fit], [720, undefined]);
    await ed.page.click('.toast button:has-text("Fill the picture")');
    await ed.until('full clips', (q) => q.clips[0].fit === 'fill');
    await ed.page.waitForFunction(() => { const { frame, boxes } = (window as never as { kerf: { player: { shown: { value: { frame: number; boxes: { h: number; w: number }[] } } } } }).kerf.player.shown.value; return frame === 60 && boxes.length >= 5 && boxes[0].w > boxes[0].h; });
    const seen = await boxes();
    const wide = await ed.state<number>('player.shown.value.boxes.find((b) => b.kind === "clip").h * 9 / 16');
    for (const id of ['name', 'sub', 'long', 'logo']) assert.ok(seen[id].cx - seen[id].w / 2 >= -1 && seen[id].cx + seen[id].w / 2 <= wide + 1, `${id} ${JSON.stringify(seen[id])} in ${wide}`);
    assert.ok(seen.long.h > seen.name.h * 1.5, 'the long line has become several');
    await ed.shot('format-upright');
    // The export has the same picture.
    await ed.saved();
    const made = await app.call('POST', `/api/projects/${p.id}/exports`);
    assert.equal(made.status, 202);
    const { id } = made.body as { id: string };
    assert.equal((await app.finished(id)).status, 'done');
    const [png, mp4] = ['png', 'mp4'].map((x) => path.join(app.dataDir, `upright.${x}`));
    await writeFile(png, await ed.picture(60.5 / 30, 1280));
    await writeFile(mp4, (await app.bytes(`/api/exports/${id}/file`)).data);
    const [mine, theirs] = [(await rgbFrames(png, 180, 320)).frames[0], (await rgbFrames(mp4, 180, 320)).frames[60]];
    const off = mine.reduce((sum, v, i) => sum + Math.abs(v - theirs[i]), 0) / mine.length;
    assert.ok(off < 4, `${off}`);
    await ed.keys('Meta+z', 'Meta+z');
    const back = await ed.until('as before', (q) => q.width === 1280);
    assert.deepEqual([back.titles, back.overlays, back.clips, back.captions], [before.titles, before.overlays, before.clips, before.captions]);
  });

  test('trying out one after the other loses nothing', async () => {
    const before = await open(sender());
    for (const [id, width, height] of [['9:16', 720, 1280], ['1:1', 720, 720], ['4:5', 720, 900], ['16:9', 1280, 720]] as const) {
      await format(id);
      await ed.until(id, (q) => q.width === width && q.height === height);
    }
    const p = await ed.doc();
    assert.deepEqual([p.titles, p.overlays, p.captions], [before.titles, before.overlays, before.captions]);
  });

  test('new titles fit into an upright picture', async () => {
    await open({ width: 1080, height: 1920, clips: [clipOf(video.id, 'c', 0, 0, 6)] });
    await ed.keys('t');
    const p = await ed.until('a title', (q) => q.titles.length === 1);
    await ed.keys('Escape');
    assert.ok(p.titles[0].size < 0.07);
    await ed.page.waitForFunction((id) => (window as never as { kerf: { player: { shown: { value: { boxes: { id: string }[] } } } } }).kerf.player.shown.value.boxes.some((b) => b.id === id), p.titles[0].id);
    const seen = (await boxes())[p.titles[0].id];
    const wide = await ed.state<number>('player.shown.value.boxes.find((b) => b.kind === "clip").w');
    assert.ok(seen.w < wide * 0.8, `${seen.w} of ${wide}`);
  });
});
