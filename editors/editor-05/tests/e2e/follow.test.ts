import assert from 'node:assert/strict';
import path from 'node:path';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import type { Clip, MediaItem, Project } from '../../shared/model/types.ts';
import { cardAt, colours, magenta, orange, spotIn } from '../lib/card.ts';
import { grayFrames } from '../lib/look.ts';
import { App, clipOf, Editor, near, sleep, type Rect } from './lib.ts';

/** Marking something in the picture, and everything that goes along with it from then on. */

const app = new App();
let ed: Editor;
let video: MediaItem;
let project: Project;
let stage: Rect;
before(async () => {
  await app.start();
  video = await app.upload('card.mp4');
  ed = await Editor.start(app);
});
after(async () => { await ed.close(); await app.stop(); });
beforeEach(async () => { await open({ clips: [clipOf(video.id, 'c', 0, 0, 6)] }); });
afterEach(() => ed.clean());

async function open(body: Partial<Project>): Promise<void> {
  project = await app.create({ width: 1280, height: 720, ...body });
  await ed.go(`/?project=${project.id}`);
  stage = await ed.box('.viewer .stage');
}
const spot = (x: number, y: number) => ({ x: stage.x + stage.width * x, y: stage.y + stage.height * y });
/** Waits until the picture of the playhead is really there. */
const shown = () => ed.page.waitForFunction(() => (window as never as { kerf: { player: { shown: { value: { exact: boolean } } } } }).kerf.player.shown.value.exact);
async function goTo(time: number): Promise<void> { await ed.seek(time); await sleep(120); await shown(); }
/** Draws a box around the card at the playhead, or around another place. */
async function drawBox(time: number, room = 1.08): Promise<void> {
  await ed.page.waitForSelector('.marklayer:not(.waiting)');
  const { x, y, h } = cardAt(time);
  const [w2, h2] = [(h * (4 / 3) * room * 9) / 16 / 2, (h * room) / 2];
  await ed.drag(spot(x - w2, y - h2), spot(x + w2, y + h2));
}
const followed = () => ed.page.waitForFunction(() => ((window as never as { kerf: { editor: { store: { get: () => { doc: Project } } } } }).kerf.editor.store.get().doc.things?.length ?? 0) > 0 && !document.querySelector('.job'), null, { timeout: 30000 });
interface Seen { id: string; kind: string; cx: number; cy: number; w: number; h: number }
const boxOf = async (id: string): Promise<Seen> => { await shown(); const all = await ed.state<Seen[]>('player.shown.value.boxes'); const b = all.find((x) => x.id === id); assert.ok(b, `${id} is not in the picture`); return b; };
const button = (name: string) => ed.page.locator('.inspector').getByRole('button', { name, exact: true });
const export1 = async (name: string): Promise<string> => { await ed.saved(); const p = await ed.doc(); return app.render({ ...p }, path.join(app.dataDir, `${name}.mp4`)); };

describe('following', () => {
  test('a title goes with something that was marked, in the preview and in the finished video', async () => {
    await goTo(1);
    await ed.keys('y');
    await drawBox(1);
    // The text can be written while the server is looking.
    await ed.page.keyboard.type('Orange');
    await followed();
    await ed.keys('Escape');
    const p = await ed.until('tied', (q) => !!q.titles[0]?.follow);
    assert.equal(p.titles[0].text, 'Orange');
    assert.equal(p.things!.length, 1);
    const id = p.titles[0].id;
    const above = async (t: number) => { const b = await boxOf(id); const c = cardAt(Math.floor(t * 30) / 30); return [b.cx - c.x, b.cy - c.y]; };
    const first = await above(1);
    for (const t of [1.5, 2.5, 3.5, 4.8]) {
      await goTo(t);
      const now = await above(t);
      near(now[0], first[0], 0.006, `sideways at ${t}`);
      near(now[1], first[1], 0.008, `up at ${t}`);
    }
    // Moved by hand later on, it stays at that distance.
    await goTo(3);
    const b = await boxOf(id);
    await ed.drag(spot(b.cx, b.cy), spot(b.cx - 0.12, b.cy + 0.05));
    const moved = await above(3);
    near(moved[0], first[0] - 0.12, 0.012, 'moved sideways');
    await goTo(2);
    near((await above(2))[0], moved[0], 0.006, 'and stays there');
    // The export shows what the preview showed.
    const file = await export1('title');
    for (const t of [1.2, 4]) {
      const [mine, theirs] = [await ed.picture(t, 180), (await grayFrames(file, 320, 180, ['-ss', String(t)])).frames[0]];
      const pic = (await grayFrames(mine, 320, 180)).frames[0];
      const off = pic.reduce((sum, v, i) => sum + Math.abs(v - theirs[i]), 0) / pic.length;
      assert.ok(off < 3, `at ${t}: ${off}`);
    }
  });

  test('a click is enough, Escape cancels, and nothing can be marked without a picture', async () => {
    await goTo(2);
    await ed.keys('y', 'Escape');
    assert.equal(await ed.page.locator('.marklayer').count(), 0);
    assert.equal((await ed.doc()).titles.length, 0);
    await ed.keys('Shift+h');
    await ed.page.waitForSelector('.marklayer:not(.waiting)');
    const { x, y } = cardAt(2);
    await ed.page.mouse.click(spot(x, y).x, spot(x, y).y);
    await followed();
    const p = await ed.until('hidden', (q) => !!q.clips[0].effects?.[0]?.follow);
    near(p.things![0].ratio, 1, 0.01);
    await ed.keys('Meta+z');
    assert.deepEqual([(await ed.doc()).clips[0].effects, (await ed.doc()).things], [undefined, undefined]);
    await open({ titles: [{ id: 't', text: 'Alone', start: 0, end: 4, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff' }] });
    await ed.select('t');
    await ed.keys('y');
    await ed.page.waitForSelector('.toast:has-text("Move the playhead onto a video or picture first")');
  });

  test('something hidden can be changed in the picture, and stays hidden everywhere', async () => {
    await goTo(1);
    await ed.select('c');
    await button('Hide something…').click();
    await drawBox(1);
    await followed();
    await ed.until('hidden', (q) => q.clips[0].effects?.[0]?.type === 'pixelate');
    // Its settings are in view, and the area has handles.
    await button('Change it in the picture').click();
    const mask = ed.page.locator('.masking .mask');
    await mask.waitFor();
    const at = async () => { const b = await ed.box(mask); return { x: (b.x + b.width / 2 - stage.x) / stage.width, y: (b.y + b.height / 2 - stage.y) / stage.height, w: b.width / stage.width }; };
    const one = await at();
    near(one.x, cardAt(1).x, 0.01);
    await goTo(4);
    await sleep(100);
    const other = await at();
    near(other.x, cardAt(4).x, 0.01);
    near(other.w / one.w, cardAt(4).h / cardAt(1).h, 0.05);
    const corner = await ed.box(ed.page.locator('.mask .corner').nth(2));
    await ed.drag({ x: corner.x + 5, y: corner.y + 5 }, { x: corner.x + 45, y: corner.y + 35 });
    const wider = await at();
    near(wider.w - other.w, 80 / stage.width, 0.01);
    near(wider.x, other.x, 0.004);
    // Without following it stays where it is now.
    await button('Stop following').click();
    await sleep(80);
    near((await at()).w, wider.w, 0.004);
    await goTo(1);
    near((await at()).x, wider.x, 0.004);
  });

  test('the camera follows, and the part it shows can be changed with crop handles', async () => {
    await goTo(3);
    await ed.keys('Shift+c');
    await drawBox(3);
    await followed();
    await ed.until('held', (q) => !!q.clips[0].hold);
    await (await ed.section('Camera follows')).waitFor();
    await ed.type('Calm value', '0');
    await ed.type('Closer value', '220');
    const p = await ed.until('closer', (q) => q.clips[0].hold?.calm === 0 && (q.clips[0].crop?.l ?? 0) > 0.2);
    near(1 - p.clips[0].crop!.l - p.clips[0].crop!.r, 1 / 2.2, 0.002);
    const file = await export1('camera');
    const pictures = await colours(file);
    for (const t of [0.5, 1.5, 3, 4.5, 5.5]) {
      const { x, y } = spotIn(pictures, t * 30, orange);
      assert.ok(Math.abs(x - 0.5) < 0.06 && Math.abs(y - 0.5) < 0.09, `at ${t}: ${x.toFixed(3)}, ${y.toFixed(3)}`);
    }
    // While cropping, the whole picture is seen, and the frame lies where the camera is.
    await goTo(4);
    const crop = await ed.section('Crop');
    await crop.getByRole('button', { name: 'Crop in the picture' }).click();
    const frame = ed.page.locator('.cropbox');
    await frame.waitFor();
    const before = await ed.box(frame);
    near((before.x + before.width / 2 - stage.x) / stage.width, cardAt(4).x, 0.03);
    await ed.drag({ x: before.x + before.width / 2, y: before.y + before.height / 2 }, { x: before.x + before.width / 2 - 40, y: before.y + before.height / 2 });
    const after = await ed.box(frame);
    near(after.x - before.x, -40, 4);
    const q = await ed.doc();
    assert.ok(q.clips[0].hold!.x! > 0.55, 'the card is held further to the right');
    await button('Done').click();
    await button('Stop moving').click();
    const last = await ed.until('stopped', (d) => !d.clips[0].hold);
    near((last.clips[0].crop!.l + 1 - last.clips[0].crop!.r) / 2, (after.x + after.width / 2 - stage.x) / stage.width, 0.02);
  });

  test('what was found once can be used again, also for the other parts of a cut shot', async () => {
    await open({ clips: [clipOf(video.id, 'a', 0, 0, 2), clipOf(video.id, 'b', 2, 2.5, 4), clipOf(video.id, 'd', 3.5, 4.5, 6)] });
    await goTo(1);
    await ed.keys('Shift+h');
    await drawBox(1);
    await followed();
    await ed.page.click('.toast button:has-text("Also in the 2 other parts of the shot")');
    const p = await ed.until('all three', (q) => q.clips.every((c) => c.effects?.[0]?.follow?.thing === q.things![0].id), 15000);
    assert.equal(p.things!.length, 1);
    // A shape takes the same thing with one click on it.
    const shape = { id: 's', kind: 'rect' as const, x: 0.8, y: 0.15, w: 0.08, h: 0.08, fill: '#ff00ff', start: 2, end: 5 };
    await open({ ...(await ed.doc()), shapes: [shape] });
    await goTo(3);
    await ed.select('s');
    await ed.keys('y');
    await ed.page.waitForSelector('.marklayer:not(.waiting)');
    await ed.page.click('.markbox.known:has-text("Object 1")');
    const q = await ed.until('tied', (d) => !!d.shapes?.[0].follow);
    assert.equal(q.things!.length, 1);
    const pictures = await colours(await export1('shape'));
    // At three seconds the file is at 3.5, at 4.5 it is at 5.5.
    const [one, two] = [3, 4.5].map((t) => spotIn(pictures, Math.round(t * 30), magenta));
    near(two.x - one.x, cardAt(5.5).x - cardAt(3.5).x, 0.02);
  });

  test('marked again where it went wrong, and forgotten at the end', async () => {
    await goTo(0.5);
    await ed.select('c');
    await button('Title that goes with something…').click();
    // Somebody marked something else by mistake: a place without anything.
    await ed.page.waitForSelector('.marklayer:not(.waiting)');
    await ed.drag(spot(0.62, 0.42), spot(0.7, 0.55));
    await followed();
    await ed.keys('Escape');
    const id = (await ed.doc()).titles[0].id;
    await ed.select(id);
    await ed.tab('Picture');
    await (await ed.section('Follow')).getByRole('button', { name: 'Mark again' }).click();
    await drawBox(0.5);
    await ed.page.waitForFunction(() => !document.querySelector('.job') && !document.querySelector('.marklayer'), null, { timeout: 20000 });
    await sleep(100);
    const at = async (t: number) => { await goTo(t); return (await boxOf(id)).cx; };
    near((await at(4)) - (await at(1)), cardAt(4).x - cardAt(1).x, 0.01);
    assert.equal((await ed.doc()).things!.length, 1);
    // The clip lists it. When it is removed, the title stays where it is.
    const here = await at(2);
    await ed.select('c');
    await ed.page.click('.things button');
    await ed.page.click('.menu [role=menuitem]:has-text("Remove")');
    const p = await ed.until('gone', (q) => (q.things ?? []).length === 0);
    assert.equal(p.titles[0].follow, undefined);
    near(await at(2), here, 0.002);
    near(await at(4), here, 0.002);
  });

  test('a frozen picture keeps what was hidden in it, and a copy brings along what it follows', async () => {
    await goTo(2);
    await ed.keys('Shift+h');
    await drawBox(2);
    await followed();
    await ed.until('hidden', (q) => !!q.clips[0].effects?.[0]?.follow);
    await goTo(3);
    await ed.select('c');
    await ed.keys('Shift+f');
    const p = await ed.until('frozen', (q) => q.clips.length === 3, 10000);
    const still = [...p.clips].sort((a, b) => a.start - b.start)[1] as Clip;
    const thing = p.things!.find((t) => t.mediaId === still.mediaId)!;
    assert.equal(still.effects![0].follow!.thing, thing.id);
    const [before, frozen] = [await ed.picture(2.95, 180), await ed.picture(4, 180)];
    const [a, b] = await Promise.all([before, frozen].map(async (x) => (await grayFrames(x, 320, 180)).frames[0]));
    assert.ok(a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length < 3, 'the frozen picture looks different');
    // Into another project.
    await ed.select(still.id);
    await ed.keys('Meta+c');
    const other = await app.create({ width: 1280, height: 720 });
    await ed.page.evaluate((id) => { window.history.pushState(null, '', `/?project=${id}`); window.dispatchEvent(new PopStateEvent('popstate')); }, other.id);
    await ed.until('the other project', (d) => d.id === other.id);
    await ed.ready();
    await ed.keys('Meta+v');
    const q = await ed.until('pasted', (d) => d.clips.length === 1);
    assert.equal(q.things?.[0]?.id, thing.id);
  });
});
