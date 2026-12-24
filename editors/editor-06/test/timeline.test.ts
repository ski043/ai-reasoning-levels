// The timeline in a real browser: every kind of drag with a real mouse, and one undo step for each.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, it, type ExpectStatic } from 'vitest';
import { dir as files } from './fixtures.mjs';
import { Editor, example, PPS, startWorld, type Where, type World } from './timeline/page';

let w: World;
beforeAll(async () => {
  w = await startWorld();
  // The first visit bundles the packages.
  await (await Editor.open(w)).close();
});
afterAll(async () => { await w?.stop(); });

/** What a drag does: the changed items, one step with this name, and all as before after undo. */
async function changes(expect: ExpectStatic, e: Editor, label: string, act: () => Promise<unknown>, want: Record<string, string>): Promise<void> {
  const before = await e.items(), { steps } = await e.editor();
  await act();
  const now = await e.items(), idOf = (x: string) => x.split(' ')[0], old = new Set(before.map(idOf));
  const changed = Object.fromEntries(now.filter((x) => !before.includes(x)).map((x) => [old.has(idOf(x)) ? idOf(x) : 'new', x.slice(idOf(x).length + 1)]));
  const after = await e.editor(), any = Object.keys(want).length > 0;
  expect.soft(changed, label).toEqual(want);
  if (any) expect.soft(after.label).toBe(label);
  expect.soft(after.dragging).toBe(false);
  if (any) expect.soft(await e.undone(before, steps), `${label}: undo`).toEqual({ steps: 1, same: true });
  else expect.soft(after.steps, `${label}: no step`).toBe(steps);
}
const px = (seconds: number) => seconds * PPS;
const setUi = (e: Editor, ui: { magnet?: boolean; snapping?: boolean }) => e.page.evaluate((u) => R.setUi(u), ui);
const box = async (e: Editor, selector: string) => (await e.page.locator(selector).first().boundingBox())!;

describe.concurrent('timeline', () => {
  it('moves items with the magnet: a new order, other tracks, new tracks, copies', async ({ expect }) => {
    const e = await Editor.open(w);
    let held: string[] = [];
    await changes(expect, e, 'Move clip', async () => e.drag(await e.at('c', 0.5, 0.4), px(-6), 0, { before: async () => { held = await e.items(['a', 'b', 'c', 'd']); } }),
      { c: '0-3 [1-4]', a: '3-7 [1-5]', b: '7-10 [1-4]', t: '4-6 v2', o: '7.5-10.5 v1 [1-4]', u: '1.2-3 v2', music: '3-15 a1 [0-12]', voice: '8-15 a2 [0-7]' });
    // The new order was there before the button was released.
    expect(held).toEqual(['c 0-3 [1-4]', 'a 3-7 [1-5]', 'b 7-10 [1-4]', 'd 10-14 [6-10]']);
    // Lifted off the main track, the gap closes.
    await changes(expect, e, 'Move clip', async () => { const from = await e.at('b', 0.5, 0.4), to = await e.lane('v2', 13); await e.drag(from, to.x - from.x, to.y - from.y); }, { b: '11.5-14.5 v2 [1-4]', c: '4-7 [1-4]', d: '7-11 [6-10]', u: '5.2-7 v2', shape: '8-10 v1 [0-2]' });
    // From above into the main track: others make room.
    await changes(expect, e, 'Move picture', async () => { const from = await e.at('o', 0.5, 0.6), to = await e.lane('main', 7.2); await e.drag(from, to.x - from.x, to.y - from.y); }, { o: '7-10 [1-4]', c: '10-13 [1-4]', d: '13-17 [6-10]', u: '11.2-13 v2', shape: '14-16 v1 [0-2]' });
    // Beyond the highest and the lowest track.
    await changes(expect, e, 'Move title', async () => e.drag(await e.at('t'), px(3), -30), { t: '4-6 v3' });
    await changes(expect, e, 'Move sound', async () => { const from = await e.at('voice', 0.5, 6), last = await e.lane('a2', 9); await e.drag(from, px(2), last.y + 34 - from.y); }, { voice: '7-14 a3 [0-7]' });
    // A sound over the pictures is told where it belongs and stays on its track.
    let words = '';
    await e.drag(await e.at('voice', 0.5, 6), 0, -160, { before: async () => { words = await e.bubble(); await e.page.keyboard.press('Escape'); } });
    expect(words).toBe('Sounds go below the main track');
    await changes(expect, e, 'Copy title', async () => e.drag(await e.at('t'), px(4), 0, { hold: ['Alt'] }), { new: '5-7 v2' });
    await changes(expect, e, 'Copy clip', async () => e.drag(await e.at('b', 0.5, 0.4), px(5), 0, { hold: ['Alt'] }), { new: '10-13 [1-4]', d: '13-17 [6-10]', shape: '14-16 v1 [0-2]' });
    await e.close();
  });

  it('moves items freely: snapping, the key that turns it off, no magnet, bumping into neighbours, Escape', async ({ expect }) => {
    const e = await Editor.open(w);
    let line: number | null = null;
    const look = { before: async () => { line = await e.snapLine(); } };
    // 4.88 s is six pixels from the edge at 5 s; the start of the voice is there.
    await changes(expect, e, 'Move title', async () => e.drag(await e.at('t'), px(3.88), 0, look), { t: '5-7 v2' });
    expect(line).toBe(5);
    await changes(expect, e, 'Move title', async () => e.drag(await e.at('t'), px(3.9), 0, { ...look, hold: ['ControlOrMeta'] }), { t: '4.9-6.9 v2' });
    expect(line).toBeNull();
    await setUi(e, { snapping: false });
    await changes(expect, e, 'Move title', async () => e.drag(await e.at('t'), px(3.9)), { t: '4.9-6.9 v2' });
    // A few pixels over the shape: it stops there. Further onto it: a track where there is room, at the same time.
    await changes(expect, e, 'Move picture', async () => e.drag(await e.at('o', 0.5, 0.6), px(3.7)), { o: '8-11 v1 [1-4]' });
    await changes(expect, e, 'Move picture', async () => e.drag(await e.at('o', 0.5, 0.6), px(4.5)), { o: '9-12 v3 [1-4]' });
    await changes(expect, e, 'Move picture', async () => e.drag(await e.at('o', 0.5, 0.6), px(6.5)), { o: '11-14 v2 [1-4]' });
    await setUi(e, { magnet: false });
    await changes(expect, e, 'Move clip', async () => e.drag(await e.at('d', 0.5, 0.4), px(3)), { d: '13-17 [6-10]' });
    await setUi(e, { magnet: false });
    // Onto others it takes their place.
    await changes(expect, e, 'Move clip', async () => e.drag(await e.at('d', 0.6, 0.4), px(-1.5)), { d: '8.5-12.5 [6-10]', c: '7-8.5 [1-2.5]' });
    await changes(expect, e, 'Move clip', async () => e.drag(await e.at('d', 0.5, 0.4), px(3), 0, { before: () => e.page.keyboard.press('Escape') }), {});
    await e.close();
  });

  it('moves several items together and those that are linked', async ({ expect }) => {
    const e = await Editor.open(w);
    await e.click(await e.at('t'));
    await e.click(await e.at('shape', 0.5, 0.5), { hold: ['Shift'] });
    expect((await e.editor()).selected).toEqual(['t', 'shape']);
    await changes(expect, e, 'Move 2 items', async () => e.drag(await e.at('t'), px(1)), { t: '2-4 v2', shape: '12-14 v1 [0-2]' });
    await e.click(await e.at('t'));
    await e.click(await e.at('u'), { hold: ['ControlOrMeta'] });
    await e.page.evaluate(() => R.commit('Link', (p) => ({ ...p, titles: p.titles.map((t) => ({ ...t, group: 'g' })) })));
    await e.click(await e.lane('v2', 6));
    await e.click(await e.at('u'));
    expect((await e.editor()).selected.sort()).toEqual(['t', 'u']);
    await changes(expect, e, 'Move 2 items', async () => e.drag(await e.at('u'), px(2.5)), { t: '3.5-5.5 v2', u: '10.7-12.5 v2' });
    await e.close();
  });

  it('trims edges, rolls cuts, slips the content, and shows the frame', async ({ expect }) => {
    const e = await Editor.open(w), video = () => e.page.evaluate(() => R.player.state.frame);
    let words = '', seen = 0;
    const look = { before: async () => { words = await e.bubble(); seen = await video(); } };
    // With the magnet the rest follows. y = 0.4 lies between the fade handle and the volume line.
    await changes(expect, e, 'Trim end', async () => e.drag(await e.at('b', -5, 0.42), px(-1.5), 0, look), { b: '4-5.5 [1-2.5]', c: '5.5-8.5 [1-4]', d: '8.5-12.5 [6-10]', u: '6.7-8.5 v2', shape: '9.5-11.5 v1 [0-2]' });
    expect(words).toBe('1s 15f −1s 15f');
    expect(seen).toBe(5.5 * 30 - 1);
    expect(await video()).toBe(0);
    await changes(expect, e, 'Trim start', async () => e.drag(await e.at('b', 5, 0.42), px(1), 0, look), { b: '4-6 [2-4]', c: '6-9 [1-4]', d: '9-13 [6-10]', u: '7.2-9 v2', shape: '10-12 v1 [0-2]', voice: '4-11 a2 [0-7]' });
    expect(words).toBe('2s −1s');
    expect(seen).toBe(4 * 30);
    // Not further than the file has pictures.
    await changes(expect, e, 'Trim end', async () => e.drag(await e.at('b', -5, 0.42), px(4)), { b: '4-8 [1-5]', c: '8-11 [1-4]', d: '11-15 [6-10]', u: '9.2-11 v2', shape: '12-14 v1 [0-2]' });
    await changes(expect, e, 'Trim end', async () => e.drag(await e.at('t', -4), px(1)), { t: '1-4 v2' });
    await changes(expect, e, 'Trim start', async () => e.drag(await e.at('music', 5, 0.35), px(2)), { music: '2-12 a1 [2-12]' });
    // The middle of the cut moves the cut: both clips change, nothing else does.
    const cut = await e.at('b', 0, 0.42);
    await changes(expect, e, 'Move cut', async () => e.drag(cut, px(-0.5)), { a: '0-3.5 [1-4.5]', b: '3.5-7 [0.5-4]' });
    await changes(expect, e, 'Slip', async () => e.drag(await e.at('a', 0.5, 0.42), px(-2), 0, { hold: ['Alt', 'ControlOrMeta'] }), { a: '0-4 [3-7]' });
    await setUi(e, { magnet: false });
    await changes(expect, e, 'Trim start', async () => e.drag(await e.at('b', 5, 0.42), px(1)), { b: '5-7 [2-4]' });
    await setUi(e, { magnet: false });
    await changes(expect, e, 'Trim end', async () => e.drag(await e.at('b', -5, 0.42), px(-1)), { b: '4-6 [1-3]' });
    await changes(expect, e, 'Trim end', async () => e.drag(await e.at('b', -5, 0.42), px(-1), 0, { before: () => e.page.keyboard.press('Escape') }), {});
    await e.close();
  });

  it('fades, volume, volume keyframes, transitions', async ({ expect }) => {
    const e = await Editor.open(w), { page } = e;
    const clip = (id: string) => page.evaluate((id) => { const p = R.getProject()!; return [...p.clips, ...p.audio].find((c) => c.id === id)!; }, id);
    await e.drag(await e.at('a', 13, 21), px(1) - 13);
    expect((await clip('a')).fadeIn).toBeCloseTo(1, 1);
    await e.drag(await e.at('a', -13, 21), 13 - px(0.5), 25);
    expect((await clip('a')).fadeOut).toBeCloseTo(0.5, 1);
    expect((await e.editor()).label).toBe('Change fade-out');
    /** On the volume line of an item: where the pointer says so. */
    const line = async (id: string, fx: number): Promise<Where> => {
      const top = await e.at(id, fx, 0);
      for (let y = 16; y < 74; y++) {
        await page.mouse.move(top.x, top.y + y);
        await page.waitForTimeout(25);
        if (await page.evaluate(() => document.querySelector<HTMLElement>('[data-timeline-scroller]')!.style.cursor) === 'ns-resize') return { x: top.x, y: top.y + y + 3 };
      }
      throw new Error('no volume line');
    };
    const at = await line('b', 0.3);
    let words = '';
    await e.drag(at, 0, 8, { before: async () => { words = await e.bubble(); } });
    const quiet = (await clip('b')).volume;
    expect(quiet).toBeLessThan(0.6);
    expect(quiet).toBeGreaterThan(0.02);
    expect(words).toMatch(/^−\d+\.\d dB · \d+ %$/);
    await e.undone(await e.items(), 0);
    // Alt-click adds dots, dragging one moves it, Delete removes it.
    const flat = await line('c', 0.3);
    await e.click(flat, { hold: ['Alt'] });
    await e.click({ x: flat.x + px(1), y: flat.y }, { hold: ['Alt'] });
    expect((await clip('c')).keyframes!.volume!.map((k) => [+k.t.toFixed(1), k.v])).toEqual([[0.9, 1], [1.9, 1]]);
    await e.drag({ x: flat.x + px(1), y: flat.y }, px(0.5), 10);
    const [, second] = (await clip('c')).keyframes!.volume!;
    expect(second.t).toBeCloseTo(2.4, 1);
    expect(second.v).toBeLessThan(0.6);
    await page.keyboard.press('Delete');
    expect((await clip('c')).keyframes!.volume).toHaveLength(1);
    expect((await e.project()).clips).toHaveLength(4);
    // Other keyframes are diamonds at the bottom edge.
    await page.evaluate(() => { R.commit('Keys', (p) => ({ ...p, clips: p.clips.map((c) => (c.id === 'b' ? { ...c, keyframes: { scale: [{ t: 0.5, v: 1 }, { t: 2, v: 2 }], opacity: [{ t: 2, v: 0.5 }] } } : c)) })); R.select(['b']); });
    const diamond = await box(e, '[data-key="2"]');
    await e.drag({ x: diamond.x + diamond.width / 2, y: diamond.y + diamond.height / 2 }, px(-0.6));
    expect((await clip('b')).keyframes!.scale!.map((k) => +k.t.toFixed(2))).toEqual([0.5, 1.4]);
    expect((await clip('b')).keyframes!.opacity![0].t).toBeCloseTo(1.4, 2);
    expect(await e.editor()).toMatchObject({ label: 'Move keyframes', keyframe: { itemId: 'b' } });
    // The tile of the transition.
    const tile = async () => (await box(e, '[data-transition="d"]'));
    const t = await tile();
    await e.drag({ x: t.x + t.width - 2, y: t.y + 20 }, px(0.4));
    expect((await clip('d') as { transition?: { duration: number } }).transition!.duration).toBeCloseTo(1.4, 1);
    expect((await e.editor()).transition).toBe('d');
    await page.keyboard.press('Delete');
    expect((await e.project()).clips.every((c) => !c.transition)).toBe(true);
    await e.close();
  });

  it('cuts with the blade and selects with a box', async ({ expect }) => {
    const e = await Editor.open(w), { page } = e;
    await page.keyboard.press('b');
    const at = { ...(await e.at('b', 0, 0.4)) };
    await page.mouse.move(at.x + px(1), at.y);
    await expect.poll(() => page.evaluate(() => document.querySelector<HTMLElement>('[class*="_bladeLine_"]')!.hidden)).toBe(false);
    await changes(expect, e, 'Split', () => e.click({ x: at.x + px(1), y: at.y }), { b: '4-5 [1-2]', new: '5-7 [2-4]' });
    expect((await e.editor()).selected).toEqual([]);
    const from = await e.lane('v1', 0.3), to = await e.at('b', 0.2, 0.3);
    await e.drag(from, to.x - from.x, to.y - from.y);
    expect((await e.editor()).selected.sort()).toEqual(['a', 'b', 'o']);
    // With Shift the box adds.
    const second = await e.lane('v1', 10.7);
    await e.drag(second, px(1), 5, { hold: ['Shift'] });
    expect((await e.editor()).selected.sort()).toEqual(['a', 'b', 'o', 'shape']);
    // A click on nothing deselects and puts the playhead there.
    await e.click(await e.lane('v1', 9));
    expect(await e.editor()).toMatchObject({ selected: [], frame: 270, steps: 0 });
    await e.close();
  });

  it('zooms around the pointer and the playhead, scrolls, scrubs, marks', async ({ expect }) => {
    const e = await Editor.open(w), { page } = e, timeAt = (x: number) => page.evaluate((x) => R.view.timeAt(x), x);
    const at = await e.lane('main', 9), x = Math.round(at.x);
    await page.mouse.move(x, at.y);
    const moment = await timeAt(x);
    await page.keyboard.down('Control');
    for (let i = 0; i < 12; i++) await page.mouse.wheel(0, -60);
    await e.settle();
    expect((await e.editor()).zoom).toBeGreaterThan(100);
    expect(Math.abs((await timeAt(x)) - moment) * (await e.editor()).zoom).toBeLessThan(1);
    for (let i = 0; i < 30; i++) await page.mouse.wheel(0, 40);
    await page.keyboard.up('Control');
    // The playhead stays where it is when the keyboard zooms.
    await e.zoom(PPS);
    await e.click(await e.ruler(8));
    const { frame } = await e.editor(), before = await page.evaluate(() => R.view.clientX(8));
    expect(frame).toBe(240);
    await page.keyboard.press('Equal');
    await e.settle();
    expect((await e.editor()).zoom).toBeGreaterThan(PPS);
    expect(Math.abs((await page.evaluate(() => R.view.clientX(8))) - before)).toBeLessThan(1);
    await page.keyboard.down('Shift');
    await page.mouse.wheel(0, 120);
    await page.keyboard.up('Shift');
    await expect.poll(async () => (await e.editor()).left).toBeGreaterThanOrEqual(120);
    await page.keyboard.press('Shift+Z');
    await e.settle();
    const end = await page.evaluate(() => R.view.xOf(14) / R.view.width);
    expect(end).toBeGreaterThan(0.9);
    expect(end).toBeLessThanOrEqual(1);
    // Scrubbing makes no step.
    await e.zoom(PPS);
    await e.drag(await e.ruler(3), px(4));
    expect(await e.editor()).toMatchObject({ frame: 210, steps: 0 });
    // In and out points can be dragged one by one and together.
    await page.evaluate(() => R.setRange({ start: 4, end: 8 }));
    const part = (name: string) => box(e, `[data-range-part="${name}"]`);
    const end1 = await part('end');
    await e.drag({ x: end1.x + 3, y: end1.y + 9 }, px(1.4));
    expect((await e.editor()).range).toEqual({ start: 4, end: 9.4 });
    const all = await part('all');
    await e.drag({ x: all.x + 60, y: all.y + 2 }, px(2.2));
    expect((await e.editor()).range).toEqual({ start: 6.2, end: expect.closeTo(11.6, 5) });
    // A click there means the playhead, as everywhere on the ruler, also on the handle that is easy to catch.
    for (const [t, y] of [[9, 3], [7.5, 10], [11.55, 6]] as const) {
      await e.click(await e.ruler(t, y));
      expect((await e.editor()).frame, `${t} s`).toBeCloseTo(t * 30, -0.4);
    }
    expect((await e.editor()).range).toEqual({ start: 6.2, end: expect.closeTo(11.6, 5) });
    // Markers: drag, and rename with a double-click.
    const flag = await box(e, '[data-marker="m"]');
    await e.drag({ x: flag.x + 4, y: flag.y + 6 }, px(1.5));
    expect((await e.project()).markers!.find((m) => m.id === 'm')!.t).toBeCloseTo(3.5, 2);
    const moved = await box(e, '[data-marker="m"]');
    await page.mouse.dblclick(moved.x + 4, moved.y + 6);
    await page.getByRole('textbox', { name: 'Name of the marker' }).waitFor();
    await page.keyboard.type('Boats');
    await page.keyboard.press('Enter');
    expect((await e.project()).markers!.find((m) => m.id === 'm')!.name).toBe('Boats');
    await e.close();
  });

  it('shows the whole of a long video, and stays quick', async ({ expect }) => {
    // Three hours of clips of ten seconds, with a cut away and a caption on each.
    const n = 1080, m = w.media, one = (id: string, start: number) => ({ id, mediaId: m['red.mp4'], start, in: 0, out: 4, speed: 0.4, volume: 1, fadeIn: 0, fadeOut: 0 });
    const e = await Editor.open(w, {
      ...example(m), overlays: [], audio: [], markers: [{ id: 'm', t: 5400, name: 'Half', chapter: true }],
      clips: Array.from({ length: n }, (_, i) => one(`c${i}`, i * 10)),
      titles: Array.from({ length: n }, (_, i) => ({ id: `t${i}`, text: 'Words', start: i * 10 + 1, end: i * 10 + 4, x: 0.5, y: 0.8, size: 0.05, color: '#ffffff', track: 1 })),
    } as unknown as ReturnType<typeof example>), { page } = e;
    await page.keyboard.press('Shift+Z');
    await e.settle();
    const ends = await page.evaluate(() => [R.view.xOf(0), R.view.width - R.view.xOf(10_800)]);
    expect(ends[0]).toBeGreaterThanOrEqual(0);
    expect(ends[1]).toBeGreaterThanOrEqual(0);
    expect(ends[1]).toBeLessThan(60);
    // That is the lowest one: the slider stands at its end, and the key for less changes nothing.
    const slider = page.getByRole('slider', { name: 'Zoom' }), { zoom } = await e.editor();
    expect(await slider.getAttribute('aria-valuenow')).toBe('0');
    expect(await slider.getAttribute('aria-valuetext')).toMatch(/pixels per (minute|hour)$/);
    await page.keyboard.press('Minus');
    expect((await e.editor()).zoom).toBeCloseTo(zoom, 6);
    // From here to the highest and back, step by step.
    const slowest = await page.evaluate(async () => {
      let worst = 0;
      for (const id of [...Array(12).fill('zoom-in'), ...Array(12).fill('zoom-out')] as string[]) {
        const t = performance.now();
        R.runCommand(id);
        await new Promise((r) => requestAnimationFrame(r));
        worst = Math.max(worst, performance.now() - t);
      }
      return worst;
    });
    expect(slowest).toBeLessThan(2500);
    await e.close();
  });

  it('snaps to the nearest place, and to the start of the video before anything else', async ({ expect }) => {
    const e = await Editor.open(w), { page } = e;
    // Everything in sight: the title at 1 s is a few pixels from the start.
    await page.evaluate(() => R.commit('Longer', (p) => ({ ...p, audio: [...p.audio, { ...p.audio[0], id: 'late', start: 200, out: 11 }], titles: p.titles.map((t) => (t.id === 'u' ? { ...t, start: 20, end: 60 } : t)) })));
    await page.keyboard.press('Shift+Z');
    await e.settle();
    const { zoom } = await e.editor(), at = await e.at('late', 0.5, 0.5), left = await page.evaluate(() => R.view.clientX(200));
    expect(zoom).toBeLessThan(8);
    // Past the title and on to two pixels beside the start.
    await e.drag(at, (await page.evaluate(() => R.view.clientX(1))) - left, 40, { before: async () => { await page.mouse.move(at.x + (await page.evaluate(() => R.view.clientX(0))) + 2 - left, at.y + 40, { steps: 3 }); await page.waitForTimeout(60); } });
    expect((await e.project()).audio.find((a) => a.id === 'late')!.start).toBe(0);
    // What it sticks to lets go when something else is nearer, not only when it is far enough away.
    await page.evaluate(() => { R.commit('Markers', (p) => ({ ...p, markers: [{ id: 'one', t: 5, name: '' }, { id: 'two', t: 5.2, name: '' }] })); });
    await e.zoom(PPS);
    const from = await e.ruler(4, 14);
    let stops: number[] = [];
    await e.drag(from, px(1), 0, { before: async () => {
      for (const x of [2, 4, 6, 8]) { await page.mouse.move(from.x + px(1) + x, from.y); await page.waitForTimeout(60); stops = [...stops, (await e.editor()).frame]; }
    } });
    expect(stops).toEqual([150, 150, 156, 156]);
    await e.close();
  });

  it('sets the speed by number: also as percent, and one Escape closes the window again', async ({ expect }) => {
    const e = await Editor.open(w), { page } = e, dialog = page.getByRole('dialog', { name: 'Speed' }), before = await e.items();
    await e.click(await e.at('b', 0.5, 0.42));
    const type = async (text: string) => { await e.run('clip-speed'); await dialog.waitFor(); await page.keyboard.type(text); await page.keyboard.press('Enter'); await dialog.waitFor({ state: 'hidden' }); await e.settle(); return (await e.project()).clips.find((c) => c.id === 'b')!.speed ?? 1; };
    expect([await type('150'), await type('50'), await type('2'), await type('75 %'), await type('1.5x'), await type('16')]).toEqual([1.5, 0.5, 2, 0.75, 1.5, 16]);
    await page.evaluate(() => { for (let i = 0; i < 6; i++) R.undo(); });
    expect(await e.items()).toEqual(before);
    const { steps } = await e.editor();
    await e.run('clip-speed');
    await dialog.waitFor();
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    // What was typed goes first, then the window.
    await e.run('clip-speed');
    await dialog.waitFor();
    await page.keyboard.type('3');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    expect(await dialog.count()).toBe(1);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    expect([(await e.editor()).steps, await e.items()]).toEqual([steps, before]);
    await e.close();
  });

  it('scrolls when something is dragged to the edge', async ({ expect }) => {
    const e = await Editor.open(w), { page } = e;
    await e.zoom(200);
    const from = await e.at('t'), right = await page.evaluate(() => R.view.box.x + 132 + R.view.width - 6);
    await e.drag(from, right - from.x, 0, { before: () => page.waitForFunction(() => R.view.left > 500), drop: true });
    const t = (await e.project()).titles.find((x) => x.id === 't')!;
    expect(t.start).toBeGreaterThan(6);
    // It lies where the pointer let it go.
    expect(Math.abs((await page.evaluate((s) => R.view.clientX(s), (t.start + t.end) / 2)) - right)).toBeLessThan(60);
    await e.close();
  });

  it('follows the playhead while playing, and shows what is under the mouse when asked to', async ({ expect }) => {
    const e = await Editor.open(w), { page } = e;
    /** Where the playhead is on screen, 0 to 1. */
    const place = () => page.evaluate(() => R.view.xOf(R.player.state.frame / 30) / R.view.width);
    await e.zoom(600);
    await page.keyboard.press('Space');
    // Page by page: it is never out of sight for long.
    await page.waitForFunction(() => R.view.left > 500);
    expect(await place()).toBeLessThan(0.6);
    // Whoever scrolls away stays there.
    const at = await e.lane('v2', 4);
    await page.mouse.move(at.x, at.y);
    await page.evaluate(() => R.player.seek(0));
    await page.mouse.wheel(3500, 0);
    await page.waitForTimeout(600);
    const { left } = await e.editor();
    await page.waitForTimeout(600);
    expect((await e.editor()).left).toBe(left);
    await page.keyboard.press('Space');
    await e.zoom(PPS);
    await page.evaluate(() => R.player.seek(30));
    await page.keyboard.press('Shift+K');
    const over = await e.at('c', 0.5, 0.4);
    await page.mouse.move(over.x - 4, over.y);
    await page.mouse.move(over.x, over.y);
    await expect.poll(async () => Math.abs((await e.editor()).frame - 8.5 * 30)).toBeLessThan(4);
    await page.mouse.move(700, 250);
    await expect.poll(async () => (await e.editor()).frame).toBe(30);
    await page.keyboard.press('Shift+K');
    await e.close();
  });

  it('takes files and things from the library', async ({ expect }) => {
    const e = await Editor.open(w), { page } = e;
    await page.getByRole('radio', { name: 'All files' }).click();
    const tile = async (name: string): Promise<Where> => {
      const el = page.locator('[draggable="true"]').filter({ hasText: name }).first();
      await el.scrollIntoViewIfNeeded();
      const b = (await el.boundingBox())!;
      return { x: b.x + b.width / 2, y: b.y + 24 };
    };
    const carry = async (from: Where, to: Where, o: Parameters<Editor['drag']>[3] = {}) => {
      await e.drag(from, to.x - from.x, to.y - from.y, { steps: 14, ...o, before: async () => { await page.mouse.move(to.x + 1, to.y); await page.waitForTimeout(150); await o.before?.(); } });
      await page.waitForTimeout(150);
    };
    let words = '';
    const look = { before: async () => { words = await e.bubble(); } };
    await changes(expect, e, 'Add red.mp4', async () => carry(await tile('red.mp4'), await e.lane('main', 6.8), look), { new: '7-12 [0-5]', c: '12-15 [1-4]', d: '15-19 [6-10]', u: '13.2-15 v2', shape: '16-18 v1 [0-2]' });
    expect(words).toBe('Insert 0:07, 5s long');
    await changes(expect, e, 'Add red.mp4', async () => {
      const to = await e.lane('main', 7);
      await carry(await tile('red.mp4'), to, { before: async () => { await page.keyboard.down('Shift'); await page.mouse.move(to.x, to.y); await page.waitForTimeout(150); await look.before(); } });
      await page.keyboard.up('Shift');
    }, { new: '7-12 [0-5]', d: '12-14 [8-10]' });
    expect(words).toBe('Overwrite 0:07, 5s long');
    await changes(expect, e, 'Add photo.jpg', async () => carry(await tile('photo.jpg'), await e.lane('v1', 0.03)), { new: '0-4 v1 [0-4]' });
    // Leaving the timeline puts everything back.
    const { steps } = await e.editor();
    await carry(await tile('red.mp4'), await e.lane('main', 6.8), { before: async () => { await page.mouse.move(700, 200, { steps: 4 }); }, drop: false });
    expect(await e.items(['c'])).toEqual(['c 7-10 [1-4]']);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    expect((await e.editor()).steps).toBe(steps);
    // Alt puts the file into a clip that is there already.
    const on = await e.lane('main', 5);
    await carry(await tile('landscape.mp4'), on, { before: async () => { await page.keyboard.down('Alt'); await page.mouse.move(on.x, on.y); await page.waitForTimeout(150); await look.before(); } });
    await page.keyboard.up('Alt');
    expect(words).toBe('Replace red.mp4');
    expect((await e.project()).clips.find((c) => c.id === 'b')!.mediaId).toBe(w.media['landscape.mp4']);
    await page.keyboard.press('ControlOrMeta+z');

    const open = async (panel: string): Promise<Where> => {
      await page.getByRole('navigation', { name: 'Tools' }).getByText(panel).click();
      await page.waitForFunction(() => { const s = [...document.querySelectorAll('[draggable="true"]')]; return s.length > 1 && !s.some((x) => x.textContent?.includes('red.mp4')); });
      const second = page.locator('[draggable="true"]').nth(1);
      await second.scrollIntoViewIfNeeded();
      const b = (await second.boundingBox())!;
      return { x: b.x + b.width / 2, y: b.y + Math.min(20, b.height / 2) };
    };
    await carry(await open('Transitions'), await e.lane('main', 7.5));
    expect((await e.project()).clips.find((c) => c.id === 'c')!.transition).toBeTruthy();
    await page.keyboard.press('ControlOrMeta+z');
    await carry(await open('Titles'), await e.lane('v2', 4), look);
    expect(words).toMatch(/0:04, 4s long$/);
    expect((await e.project()).titles.find((t) => !['t', 'u'].includes(t.id))).toMatchObject({ start: 4, end: 8, track: 2 });
    await page.keyboard.press('ControlOrMeta+z');
    await carry(await open('Effects'), await e.lane('main', 5), look);
    expect(words).toMatch(/ on red\.mp4$/);
    expect((await e.editor()).steps).toBe(steps + 1);
    await page.keyboard.press('ControlOrMeta+z');

    // Files from the desktop. A script has to make this event; the browser does the same with real files.
    const bytes = readFileSync(`${files}photo.jpg`).toString('base64'), to = await e.lane('v2', 5);
    const fire = (type: string) => page.evaluate(([b64, x, y, type]) => {
      const data = new DataTransfer();
      data.items.add(new File([Uint8Array.from(atob(b64 as string), (c) => c.charCodeAt(0))], 'Holiday.jpg', { type: 'image/jpeg' }));
      document.elementFromPoint(x as number, y as number)!.dispatchEvent(new DragEvent(type as string, { bubbles: true, cancelable: true, dataTransfer: data, clientX: x as number, clientY: y as number }));
    }, [bytes, to.x, to.y, type]);
    await fire('dragover');
    // Four seconds at 5 would run into the title at 8.2: the time stays, the track is another one.
    await expect.poll(() => e.bubble()).toMatch(/^Put the picture on top 0:05, 4s long/);
    await fire('drop');
    await expect.poll(async () => (await e.project()).overlays!.find((o) => o.track === 3)?.start, { timeout: 15_000 }).toBe(5);
    await e.close();
  });

  it('puts a file that comes from above on the row under the pointer, and no row moves until then', async ({ expect }) => {
    const { titles: _, ...rest } = example(w.media), e = await Editor.open(w, { ...rest, titles: [], overlays: rest.overlays!.slice(0, 1) }), { page } = e;
    await page.getByRole('radio', { name: 'All files' }).click();
    const tile = page.locator('[draggable="true"]').filter({ hasText: 'photo.jpg' }).first();
    await tile.scrollIntoViewIfNeeded();
    const from = (await tile.boundingBox())!, x = (await e.lane('v1', 9)).x;
    const rows = async () => { const [layer, main] = [await box(e, '[data-lane="v1"]'), await box(e, '[data-lane="main"]')]; return { top: Math.round(layer.y), bottom: Math.round(layer.y + layer.height), main: Math.round(main.y) }; };
    const still = await rows(), before = await e.items();
    const drop = async (y: number) => {
      await page.mouse.move(from.x + 40, from.y + 24);
      await page.mouse.down();
      await page.mouse.move(x, still.top - 60, { steps: 8 });
      // Above the highest row a new one is offered.
      for (const at of [still.top - 20, still.top - 4, y]) {
        await page.mouse.move(x, at, { steps: 3 });
        await page.waitForTimeout(80);
        expect(await rows(), `pointer at ${at}`).toEqual(still);
      }
      await page.mouse.up();
      await e.settle();
      const track = (await e.project()).overlays!.find((o) => o.id !== 'o')?.track;
      await page.keyboard.press('ControlOrMeta+z');
      await e.settle();
      expect([await e.items(), await rows()]).toEqual([before, still]);
      return track;
    };
    for (const y of [still.top + 3, (still.top + still.bottom) / 2, still.bottom - 3]) expect(await drop(y), `dropped at ${y}`).toBe(1);
    expect(await drop(still.top - 8)).toBe(2);
    await e.close();
  });

  it('works with the keyboard and with menus', async ({ expect }) => {
    const e = await Editor.open(w), { page } = e, focused = () => page.evaluate(() => (document.activeElement as HTMLElement)?.dataset.itemId ?? null);
    await e.click(await e.at('u'));
    // A press gives the keyboard to the tracks, not to the item, so arrows step through frames.
    expect(await focused()).toBeNull();
    expect(await page.evaluate(() => document.activeElement?.hasAttribute('data-timeline-scroller'))).toBe(true);
    const { frame } = await e.editor();
    await page.keyboard.press('ArrowRight');
    expect((await e.editor()).frame).toBe(frame + 1);
    // F6 goes from one part of the window to the next, Tab through the timeline.
    for (let i = 0; i < 8 && !(await page.evaluate(() => !!document.activeElement?.closest('[aria-label="Timeline"]'))); i++) await page.keyboard.press('F6');
    for (let i = 0; i < 60 && (await focused()) !== 'u'; i++) await page.keyboard.press('Tab');
    expect(await focused()).toBe('u');
    await page.keyboard.press('Shift+Alt+ArrowLeft');
    await expect.poll(focused).not.toBe('u');
    const next = (await focused())!;
    expect((await e.editor()).selected).toEqual([next]);
    await page.keyboard.press('Space');
    await expect.poll(async () => (await e.editor()).playing, { timeout: 8000 }).toBe(true);
    await page.keyboard.press('Space');
    await expect.poll(async () => (await e.editor()).playing, { timeout: 8000 }).toBe(false);
    expect((await e.editor()).selected).toEqual([next]);

    const menu = async (at: Where, ...path: string[]) => {
      await page.mouse.click(at.x, at.y, { button: 'right' });
      for (const name of path) await page.locator('[role^="menuitem"]').filter({ hasText: name }).last().click();
      await e.settle();
    };
    await changes(expect, e, 'Set speed to 2×', async () => menu(await e.at('b', 0.5, 0.4), 'Speed', '2×'), { b: '4-5.5 [1-4]', c: '5.5-8.5 [1-4]', d: '8.5-12.5 [6-10]', o: '4.27-7.27 v1 [1-4]', u: '6.7-8.5 v2', shape: '9.5-11.5 v1 [0-2]', voice: '4.5-11.5 a2 [0-7]' });
    await menu(await e.at('a', 0.5, 0.4), 'Sound', 'Detach audio');
    expect((await e.project()).audio).toHaveLength(3);
    await page.keyboard.press('ControlOrMeta+z');
    // The voice speaks 1.8 s and then says nothing for 1.2 s.
    await menu(await e.at('voice', 0.5, 6), 'Sound', 'Remove pauses');
    const cut = page.getByRole('button', { name: /^Remove \d pauses$/ });
    await cut.waitFor();
    expect(await page.getByRole('dialog').getByRole('status').textContent()).toMatch(/^2 pauses, \d\.\d s in total/);
    await cut.click();
    await e.settle();
    expect((await e.project()).audio).toHaveLength(4);
    await page.keyboard.press('ControlOrMeta+z');
    await menu(await e.at('music', 0.5, 6), 'Sound', 'Detect beats');
    await expect.poll(() => page.evaluate(() => R.getProject()!.audio.find((a) => a.id === 'music')!.beats?.length ?? 0), { timeout: 15_000 }).toBeGreaterThan(20);

    // Tracks: rename, hide, height, delete.
    await page.locator('[data-head="v1"]').getByText('Layer 1').dblclick();
    await page.keyboard.type('Pictures');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await e.project()).tracks?.v1?.name).toBe('Pictures');
    await page.getByRole('button', { name: 'Lock Pictures' }).click();
    const before = await e.items();
    await e.drag(await e.at('o', 0.5, 0.6), px(2));
    expect(await e.items()).toEqual(before);
    const edge = await box(e, '[data-head="main"] [role="separator"]');
    await e.drag({ x: edge.x + 30, y: edge.y + 3 }, 0, 40);
    expect((await e.project()).tracks!.main!.height).toBe(74 + 40);
    const volume = await box(e, '[aria-label="Volume of Sound 1"]');
    await e.drag({ x: volume.x + volume.width * 0.8, y: volume.y + volume.height / 2 }, -volume.width * 0.4);
    const { volume: now } = (await e.project()).tracks!.a1!;
    expect(now).toBeGreaterThan(0.1);
    expect(now).toBeLessThan(0.4);
    const head = await box(e, '[data-head="v2"]');
    await menu({ x: head.x + 60, y: head.y + 8 }, 'Move track down');
    expect((await e.project()).titles.map((t) => t.track)).toEqual([1, 1]);
    expect((await e.project()).tracks!.v2!.name).toBe('Pictures');
    await e.close();
  });

  it('selects edges and cuts and moves them with keys and typed numbers', async ({ expect }) => {
    const e = await Editor.open(w), { page } = e;
    const cut = await e.at('b', 0, 0.42), mark = () => page.evaluate(() => { const m = document.querySelector<HTMLElement>('[data-edge]'); return m && [m.dataset.edge, m.children.length]; });
    // The line between two clips belongs to the cut, and so do the pixels beside it.
    for (const dx of [-3, -1, 0, 2]) expect.soft(await e.cursor({ x: cut.x + dx, y: cut.y }), `${dx} px`).toBe('col-resize');
    await e.click({ x: cut.x - 1, y: cut.y });
    expect(await e.editor()).toMatchObject({ edge: { id: 'b', edge: 'cut' }, selected: [], steps: 0 });
    expect(await mark()).toEqual(['cut', 2]);
    await page.keyboard.press('.');
    expect(await e.items(['a', 'b', 'c'])).toEqual(['a 0-4.03 [1-5.03]', 'b 4.03-7 [1.03-4]', 'c 7-10 [1-4]']);
    await page.keyboard.press(',');
    // A sign alone zooms. With a number behind it, it moves the cut: seconds, or frames when it says so.
    await page.keyboard.type('+15f');
    const field = page.getByRole('textbox', { name: /^Move by/ });
    expect(await field.inputValue()).toBe('+15f');
    expect((await e.editor()).zoom).toBe(PPS);
    await page.keyboard.press('Enter');
    expect(await e.items(['a', 'b', 'c'])).toEqual(['a 0-4.5 [1-5.5]', 'b 4.5-7 [1.5-4]', 'c 7-10 [1-4]']);
    expect(await field.count()).toBe(0);
    // One side only: the clip gets shorter and the rest follows. Higher up lies the tile of the transition.
    await e.click(await e.at('c', -5, 0.78));
    expect(await e.editor()).toMatchObject({ edge: { id: 'c', edge: 'end' }, selected: ['c'] });
    expect(await mark()).toEqual(['end', 1]);
    await page.keyboard.type('-1');
    expect(await page.locator('[class*="moveBy"]').innerText()).toMatch(/1s$/);
    await page.keyboard.press('Enter');
    expect(await e.items(['c', 'd'])).toEqual(['c 7-9 [1-3]', 'd 9-13 [6-10]']);
    await e.click(await e.lane('v1', 0.5));
    expect(await mark()).toBeNull();
    await e.close();
  });

  it('shows both sides of a cut and leaves detached sound alone when asked to', async ({ expect }) => {
    const e = await Editor.open(w), { page } = e;
    await page.evaluate(() => { R.select(['b']); R.runCommand('detach-audio'); });
    await e.settle();
    const sound = (await e.project()).audio.find((a) => !['music', 'voice'].includes(a.id))!.id;
    let words = '', both = 0;
    const look = { before: async () => { words = await e.bubble(); both = await page.locator('[data-two-up]').count(); } };
    await changes(expect, e, 'Trim end', async () => e.drag(await e.at(sound, -3, 0.5), px(0.5), 0, look), { [sound]: '4-7.5 a3 [1-4.5]' });
    expect([words, both]).toEqual(['3s 15f +15f only the sound', 0]);
    await changes(expect, e, 'Move cut', async () => e.drag(await e.at('c', 0, 0.42), px(0.5), 0, look), { b: '4-7.5 [1-4.5]', c: '7.5-10 [1.5-4]', [sound]: '4-7.5 a3 [1-4.5]' });
    expect(both).toBe(1);
    expect(words).toMatch(/^0:07 15f \+15f (⌥|Alt): only the picture$/);
    expect(await page.locator('[data-two-up]').count()).toBe(0);
    await changes(expect, e, 'Move cut', async () => e.drag(await e.at('c', 0, 0.42), px(0.5), 0, { ...look, hold: ['Alt'] }), { b: '4-7.5 [1-4.5]', c: '7.5-10 [1.5-4]' });
    expect(words).toBe('0:07 15f +15f only the picture');
    // One step for all cuts where another sound begins. The dissolve stays.
    await e.run('blend-sound');
    expect((await e.project()).clips.map((c) => c.transition?.type)).toEqual([undefined, 'sound', 'sound', 'dissolve']);
    expect((await e.editor()).steps).toBe(2);
    await e.close();
  });

  it('gives a transition places for its length, for the cut and for the clips', async ({ expect }) => {
    const e = await Editor.open(w);
    await e.zoom(120, 700);
    const t = await box(e, '[data-transition="d"]'), middle = t.x + t.width / 2, up = t.y + 14, low = t.y + t.height * 0.78;
    expect(t.width).toBeCloseTo(0.6 * 120, 0);
    expect(await e.cursor({ x: t.x + 2, y: up })).toBe('ew-resize');
    expect(await e.cursor({ x: middle, y: up })).toBe('col-resize');
    expect(await e.cursor({ x: middle - 7, y: low })).toBe('e-resize');
    expect(await e.cursor({ x: middle + 7, y: low })).toBe('w-resize');
    await changes(expect, e, 'Move cut', () => e.drag({ x: middle, y: up }, -60), { c: '7-9.5 [1-3.5]', d: '9.5-14 [5.5-10]' });
    await e.zoom(120, 700);
    await changes(expect, e, 'Trim end', () => e.drag({ x: middle - 7, y: low }, -60), { c: '7-9.5 [1-3.5]', d: '9.5-13.5 [6-10]', shape: '10.5-12.5 v1 [0-2]' });
    // Seen from far away it must not hide the clips.
    await e.zoom(6);
    expect((await box(e, '[data-transition="d"]')).width).toBeLessThanOrEqual(3);
    await e.close();
  });

  it('goes on with a drag whatever else is pressed, and changes nothing where a drop is not allowed', async ({ expect }) => {
    const e = await Editor.open(w), { page } = e;
    await changes(expect, e, 'Trim end', async () => e.drag(await e.at('b', -5, 0.42), px(-1), 0, { before: async () => {
      await page.keyboard.press('Backspace');
      await page.keyboard.press('s');
      await page.mouse.wheel(0, 200);
      await page.mouse.down({ button: 'right' });
      await page.mouse.up({ button: 'right' });
      expect(await page.getByRole('menu').count()).toBe(0);
      expect(await e.editor()).toMatchObject({ dragging: true, left: 0 });
    } }), { b: '4-6 [1-3]', c: '6-9 [1-4]', d: '9-13 [6-10]', u: '7.2-9 v2', shape: '10-12 v1 [0-2]' });
    let words = '';
    await changes(expect, e, '', async () => { const from = await e.at('b', 0.5, 0.4), to = await e.lane('a1', 12.5); await e.drag(from, to.x - from.x, to.y - from.y, { before: async () => { words = await e.bubble(); } }); }, {});
    expect(words).toBe('Only sounds go here');
    // A locked track says so.
    await page.evaluate(() => R.commit('Lock', (p) => ({ ...p, tracks: { main: { locked: true } } })));
    const at = await e.at('b', 0.5, 0.4), { steps } = await e.editor();
    expect(await e.cursor(at)).toBe('not-allowed');
    await e.click(at);
    expect(await e.bubble()).toBe('Main is locked');
    await page.evaluate(() => R.player.seek(150));
    await page.keyboard.press('s');
    await page.getByText('Main is locked').last().waitFor();
    expect((await e.editor()).steps).toBe(steps);
    await e.close();
  });

  it('takes the keyboard, and shows what the blade and the slip tool do', async ({ expect }) => {
    const e = await Editor.open(w), { page } = e;
    // Whatever had the keyboard before, a press on the tracks brings it here.
    await page.locator('[draggable="true"]').filter({ hasText: 'red.mp4' }).first().click();
    await e.click(await e.at('c', 0.5, 0.4));
    await page.keyboard.press('Backspace');
    expect(await page.getByRole('dialog').count()).toBe(0);
    expect((await e.project()).clips.map((c) => c.id)).toEqual(['a', 'b', 'd']);
    await page.keyboard.press('ControlOrMeta+z');
    await page.evaluate(() => R.player.seek(0));
    await page.keyboard.press('ArrowRight');
    expect((await e.editor()).frame).toBe(1);

    await page.keyboard.press('b');
    const at = await e.at('b', 0.5, 0.4);
    await page.mouse.move(at.x - 3, at.y);
    await page.mouse.move(at.x, at.y);
    await expect.poll(() => e.bubble()).toMatch(/^0:05 1[45]f/);
    await expect.poll(async () => Math.abs((await e.editor()).frame - 165)).toBeLessThan(2);
    await page.keyboard.press('u');
    expect(await e.cursor(at)).toBe('ew-resize');
    await changes(expect, e, 'Slip', async () => { await page.keyboard.press('u'); await e.drag(at, px(-0.5)); }, { b: '4-7 [1.5-4.5]' });
    await changes(expect, e, 'Slide', async () => { await page.keyboard.press('u'); await e.drag(at, px(0.5), 0, { hold: ['Alt'] }); }, { a: '0-4.5 [1-5.5]', b: '4.5-7.5 [1-4]', c: '7.5-10 [1.5-4]', o: '5-8 v1 [1-4]', voice: '5.5-12.5 a2 [0-7]' });
    await e.close();
  });

  it('cuts out, lifts and copies what lies between in and out point', async ({ expect }) => {
    const e = await Editor.open(w), { page } = e;
    const range = () => page.evaluate(() => { R.clearSelection(); R.setRange({ start: 5, end: 7 }); document.querySelector<HTMLElement>('[data-timeline-scroller]')!.focus(); });
    await range();
    await changes(expect, e, 'Cut out range', () => page.keyboard.press('Backspace'), {
      b: '4-5 [1-2]', c: '5-8 [1-4]', d: '8-12 [6-10]', o: '4.5-5 v1 [1-1.5]', u: '6.2-8 v2', shape: '9-11 v1 [0-2]', voice: '5-10 a2 [2-7]',
      // The other half of the picture on top is new as well; the last new one is told here.
      music: '0-5 a1 [0-5]', new: '5-10 a1 [7-12]',
    });
    await range();
    await page.keyboard.press('Shift+Backspace');
    expect((await e.editor()).label).toBe('Delete range, leave a gap');
    expect(await e.items(['b', 'c', 'd'])).toEqual(['b 4-5 [1-2]', 'c 7-10 [1-4]', 'd 10-14 [6-10]']);
    await page.keyboard.press('ControlOrMeta+z');
    await range();
    const { steps } = await e.editor();
    await page.keyboard.press('ControlOrMeta+c');
    const copied = await page.evaluate(() => { const b = R.useEditor.getState().clipboard!; return { start: b.start, items: b.items.map((x) => x.kind).sort() }; });
    expect(copied).toEqual({ start: 5, items: ['audio', 'audio', 'clip', 'overlay'] });
    expect((await e.editor()).steps).toBe(steps);
    await e.close();
  });

  it('comes back to its place in each project, and goes to what is new', async ({ expect }) => {
    const e = await Editor.open(w), { page } = e;
    await e.zoom(180, 900);
    await page.waitForTimeout(600);
    await page.reload();
    await e.ready();
    await expect.poll(async () => (await e.editor()).left).toBeCloseTo(900, 0);
    expect((await e.editor()).zoom).toBeCloseTo(180, 5);
    // Everything gone and brought back.
    await page.evaluate(() => { R.select(R.getProject()!.clips.map((c) => c.id)); document.querySelector<HTMLElement>('[data-timeline-scroller]')!.focus(); });
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Backspace');
    expect(await e.items()).toEqual([]);
    await page.keyboard.press('ControlOrMeta+z');
    await e.settle();
    expect((await e.editor()).left).toBeCloseTo(900, 0);
    // A new title on a track that is out of sight.
    await page.evaluate(() => { R.view.scrollTo(0, 9999); R.player.seek(45); });
    await e.settle();
    await e.run('add-title');
    await e.settle();
    const seen = () => page.evaluate(() => { const r = document.querySelector(`[data-item-id="${R.useEditor.getState().selection.primary}"]`)!.getBoundingClientRect(), v = document.querySelector('[data-timeline-scroller]')!.getBoundingClientRect(); return r.top >= v.top && r.bottom <= v.bottom + 1 && r.right > v.left && r.left < v.right; });
    await expect.poll(seen).toBe(true);
    await e.close();
  });

  it('stays quick with two thousand items', async ({ expect }) => {
    const m = w.media, n = 700, base = example(m), some = { volume: 1, fadeIn: 0, fadeOut: 0 };
    const project = {
      ...base, markers: [],
      clips: Array.from({ length: n }, (_, i) => ({ ...some, id: `c${i}`, mediaId: m[['landscape.mp4', 'red.mp4', 'blue.mp4'][i % 3]], start: i * 3, in: 1, out: 4 })),
      overlays: Array.from({ length: 300 }, (_, i) => ({ ...some, id: `o${i}`, kind: 'media', mediaId: m['small25.mp4'], start: i * 7, in: 0, out: 5, track: 1 })),
      titles: Array.from({ length: n }, (_, i) => ({ ...base.titles[0], id: `t${i}`, text: `Line ${i}`, start: i * 3, end: i * 3 + 2.8 })),
      audio: Array.from({ length: 300 }, (_, i) => ({ ...some, id: `s${i}`, mediaId: m['beat.wav'], start: i * 7, in: 0, out: 6.5, track: 1 + (i % 2) })),
    } as unknown as typeof base;
    const e = await Editor.open(w, project), { page } = e;
    await e.zoom(40, 4000);
    expect(await page.locator('[data-item-id]').count()).toBeLessThan(120);
    await page.waitForFunction(() => R.isPainted());
    /** Share of the time in which nothing blocked the page for longer than one picture (tasks over 50 ms count in full). */
    const blocked = (act: () => Promise<void>) => page.evaluate(() => {
      const s = window as unknown as { long: number; begin: number; watch: PerformanceObserver };
      s.long = 0;
      s.begin = performance.now();
      s.watch = new PerformanceObserver((l) => l.getEntries().forEach((x) => { s.long += x.duration - 50; }));
      s.watch.observe({ entryTypes: ['longtask'] });
    }).then(act).then(() => page.evaluate(() => { const s = window as unknown as { long: number; begin: number; watch: PerformanceObserver }; s.watch.disconnect(); return s.long / (performance.now() - s.begin); }));
    const at = await e.lane('main', 115);
    await page.mouse.move(at.x, at.y);
    expect.soft(await blocked(async () => { for (let i = 0; i < 60; i++) { await page.mouse.wheel(50, 0); await page.waitForTimeout(8); } }), 'scrolling').toBeLessThan(0.1);
    const id = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-kind="clip"]')].find((x) => x.getBoundingClientRect().left > 500)!.dataset.itemId!);
    const from = await e.at(id, 0.5, 0.4);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    expect.soft(await blocked(async () => { for (let i = 0; i < 60; i++) { await page.mouse.move(from.x + Math.sin(i / 8) * 300, from.y); await page.waitForTimeout(8); } }), 'dragging').toBeLessThan(0.3);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await page.keyboard.down('Control');
    expect.soft(await blocked(async () => { for (let i = 0; i < 40; i++) { await page.mouse.wheel(0, i < 20 ? 30 : -30); await page.waitForTimeout(8); } }), 'zooming').toBeLessThan(0.3);
    await page.keyboard.up('Control');
    await e.close();
  });
});
