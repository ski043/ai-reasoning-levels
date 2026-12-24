// What stands around the editing: search, keys, storage, project files, other windows, where the playhead was.
import { readFileSync, statSync } from 'node:fs';
import { afterAll, beforeAll, describe, it } from 'vitest';
import type { MediaItem, Project } from '../src/shared/types';
import { project } from './helpers/api';
import { command, focused, idOf, ready, startBench, type Bench } from './app/browser';
import { fixtures } from './fixtures.mjs';

const files = fixtures(['small25.mp4', 'mono.wav']);
let bench: Bench, video: MediaItem;
beforeAll(async () => {
  bench = await startBench('tools');
  video = await bench.api.upload(`${files}small25.mp4`);
  await bench.api.prepared(video.id);
});
afterAll(() => bench?.close());
const long = { timeout: 60_000 };
const saved = async (id: string): Promise<Project> => (await bench.api.get(`/api/projects/${id}`)).body;
const twoClips = (name: string) => bench.api.create(project({ name, fps: 25, clips: [{ mediaId: video.id, out: 3 }, { mediaId: video.id, start: 3, in: 3, out: 6 }] }));

describe.concurrent('around the editing', () => {
  it('finds effects, settings and what other editors call things', async ({ expect }) => {
    const p = await twoClips('Search'), { page, problems } = await bench.visit(`/?project=${p.id}`);
    await ready(page);
    await page.locator('[data-item-id]').first().click();
    await command(page, 'gaussian blur');
    await expect.poll(async () => (await saved(p.id)).clips[0].effects?.map((e) => e.type), long).toEqual(['blur']);
    await command(page, 'opacity');
    await expect.poll(() => focused(page)).toMatch(/^Opacity/);
    await page.keyboard.press('ControlOrMeta+k');
    const search = page.getByRole('combobox', { name: 'Search commands, effects, settings and files' }), first = page.locator('#palette-list [role=option]').first();
    for (const [words, name] of [['razor', /^Blade tool|^Split/], ['ripple delete', /^Delete/], ['timecode', /^Go to a time/], ['green screen', /^Green screen/i], ['solo', /^Hear only/], ['sepia', /./]] as const) {
      await search.fill(words);
      await expect.poll(() => first.innerText()).toMatch(name);
    }
    expect(problems).toEqual([]);
  });

  it('gives a command another key, everywhere and for good', async ({ expect }) => {
    const p = await twoClips('Keys'), { page, problems } = await bench.visit(`/?project=${p.id}`);
    await ready(page);
    await page.keyboard.press('?');
    const window = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
    await window.getByRole('searchbox').fill('split');
    await window.getByRole('button', { name: /^Split, S/ }).click();
    await page.getByRole('textbox', { name: 'New keys for Split' }).press('v');
    await page.getByText('V is “Turn on or off” now.').waitFor();
    await page.getByRole('button', { name: 'Use it here instead' }).click();
    await page.keyboard.press('Escape');
    await window.getByRole('button', { name: /^Split, V or S, changed by you/ }).waitFor();
    // While the small window goes away it still takes the next Escape.
    await page.getByRole('dialog', { name: 'Keys for Split' }).waitFor({ state: 'detached' });
    await page.keyboard.press('Escape');
    await expect.poll(() => window.count()).toBe(0);
    await page.reload();
    await ready(page);
    for (let i = 0; i < 25; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('v');
    await expect.poll(async () => (await saved(p.id)).clips.map((c) => c.out - c.in), long).toEqual([1, 2, 3]);
    // Another set brings its own keys, and going back finds the changed one again.
    await page.keyboard.press('?');
    for (const [set, name] of [['Final Cut Pro', /^Split, .*B/], ['Rushes', /^Split, V or S/]] as const) {
      await window.getByRole('combobox', { name: 'Keys as in' }).click();
      await page.getByRole('option', { name: set }).click();
      await window.getByRole('button', { name }).first().waitFor();
    }
    await window.getByRole('button', { name: 'Take back my 1 change' }).click();
    await page.getByRole('button', { name: 'Take back', exact: true }).click();
    await window.getByRole('button', { name: /^Split, S/ }).waitFor();
    expect(problems).toEqual([]);
  });

  it('saves a project as one file, and opens it wherever it is dropped', async ({ expect }) => {
    const p = await twoClips('Moving: house'), { page, problems } = await bench.visit(`/?project=${p.id}`);
    await ready(page);
    const wait = page.waitForEvent('download');
    await command(page, 'save project as a file');
    const file = await wait, path = await file.path();
    expect(file.suggestedFilename()).toMatch(/^Moving.*house\.rushes$/);
    expect(statSync(path).size).toBeGreaterThan(video.size);
    const drop = (selector: string, name: string, base64: string) => page.evaluate(({ selector, name, base64 }) => {
      const data = new DataTransfer(), element = document.querySelector(selector)!;
      data.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], name));
      for (const type of ['dragenter', 'dragover', 'drop']) element.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }));
    }, { selector, name, base64 });
    // The library takes files too, but this is no media.
    await drop('input[placeholder="Search files"]', 'house.rushes', readFileSync(path).toString('base64'));
    const open = page.getByRole('button', { name: 'Open', exact: true });
    await expect.poll(async () => { if (await open.count()) await open.click(); return idOf(page); }, long).not.toBe(p.id);
    await ready(page);
    const { id: _, version: _v, ...copy } = await saved(idOf(page)), { id: _i, version: _w, ...original } = await saved(p.id);
    expect(copy).toEqual(original);
    expect((await bench.api.get('/api/media')).body.media.filter((m: MediaItem) => m.name === video.name)).toHaveLength(1);
    await drop('input[placeholder="Search files"]', 'broken.rushes', Buffer.from('nothing').toString('base64'));
    await page.getByText(/not a project package|damaged/).waitFor();
    expect(problems).toEqual([]);
  });

  it('shows who else is here, and remembers where the playhead was', async ({ expect }) => {
    const [p, other] = await Promise.all([twoClips('Together'), twoClips('Another one')]), { page, problems, tab } = await bench.visit(`/?project=${p.id}`);
    await ready(page);
    const time = () => page.evaluate("import('/engine/player.ts').then((m) => m.player.state.frame)");
    for (let i = 0; i < 2; i++) await page.keyboard.press('Shift+ArrowRight');
    await expect.poll(time).toBe(50);
    await page.waitForTimeout(600);
    const second = await tab(`/?project=${p.id}`);
    await page.getByRole('button', { name: 'Also open in 1 other window' }).waitFor();
    await second.close();
    await expect.poll(() => page.getByRole('button', { name: /^Also open in/ }).count(), long).toBe(0);
    await page.goto(`${bench.url}/?project=${other.id}`);
    await ready(page);
    await expect.poll(time).toBe(0);
    await page.goto(`${bench.url}/?project=${p.id}`);
    await ready(page);
    await expect.poll(time).toBe(50);
    expect(problems).toEqual([]);
  });

  it('shows what takes the room, and frees it', async ({ expect }) => {
    const sound = await bench.api.upload(`${files}mono.wav`), p = await twoClips('Room'), job = await bench.api.export(p.id, { quality: 'draft', height: 180, name: 'Old one' });
    await bench.api.del(`/api/media/${sound.id}`);
    const { page, problems } = await bench.visit(`/?project=${p.id}`);
    await ready(page);
    await command(page, 'storage');
    const window = page.getByRole('dialog', { name: 'Storage' });
    await window.getByText(/^1 file\. They go by themselves after 24 hours/).waitFor();
    // Deleted by accident: it comes back from here, long after the message with "Undo" has gone.
    await window.getByRole('button', { name: 'Bring back mono.wav' }).click();
    await expect.poll(async () => (await bench.api.get(`/api/media/${sound.id}`)).status, long).toBe(200);
    await expect.poll(() => window.getByRole('heading', { name: 'Deleted in the last 24 hours' }).count()).toBe(0);
    await bench.api.del(`/api/media/${sound.id}`);
    await page.keyboard.press('Escape');
    await expect.poll(() => window.count()).toBe(0);
    await command(page, 'bring back something deleted');
    await window.getByRole('button', { name: 'Empty now' }).click();
    await page.getByRole('button', { name: 'Delete for good' }).click();
    await expect.poll(() => window.getByRole('button', { name: 'Empty now' }).count()).toBe(0);
    expect((await bench.api.post(`/api/media/${sound.id}/restore`)).status).toBe(404);
    await window.getByRole('button', { name: 'Remove Old one' }).click();
    await page.getByRole('button', { name: 'Remove export' }).click();
    await window.getByText('There are none.', { exact: false }).waitFor();
    await expect.poll(async () => (await bench.api.get(`/api/exports/${job.id}`)).status, long).toBe(404);
    expect(problems).toEqual([]);
  });

  it('pastes only the attributes that are ticked, and remembers them', async ({ expect }) => {
    const p = await bench.api.create(project({ name: 'Attributes', clips: [{ mediaId: video.id, out: 3, volume: 0.4, look: { id: 'teal-orange', amount: 0.5 }, opacity: 0.5 }, { mediaId: video.id, start: 3, in: 3, out: 6 }] }));
    const { page, problems } = await bench.visit(`/?project=${p.id}`);
    await ready(page);
    await page.locator('[data-item-id]').first().click();
    await page.keyboard.press('ControlOrMeta+c');
    await page.locator('[data-item-id]').nth(1).click();
    const window = page.getByRole('dialog', { name: 'Paste attributes' }), volume = window.getByRole('checkbox', { name: /^Volume/ });
    await page.keyboard.press('Shift+ControlOrMeta+v');
    await volume.click();
    await window.getByRole('button', { name: /^Paste/ }).click();
    await expect.poll(async () => { const [, c] = (await saved(p.id)).clips; return [c.volume, c.look?.id, c.opacity]; }, long).toEqual([1, 'teal-orange', 0.5]);
    await page.keyboard.press('Shift+ControlOrMeta+v');
    expect(await volume.isChecked()).toBe(false);
    expect(problems).toEqual([]);
  });
});
