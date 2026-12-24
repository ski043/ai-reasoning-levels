// The inspector as people use it: mouse and keyboard on the real editor, and what that does to the project.
import { afterAll, beforeAll, describe, it, type ExpectStatic } from 'vitest';
import type { AudioItem, Clip, Keyframe, Overlay, Title } from '@shared/types';
import { everyControl, open, stand, type Stand } from './inspector/panel';

let s: Stand;
beforeAll(async () => { s = await stand('inspector'); }, 180_000);
afterAll(() => s?.bench.close());
/** Patient enough for a computer that is busy with other tests. */
const until = <T>(expect: ExpectStatic, look: () => T) => expect.poll(look, { timeout: 25_000 });
/** Not part of the project: how strong the next camera move is, which animations are listed, which scope and which curve are shown. */
const LOCAL = [/Strength \/ Strength/, /radio When/, /radio .*\/ (In|Out|All the time)$/, /radio .*\/ (Histogram|Waveform|Vectorscope|All|Red|Green|Blue)$/];

describe.concurrent('every control changes the project in one step, and undo takes it back', () => {
  const cases: [string, string, number, string[], number][] = [
    ['a clip: picture', 'c1', 60, ['Picture'], 48], ['a clip: colour', 'c1', 60, ['Colour'], 30], ['a clip: motion and sound', 'c1', 60, ['Motion', 'Sound'], 40],
    ['a title', 't2', 380, ['Text', 'Style', 'Place', 'Motion'], 45], ['a shape', 'c8', 520, ['Shape', 'Motion'], 25], ['music', 'c14', 200, ['Sound', 'Timing'], 45], ['several clips', 'c1,c3,c6', 60, ['Picture'], 48],
  ];
  // Dozens of controls each: this takes minutes while other tests run.
  it.for(cases)('%s', { timeout: 300_000 }, async ([, ids, frame, tabs, least], { expect }) => {
    const t = await open(s);
    await t.select(...ids.split(','));
    await t.seek(frame);
    let count = 0;
    for (const tab of tabs) {
      await t.tab(tab);
      await t.openAll();
      const { wrong, right } = await everyControl(t, tab === 'Motion' || tab === 'Colour' ? LOCAL : []);
      expect(wrong).toEqual([]);
      count += right;
    }
    expect(count).toBeGreaterThanOrEqual(least);
    expect(t.problems).toEqual([]);
  });
});

describe.concurrent('inspector', () => {
  it('keyframes: the diamond, the way to the next one, the lanes', async ({ expect }) => {
    const t = await open(s), { page, side } = t, size = async () => (await t.item<Clip>('c1')).keyframes?.scale?.map((k) => [Math.round(k.t * 30), Math.round(k.v * 100), k.ease ?? '']);
    await t.select('c1');
    await t.seek(30);
    await t.button('Add keyframe: Size').click();
    await t.seek(90);
    const number = t.row('Size').getByRole('spinbutton');
    await number.click();
    await page.keyboard.type('150');
    await page.keyboard.press('Enter');
    expect(await size()).toEqual([[30, 100, ''], [90, 150, '']]);
    await t.seek(60);
    await until(expect, () => number.inputValue()).toBe('125');
    await t.button('Previous keyframe: Size').click();
    expect(await t.frame()).toBe(30);
    await t.button('Next keyframe: Size').click();
    expect(await t.frame()).toBe(90);
    await until(expect, () => t.button('Next keyframe: Size').isDisabled()).toBe(true);

    await t.tab('Motion');
    const lanes = t.row('Animated properties'), keys = lanes.getByRole('button', { name: /^Size .* seconds$/ });
    await keys.first().scrollIntoViewIfNeeded();
    const b = (await keys.first().boundingBox())!, lane = (await lanes.locator('svg').first().boundingBox())!, x = b.x + b.width / 2, y = b.y + b.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + (lane.width * 15) / 180, y, { steps: 4 });
    await page.mouse.up();
    expect((await size())![0][0]).toBe(45);
    await side.getByRole('radio', { name: 'Overshoot' }).click();
    expect((await size())![0][2]).toBe('backOut');
    const before = (await t.state()).steps;
    await keys.first().focus();
    await page.keyboard.press('ArrowRight');
    await until(expect, () => page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toContain('1.53');
    await page.keyboard.press('Shift+ArrowRight');
    expect((await size())![0][0]).toBe(56);
    // Small steps in a row are one undo step.
    expect((await t.state()).steps).toBe(before + 1);
    const now = (await lanes.locator('svg').first().boundingBox())!;
    await page.mouse.dblclick(now.x + now.width * 0.9, now.y + now.height / 2);
    expect((await size())!.length).toBe(3);
    await keys.last().focus();
    await page.keyboard.press('Delete');
    expect((await size())!.length).toBe(2);
    await t.button('Remove all keyframes of size').click();
    expect(await size()).toBeUndefined();
    expect(t.problems).toEqual([]);
  });

  it('colour: looks, white balance, comparing, tables, the same for all clips', async ({ expect }) => {
    const t = await open(s), { page, side } = t, clip = () => t.item<Clip>('c1');
    await t.select('c1');
    await t.seek(60);
    await t.tab('Colour');
    await t.button('Vivid').click();
    expect((await clip()).look).toEqual({ id: 'vivid', amount: 1 });
    await side.getByRole('slider', { name: 'Strength' }).focus();
    await page.keyboard.press('PageDown');
    expect((await clip()).look!.amount).toBeCloseTo(0.9);

    const asked = page.evaluate(() => new Promise<string>((done) => addEventListener('rushes:pick-colour', (e) => { const { label, onPick } = (e as CustomEvent).detail; onPick('#d8c8a8'); done(label); }, { once: true })));
    await t.button('White balance').click();
    expect(await asked).toContain('white or grey');
    expect((await clip()).color!.temperature).toBeLessThan(0);

    const { steps } = await t.state();
    await t.button('Hold to compare').hover();
    await page.mouse.down();
    expect((await clip()).look).toBeUndefined();
    await page.mouse.up();
    expect((await clip()).look!.id).toBe('vivid');
    expect((await t.state()).steps).toBe(steps);
    await t.button('Copy to all clips').click();
    expect((await t.project()).clips.every((c) => c.look?.id === 'vivid' && c.color?.temperature)).toBe(true);

    await t.openAll();
    const rows = ['TITLE "Turn"', 'LUT_3D_SIZE 2', ...Array.from({ length: 8 }, (_, i) => `${(i >> 2) & 1} ${(i >> 1) & 1} ${i & 1}`)];
    const file = side.locator('input[type=file]');
    await file.setInputFiles({ name: 'My table.cube', mimeType: 'text/plain', buffer: Buffer.from(rows.join('\n')) });
    await until(expect, async () => (await clip()).lut?.amount).toBe(1);
    expect(Object.values((await t.project()).luts!).map((l) => l.name)).toEqual(['My table']);
    await file.setInputFiles({ name: 'words.cube', mimeType: 'text/plain', buffer: Buffer.from('hello') });
    await page.getByText(/words\.cube was not imported/).first().waitFor();
    await t.button('Remove this table from the project').click();
    expect([(await clip()).lut, (await t.project()).luts]).toEqual([undefined, undefined]);
    expect(t.problems).toEqual([]);
  });

  it('colour: a shot takes over light and colour of another one, chosen in the panel or in the timeline', async ({ expect }) => {
    const t = await open(s), { page } = t, clip = () => t.item<Clip>('c1'), panel = page.getByRole('dialog', { name: 'Match to another shot' });
    await t.select('c1');
    await t.tab('Colour');
    await t.button('Match to another shot').click();
    await panel.getByRole('button', { name: 'Phone walk.mov' }).click();
    await until(expect, async () => (await t.state()).steps).toBe(1);
    const { color } = await clip();
    expect([(await t.state()).label, Object.keys(color!).length > 1, Object.keys(color!).every((k) => ['exposure', 'contrast', 'temperature', 'tint', 'saturation'].includes(k))]).toEqual(['Match to another shot', true, true]);
    await until(expect, () => panel.count()).toBe(0);
    await page.keyboard.press('ControlOrMeta+z');
    expect((await clip()).color).toBeUndefined();

    await t.button('Match to another shot').click();
    await panel.waitFor();
    await page.locator('[data-item-id="c5"]').click({ position: { x: 40, y: 30 } });
    await until(expect, async () => (await clip()).color).toEqual(color);
    expect(await t.store((m) => m.useEditor.getState().selection.ids)).toEqual(['c1']);
    await until(expect, () => panel.count()).toBe(0);
    await page.keyboard.press('ControlOrMeta+z');

    await t.button('Match to another shot').focus();
    await page.keyboard.press('Enter');
    await panel.getByRole('button', { name: 'Phone walk.mov' }).focus();
    await page.keyboard.press('Enter');
    await until(expect, async () => (await clip()).color).toEqual(color);
    expect(t.problems).toEqual([]);
  });

  it('curves: points by mouse and keyboard, one step each, seen in the picture and in the scopes', async ({ expect }) => {
    const t = await open(s), { page, side } = t, curves = async () => (await t.item<Clip>('c1')).color?.curves;
    await t.select('c1');
    await t.seek(60);
    await t.tab('Colour');
    await t.button('Scopes').click();
    const scope = side.getByRole('img', { name: 'Histogram of the picture' }), look = () => scope.evaluate((c) => (c as HTMLCanvasElement).toDataURL());
    await until(expect, () => scope.evaluate((c) => { const d = (c as HTMLCanvasElement).getContext('2d')!.getImageData(0, 0, (c as HTMLCanvasElement).width, (c as HTMLCanvasElement).height).data; let sum = 0; for (let i = 3; i < d.length; i += 4) sum += d[i] ? 1 : 0; return sum; })).toBeGreaterThan(500);
    const before = await look();
    await t.button('Curves').click();
    const box = side.getByRole('group', { name: 'Curve of all colours' });
    await box.scrollIntoViewIfNeeded();
    const r = (await box.boundingBox())!, at = (x: number, y: number) => [r.x + r.width * x, r.y + r.height * (1 - y)] as const;
    const pull = async (from: readonly [number, number], to: readonly [number, number]) => { await page.mouse.move(...from); await page.mouse.down(); await page.mouse.move(...to, { steps: 5 }); await page.mouse.up(); };
    await pull(at(0.5, 0.5), at(0.5, 0.8));
    expect(await curves()).toEqual({ rgb: [[0, 0], [0.5, expect.closeTo(0.8, 1)], [1, 1]] });
    expect((await t.state()).steps).toBe(1);
    await until(expect, look).not.toBe(before);
    // Far outside a point is let go of; a double click beside the points makes the line straight and leaves no point behind.
    await pull(at(0.5, 0.8), at(0.5, 1.5));
    expect(await curves()).toBeUndefined();
    await t.store((m) => m.undo());
    await page.mouse.dblclick(...at(0.25, 0.45));
    expect(await curves()).toBeUndefined();

    await side.getByRole('radio', { name: 'Red', exact: true }).click();
    const steps = (await t.state()).steps;
    await side.getByRole('group', { name: 'Curve of red' }).getByRole('slider').first().focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Enter');
    await until(expect, () => page.evaluate(() => document.activeElement?.getAttribute('aria-valuetext'))).toBe('50 percent becomes 50 percent');
    await page.keyboard.press('Shift+ArrowUp');
    expect(await curves()).toEqual({ r: [[0, 0], [0.5, 0.55], [1, 1]] });
    await page.keyboard.press('Delete');
    expect([await curves(), (await t.state()).steps]).toEqual([undefined, steps + 3]);
    expect((await t.project()).clips.length).toBe(6);
    expect(t.problems).toEqual([]);
  });

  it('several different things: what they share, and what only some of them have', async ({ expect }) => {
    const t = await open(s), { page, side } = t;
    await t.select('c3', 't1', 'c14');
    expect(await side.getByRole('tab').allTextContents()).toEqual(['Place', 'Motion', 'Sound']);
    await side.getByText('Changes the 2 in the picture.').waitFor();
    await side.getByRole('spinbutton', { name: 'Rotation' }).click();
    await page.keyboard.type('10');
    await page.keyboard.press('Enter');
    expect([(await t.item('c3')).rotation, (await t.item('t1')).rotation, (await t.item('c14')).rotation]).toEqual([10, 10, undefined]);
    await t.tab('Motion');
    await side.getByRole('button', { name: 'Length: different values' }).click();
    await page.keyboard.type('+1');
    await page.keyboard.press('Enter');
    expect((await t.state()).steps).toBe(1);
    await side.getByRole('button', { name: 'Length: different values' }).click();
    await page.keyboard.type('2');
    await page.keyboard.press('Enter');
    const lengths = [await t.item<Clip>('c3'), await t.item<AudioItem>('c14')].map((x) => x.out - x.in), title = await t.item<Title>('t1');
    expect([...lengths, title.end - title.start].map((v) => Math.round(v * 30))).toEqual([60, 60, 60]);
    expect(t.problems).toEqual([]);
  });

  it('settings that are off can be looked at without switching them on', async ({ expect }) => {
    const t = await open(s), part = t.side.getByRole('region', { name: 'Shadow' });
    await t.select('c3');
    await part.getByRole('button', { name: 'Shadow', exact: true }).click();
    await part.getByText('Softness').waitFor();
    expect([(await t.state()).steps, (await t.item<Clip>('c3')).shadow]).toEqual([0, undefined]);
    await part.getByRole('switch', { name: 'Shadow' }).click();
    expect((await t.item<Clip>('c3')).shadow).toBeTruthy();
  });

  it('says when something is not at the playhead, and goes there', async ({ expect }) => {
    const t = await open(s), { side } = t;
    await t.seek(0);
    await t.select('t1');
    await t.button('Go there').click();
    // Behind its fade, where it can be seen.
    await until(expect, () => t.frame()).toBe(33);
    await until(expect, () => side.getByText('Not at the playhead').count()).toBe(0);
  });

  it('fades: a transition takes their place at that end only', async ({ expect }) => {
    const t = await open(s), { side } = t, slider = (name: string) => side.getByRole('spinbutton', { name });
    await t.select('c1');
    await t.tab('Sound');
    await side.getByText('The transition at the end is used instead of the fade.').waitFor();
    expect([await slider('Fade in').isEnabled(), await slider('Fade out').isEnabled()]).toEqual([true, false]);
    expect([await side.getByTitle('Drag to change the fade in').count(), await side.getByTitle('Drag to change the fade out').count()]).toEqual([1, 0]);
  });

  it('keeps a name that was typed but not confirmed when the page goes away', async ({ expect }) => {
    const t = await open(s), { page, side } = t, { id } = await t.project();
    await side.getByRole('textbox', { name: 'Name' }).click();
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+a' : 'Control+a');
    await page.keyboard.type('Not confirmed');
    await page.reload();
    await until(expect, async () => ((await s.bench.api.get(`/api/projects/${id}`)).body as { name: string }).name).toBe('Not confirmed');
  });

  it('messages leave dialogs their Escape key, and menus hand over the focus', async ({ expect }) => {
    const t = await open(s), { page } = t;
    await t.store((m) => m.notify({ kind: 'error', text: 'Something to read' }));
    await page.getByText('Something to read').first().waitFor();
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+k' : 'Control+k');
    await page.getByRole('dialog').waitFor();
    // F8 goes to the message, also from a window, and closing the message leads back.
    const focused = (inside: string) => page.evaluate((where) => !!document.activeElement?.closest(where), inside);
    await page.keyboard.press('F8');
    await until(expect, () => focused('[data-messages]')).toBe(true);
    await t.store((m) => m.notify({ kind: 'error', text: 'Something more' }));
    await page.keyboard.press('Enter');
    await until(expect, () => focused('[data-messages]')).toBe(true);
    await page.keyboard.press('Enter');
    await until(expect, () => focused('[role="dialog"]')).toBe(true);
    await t.store((m) => m.notify({ kind: 'error', text: 'Something to read' }));
    await page.keyboard.press('Escape');
    await until(expect, () => page.getByRole('dialog').count()).toBe(0);
    expect(await page.getByText('Something to read').count()).toBeGreaterThan(0);

    await page.getByRole('button', { name: /Theme\.mp3/ }).first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: /^Rename/ }).click();
    await until(expect, () => page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Name of the file');
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Name of the file');
  });

  it('effects: looked at before they are added, reordered, switched off, kept for later', async ({ expect }) => {
    const t = await open(s), { page, side } = t, stack = async (id = 'c1') => ((await t.item<Clip>(id)).effects ?? []).map((e) => `${e.type}${e.enabled === false ? ' off' : ''}`);
    const search = page.getByPlaceholder('Search effects');
    // The list fades out; what is typed meanwhile would still go to the old one.
    const add = async (words: string) => { await until(expect, () => search.count()).toBe(0); await side.getByRole('combobox', { name: 'Add effect' }).click(); await search.fill(words); };
    await t.select('c1');
    await t.tab('Effects');
    await add('vign');
    expect([await stack(), (await t.state()).steps]).toEqual([['vignette'], 0]);
    await page.keyboard.press('Escape');
    expect([await stack(), await search.inputValue()]).toEqual([[], '']);
    await page.keyboard.press('Escape');
    await add('vign');
    await page.keyboard.press('Enter');
    await add('film grain');
    await page.keyboard.press('Enter');
    expect([await stack(), (await t.state()).steps]).toEqual([['vignette', 'grain'], 2]);

    const grips = side.locator('[data-grip]'), a = (await grips.nth(0).boundingBox())!, b = (await grips.nth(1).boundingBox())!;
    await page.mouse.move(b.x + 6, b.y + 6);
    await page.mouse.down();
    await page.mouse.move(b.x + 6, a.y - 4, { steps: 6 });
    await page.mouse.up();
    expect(await stack()).toEqual(['grain', 'vignette']);
    await grips.nth(0).focus();
    await page.keyboard.press('ArrowDown');
    expect(await stack()).toEqual(['vignette', 'grain']);
    await side.getByRole('switch', { name: 'Vignette' }).click();
    expect(await stack()).toEqual(['vignette off', 'grain']);

    await t.button('More for effects').click();
    await page.getByRole('menuitem', { name: 'Save as own preset' }).click();
    await page.getByRole('dialog').getByRole('textbox').fill('My mood');
    await page.keyboard.press('Enter');
    await t.select('c3');
    await add('my mood');
    await page.keyboard.press('Enter');
    expect(await stack('c3')).toEqual(['vignette off', 'grain']);
    expect(t.problems).toEqual([]);
  });

  it('green screen and mask work together with the picture', async ({ expect }) => {
    const t = await open(s), { page, side } = t, item = () => t.item<Overlay>('c7');
    const heard = await page.evaluateHandle(() => { const list: string[] = []; addEventListener('rushes:edit-mask', (e) => list.push(String((e as CustomEvent).detail.id))); return list; });
    await t.select('c7');
    await t.seek(400);
    await t.tab('Effects');
    await side.getByRole('switch', { name: 'Green screen' }).click();
    await until(expect, () => t.button('Find it').isEnabled()).toBe(true);
    await t.button('Find it').click();
    expect((await item()).chroma!.color).not.toBe('#00b140');
    await t.tab('Picture');
    await side.getByRole('switch', { name: 'Mask' }).click();
    await t.button('Adjust in the picture').click();
    await until(expect, () => heard.jsonValue()).toEqual(['c7']);
    await t.button('Done').click();
    await until(expect, () => heard.jsonValue()).toEqual(['c7', 'null']);
    expect((await item()).mask!.type).toBe('ellipse');
    expect(t.problems).toEqual([]);
  });

  it('titles: typing, fonts, the look of new titles, all captions at once', async ({ expect }) => {
    const t = await open(s), { page, side } = t, title = () => t.item<Title>('t1');
    await t.select('t1');
    await side.getByRole('textbox', { name: 'Text', exact: true }).click();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type(' two');
    expect([(await title()).text, (await t.state()).steps]).toEqual(['Harbour diary two', 1]);
    // What was typed in one go goes in one go, although the picture and the timeline change with every letter.
    await page.keyboard.press('ControlOrMeta+z');
    expect((await title()).text).toBe('Harbour diary');
    await page.keyboard.press('ControlOrMeta+Shift+z');
    expect([(await title()).text, (await t.state()).steps]).toEqual(['Harbour diary two', 1]);

    await side.getByRole('combobox', { name: 'Font' }).click();
    await page.getByPlaceholder('Search fonts').fill('playfair');
    expect([(await title()).font, (await t.state()).busy]).toEqual(['playfair-display', true]);
    await page.keyboard.press('Escape');
    await until(expect, async () => (await title()).font).toBeUndefined();
    // The first Escape empties the search, the second one closes the list.
    expect(await page.getByPlaceholder('Search fonts').inputValue()).toBe('');
    await page.keyboard.press('Escape');
    await until(expect, () => page.getByPlaceholder('Search fonts').count()).toBe(0);
    await side.getByRole('combobox', { name: 'Font' }).click();
    await page.getByPlaceholder('Search fonts').fill('playfair');
    await page.keyboard.press('Enter');
    expect([(await title()).font, (await t.state()).steps]).toEqual(['playfair-display', 2]);

    await t.tab('Style');
    await t.button('On a dark box').click();
    const styled = await title();
    expect([styled.text, styled.box?.mode]).toEqual(['Harbour diary two', 'block']);
    await t.button('Use for new titles').click();
    await page.evaluate("import('/edit/actions.ts').then((a) => a.addTitleHere())");
    const added = (await t.project()).titles.at(-1)!;
    expect([added.text, added.box, added.font]).toEqual(['Your text', styled.box, styled.font]);

    const sizes = async () => new Set((await t.project()).titles.filter((x) => x.caption).map((x) => x.size)).size, bigger = async () => { await side.getByRole('slider', { name: 'Text size' }).focus(); await page.keyboard.press('ArrowRight'); };
    await t.select('k9');
    await t.tab('Text');
    await bigger();
    expect(await sizes()).toBe(1);
    await side.getByRole('switch', { name: 'Change the look of all captions together' }).click();
    await bigger();
    expect(await sizes()).toBe(2);
    expect(t.problems).toEqual([]);
  });

  it('motion: tiles that move under the pointer, animations, camera moves, freeze frame', async ({ expect }) => {
    const t = await open(s), { page, side } = t;
    await t.select('t1');
    await t.tab('Motion');
    const tile = side.locator('[data-live]').nth(1), look = () => tile.locator('canvas').evaluate((c: HTMLCanvasElement) => c.toDataURL());
    await tile.locator('canvas[data-drawn]').waitFor();
    const rest = await look();
    await page.mouse.move(700, 300);
    expect(await look()).toBe(rest);
    await tile.hover();
    await until(expect, look).not.toBe(rest);
    await t.button('Rise').click();
    await side.getByRole('radio', { name: 'Out', exact: true }).click();
    await t.button('Fade').click();
    const { animIn, animOut } = await t.item<Title>('t1');
    expect([animIn?.type, animOut?.type]).toEqual(['rise', 'fade']);

    await t.select('c6');
    await t.tab('Motion');
    await until(expect, () => t.button('Zoom in').count()).toBe(1);
    await t.button('Zoom in').click();
    expect((await t.item<Clip>('c6')).keyframes?.scale?.map((k) => k.v)).toEqual([1, 1.2]);
    await t.button('Remove size and position keyframes').click();
    expect((await t.item<Clip>('c6')).keyframes).toBeUndefined();

    await t.select('c1');
    await t.seek(45);
    await t.tab('Motion');
    await t.button('Freeze frame at playhead').click();
    await until(expect, async () => (await t.project()).clips.length).toBe(8);
    expect(t.problems).toEqual([]);
  });

  it('sound: loudness, fades, music that makes room, beats, ending with the video', async ({ expect }) => {
    const t = await open(s), { page, side } = t, music = () => t.item<AudioItem>('c14');
    await t.select('c14');
    await t.button('Match YouTube loudness').click();
    await until(expect, () => t.button('Matches YouTube').isDisabled()).toBe(true);
    const handle = (await side.getByTitle('Drag to change the fade in').boundingBox())!, x = handle.x + handle.width / 2, y = handle.y + handle.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 40, y, { steps: 4 });
    await page.mouse.up();
    expect((await music()).fadeIn).toBeGreaterThan(4);

    const duck = side.getByRole('switch', { name: 'Lower while people speak' });
    await until(expect, () => duck.isEnabled()).toBe(true);
    await duck.click();
    await until(expect, async () => (await music()).keyframes?.volume?.length ?? 0).toBeGreaterThan(3);
    const before = (await music()).keyframes!.volume!;
    await t.store((m) => m.commit('Mute a clip', (p) => ({ ...p, clips: p.clips.map((c) => (c.id === 'c4' ? { ...c, muted: true } : c)) })));
    // The curve follows the speech by itself, within the same step.
    const followed = (await music()).keyframes!.volume!, lowUntil = (curve: Keyframe[]) => { const low = Math.min(...curve.map((k) => k.v)); return Math.max(...curve.filter((k) => k.v < low + 0.001).map((k) => k.t)); };
    // Nobody speaks in the clip after it, which is only noise.
    expect([lowUntil(before), lowUntil(followed)].map(Math.round)).toEqual([21, 16]);
    await t.store((m) => m.undo());
    expect((await music()).keyframes!.volume).toEqual(before);
    await t.store((m) => m.redo());
    expect(await t.button('Update').count()).toBe(0);
    // Once somebody has changed it, it stays as it is until it is made anew.
    await t.store((m) => m.commit('Volume', (p) => ({ ...p, audio: p.audio.map((a) => (a.id === 'c14' ? { ...a, keyframes: { volume: a.keyframes!.volume!.slice(0, 3) } } : a)) })));
    await t.store((m) => m.commit('Hear it again', (p) => ({ ...p, clips: p.clips.map((c) => (c.id === 'c4' ? { ...c, muted: undefined } : c)) })));
    expect((await music()).keyframes!.volume).toEqual(followed.slice(0, 3));
    await t.button('Update').click();
    expect((await music()).keyframes!.volume).toEqual(before);
    await duck.click();
    expect([(await music()).duck, (await music()).keyframes]).toEqual([undefined, undefined]);

    await t.tab('Timing');
    await t.button('Detect beats').click();
    await until(expect, async () => (await music()).beats?.length ?? 0).toBeGreaterThan(50);
    const { beats } = await music();
    expect(beats![5] - beats![4]).toBeCloseTo(0.5, 1);
    await t.button('Add markers').click();
    await page.getByRole('menuitem', { name: 'On every fourth beat' }).click();
    expect((await t.project()).markers!.length).toBeGreaterThan(12);
    await t.store((m) => m.commit('Shorter', (p) => ({ ...p, audio: p.audio.map((a) => (a.id === 'c14' ? { ...a, out: 12 } : a)) })));
    await t.button('End with the video').click();
    expect((await music()).out).toBeCloseTo(30);
    expect(t.problems).toEqual([]);
  });

  it('transitions and markers', async ({ expect }) => {
    const t = await open(s), { page, side } = t, cuts = async () => (await t.project()).clips.map((c) => c.transition?.type ?? '-').join(' ');
    await t.store((m) => m.selectTransition('c2'));
    await t.button('Wipe').click();
    // It is played at once, and again whenever somebody asks for it; the playhead goes back afterwards.
    await until(expect, () => t.frame()).toBeGreaterThan(150);
    await until(expect, () => t.frame()).toBe(0);
    await t.button('Play the cut').click();
    await until(expect, () => t.frame()).toBeGreaterThan(150);
    await until(expect, () => t.frame()).toBe(0);
    await side.getByRole('slider', { name: 'Length' }).focus();
    await page.keyboard.press('PageUp');
    expect((await t.item<Clip>('c2')).transition!.duration).toBeCloseTo(1.2);
    await side.getByRole('button', { name: /^Use at all/ }).click();
    expect(await cuts()).toBe('- wipe wipe wipe wipe wipe');
    await t.button('Remove transition').click();
    expect(await cuts()).toBe('- - wipe wipe wipe wipe');

    const markers = async () => (await t.project()).markers!.map((m) => `${m.t} ${m.name}${m.chapter ? ' *' : ''}`);
    await t.store((m) => m.selectMarker('m2'));
    await side.getByRole('textbox', { name: 'Name' }).fill('Boats');
    await page.keyboard.press('Enter');
    await side.getByRole('switch', { name: 'Chapter' }).click();
    expect(await markers()).toEqual(['0 Intro *', '11 Boats', '21 Old harbour *']);
    await t.button('Marker after').click();
    await side.getByRole('button', { name: /^Time: / }).click();
    await page.keyboard.type('22');
    await page.keyboard.press('Enter');
    expect((await markers()).at(-1)).toBe('22 Old harbour *');
    // A click on a chapter goes there, and the name above is the one of that chapter.
    await side.getByRole('button', { name: '0:00 Intro' }).click();
    expect([await t.frame(), await side.getByRole('textbox', { name: 'Name' }).inputValue()]).toEqual([0, 'Intro']);
    await side.getByRole('button', { name: '0:22 Old harbour' }).click();
    expect([await t.frame(), await side.getByRole('textbox', { name: 'Name' }).inputValue()]).toEqual([660, 'Old harbour']);
    expect(await side.locator('li [aria-current]').allInnerTexts()).toHaveLength(1);
    await t.button('Delete marker').click();
    expect((await markers()).length).toBe(2);
    expect(t.problems).toEqual([]);
  });

  it('the whole video: format, own size, loudness, chapters', async ({ expect }) => {
    const t = await open(s), { page, side } = t;
    const choose = async (name: RegExp) => { await side.getByRole('combobox', { name: 'Size' }).click(); await page.getByRole('option', { name }).click(); };
    await t.button('Check loudness').click();
    await t.button('Check again').waitFor({ timeout: 60_000 });
    const lufs = -Number(/−(\d+\.\d) LUFS/.exec((await side.getByRole('region', { name: 'Sound of the whole video' }).textContent())!)?.[1]);
    expect(lufs).toBeGreaterThan(-30);
    expect(lufs).toBeLessThan(-14.7);
    await side.getByRole('button', { name: /^Set volume to/ }).click();
    expect((await t.project()).master!.volume).toBeCloseTo(10 ** ((-14 - lufs) / 20), 1);
    await side.getByText('Just right for YouTube.').waitFor({ timeout: 60_000 });

    await choose(/^Shorts/);
    const tall = await t.project();
    expect([tall.width, tall.height, tall.clips[0].fit]).toEqual([1080, 1920, 'cover']);
    await choose(/^Another size/);
    await side.getByRole('spinbutton', { name: 'Width' }).click();
    await page.keyboard.type('1200');
    await page.keyboard.press('Enter');
    expect((await t.project()).width).toBe(1200);

    await t.button('Copy for YouTube').click();
    await until(expect, () => page.evaluate(() => navigator.clipboard.readText())).toBe('0:00 Intro\n0:11 The boat builder\n0:21 Old harbour');
    expect(t.problems).toEqual([]);
  });

  it('while playing, only the values that change are drawn again', async ({ expect }) => {
    const t = await open(s), { side } = t;
    await t.select('c1');
    await t.store((m) => m.commit('Animate', (p) => ({ ...p, clips: p.clips.map((c) => (c.id === 'c1' ? { ...c, keyframes: { scale: [{ t: 0, v: 1 }, { t: 6, v: 2 }] } } : c)) })));
    const number = await t.row('Size').getByRole('spinbutton').elementHandle();
    const seen = await side.getByRole('tabpanel').evaluate((panel, field) => new Promise<{ values: string[]; rows: string[] }>((done) => {
      const rows = new Set<string>(), values = new Set<string>();
      const watcher = new MutationObserver((list) => {
        for (const m of list) { const el = m.target instanceof Element ? m.target : m.target.parentElement; rows.add(el?.closest('[role=group]')?.getAttribute('aria-label') ?? el?.className ?? ''); }
        values.add((field as HTMLInputElement).value);
        if (values.size > 3) { watcher.disconnect(); done({ values: [...values], rows: [...rows] }); }
      });
      watcher.observe(panel, { subtree: true, childList: true, attributes: true, characterData: true });
      // The runner would rewrite an import() here.
      void (0, eval)("import('/engine/player.ts').then(({ player }) => player.play())");
    }), number);
    expect(seen.rows).toEqual(['Size']);
  });
});
