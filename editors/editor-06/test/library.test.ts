// The library in a real browser: every panel with mouse and keyboard, imports, recording, and a thousand files.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, it, type ExpectStatic } from 'vitest';
import type { Project } from '../src/shared/types';
import { example, startWorld, type World } from './library/page';

let w: World;
beforeAll(async () => { w = await startWorld(); });
afterAll(async () => { await w?.stop(); });

/** Patient enough for a computer that is busy with other tests. */
const until = <T>(expect: ExpectStatic, look: () => T) => expect.poll(look, { timeout: 25_000 });
const captions = (p: Project) => p.titles.filter((t) => t.caption).sort((a, b) => a.start - b.start);
const CUBE = `TITLE "Night"\nLUT_3D_SIZE 2\n${Array.from({ length: 8 }, (_, i) => `${(i & 1) * 0.5} ${((i >> 1) & 1) * 0.6} ${i >> 2}`).join('\n')}\n`;

describe.concurrent('library', () => {
  it('imports files, says what is wrong with broken ones, and routes subtitles and looks', async ({ expect }) => {
    const e = await w.open({ project: {} });
    await e.choose(e.page.getByRole('button', { name: 'Import files' }).first(), 'garbage.mp4', 'empty.mp4', 'small25.mp4');
    const tray = e.page.getByRole('region', { name: 'Imports' }), failed = tray.getByRole('listitem').filter({ hasText: 'garbage.mp4' });
    await until(expect, () => failed.getByRole('alert').textContent()).toMatch(/^This file is not a video/);
    await until(expect, () => tray.getByRole('listitem').filter({ hasText: 'empty.mp4' }).getByRole('alert').textContent()).toMatch(/empty/i);
    await until(expect, () => e.tile('small25.mp4').count()).toBe(1);
    // Told once, and without an offer that cannot help.
    expect([await e.lib.getByText('garbage.mp4').count(), await failed.getByRole('button', { name: 'Try garbage.mp4 again' }).count()]).toEqual([0, 0]);
    await tray.getByRole('button', { name: 'Dismiss garbage.mp4' }).click();
    await until(expect, () => failed.count()).toBe(0);
    await tray.getByRole('button', { name: 'Dismiss empty.mp4' }).click();
    await e.dropFiles({ name: 'subs.srt', text: '1\n00:00:01,000 --> 00:00:02,500\nHello there\n\n2\n00:00:03,000 --> 00:00:04,000\nBye\n' });
    await until(expect, async () => captions(await e.project()).map((c) => `${c.start}-${c.end} ${c.text}`)).toEqual(['1-2.5 Hello there', '3-4 Bye']);
    await e.lib.getByRole('heading', { name: 'Captions' }).waitFor();
    await e.dropFiles({ name: 'broken.cube', text: 'nothing' }, { name: 'night.cube', text: CUBE });
    await until(expect, async () => Object.values((await e.project()).luts ?? {}).map((l) => l.name)).toEqual(['Night']);
    await e.page.getByText('broken.cube could not be read as a colour look').first().waitFor();
    await e.lib.getByRole('heading', { name: 'Effects' }).waitFor();
    expect(e.problems).toEqual([]);
    await e.close();
  });

  it('files: skimming, choosing a part, adding, renaming, filters, deleting with a warning and undo', async ({ expect }) => {
    const [talk, sunset] = await Promise.all([w.copy('landscape.mp4', 'Talk.mp4'), w.copy('small25.mp4', 'Sunset.mp4'), w.copy('photo.jpg', 'Harbour.jpg')]);
    const e = await w.open({ project: { ...example(w.media), clips: [talk, sunset].map((m, i) => ({ id: `c${i}`, mediaId: m.id, start: i * 5, in: 0, out: 5, volume: 1, fadeIn: 0, fadeOut: 0 })) } }), { page } = e;
    const tile = e.tile('Talk.mp4'), box = (await tile.boundingBox())!, y = box.y + 40;
    await page.mouse.move(box.x + box.width * 0.25, y);
    await page.keyboard.press('i');
    await page.mouse.move(box.x + box.width * 0.5, y, { steps: 3 });
    await page.keyboard.press('o');
    await until(expect, () => tile.textContent()).toContain('0:03 of 0:12');
    await tile.getByRole('button', { name: 'Add this part to the timeline' }).click();
    const added = (await e.project()).clips.at(-1)!;
    expect([added.mediaId, Math.round(added.in * 10) / 10, Math.round(added.out * 10) / 10, added.start]).toEqual([talk.id, 3, 6, 10]);
    // The same with keys: append, insert at the playhead, on top of it. A click before leaves the keys as they are.
    await page.mouse.click(box.x + box.width * 0.75, y);
    await page.keyboard.press('o');
    await until(expect, () => tile.textContent()).toContain('0:06 of 0:12');
    await page.keyboard.press('e');
    await until(expect, () => e.step()).toMatch(/^2 /);
    await e.seek(1);
    await page.keyboard.press('Shift+I');
    await until(expect, () => e.step()).toMatch(/^3 /);
    await page.keyboard.press('p');
    await until(expect, () => e.step()).toMatch(/^4 /);
    const p = await e.project(), length = (c: { in: number; out: number }) => Math.round(c.out - c.in);
    expect([p.clips.length, length(p.clips.at(-1)!), p.clips[1].start, length(p.clips[1]), p.overlays!.map((o) => Math.round(o.start))]).toEqual([6, 6, 1, 6, [7]]);
    // Backspace now means what was added last, not the file.
    await page.keyboard.press('Backspace');
    await until(expect, async () => (await e.project()).overlays?.length ?? 0).toBe(0);
    expect(await tile.count()).toBe(1);
    await page.mouse.move(box.x + 20, y);
    await page.keyboard.press('x');
    await until(expect, () => tile.textContent()).not.toContain(' of ');
    // The keys belong to the timeline again as soon as the pointer has left.
    await page.mouse.move(900, 300);
    await page.keyboard.press('i');
    expect(await page.evaluate(() => Rushes.useEditor.getState().range)).not.toBeNull();

    // Files of this project come first; the others are there for all projects.
    await until(expect, () => e.tile('Harbour.jpg').count()).toBe(0);
    await e.view('All files');
    await e.tile('Harbour.jpg').click();
    await page.keyboard.press('F2');
    await e.lib.getByRole('textbox', { name: 'Name of the file' }).fill('Cover.jpg');
    await page.keyboard.press('Enter');
    await until(expect, async () => (await e.files()).some((m) => m.name === 'Cover.jpg')).toBe(true);
    const unused = async () => { await e.button('Sort and filter').click(); await page.getByRole('menuitemcheckbox', { name: 'Only files not used yet' }).click(); };
    await unused();
    await until(expect, () => e.tile('Sunset.mp4').count()).toBe(0);
    expect(await e.tile('Cover.jpg').count()).toBe(1);
    await unused();
    await e.view('Sounds');
    await until(expect, () => e.tile('Sunset.mp4').count()).toBe(0);
    expect(await e.tile('voice.m4a').count()).toBe(1);
    await e.view('All');

    await e.tile('Sunset.mp4').click();
    await page.keyboard.press('Delete');
    const ask = page.getByRole('alertdialog').or(page.getByRole('dialog'));
    expect(await ask.textContent()).toContain('It is used on the timeline');
    await ask.getByRole('button', { name: 'Delete file' }).click();
    await until(expect, async () => (await e.project()).clips.some((c) => c.mediaId === sunset.id)).toBe(false);
    expect((await e.files()).some((m) => m.id === sunset.id)).toBe(false);
    await e.undo();
    await until(expect, async () => (await e.files()).some((m) => m.id === sunset.id) && (await e.project()).clips.some((c) => c.mediaId === sunset.id)).toBe(true);

    await page.evaluate((id) => window.dispatchEvent(new CustomEvent('rushes:reveal-media', { detail: { id } })), sunset.id);
    await until(expect, () => e.lib.locator(`[data-media-id="${sunset.id}"]`).getAttribute('class')).toMatch(/flash/);
    await e.button('Show as a list').click();
    await e.tile('Sunset.mp4').click();
    await e.tile('voice.m4a').click({ modifiers: ['Shift'] });
    expect(await e.lib.getByRole('status').textContent()).toMatch(/^\d selected/);
    expect(e.problems).toEqual([]);
    await e.close();
  });

  it('previews a file: plays, marks a part, adds it, and tells the facts', async ({ expect }) => {
    const e = await w.open(), { page } = e;
    await e.tile('landscape.mp4').hover();
    await e.tile('landscape.mp4').getByRole('button', { name: 'Preview' }).click();
    const dialog = page.getByRole('dialog', { name: 'landscape.mp4' });
    await until(expect, () => dialog.textContent()).toContain('1920 × 1080');
    await until(expect, () => dialog.locator('video').evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThan(1);
    await dialog.getByRole('button', { name: 'Play', exact: true }).click();
    await until(expect, () => dialog.locator('video').evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0.3);
    await page.keyboard.press('k');
    await page.keyboard.press('Home');
    for (let i = 0; i < 2; i++) await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('i');
    for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('o');
    // Counted in frames, both ends included, and the numbers can be written.
    const field = (text: string) => dialog.getByRole('button', { name: text, exact: true });
    for (const text of ['In: 00:00:02:00', 'Out: 00:00:05:00']) await field(text).waitFor();
    await field('Length: 00:00:03:01').click();
    await page.keyboard.type('00:00:02:15');
    await page.keyboard.press('Enter');
    await field('Out: 00:00:04:14').waitFor();
    await dialog.getByRole('button', { name: 'Append' }).click();
    const added = (await e.project()).clips.at(-1)!;
    expect([added.in, added.out]).toEqual([2, 4.5]);
    await until(expect, () => dialog.count()).toBe(0);

    // AC-3 sound: the browser shows the picture and stays silent. Then the prepared data takes over.
    await e.view('All files');
    await e.tile('surround.mkv').hover();
    await e.tile('surround.mkv').getByRole('button', { name: 'Preview' }).click();
    const other = page.getByRole('dialog', { name: 'surround.mkv' });
    await other.getByRole('button', { name: 'Play', exact: true }).click();
    await until(expect, () => other.locator('[data-way]').getAttribute('data-way')).toBe('prepared');
    await until(expect, () => other.textContent()).toMatch(/00:00:01:\d\d/);
    await e.close();
  });

  it('titles, shapes, layers and stickers: found, added at the playhead, kept as a style', async ({ expect }) => {
    const e = await w.open(), { page } = e;
    await e.seek(2);
    await e.panel('Titles');
    await e.search('lower third');
    await until(expect, () => e.lib.locator('[data-library-id]').count()).toBeGreaterThan(1);
    await e.search('');
    await e.button('Yellow tape').click();
    expect((await e.project()).titles[0]).toMatchObject({ start: 2, color: '#141414' });
    expect(await e.step()).toMatch(/^1 /);
    await e.button('Save selected title as style').click();
    await page.getByRole('dialog').getByRole('textbox', { name: 'Name' }).fill('House style');
    await page.keyboard.press('Enter');
    await e.button('House style').waitFor();
    await e.view('Change selected');
    await e.button('Plain').click();
    expect((await e.project()).titles.map((t) => t.color)).toEqual(['#ffffff']);

    await e.panel('Shapes');
    await e.button('Arrow left').click();
    await e.view('Areas');
    await e.lib.getByText('Pixelate an area').click();
    await e.search('rocket');
    await e.button(/^Rocket/).click();
    const p = await e.project();
    expect([p.overlays!.map((o) => o.kind).sort(), p.titles.at(-1)!.text, p.overlays!.every((o) => o.start === 2)]).toEqual([['blur', 'shape'], '🚀', true]);
    await e.search('qqqqq');
    await e.lib.getByText('Clear search').click();
    // The look of a tile is really drawn.
    await e.panel('Titles');
    await until(expect, () => e.lib.locator('[data-library-id] canvas[data-drawn]').count()).toBeGreaterThan(3);
    expect(e.problems).toEqual([]);
    await e.close();
  });

  it('templates: saved from the timeline with a name, there after a reload and in other projects, added with a click', async ({ expect }) => {
    const e = await w.open({ project: { ...example(w.media), titles: [{ id: 'name', text: 'Mia Fischer', start: 1, end: 3, x: 0.3, y: 0.8, size: 0.06, color: '#ffffff', track: 2 }], overlays: [{ id: 'logo', kind: 'media', mediaId: w.media['photo.jpg'].id, track: 1, start: 1.5, in: 0, out: 2, volume: 1, fadeIn: 0, fadeOut: 0, scale: 0.2, x: 0.85, y: 0.2 }] } }), { page } = e;
    await e.panel('Templates');
    expect(await e.button('Save selection').isDisabled()).toBe(true);
    await e.select('name', 'logo');
    await e.button('Save selection').click();
    const name = e.lib.getByRole('textbox', { name: 'Name of the template' });
    await until(expect, () => name.evaluate((el) => el === document.activeElement)).toBe(true);
    await page.keyboard.type('Name card');
    await page.keyboard.press('Enter');
    await e.button('Name card').waitFor();
    await e.reload();
    await until(expect, () => e.lib.locator('[data-library-id] canvas[data-drawn]').count()).toBe(1);
    await e.seek(5);
    await e.button('Name card').click();
    expect(await e.step()).toBe('1 Add template Name card');
    const p = await e.project();
    expect([p.titles.map((t) => [t.start, t.end]), p.overlays!.map((o) => o.start), p.clips.length]).toEqual([[[1, 3], [5, 7]], [1.5, 5.5], 3]);
    await e.button('More').click();
    await e.menu('Rename');
    await until(expect, () => name.evaluate((el) => el === document.activeElement)).toBe(true);
    await page.keyboard.type('Lower third');
    await page.keyboard.press('Enter');
    await e.button('Lower third').click({ button: 'right' });
    await e.menu('Delete template');
    await until(expect, () => e.button('Lower third').count()).toBe(0);
    await page.getByRole('button', { name: 'Undo', exact: true }).last().click();
    await until(expect, () => e.button('Lower third').count()).toBe(1);
    // With the keyboard alone: Enter goes on from the search to what it found.
    await e.lib.getByPlaceholder('Search templates').click();
    await page.keyboard.type('third');
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Lower third');
    await page.keyboard.press('Enter');
    await until(expect, () => e.step()).toBe('2 Add template Lower third');
    expect(e.problems).toEqual([]);
    await e.close();
  });

  it('captions: a script timed to the speech, writing in the list, find and replace, files out and in', async ({ expect }) => {
    const e = await w.open(), { page } = e;
    await e.panel('Captions');
    await e.lib.getByRole('button', { name: /^Paste a script/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Time a script to the speech' });
    await dialog.getByRole('textbox', { name: 'Script' }).fill('We left before sunrise. The fog was already here. Every boat has a story.');
    for (const box of await dialog.getByRole('checkbox', { name: /^Main/ }).all()) if (await box.isChecked()) await box.click();
    await dialog.getByRole('checkbox', { name: /Sound 1/ }).check();
    await dialog.getByRole('button', { name: /^Add \d captions$/ }).click();
    // The voice speaks for 1.8 of every 3 seconds.
    const timed = captions(await e.project());
    expect(timed.length).toBeGreaterThanOrEqual(3);
    for (const c of timed) expect(c.start % 3 < 1.9 || c.start % 3 > 2.75, `${c.start} ${c.text}`).toBe(true);
    expect(timed.map((c) => c.text).join(' ')).toBe('We left before sunrise. The fog was already here. Every boat has a story.');

    const line = (n: number) => e.lib.locator('[data-caption-id] textarea').nth(n);
    const texts = async () => captions(await e.project()).map((c) => c.text);
    const before = await texts(), first = before[0], cut = first.indexOf(' left') + 5;
    await line(0).click();
    await line(0).evaluate((el: HTMLTextAreaElement, at) => el.setSelectionRange(at, at), cut);
    await page.keyboard.press('Enter');
    await until(expect, async () => (await texts()).slice(0, 2)).toEqual([first.slice(0, cut), first.slice(cut).trim()]);
    // The cursor stands at the start of the second half; Backspace joins them again.
    await page.keyboard.press('Backspace');
    await until(expect, texts).toEqual(before);
    await page.keyboard.type('really ');
    await until(expect, async () => (await texts())[0]).toContain('really');
    expect(await e.step()).toContain('Edit caption');

    // The cursor is in the search at once, so nothing that is typed is taken for a shortcut.
    await e.button('Find and replace').click();
    await page.keyboard.type('fog');
    await until(expect, () => e.lib.getByRole('searchbox').inputValue()).toBe('fog');
    await e.lib.getByRole('textbox', { name: 'Replace with' }).fill('mist');
    await e.button('Replace 1 place').click();
    await until(expect, async () => (await texts()).join(' ')).toContain('The mist was');
    await e.search('');
    await e.button('Find and replace').click();
    expect(await e.button('Find and replace').evaluate((b) => b === document.activeElement)).toBe(true);

    const download = page.waitForEvent('download');
    await e.button('More for captions').click();
    await page.getByRole('menuitem', { name: 'Export' }).hover();
    await page.getByRole('menuitem', { name: /Subtitles for YouTube/ }).click();
    const srt = readFileSync(await (await download).path(), 'utf8'), saved = captions(await e.project());
    await e.button('More for captions').click();
    await e.menu('Delete all captions');
    await until(expect, async () => (await texts()).length).toBe(0);
    await e.dropFiles({ name: 'back.srt', text: srt });
    await until(expect, texts).toEqual(saved.map((c) => c.text));
    captions(await e.project()).forEach((c, i) => expect(Math.abs(c.start - saved[i].start) + Math.abs(c.end - saved[i].end)).toBeLessThan(0.04));

    // One style and place for all of them.
    await e.view('Look');
    await e.view('Top');
    await e.button('On a box').click();
    expect(captions(await e.project()).every((c) => c.y < 0.2 && !!c.box)).toBe(true);
    expect(e.problems).toEqual([]);
    await e.close();
  });

  it('captions typed while the video plays end where Enter was pressed', async ({ expect }) => {
    const e = await w.open(), { page } = e;
    await e.panel('Captions');
    await e.lib.getByRole('button', { name: /^Type while it plays/ }).click();
    const area = e.lib.getByRole('textbox', { name: 'What is being said' });
    await area.waitFor();
    await e.seek(1.5);
    await page.keyboard.type('First words');
    await e.seek(2.5);
    await page.keyboard.press('Enter');
    await e.seek(4);
    await page.keyboard.type('Next one');
    await e.seek(5);
    await page.keyboard.press('Enter');
    await until(expect, async () => captions(await e.project()).map((c) => [c.text, c.end])).toEqual([['First words', 2.5], ['Next one', 5]]);
    const [a, b] = captions(await e.project());
    expect(a.start).toBeLessThan(1.5);
    expect(b.start).toBeGreaterThanOrEqual(a.end);
    await e.button('Done').click();
    await e.lib.locator('[data-caption-id]').first().waitFor();
    await e.close();
  });

  it('sound effects are uploaded once and placed at the playhead on a free track', async ({ expect }) => {
    const e = await w.open(), isWhoosh = (m: { name: string }) => m.name === 'Fast whoosh.wav';
    await e.panel('Audio');
    await e.search('whoosh');
    await e.button('Fast whoosh').hover();
    for (const [n, time] of [[1, 1], [2, 5]] as const) {
      await e.seek(time);
      await e.lib.locator('[data-library-id="whoosh-fast"], [data-library-id]').filter({ hasText: 'Fast whoosh' }).getByRole('button', { name: 'Add at playhead' }).click();
      await until(expect, async () => (await e.project()).audio.length).toBe(1 + n);
    }
    const added = (await e.project()).audio.filter((a) => a.id !== 'voice');
    expect([added.map((a) => a.start), new Set(added.map((a) => a.mediaId)).size, (await e.files()).filter(isWhoosh).length]).toEqual([[1, 5], 1, 1]);
    expect(added.every((a) => a.track !== 1)).toBe(true);
    await e.close();
  });

  it('transitions, effects and looks go onto cuts and clips, with strength, favourites and automatic ones', async ({ expect }) => {
    const e = await w.open(), { page } = e, transitions = async () => (await e.project()).clips.map((c) => c.transition?.type ?? null);
    await e.seek(6.9);
    await e.panel('Transitions');
    await e.button('Dip to black').click();
    expect(await transitions()).toEqual([null, null, 'dip-black']);
    await page.keyboard.press('Space');
    await e.button('Use this transition at all cuts').click();
    expect(await transitions()).toEqual([null, 'dip-black', 'dip-black']);
    await e.button('More for transitions').click();
    await e.menu('Remove all transitions');
    expect(await transitions()).toEqual([null, null, null]);
    const tile = e.lib.locator('[data-library-id="push"]').first();
    await tile.scrollIntoViewIfNeeded();
    await tile.hover();
    await tile.getByRole('button', { name: 'Add to favourites' }).click();
    await e.button('Auto').click();
    await page.getByRole('radio', { name: 'Favourites' }).click();
    await page.getByRole('button', { name: 'Add at 2 cuts' }).click();
    expect(await transitions()).toEqual([null, 'push', 'push']);

    await e.panel('Effects');
    await e.select('b');
    await e.button('Vivid').click();
    expect((await e.project()).clips[1].look).toEqual({ id: 'vivid', amount: 1 });
    const strength = e.lib.getByRole('slider', { name: 'Vivid' });
    await strength.focus();
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft');
    expect((await e.project()).clips[1].look!.amount).toBeLessThan(1);
    await e.view('Effects');
    await e.button('Vignette').click();
    await e.button('Turn off Vignette').click();
    expect((await e.project()).clips[1].effects).toMatchObject([{ type: 'vignette', enabled: false }]);
    await e.button('Remove Vignette').click();
    expect((await e.project()).clips[1].effects ?? []).toEqual([]);
    await e.view('Colour looks');
    await e.choose(e.button('Import a .cube look'), { name: 'night.cube', mimeType: 'text/plain', buffer: Buffer.from(CUBE) });
    await until(expect, async () => { const p = await e.project(); return p.luts?.[p.clips[1].lut?.id ?? '']?.name; }).toBe('Night');
    // Written by an older program for Windows.
    await e.choose(e.button('Import a .cube look'), { name: 'old.cube', mimeType: 'text/plain', buffer: Buffer.from(CUBE.replace('Night', 'Größe'), 'latin1') });
    await until(expect, async () => { const p = await e.project(); return p.luts?.[p.clips[1].lut?.id ?? '']?.name; }).toBe('Größe');
    expect(e.problems).toEqual([]);
    await e.close();
  });

  it('drags of every kind land on the timeline', async ({ expect }) => {
    const e = await w.open(), { page } = e, main = (await page.locator('[data-timeline-scroller]').boundingBox())!;
    // Where 5 s is on the main track.
    const place = await page.evaluate(() => { const at = (id: string) => { const r = document.querySelector(`[data-item-id="${id}"], [data-id="${id}"]`)?.getBoundingClientRect(); return r && { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }; return at('b') ?? null; });
    const y = place?.y ?? main.y + main.height * 0.55, x = place?.x ?? main.x + main.width * 0.5;
    const count = async () => { const p = await e.project(); return [p.clips.length, p.overlays?.length ?? 0, p.titles.length, p.audio.length, p.clips.filter((c) => c.look).length]; };
    await e.drag(e.tile('landscape.mp4'), x, y);
    await until(expect, count).toEqual([4, 0, 0, 1, 0]);
    await e.undo();
    await e.panel('Titles');
    await e.drag(e.button('Plain'), x, y - 70);
    await until(expect, count).toEqual([3, 0, 1, 1, 0]);
    await e.panel('Effects');
    await e.drag(e.button('Vivid'), x, y);
    await until(expect, count).toEqual([3, 0, 1, 1, 1]);
    expect(await page.evaluate(() => window.__rushesDrag ?? null)).toBeNull();
    // Escape in the middle of a drag changes nothing.
    const steps = await e.step();
    await e.panel('Shapes');
    const b = (await e.button('Circle').boundingBox())!;
    await page.mouse.move(b.x + 20, b.y + 20); await page.mouse.down(); await page.mouse.move(b.x + 40, b.y + 30, { steps: 4 }); await page.mouse.move(x, y, { steps: 6 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    expect(await e.step()).toBe(steps);
    await e.close();
  });

  it('records a voice-over at the playhead, also when another panel is open', async ({ expect }) => {
    const e = await w.open(), { page } = e;
    await e.seek(1);
    await page.keyboard.press('r');
    await until(expect, () => e.lib.getByRole('timer').count()).toBe(1);
    await until(expect, () => e.button('Stop').count()).toBe(1);
    await until(expect, () => page.evaluate(() => Rushes.player.state.frame)).toBeGreaterThan(50);
    await e.panel('Titles');
    await page.getByRole('status').filter({ hasText: 'Recording' }).getByRole('button', { name: 'Stop' }).click();
    await until(expect, async () => (await e.project()).audio.length).toBe(2);
    const p = await e.project(), clip = p.audio.find((a) => a.id !== 'voice')!, file = (await e.files()).find((m) => m.id === clip.mediaId)!;
    expect([clip.start, clip.track, file.name]).toEqual([1, 2, 'Voice-over 1.wav']);
    expect(clip.out - clip.in).toBeGreaterThan(0.6);
    expect(await page.evaluate(() => Rushes.player.state.frame)).toBe(30);
    await e.panel('Record');
    await e.button('Remove recording').click();
    await until(expect, async () => (await e.project()).audio.length).toBe(1);
    await e.close();
  });

  it('records the camera, and helps when a microphone is refused or does not answer', async ({ expect }) => {
    const e = await w.open(), { page } = e;
    await page.evaluate(() => { window.fakeMic = { error: 'NotAllowedError' }; });
    await e.panel('Record');
    await until(expect, () => e.lib.getByRole('alert').textContent()).toContain('may not use the microphone');
    await page.evaluate(() => { window.fakeMic = { hangs: true }; });
    await e.button('Try again').click();
    await until(expect, () => e.lib.getByRole('alert').textContent()).toContain('does not answer yet');
    await page.evaluate(() => { window.fakeMic = {}; });
    await e.button('Cancel').click();
    await e.button('Turn on').click();
    await until(expect, () => e.lib.textContent()).toContain('Good level');
    await e.view('Camera');
    await e.button('Turn on the camera').click();
    await e.button('Record').click();
    await e.button('Stop').waitFor();
    await page.waitForTimeout(1500);
    await e.button('Stop').click();
    await e.button('Add to timeline').click();
    await until(expect, async () => (await e.project()).clips.length).toBe(4);
    const last = (await e.project()).clips.at(-1)!, file = (await e.files()).find((m) => m.id === last.mediaId)!;
    expect([file.type, file.hasAudio, (file.duration ?? 0) > 0.8]).toEqual(['video', true, true]);
    await e.close();
  });

  it('records the screen and the camera at once and places one on top of the other', async ({ expect }) => {
    const e = await w.open(), { page } = e;
    await e.panel('Record');
    await e.view('Screen');
    await e.lib.getByRole('switch', { name: 'Camera as well' }).click();
    await e.button('Choose what to share').click();
    await until(expect, () => e.lib.locator('video').count()).toBe(2);
    await e.button('Record').click();
    await e.button('Stop').waitFor();
    // Another panel does not end it, and R does.
    await e.panel('Titles');
    await page.waitForTimeout(1500);
    await page.keyboard.press('r');
    await e.button('Add to timeline').click();
    await until(expect, async () => (await e.project()).overlays?.length ?? 0).toBe(1);
    const p = await e.project(), screen = p.clips.at(-1)!, face = p.overlays![0], names = Object.fromEntries((await e.files()).map((m) => [m.id, m.name]));
    expect([names[screen.mediaId], names[face.mediaId!], face.start === screen.start, face.scale! < 0.5]).toEqual([expect.stringMatching(/^Screen \d+\./), expect.stringMatching(/^Camera \d+\./), true, true]);
    expect(e.problems).toEqual([]);
    await e.close();
  });

  it('stays fast with a thousand files', async ({ expect }) => {
    const base = Object.values(w.media), at = (i: number) => base[i % base.length];
    const many = Array.from({ length: 1000 }, (_, i) => ({ ...at(i), id: i < base.length ? at(i).id : `m${String(i).padStart(16, '0')}`, name: `File ${i} ${at(i).name}` }));
    const e = await w.open({ before: async (page) => {
      await page.route('**/api/media', (r) => (r.request().method() === 'GET' ? r.fulfill({ json: { media: many } }) : r.continue()));
      await page.route(/\/api\/media\/m0000/, (r) => { const url = r.request().url(), id = /media\/(m\d+)/.exec(url)![1]; return r.continue({ url: url.replace(id, at(Number(id.slice(1))).id) }); });
    } }), { page } = e;
    await e.view('All files');
    await until(expect, () => e.lib.getByRole('status').textContent()).toMatch(/^10\d\d files$/);
    const box = (await e.lib.boundingBox())!;
    await page.mouse.move(box.x + 150, box.y + 300);
    await page.evaluate(() => { const w = window as unknown as { long: number }; w.long = 0; new PerformanceObserver((l) => { for (const x of l.getEntries()) w.long += x.duration; }).observe({ type: 'longtask' }); });
    let most = 0;
    for (let i = 0; i < 60; i++) { await page.mouse.wheel(0, 400); await page.waitForTimeout(16); most = Math.max(most, await e.lib.locator('[data-media-id]').count()); }
    expect(most).toBeLessThan(60);
    // Scrolling through them is no work that anybody notices.
    expect(await page.evaluate(() => (window as unknown as { long: number }).long)).toBeLessThan(600);
    await e.search('File 777');
    await until(expect, () => e.lib.getByRole('status').textContent()).toMatch(/^1 of \d+ files$/);
    await e.close();
  });

  it('the number keys open the panels in the order of the rail', async ({ expect }) => {
    const e = await w.open(), tools = e.page.getByRole('toolbar', { name: 'Tools', exact: true }).getByRole('button');
    const open = () => tools.evaluateAll((list) => list.map((b) => b.getAttribute('aria-pressed') === 'true').indexOf(true)), count = await tools.count();
    expect(count).toBeGreaterThan(8);
    for (let i = count - 1; i >= 0; i--) {
      await e.page.keyboard.press(String((i + 1) % 10));
      await until(expect, open).toBe(i);
    }
    expect(e.problems).toEqual([]);
    await e.close();
  });

  it('fits into narrow and wide panels, and every control has a name', async ({ expect }) => {
    const e = await w.open({ size: { width: 1280, height: 720 } }), { page } = e;
    for (const width of [300, 420]) {
      const b = (await e.lib.boundingBox())!;
      await page.mouse.move(b.x + b.width + 1, b.y + 150); await page.mouse.down(); await page.mouse.move(b.x + width + 1, b.y + 150, { steps: 4 }); await page.mouse.up();
      expect(Math.abs((await e.lib.boundingBox())!.width - width)).toBeLessThan(3);
      for (const name of ['Media', 'Record', 'Titles', 'Captions', 'Audio', 'Shapes', 'Transitions', 'Effects', 'Templates'] as const) {
        await e.panel(name);
        await page.waitForTimeout(150);
        const found = await e.lib.evaluate((lib) => {
          const edge = lib.getBoundingClientRect(), all = [...lib.querySelectorAll<HTMLElement>('button, input, textarea, [role=button], [role=slider], [role=radio]')].filter((x) => x.offsetParent && x.getBoundingClientRect().width > 0);
          const nameless = all.filter((x) => !(x.getAttribute('aria-label') || x.getAttribute('aria-labelledby') || x.textContent?.trim() || (x as HTMLInputElement).labels?.length)).map((x) => x.outerHTML.slice(0, 120));
          const outside = all.filter((x) => { const r = x.getBoundingClientRect(); return r.right > edge.right + 1 || r.left < edge.left - 1; }).map((x) => x.outerHTML.slice(0, 120));
          const cut = [...lib.querySelectorAll<HTMLElement>('button:not([role=switch])')].filter((x) => x.offsetParent && x.scrollWidth > x.clientWidth + 1).map((x) => x.textContent);
          return { nameless, outside, cut };
        });
        expect(found, `${name} at ${width}`).toEqual({ nameless: [], outside: [], cut: [] });
      }
    }
    await e.close();
  });
});
