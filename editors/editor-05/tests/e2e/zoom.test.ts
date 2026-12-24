import assert from 'node:assert/strict';
import path from 'node:path';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import type { Adjustment, MediaItem, Project } from '../../shared/model/types.ts';
import { cardAt, colours, orange, spotIn } from '../lib/card.ts';
import { grayFrames, partsIn, rgbFrames } from '../lib/look.ts';
import { App, clipOf, Editor, near, sleep, type Rect } from './lib.ts';

/** Coming closer to a part of the picture: choosing it, changing it, going on to the next one, and the finished video. */

const app = new App();
let ed: Editor;
let map: MediaItem;
let stage: Rect;
before(async () => {
  await app.start();
  map = await app.upload('map.mp4');
  ed = await Editor.start(app);
});
after(async () => { await ed.close(); await app.stop(); });
beforeEach(async () => { await open({ clips: [clipOf(map.id, 'c', 0, 0, 8)] }); });
afterEach(() => ed.clean());

async function open(body: Partial<Project>): Promise<void> {
  const project = await app.create({ width: 1280, height: 720, ...body });
  await ed.go(`/?project=${project.id}`);
  stage = await ed.box('.viewer .stage');
}
const spot = (x: number, y: number) => ({ x: stage.x + stage.width * x, y: stage.y + stage.height * y });
const shown = () => ed.page.waitForFunction(() => (window as never as { kerf: { player: { shown: { value: { exact: boolean } } } } }).kerf.player.shown.value.exact);
async function goTo(time: number): Promise<void> { await ed.seek(time); await sleep(120); await shown(); }
async function mark(): Promise<void> { await ed.keys('z'); await ed.page.waitForSelector('.marklayer:not(.waiting)'); }
const zooms = (p: Project): Adjustment[] => (p.adjustments ?? []).filter((a) => a.zoom).sort((a, b) => a.start - b.start);
const zoom = (id: string, start: number, end: number, more: Partial<Adjustment> = {}): Adjustment => ({ id, start, end, lane: 1, fadeIn: 0.7, fadeOut: 0.7, zoom: { x: 0.7, y: 0.35, by: 3 }, ...more });
/** The part of the video that the preview shows at a time. */
const part = async (time: number) => (await partsIn(await ed.picture(time)))[0];
const about = (got: { x: number; y: number; by: number }, x: number, y: number, by: number, what = ''): void => { near(got.x, x, 0.012, `${what} x`); near(got.y, y, 0.012, `${what} y`); near(got.by / by, 1, 0.03, `${what} by`); };
const export1 = async (name: string): Promise<string> => { await ed.saved(); return app.render({ ...(await ed.doc()) }, path.join(app.dataDir, `${name}.mp4`)); };
const button = (name: string) => ed.page.locator('.inspector').getByRole('button', { name, exact: true });

describe('zooming in', () => {
  test('the part somebody draws a box around fills the picture, in the preview and in the finished video', async () => {
    await goTo(3);
    about(await part(3), 0.5, 0.5, 1, 'before');
    await mark();
    // The box always has the shape of the picture.
    await ed.drag(spot(0.55, 0.2), spot(0.85, 0.35));
    const p = await ed.until('close', (q) => zooms(q).length === 1);
    const [{ zoom: z, start, end }] = zooms(p);
    near(z!.x, 0.7, 0.004); near(z!.y, 0.35, 0.006); near(z!.by, 1 / 0.3, 0.05);
    about(await part(3), 0.7, 0.35, 1 / 0.3, 'at the playhead');
    about(await part(start - 0.1), 0.5, 0.5, 1, 'earlier');
    about(await part(end + 0.1), 0.5, 0.5, 1, 'later');
    const file = await partsIn(await export1('drawn'));
    assert.equal(file.length, 240);
    for (const t of [start - 0.2, start + 0.2, start + 0.35, start + 0.5, 3, end - 0.5, end - 0.3, end + 0.2]) {
      const mine = await part(t);
      about(file[Math.floor(t * 30 + 1e-3)], mine.x, mine.y, mine.by, `finished video at ${t.toFixed(2)}`);
    }
    // It never goes back on its way there.
    const way = file.slice(Math.floor(start * 30), Math.ceil(3 * 30)).map((f) => f.by);
    assert.ok(way.every((v, i) => i === 0 || v > way[i - 1] - 0.01), way.map((v) => v.toFixed(2)).join(' '));
    await ed.keys('Meta+z');
    assert.equal(zooms(await ed.doc()).length, 0);
    await ed.keys('Meta+Shift+z');
    await ed.saved();
    await ed.page.reload();
    await ed.ready();
    about(await part(3), 0.7, 0.35, 1 / 0.3, 'after reloading');
  });

  test('the next one goes straight on from there, and a click is enough', async () => {
    await goTo(2);
    await mark();
    await ed.page.mouse.click(spot(0.3, 0.3).x, spot(0.3, 0.3).y);
    await ed.until('the first', (q) => zooms(q).length === 1);
    about(await part(2), 0.3, 0.3, 2);
    await goTo(4);
    await mark();
    // Meanwhile the whole picture is seen, and where the camera is now.
    assert.equal(await ed.page.locator('.markbox.was').count(), 1);
    await ed.page.mouse.click(spot(0.7, 0.7).x, spot(0.7, 0.7).y);
    const [a, b] = zooms(await ed.until('the second', (q) => zooms(q).length === 2));
    near(b.start, a.end, 1e-6);
    about(await part(4), 0.7, 0.7, 2);
    for (let t = a.start + 0.8; t < b.end - 0.8; t += 0.12) assert.ok((await part(t)).by > 1.9, `it stays close at ${t.toFixed(2)}`);
    await ed.page.waitForSelector('.inspector :text("Goes over in")');
  });

  test('its part is changed with a frame in the picture', async () => {
    await open({ clips: [clipOf(map.id, 'c', 0, 0, 8)], adjustments: [zoom('z', 1, 6)] });
    await ed.clip('z').dblclick();
    const frame = ed.page.locator('.zoomframe .cropbox');
    await frame.waitFor();
    await shown();
    const at = async () => { const b = await ed.box(frame); return { x: (b.x + b.width / 2 - stage.x) / stage.width, y: (b.y + b.height / 2 - stage.y) / stage.height, w: b.width / stage.width }; };
    const one = await at();
    near(one.x, 0.7, 0.004); near(one.w, 1 / 3, 0.004);
    await ed.drag(spot(0.7, 0.35), spot(0.45, 0.6));
    const p = await ed.until('moved', (q) => zooms(q)[0].zoom!.x < 0.5);
    near(p.adjustments![0].zoom!.x, 0.45, 0.01); near(p.adjustments![0].zoom!.y, 0.6, 0.015);
    near(p.adjustments![0].zoom!.by, 3, 1e-6);
    const corner = await ed.box(ed.page.locator('.zoomframe .corner').nth(0));
    await ed.drag({ x: corner.x + corner.width / 2, y: corner.y + corner.height / 2 }, spot(0.18, 0.33));
    const { zoom: larger } = (await ed.until('larger', (q) => zooms(q)[0].zoom!.by < 2.9)).adjustments![0];
    await button('Done').click();
    await frame.waitFor({ state: 'detached' });
    about(await part(3), larger!.x, larger!.y, larger!.by);
    // Numbers work as well, and the camera takes its time.
    await ed.type('Closer value', '4');
    await ed.type('Gets close in value', '2');
    const [{ zoom: last, fadeIn }] = zooms(await ed.until('slower', (q) => zooms(q)[0].fadeIn === 2));
    near(last!.by, 4, 1e-6); near(fadeIn, 2, 1e-6);
    const [early, late] = [await part(2), await part(3.1)];
    assert.ok(early.by > 1.2 && early.by < 3, `on its way: ${early.by}`);
    near(late.by, 4, 0.1);
  });

  test('a menu brings the camera to what is under the pointer, also while it is close already', async () => {
    await open({ clips: [clipOf(map.id, 'c', 0, 0, 8)], adjustments: [zoom('z', 0, 4, { fadeIn: 0, fadeOut: 0, zoom: { x: 0.3, y: 0.3, by: 2 } })] });
    await goTo(2);
    const { x, y } = spot(0.8, 0.75);
    await ed.page.mouse.click(x, y, { button: 'right' });
    await ed.page.click('.menu [role=menuitem]:has-text("Zoom in here")');
    const p = await ed.until('there', (q) => zooms(q).length === 2);
    // Half of the picture is seen, so the pointer was at 0.05 + 0.8 / 2 of it.
    near(zooms(p)[1].zoom!.x, 0.45, 0.005); near(zooms(p)[1].zoom!.y, 0.425, 0.006);
    about(await part(2), 0.45, 0.425, 2);
  });

  test('the camera goes along with something that was marked', async () => {
    const card = await app.upload('card.mp4');
    await open({ clips: [clipOf(card.id, 'c', 0, 0, 6)], adjustments: [zoom('z', 0, 6, { fadeIn: 0, fadeOut: 0, zoom: { x: cardAt(3).x, y: cardAt(3).y, by: 2, calm: 0 } })] });
    await goTo(3);
    await ed.select('z');
    await button('Follow something…').click();
    await ed.page.waitForSelector('.marklayer:not(.waiting)');
    // While marking, the whole picture is seen.
    const { x, y, h } = cardAt(3);
    const [w2, h2] = [(h * (4 / 3) * 9) / 16 / 2, h / 2];
    await ed.drag(spot(x - w2, y - h2), spot(x + w2, y + h2));
    await ed.until('followed', (q) => !!zooms(q)[0].follow, 30000);
    const pictures = await colours(await export1('followed'));
    const seen = [1.2, 2, 3, 4, 4.8].map((t) => ({ t, ...spotIn(pictures, t * 30, orange) }));
    const [, , middle] = seen;
    for (const s of seen) {
      near(s.x, middle.x, 0.04, `sideways at ${s.t}`);
      near(s.y, middle.y, 0.05, `up at ${s.t}`);
      near(s.h, cardAt(s.t).h * 2, 0.06, `size at ${s.t}`);
    }
    // The preview is where the video is.
    for (const t of [1.2, 4]) {
      const mine = spotIn(await rgbFrames(await ed.picture(t), 640, 360), 0, orange);
      const theirs = seen.find((s) => s.t === t)!;
      near(mine.x, theirs.x, 0.006); near(mine.y, theirs.y, 0.008);
    }
  });

  test('from close up the preview shows every detail of the file as soon as the playhead rests', async () => {
    const lines = await app.upload('lines.mp4');
    await open({ width: 1920, height: 1080, clips: [clipOf(lines.id, 'c', 0, 0, 4)], adjustments: [zoom('z', 0, 4, { fadeIn: 0, fadeOut: 0, zoom: { x: 0.5, y: 0.5, by: 8 } })] });
    /** How far dark and light are apart: 1 for black and white. */
    const contrast = (pixels: Uint8Array): number => { const sorted = [...pixels].sort((a, b) => a - b); return (sorted[Math.floor(sorted.length * 0.8)] - sorted[Math.floor(sorted.length * 0.2)]) / 255; };
    const onScreen = async (): Promise<number> => {
      const clip = { x: stage.x + stage.width * 0.3, y: stage.y + stage.height * 0.4, width: 240, height: 100 };
      return contrast((await grayFrames(await ed.page.screenshot({ clip }), 240, 100)).frames[0]);
    };
    await goTo(1.5);
    const end = Date.now() + 15000;
    let sharp = await onScreen();
    while (sharp < 0.7 && Date.now() < end) { await sleep(150); sharp = await onScreen(); }
    assert.ok(sharp >= 0.7, `contrast ${sharp}`);
    // The same in the finished video, and in a picture that is saved.
    const file = await export1('lines');
    const [video, saved] = [(await grayFrames(file, 1920, 1080, ['-ss', '1.5', '-t', '0.01'])).frames[0], (await grayFrames(await ed.picture(1.5, 1080), 1920, 1080)).frames[0]];
    assert.ok(contrast(video.subarray(1920 * 500, 1920 * 502)) > 0.8, 'finished video');
    assert.ok(contrast(saved.subarray(1920 * 500, 1920 * 502)) > 0.8, 'saved picture');
    const off = video.reduce((sum, v, i) => sum + Math.abs(v - saved[i]), 0) / video.length;
    assert.ok(off < 8, `they differ by ${off}`);
  });
});
