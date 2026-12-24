import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import type { MediaItem, Project, Title } from '../../shared/model/types.ts';
import { grayFrames, readCode } from '../lib/look.ts';
import { App, clipOf, Editor, near, sleep, type Rect } from './lib.ts';

/** Working directly in the picture, and playing. */

const app = new App();
let ed: Editor;
let video: MediaItem;
let photo: MediaItem;
let project: Project;

const title = (more: Partial<Title> = {}): Title => ({ id: 't', text: 'Hello world', start: 0, end: 4, x: 0.5, y: 0.5, size: 0.12, color: '#ffffff', ...more });
/** A place in the picture on the screen. */
const at = (stage: Rect, x: number, y: number) => ({ x: stage.x + stage.width * x, y: stage.y + stage.height * y });
let stage: Rect;

/** Seconds of the project per second, measured from the moment something moves. */
const speed = (): Promise<number> => ed.page.evaluate(async () => {
  const { player } = (window as never as { kerf: { player: { time: number } } }).kerf;
  const start = player.time;
  const limit = performance.now() + 8000;
  while (player.time < start + 0.05 && performance.now() < limit) await new Promise(requestAnimationFrame);
  const [time, now] = [player.time, performance.now()];
  await new Promise((done) => { setTimeout(done, 1000); });
  return (player.time - time) / ((performance.now() - now) / 1000);
});

before(async () => {
  await app.start();
  [video, photo] = [await app.upload('landscape.mp4'), await app.upload('photo.jpg')];
  ed = await Editor.start(app);
});
after(async () => { await ed.close(); await app.stop(); });
beforeEach(async () => {
  project = await app.create({
    width: 1280, height: 720, clips: [clipOf(video.id, 'c', 0, 1, 7)], titles: [title()],
    overlays: [{ ...clipOf(photo.id, 'o', 0, 0, 4), x: 0.8, y: 0.25, scale: 0.3 }],
  });
  await ed.go(`/?project=${project.id}`);
  stage = await ed.box('.viewer .stage');
  await ed.page.waitForFunction(() => (window as never as { kerf: { player: { shown: { value: { boxes: unknown[] } } } } }).kerf.player.shown.value.boxes.length === 3);
});
afterEach(() => ed.clean());

describe('viewer', () => {
  test('a title is moved in the picture and snaps to the middle', async () => {
    await ed.drag(at(stage, 0.5, 0.5), at(stage, 0.3, 0.8));
    let p = await ed.until('moved', (q) => q.titles[0].y > 0.6);
    near(p.titles[0].x, 0.3, 0.012);
    near(p.titles[0].y, 0.8, 0.012);
    await ed.drag(at(stage, 0.3, 0.8), at(stage, 0.503, 0.7));
    p = await ed.until('back', (q) => q.titles[0].x > 0.45);
    assert.equal(p.titles[0].x, 0.5);
    await ed.keys('Meta+z', 'Meta+z');
    assert.equal((await ed.doc()).titles[0].y, 0.5);
  });

  test('a title grows at its corner, turns, and gets line breaks', async () => {
    await ed.page.mouse.click(...xy(at(stage, 0.5, 0.5)));
    assert.deepEqual(await ed.state('[...s.selection]'), ['t']);
    const corner = middle(await ed.box('.handles .corner >> nth=2'));
    const centre = at(stage, 0.5, 0.5);
    await ed.drag(corner, { x: centre.x + (corner.x - centre.x) * 1.5, y: centre.y + (corner.y - centre.y) * 1.5 });
    let p = await ed.until('larger', (q) => q.titles[0].size > 0.15);
    near(p.titles[0].size, 0.18, 0.006);
    const turn = middle(await ed.box('.handles .turn'));
    const far = turn.y - centre.y;
    await ed.drag(turn, { x: centre.x - far, y: centre.y + 2 });
    p = await ed.until('turned', (q) => !!q.titles[0].rotation);
    assert.equal(Math.abs(p.titles[0].rotation!), 90);
    await ed.keys('Meta+z');
    await sleep(150);
    const side = middle(await ed.box('.handles .side >> nth=1'));
    await ed.drag(side, { x: centre.x + stage.width * 0.15, y: side.y });
    p = await ed.until('narrow', (q) => !!q.titles[0].boxWidth);
    near(p.titles[0].boxWidth, 0.3, 0.01);
    await sleep(200);
    const box = await ed.state<{ h: number }>('player.shown.value.boxes.find((b) => b.id === "t")');
    assert.ok(box.h > 0.36, `two lines, but the title is only ${box.h} high`);
  });

  test('text is written directly on the picture', async () => {
    await ed.page.mouse.dblclick(...xy(at(stage, 0.5, 0.5)));
    await ed.page.waitForSelector('.typing textarea');
    await ed.page.keyboard.type('My first video');
    await ed.keys('Enter');
    await ed.page.keyboard.type('second line');
    await ed.keys('Escape');
    const p = await ed.until('text', (q) => q.titles[0].text === 'My first video\nsecond line');
    assert.equal(p.titles.length, 1);
    assert.equal(await ed.state('s.typing'), null);
    await ed.keys('Meta+z');
    assert.equal((await ed.doc()).titles[0].text, 'Hello world', 'one step back removes the whole text');
  });

  test('a new title from the library can be typed at once', async () => {
    await ed.seek(5);
    await ed.page.click('.rail button:has-text("Text")');
    await ed.page.click('.quick:has-text("Title")');
    await ed.page.keyboard.type('Now');
    await ed.keys('Escape');
    const p = await ed.until('new title', (q) => q.titles.length === 2);
    assert.equal(p.titles[1].text, 'Now');
    near(p.titles[1].start, 5, 0.04);
  });

  test('pictures are scaled, clips are moved after they are selected', async () => {
    await ed.page.mouse.click(...xy(at(stage, 0.8, 0.25)));
    assert.deepEqual(await ed.state('[...s.selection]'), ['o']);
    const corner = middle(await ed.box('.handles .corner >> nth=0'));
    const centre = at(stage, 0.8, 0.25);
    await ed.drag(corner, { x: centre.x + (corner.x - centre.x) * 0.5, y: centre.y + (corner.y - centre.y) * 0.5 });
    let p = await ed.until('smaller', (q) => q.overlays![0].scale! < 0.2);
    near(p.overlays![0].scale, 0.15, 0.01);
    // The first drag on a clip that is not selected does not move it by accident.
    await ed.page.mouse.click(...xy(at(stage, 0.2, 0.8)));
    assert.deepEqual(await ed.state('[...s.selection]'), ['c']);
    await ed.drag(at(stage, 0.2, 0.8), at(stage, 0.4, 0.6), { hold: ['Meta'] });
    p = await ed.until('clip moved', (q) => !!q.clips[0].x);
    near(p.clips[0].x, 0.7, 0.012);
    near(p.clips[0].y, 0.3, 0.012);
  });

  test('cropping in the picture', async () => {
    await ed.select('c');
    await ed.tab('Picture');
    const s = await ed.section('Crop');
    await s.locator('button:has-text("Crop in the picture")').click();
    const box = await ed.box('.crop .cropbox');
    await ed.drag({ x: box.x, y: box.y + box.height / 2 }, { x: box.x + box.width * 0.25, y: box.y + box.height / 2 });
    const p = await ed.until('cropped', (q) => !!q.clips[0].crop);
    near(p.clips[0].crop!.l, 0.25, 0.01);
    assert.equal(p.clips[0].crop!.r, 0);
    await s.locator('button:has-text("Done")').click();
    assert.equal(await ed.state('s.handles'), 'box');
  });

  test('moving at another moment makes a keyframe once there is one', async () => {
    await ed.page.mouse.click(...xy(at(stage, 0.5, 0.5)));
    await ed.tab('Picture');
    await ed.page.click('[aria-label="Add keyframe for position, size and angle"]');
    await ed.until('first keyframe', (q) => !!q.titles[0].keys?.x);
    await ed.seek(2);
    await sleep(150);
    await ed.drag(at(stage, 0.5, 0.5), at(stage, 0.75, 0.62));
    const p = await ed.until('second keyframe', (q) => q.titles[0].keys?.x?.length === 2);
    near(p.titles[0].keys!.x![1].v, 0.75, 0.012);
    near(p.titles[0].keys!.x![1].t, 2, 0.04);
    await ed.seek(1);
    await sleep(200);
    const between = await ed.state<{ cx: number }>('player.shown.value.boxes.find((b) => b.id === "t")');
    assert.ok(between.cx > 0.55 && between.cx < 0.7, `half way at ${between.cx}`);
  });

  test('keys play, step and jump', async () => {
    await ed.keys(' ');
    near(await speed(), 1, 0.12);
    await ed.keys(' ');
    assert.equal(await ed.state('player.state.get().playing'), false);
    const stopped = await ed.time();
    await sleep(200);
    assert.equal(await ed.time(), stopped);
    await ed.keys('Home');
    await ed.keys('ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowLeft');
    near(await ed.time(), 2 / 30, 0.004);
    await ed.keys('End');
    assert.ok(await ed.time() > 5.9);
    await ed.keys('Home', 'l', 'l');
    near(await speed(), 2, 0.24);
    assert.equal(await ed.state('player.state.get().rate'), 2);
    await ed.keys('k');
    const fast = await ed.time();
    await ed.keys('j');
    await sleep(400);
    await ed.keys('k');
    assert.ok(await ed.time() < fast);
  });

  test('after trouble with the sound device the sound comes back by itself', async () => {
    type Sounding = { kerf: { player: { audioContext: AudioContext; levels: () => { l: number } } }; before?: AudioContext };
    await ed.keys(' ');
    await ed.page.waitForFunction(() => (window as never as Sounding).kerf.player.levels().l > 0.001);
    await ed.page.evaluate(() => {
      const w = window as never as Sounding;
      w.before = w.kerf.player.audioContext;
      w.before.dispatchEvent(new Event('error'));
    });
    await ed.page.waitForFunction(() => {
      const { kerf: { player }, before } = window as never as Sounding;
      return player.audioContext !== before && player.audioContext.state === 'running' && before!.state === 'closed' && player.levels().l > 0.001;
    });
    near(await speed(), 1, 0.12);
    await ed.keys(' ');
  });

  test('a part of a file is chosen before it is added', async () => {
    await ed.page.click('.card.media:has-text("landscape") .pic');
    await ed.page.waitForSelector('.sourcebar');
    await ed.page.waitForFunction(() => (window as never as { kerf: { player: { duration: number } } }).kerf.player.duration > 11);
    await ed.seek(3);
    await ed.keys('i');
    await ed.seek(5);
    await ed.keys('o');
    await ed.page.click('.sourcebar button:has-text("Add to the end")');
    const p = await ed.until('added', (q) => q.clips.length === 2);
    const added = p.clips.find((c) => c.id !== 'c')!;
    near(added.in, 3, 0.05);
    near(added.out, 5, 0.09);
    near(added.start, 6, 0.01);
    await ed.keys('Escape');
    await ed.page.waitForSelector('.sourcebar', { state: 'detached' });
  });

  test('a time can be typed', async () => {
    await ed.page.click('.timecode button');
    await ed.page.keyboard.type('4.5');
    await ed.keys('Enter');
    near(await ed.time(), 4.5, 0.04);
  });
});

describe('a video the server has not prepared yet', () => {
  /** The number in the picture that can be seen now. */
  const seen = async (): Promise<number | null> => {
    const [picture] = (await grayFrames(await ed.page.locator('.viewer .stage').screenshot(), 480, 270)).frames;
    return readCode(picture, 480, 270);
  };
  const waitFor = async (what: string, good: (code: number | null) => boolean, ms = 8000): Promise<number> => {
    const end = Date.now() + ms;
    let code = await seen();
    while (!good(code)) {
      assert.ok(Date.now() < end, `Waited in vain for ${what}, the picture shows ${code}`);
      await sleep(40);
      code = await seen();
    }
    return code!;
  };
  const open = async (): Promise<void> => {
    const fresh = await app.upload('codedhd.mp4');
    const { id } = await app.create({ width: 1280, height: 720, clips: [clipOf(fresh.id, 'c', 0, 0, 8)] });
    await ed.go(`/?project=${id}`);
  };

  test('shows the exact picture after a jump', async () => {
    await open();
    for (const frame of [187, 31, 220, 100]) {
      await ed.seek(frame / 30);
      await waitFor(`picture ${frame}`, (code) => code === frame);
    }
  });

  test('keeps showing pictures while the playhead is dragged', async () => {
    await open();
    const { y, height } = await ed.box('.tl-ruler');
    const to = async (time: number, steps: number): Promise<void> => ed.page.mouse.move(await ed.xOf(time), y + height / 2, { steps });
    await to(0.5, 1);
    await ed.page.mouse.down();
    for (const time of [2.5, 6.8, 4.1, 1.2]) {
      await to(time, 12);
      // Something from near the pointer first, and the exact picture as soon as the pointer rests.
      await waitFor(`a picture from about ${time} s`, (code) => code !== null && Math.abs(code / 30 - time) < 1.1, 3000);
      const frame = Math.round(await ed.time() * 30);
      await waitFor(`picture ${frame}`, (code) => code === frame);
    }
    await ed.page.mouse.up();
  });
});

function xy(p: { x: number; y: number }): [number, number] { return [p.x, p.y]; }
function middle(b: Rect): { x: number; y: number } { return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }
