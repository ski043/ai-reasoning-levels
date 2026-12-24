// Direct manipulation on the picture, with a real mouse and a real keyboard.
import { afterAll, beforeAll, describe, it, type ExpectStatic } from 'vitest';
import type { Clip, Overlay, Title } from '../src/shared/types';
import { startBench, type Bench } from './app/browser';
import { fixtures } from './fixtures.mjs';
import { openStage, type At } from './viewer/stage';

const files = fixtures(['photo.jpg']);
let bench: Bench, photoId = '';
beforeAll(async () => {
  bench = await startBench('viewer');
  photoId = (await bench.api.upload(`${files}photo.jpg`)).id;
});
afterAll(() => bench?.close());

/** Patient enough for a computer that is busy with other tests. */
const soon = <T>(expect: ExpectStatic, look: () => T) => expect.poll(look, { timeout: 20_000 });
const Mod = process.platform === 'darwin' ? 'Meta' : 'Control';
const clip = (id: string, o: Partial<Clip> = {}): Clip => ({ id, mediaId: photoId, start: 0, in: 0, out: 8, volume: 1, fadeIn: 0, fadeOut: 0, ...o });
const title = (id: string, o: Partial<Title> = {}): Title => ({ id, text: 'Hello world', start: 0, end: 8, x: 0.5, y: 0.5, size: 0.12, color: '#ffffff', track: 2, ...o });
const shape = (id: string, o: Partial<Overlay> = {}): Overlay => ({ ...clip(id), mediaId: undefined, kind: 'shape', track: 1, x: 0.25, y: 0.25, shape: { type: 'rect', w: 0.2, h: 0.2, fill: '#ff0000' }, ...o } as Overlay);
const by = (a: At, x: number, y: number): At => ({ x: a.x + x, y: a.y + y });

describe.concurrent('on the picture', () => {
  it('selects what is on top, moves it onto the middle, and not without a reason', async ({ expect }) => {
    const v = await openStage(bench, { clips: [clip('c')], overlays: [shape('s')] }), s = await v.one('s');
    await v.page.mouse.click(s.at.x, s.at.y);
    await soon(expect, v.selected).toEqual(['s']);
    // Three pixels beside the middle: it sticks.
    const middle = (await v.one('c')).at;
    await v.drag(s.at, by(middle, 3, -3));
    expect(await v.item<Overlay>('s')).toMatchObject({ x: 0.5, y: 0.5 });
    // Not with the key held.
    await v.drag(middle, by(middle, 3, 0), { keys: [Mod] });
    expect((await v.one('s')).box.cx).toBeCloseTo(960 + 3 / s.k, 0);
    // Escape puts it back and is not a step.
    await v.drag(middle, by(middle, 90, 40), { before: () => v.page.keyboard.press('Escape') });
    expect((await v.one('s')).box.cy).toBeCloseTo(540, 1);
    expect(await v.steps()).toEqual(['Move shape', 'Move shape']);
    // Next to it lies the clip, and nothing next to that.
    await v.page.mouse.click(middle.x - 200, middle.y);
    await soon(expect, v.selected).toEqual(['c']);
    expect(v.problems).toEqual([]);
  });

  it('sizes and turns in a portrait project, also when turned already', async ({ expect }) => {
    const v = await openStage(bench, { width: 1080, height: 1920, clips: [clip('c', { fit: 'cover' })], titles: [title('t', { size: 0.05, y: 0.3, rotation: 30 })], overlays: [shape('s', { x: 0.5, y: 0.7 })] });
    const t = await v.one('t');
    await v.page.mouse.click(t.at.x, t.at.y);
    let g = await v.grips();
    await v.drag(g.se, { x: t.at.x + (g.se.x - t.at.x) * 1.5, y: t.at.y + (g.se.y - t.at.y) * 1.5 }, { keys: [Mod] });
    const big = await v.one('t');
    expect((await v.item<Title>('t')).size).toBeCloseTo(0.075, 2);
    expect(big.box.w / t.box.w).toBeCloseTo(1.5, 1);
    expect(big.at.x).toBeCloseTo(t.at.x, 0);
    g = await v.grips();
    await v.drag(g.rotate, by(t.at, 120, 2), { keys: ['Shift'] });
    expect((await v.item<Title>('t')).rotation).toBe(90);

    const s = await v.one('s');
    await v.page.mouse.click(s.at.x, s.at.y);
    g = await v.grips();
    await v.drag(g.e, by(g.e, 30, 0), { keys: [Mod] });
    const wide = await v.one('s'), left = (b: typeof s) => b.box.cx - b.box.w / 2;
    expect(wide.box.w).toBeCloseTo(s.box.w + 30 / s.k, 0);
    expect(left(wide)).toBeCloseTo(left(s), 0);
    expect(await v.steps()).toEqual(['Resize title', 'Rotate title', 'Resize shape']);
  });

  it('stays exact when the picture is enlarged and moved', async ({ expect }) => {
    const v = await openStage(bench, { clips: [clip('c')], overlays: [shape('s', { x: 0.5, y: 0.5 })] }), { page } = v, before = await v.one('s');
    await page.mouse.click(before.at.x, before.at.y);
    // The wheel keeps what is under the pointer.
    await page.mouse.move(before.at.x + 20, before.at.y + 10);
    await page.keyboard.down(Mod);
    for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -120);
    await page.keyboard.up(Mod);
    await soon(expect, v.zoom).toBeGreaterThan(0.5);
    const near = await v.one('s');
    expect((near.at.x - before.at.x - 20) / near.k).toBeCloseTo(-20 / before.k, -1);
    // Space moves the picture, and does not play.
    await page.keyboard.down('Space');
    await v.drag(near.at, by(near.at, -60, 30));
    await page.keyboard.up('Space');
    const moved = await v.one('s');
    expect([moved.at.x - near.at.x, moved.at.y - near.at.y].map(Math.round)).toEqual([-60, 30]);
    // The grip is where the corner is drawn.
    const g = await v.grips();
    expect(g.nw.x).toBeCloseTo(moved.at.x - (moved.box.w / 2) * moved.k, 0);
    await v.drag(g.nw, by(g.nw, -20, -20), { keys: [Mod] });
    const grown = await v.one('s');
    expect(grown.box.w).toBeCloseTo(moved.box.w + 40 / moved.k, 0);
    await page.keyboard.press('Shift+1');
    await soon(expect, async () => (await v.one('s')).k).toBeCloseTo(before.k, 5);
  });

  it('moves several things, and by single pixels with the arrow keys', async ({ expect }) => {
    const v = await openStage(bench, { clips: [clip('c')], overlays: [shape('a'), shape('b', { x: 0.75, y: 0.7, track: 2 })] }), a = await v.one('a'), b = await v.one('b');
    await v.page.mouse.click(a.at.x, a.at.y);
    await v.page.keyboard.down(Mod);
    await v.page.mouse.click(b.at.x, b.at.y);
    await v.page.keyboard.up(Mod);
    await soon(expect, v.selected).toEqual(['a', 'b']);
    for (const key of ['ArrowRight', 'ArrowRight', 'Shift+ArrowDown']) await v.page.keyboard.press(key);
    const after = [await v.one('a'), await v.one('b')];
    expect(after.map((x) => Math.round(x.box.cx))).toEqual([482, 1442]);
    expect(after.map((x) => Math.round(x.box.cy))).toEqual([280, 766]);
    // Several presses in a row are one step.
    expect((await v.steps()).length).toBe(1);
  });

  it('writes a title on the picture as one step, and an empty one is gone', async ({ expect }) => {
    const v = await openStage(bench, { clips: [clip('c')], titles: [title('t')] }), { page } = v, t = await v.one('t');
    await page.mouse.dblclick(t.at.x, t.at.y);
    await soon(expect, v.mode).toBe('text');
    await page.keyboard.press('End');
    await page.keyboard.type(' again');
    await page.keyboard.press('Enter');
    await page.keyboard.type('and more');
    expect((await v.item<Title>('t')).text).toBe('Hello world again\nand more');
    // A bar with the most used settings stands beside the text, not on it.
    const bar = (await page.getByRole('toolbar', { name: 'Look of the title' }).boundingBox())!, now = await v.one('t');
    expect(bar.y >= now.at.y + (now.box.h / 2) * now.k || bar.y + bar.height <= now.at.y - (now.box.h / 2) * now.k).toBe(true);
    await page.keyboard.press('Escape');
    await soon(expect, v.mode).toBe('select');
    expect(await v.steps()).toEqual(['Edit text']);
    await page.keyboard.press(`${Mod}+z`);
    expect((await v.item<Title>('t')).text).toBe('Hello world');

    await page.keyboard.press('Escape');
    await page.keyboard.press('t');
    await soon(expect, v.mode).toBe('text');
    await page.keyboard.type('Fresh');
    await page.keyboard.press('Escape');
    expect((await v.project()).titles.map((x) => x.text)).toEqual(['Hello world', 'Fresh']);
    expect((await v.steps()).length).toBe(1);

    await page.keyboard.press('Enter');
    await soon(expect, v.mode).toBe('text');
    await page.keyboard.press(`${Mod}+a`);
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Escape');
    expect((await v.project()).titles.length).toBe(1);
    await page.keyboard.press(`${Mod}+z`);
    expect((await v.project()).titles.map((x) => x.text)).toEqual(['Hello world', 'Fresh']);
  });

  it('takes the wrap width of a title from its sides', async ({ expect }) => {
    const v = await openStage(bench, { clips: [clip('c')], titles: [title('t', { align: 'left', text: 'Hello wide world' })] }), t = await v.one('t');
    await v.page.mouse.click(t.at.x, t.at.y);
    const g = await v.grips(), left = (x: typeof t) => x.box.cx - x.box.w / 2;
    await v.drag(g.e, by(g.e, -t.box.w * t.k * 0.3, 0));
    const next = await v.one('t');
    expect(next.box.h).toBeGreaterThan(t.box.h * 1.5);
    expect(left(next)).toBeCloseTo(left(t), 0);
    // Words are never broken.
    const again = await v.grips();
    await v.drag(again.e, by(again.e, -next.box.w * next.k, 0));
    expect((await v.one('t')).box.h).toBeLessThan(t.box.h * 3.2);
  });

  it('cuts a picture, and Escape leaves it as it was', async ({ expect }) => {
    const v = await openStage(bench, { clips: [clip('c')], overlays: [{ ...clip('o'), kind: 'media', track: 1, x: 0.4, y: 0.5, scale: 0.5 }] }), { page } = v, o = await v.one('o');
    await page.mouse.dblclick(o.at.x, o.at.y);
    await soon(expect, v.mode).toBe('crop');
    let g = await v.cropGrips();
    const width = g.e.x - g.w.x;
    await v.drag(g.e, by(g.e, -width / 4, 0));
    await page.keyboard.press('Escape');
    expect([await v.mode(), (await v.item<Overlay>('o')).crop, await v.steps()]).toEqual(['select', undefined, []]);
    await page.keyboard.press('Enter');
    await soon(expect, v.mode).toBe('crop');
    g = await v.cropGrips();
    await v.drag(g.e, by(g.e, -width / 4, 0));
    await page.keyboard.press('Enter');
    const cut = await v.item<Overlay>('o'), after = await v.one('o');
    expect(cut.crop!.r).toBeCloseTo(0.25, 1);
    // What is left stays where it was.
    expect(after.box.cx - after.box.w / 2).toBeCloseTo(o.box.cx - o.box.w / 2, 0);
    expect(after.box.h).toBeCloseTo(o.box.h, 0);
    expect(await v.steps()).toEqual(['Crop']);
  });

  it('sets a keyframe when something animated is moved, and moves the points of its path', async ({ expect }) => {
    const path = { x: [{ t: 0, v: 0.2 }, { t: 4, v: 0.8 }], y: [{ t: 0, v: 0.3 }, { t: 4, v: 0.3 }] };
    const v = await openStage(bench, { clips: [clip('c')], overlays: [shape('s', { keyframes: path })] });
    await v.seek(2);
    await soon(expect, async () => Math.round((await v.one('s')).box.cx)).toBe(960);
    const s = await v.one('s');
    await v.page.mouse.click(s.at.x, s.at.y);
    await v.drag(s.at, by(s.at, 0, 60), { keys: [Mod] });
    const y = (await v.item<Overlay>('s')).keyframes!.y!;
    expect(y.map((k) => k.t)).toEqual([0, 2, 4]);
    expect(y[1].v).toBeCloseTo(0.3 + 60 / s.k / 1080, 2);
    const end = by(s.at, 0.3 * 1920 * s.k, 0);
    await v.drag(end, by(end, -30, 40), { keys: [Mod] });
    const now = (await v.item<Overlay>('s')).keyframes!;
    expect(now.y![2].v).toBeCloseTo(0.3 + 40 / s.k / 1080, 2);
    expect(now.x![now.x!.length - 1].v).toBeCloseTo(0.8 - 30 / s.k / 1920, 2);
  });

  it('gives masks their own grips and picks colours', async ({ expect }) => {
    const v = await openStage(bench, { clips: [clip('c', { mask: { type: 'rect', x: 0.5, y: 0.5, w: 0.5, h: 0.5, rotation: 0, feather: 0 } })], overlays: [shape('s', { x: 0.1, y: 0.1 })] }), { page } = v, c = await v.one('c');
    await page.mouse.click(c.at.x, c.at.y);
    await v.tell('edit-mask', "{ id: 'c' }");
    const g = await v.grips();
    expect(g.e.x).toBeCloseTo(c.at.x + (c.box.w / 4) * c.k, 0);
    await v.drag(g.e, by(g.e, 40, 0), { keys: [Mod] });
    expect((await v.item<Clip>('c')).mask!.w).toBeGreaterThan(0.52);
    await v.tell('edit-mask', '{ id: null }');

    await page.evaluate("window.dispatchEvent(new CustomEvent('rushes:pick-colour', { detail: { label: 'Pick something', onPick: (hex) => { window.picked = hex; } } }))");
    await page.getByText('Pick something').waitFor();
    const s = await v.one('s');
    await page.mouse.move(s.at.x, s.at.y);
    await page.getByText('#ff0000').waitFor();
    await page.mouse.click(s.at.x, s.at.y);
    expect(await page.evaluate('window.picked')).toBe('#ff0000');
    await soon(expect, v.mode).toBe('select');
    expect((await v.steps()).length).toBe(1);
  });

  it('offers what fits in the menu, and takes a title from the library where it is dropped', async ({ expect }) => {
    const v = await openStage(bench, { clips: [clip('c')], overlays: [shape('s')] }), { page } = v, s = await v.one('s');
    await page.mouse.click(s.at.x, s.at.y, { button: 'right' });
    await page.getByRole('menuitem', { name: /^Delete/ }).click();
    await soon(expect, async () => (await v.project()).overlays?.length ?? 0).toBe(0);

    await page.getByRole('tab', { name: 'Titles' }).or(page.getByRole('button', { name: 'Titles', exact: true })).first().click();
    const card = (await page.locator('[draggable=true]').first().boundingBox())!, to = by((await v.one('c')).at, 80, -50);
    await v.drag({ x: card.x + card.width / 2, y: card.y + card.height / 2 }, to);
    await soon(expect, async () => (await v.project()).titles.length).toBe(1);
    const t = (await v.project()).titles[0], c = await v.one('c');
    expect(t.x).toBeCloseTo(0.5 + 80 / c.k / 1920, 1);
    expect(t.y).toBeCloseTo(0.5 - 50 / c.k / 1080, 1);
    expect((await v.steps()).length).toBe(2);
  });
});

describe.concurrent('whose keys are these', () => {
  it('arrow keys nudge only after a click in the picture, and step frames after a click anywhere else', async ({ expect }) => {
    const v = await openStage(bench, { clips: [clip('c')], overlays: [shape('a')] }), { page } = v, a = await v.one('a');
    await page.mouse.click(a.at.x, a.at.y);
    await page.keyboard.press('ArrowRight');
    expect([(await v.steps()).length, await v.frame()]).toEqual([1, 0]);
    // The picture lets go as soon as something outside of it is clicked, also when that takes no focus.
    await page.locator('[data-item-id="c"]').click({ position: { x: 60, y: 12 } });
    const from = await v.frame();
    await page.keyboard.press('ArrowRight');
    await soon(expect, v.frame).toBe(from + 1);
    expect((await v.steps()).length).toBe(1);
    // A clicked tile of the library does not keep the keys either.
    await page.getByRole('tab', { name: 'Shapes' }).or(page.getByRole('button', { name: 'Shapes', exact: true })).first().click();
    await page.getByRole('button', { name: 'Circle', exact: true }).first().click();
    const steps = (await v.steps()).length;
    await page.keyboard.press('ArrowRight');
    await soon(expect, v.frame).toBe(from + 2);
    await page.keyboard.press(' ');
    await soon(expect, v.frame).toBeGreaterThan(from + 4);
    await page.keyboard.press(' ');
    expect((await v.steps()).length).toBe(steps);
  });

  it('undo in an empty text goes to the project, and writing gives the keys back', async ({ expect }) => {
    const v = await openStage(bench, { clips: [clip('c')] }), { page } = v;
    await page.keyboard.press('t');
    await soon(expect, v.mode).toBe('text');
    await page.keyboard.press(`${Mod}+z`);
    await soon(expect, async () => (await v.project()).titles.length).toBe(0);
    await soon(expect, v.mode).toBe('select');
    await page.keyboard.press('t');
    await soon(expect, v.mode).toBe('text');
    await page.keyboard.type('Hi');
    await page.keyboard.press('Escape');
    const from = await v.frame(), steps = (await v.steps()).length;
    await page.keyboard.press('ArrowRight');
    await soon(expect, v.frame).toBe(from + 1);
    expect((await v.steps()).length).toBe(steps);
  });

  it('undo takes back what was typed in one go, and then the title', async ({ expect }) => {
    const v = await openStage(bench, { clips: [clip('c')] }), { page } = v, text = async () => (await v.project()).titles[0]?.text;
    await page.keyboard.press('t');
    await soon(expect, v.mode).toBe('text');
    const sample = await text();
    await page.keyboard.type('Hello world', { delay: 15 });
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.type('mo', { delay: 15 });
    expect(await text()).toBe('Hello worlmod');
    await page.keyboard.press(`${Mod}+z`);
    expect(await text()).toBe('Hello world');
    await page.keyboard.press(`${Mod}+z`);
    expect(await text()).toBe(sample);
    await page.keyboard.press(`${Mod}+Shift+z`);
    expect(await text()).toBe('Hello world');
    await page.keyboard.press(`${Mod}+z`);
    // All of it is marked again, as before the first letter.
    await page.keyboard.type('Moin');
    expect(await text()).toBe('Moin');
    await page.keyboard.press(`${Mod}+z`);
    await page.keyboard.press(`${Mod}+z`);
    await soon(expect, async () => (await v.project()).titles.length).toBe(0);
    // The field is gone, and what was typed is not.
    await page.keyboard.press(`${Mod}+Shift+z`);
    await soon(expect, text).toBe(sample);
    await page.keyboard.press(`${Mod}+Shift+z`);
    await soon(expect, text).toBe('Moin');
  });

  it('a double click on a sample text marks all of it', async ({ expect }) => {
    const v = await openStage(bench, { clips: [clip('c')], titles: [title('t', { text: 'Your text' })] }), { page } = v, t = await v.one('t');
    await page.mouse.dblclick(t.at.x, t.at.y);
    await soon(expect, v.mode).toBe('text');
    await page.keyboard.type('Mine');
    expect((await v.item<Title>('t')).text).toBe('Mine');
  });
});

describe.concurrent('what is worked on', () => {
  it('is shown whole in its entrance until the playhead moves, and the project knows nothing of it', async ({ expect }) => {
    const fade = { type: 'fade', duration: 2 }, red = shape('a', { x: 0.5, y: 0.5, animIn: fade }), v = await openStage(bench, { overlays: [red] }), { page } = v, a = await v.one('a');
    const middle = () => page.evaluate<number>("(async () => { const { player } = await import('/engine/player.ts'); await player.settled(); const { samplePicture } = await import('/viewer/picture.ts'), d = samplePicture(64).data; return d[4 * (18 * 64 + 32)]; })()");
    await soon(expect, middle).toBeLessThan(20);
    await v.drag(a.at, by(a.at, 0, 6));
    await soon(expect, middle).toBeGreaterThan(200);
    expect((await v.item<Overlay>('a')).animIn).toEqual(fade);
    await page.mouse.click(5, 500);
    await v.seek(0.1);
    await soon(expect, middle).toBeLessThan(60);
  });

  it('a sticker has corners but no sides, and no bar for text', async ({ expect }) => {
    const v = await openStage(bench, { clips: [clip('c')], titles: [title('s', { text: '\u{1F601}', size: 0.3 })] }), { page } = v, s = await v.one('s');
    await page.mouse.click(s.at.x, s.at.y);
    await soon(expect, v.selected).toEqual(['s']);
    await soon(expect, async () => Object.keys(await v.grips()).sort()).toEqual(['ne', 'nw', 'rotate', 'se', 'sw']);
    expect(await page.getByRole('toolbar', { name: 'Look of the title' }).count()).toBe(0);
  });
});

describe.concurrent('around the picture', () => {
  it('invites to start, in any format', async ({ expect }) => {
    const v = await openStage(bench, {}), { page } = v;
    await page.getByRole('button', { name: /^9:16/ }).click();
    await soon(expect, async () => { const p = await v.project(); return [p.width, p.height]; }).toEqual([1080, 1920]);
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('group', { name: 'Size of the video' }).locator('..').getByRole('button', { name: /^Import/ }).click();
    // Files of other projects are not offered here, only what came into this one.
    expect(await page.getByRole('button', { name: /on the timeline$/ }).count()).toBe(0);
    await (await chooser).setFiles(`${files}photo.jpg`);
    await page.getByRole('button', { name: 'Put it on the timeline' }).click();
    await soon(expect, async () => (await v.project()).clips.length).toBe(1);
    await soon(expect, () => page.getByRole('group', { name: 'Size of the video' }).count()).toBe(0);
  });

  it('shows the time while playing and goes to a typed one', async ({ expect }) => {
    const v = await openStage(bench, { clips: [clip('c')] }), { page } = v, bar = page.getByRole('group', { name: 'Playback' }), time = bar.getByLabel('Position of the playhead');
    await time.click();
    await page.keyboard.press(`${Mod}+a`);
    await page.keyboard.type('0:00:02:10');
    await page.keyboard.press('Enter');
    await soon(expect, v.frame).toBe(70);
    expect(await time.textContent()).toBe('00:00:02:10');
    await bar.getByRole('button', { name: 'One frame forward' }).click();
    await soon(expect, () => time.textContent()).toBe('00:00:02:11');
    await bar.getByRole('button', { name: 'Play', exact: true }).click();
    await soon(expect, v.frame).toBeGreaterThan(90);
    await bar.getByRole('button', { name: 'Pause', exact: true }).click();
    await soon(expect, async () => Number((await time.textContent())!.split(':')[2]) >= 3).toBe(true);
    expect(await v.steps()).toEqual([]);
  });

  it('compares only while the key is held, and saves nothing', async ({ expect }) => {
    const v = await openStage(bench, { clips: [clip('c', { look: { id: 'noir', amount: 1 } })] }), look = async () => (await v.item<Clip>('c')).look?.id, c = await v.one('c');
    await v.page.mouse.click(c.at.x, c.at.y);
    await v.page.keyboard.down('y');
    await soon(expect, look).toBeUndefined();
    await v.page.keyboard.up('y');
    await soon(expect, look).toBe('noir');
    expect(await v.steps()).toEqual([]);
  });

  it('fills the screen and comes back', async ({ expect }) => {
    const { page } = await openStage(bench, { clips: [clip('c')] });
    await page.keyboard.press('f');
    // Measured together, because the window itself gets larger, too.
    const wide = async () => page.evaluate("Math.round(document.querySelector('[data-stage]').getBoundingClientRect().width) === innerWidth");
    await soon(expect, wide).toBe(true);
    await page.keyboard.press('f');
    await soon(expect, wide).toBe(false);
  });
});
