// Working in a project: undo history, versions, two people at once, a server that goes away, import, and the keyboard.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, it } from 'vitest';
import type { ExportJob } from '../src/shared/types';
import { project } from './helpers/api';
import { command, focused, idOf, nameField, ready, startBench, type Bench } from './app/browser';
import { fixtures } from './fixtures.mjs';

const files = fixtures(['photo.jpg', 'mono.wav', 'small25.mp4', 'notes.txt']);
let bench: Bench;
beforeAll(async () => { bench = await startBench('work'); });
afterAll(() => bench?.close());
const long = { timeout: 20_000 };
const title = (text: string, start = 0) => ({ id: `t-${text}`, text, start, end: start + 4 });
const saved = async (id: string) => (await bench.api.get(`/api/projects/${id}`)).body;

describe.concurrent('working', () => {
  it('renames in place, and every step is in the history', async ({ expect }) => {
    const p = await bench.api.create(project({ name: 'First name', titles: [title('Hi')] }));
    const { page, problems } = await bench.visit(`/?project=${p.id}`);
    await ready(page);
    await nameField(page).fill('Second name');
    await page.keyboard.press('Enter');
    await nameField(page).fill('Not this one');
    await page.keyboard.press('Escape');
    expect(await nameField(page).inputValue()).toBe('Second name');
    await page.keyboard.press('m');
    await expect.poll(async () => (await saved(p.id)).markers?.length, long).toBe(1);

    await page.getByRole('button', { name: 'Steps so far' }).click();
    const steps = page.getByRole('group', { name: 'Steps' }).getByRole('button');
    await expect.poll(() => steps.count()).toBe(3);
    await steps.last().click();
    await expect.poll(() => nameField(page).inputValue()).toBe('First name');
    await expect.poll(async () => (await saved(p.id)).name, long).toBe('First name');
    await steps.first().click();
    await page.keyboard.press('Escape');
    expect(await nameField(page).inputValue()).toBe('Second name');
    await expect.poll(async () => (await saved(p.id)).markers?.length, long).toBe(1);
    expect(problems).toEqual([]);
  });

  it('saves a typed name after a moment and when the page goes away, as one step', async ({ expect }) => {
    const p = await bench.api.create(project({ name: 'Before', titles: [title('Hi')] }));
    const { page, problems } = await bench.visit(`/?project=${p.id}`);
    await ready(page);
    const type = async (text: string) => { await nameField(page).click(); await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.type(text); };
    await type('Half a na');
    await expect.poll(async () => (await saved(p.id)).name, long).toBe('Half a na');
    await page.keyboard.type('me');
    await expect.poll(async () => (await saved(p.id)).name, long).toBe('Half a name');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Steps so far' }).click();
    await expect.poll(() => page.getByRole('group', { name: 'Steps' }).getByRole('button').count()).toBe(2);
    await page.keyboard.press('Escape');

    await type('Not this');
    await expect.poll(async () => (await saved(p.id)).name, long).toBe('Not this');
    await page.keyboard.press('Escape');
    expect(await nameField(page).inputValue()).toBe('Half a name');
    await expect.poll(async () => (await saved(p.id)).name, long).toBe('Half a name');

    await type('Left at once');
    await page.reload();
    await ready(page);
    await expect.poll(() => nameField(page).inputValue(), long).toBe('Left at once');
    await expect.poll(async () => (await saved(p.id)).name, long).toBe('Left at once');
    expect(problems).toEqual([]);
  });

  it('goes back to an earlier version, which can be undone, or opens it as a copy', async ({ expect }) => {
    const p = await bench.api.create(project({ name: 'Versions', titles: [title('old words')] }));
    await bench.api.put(`/api/projects/${p.id}`, { ...p, titles: [] , name: 'Versions now' });
    const { page, problems } = await bench.visit(`/?project=${p.id}`);
    await ready(page);
    await command(page, 'version history');
    const dialog = page.getByRole('dialog', { name: 'Version history' });
    await dialog.getByRole('checkbox', { name: 'Show every saved version' }).click();
    await expect.poll(() => dialog.getByRole('option').count(), long).toBe(2);
    await dialog.getByRole('option').last().click();
    await dialog.getByText('1 title', { exact: true }).waitFor();
    await dialog.getByRole('button', { name: 'Go back to this version' }).click();
    await expect.poll(async () => (await saved(p.id)).titles.length, long).toBe(1);
    // The name is not part of what comes back.
    expect(await nameField(page).inputValue()).toBe('Versions now');
    await page.getByRole('button', { name: 'Undo' }).last().click();
    await expect.poll(async () => (await saved(p.id)).titles.length, long).toBe(0);

    await command(page, 'version history');
    await dialog.getByRole('checkbox', { name: 'Show every saved version' }).click();
    await dialog.getByRole('option').last().click();
    await dialog.getByRole('button', { name: 'Open as a copy' }).click();
    await expect.poll(() => idOf(page), long).not.toBe(p.id);
    await expect.poll(() => nameField(page).inputValue().catch(() => ''), long).toMatch(/^Versions, /);
    expect((await saved(idOf(page))).titles[0].text).toBe('old words');
    expect(problems).toEqual([]);
  });

  it('asks which version counts when two people changed the same project', async ({ expect }) => {
    const p = await bench.api.create(project({ name: 'Shared', titles: [title('Hi')] }));
    const { page, problems } = await bench.visit(`/?project=${p.id}`);
    await ready(page);
    const elsewhere = async (name: string) => {
      const now = await saved(p.id);
      await bench.api.put(`/api/projects/${p.id}`, { ...now, name, titles: [...now.titles, { id: name.replaceAll(' ', '-'), text: name, start: 0, end: 1, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff' }] });
    };
    // A change is waiting to be saved while somebody else saves.
    let theirs: string | null = null;
    await page.route('**/api/projects/*', async (route) => {
      const name = theirs;
      if (name && route.request().method() === 'PUT') { theirs = null; await elsewhere(name); }
      await route.continue();
    });
    const collide = async (mine: string, other: string) => {
      theirs = other;
      await nameField(page).fill(mine);
      await page.keyboard.press('Enter');
    };
    const question = page.getByRole('dialog', { name: 'This project was changed somewhere else' });
    /** What is typed or clicked in the first moment was meant for the editor. */
    const read = async () => { await question.waitFor(); await page.keyboard.press('Space'); await page.keyboard.press('Enter'); await page.waitForTimeout(900); await question.waitFor(); };

    await collide('Mine', 'Theirs');
    await read();
    // Only the name stands against each other. The title comes along.
    await question.getByText('Name of the project').waitFor();
    await question.getByRole('button', { name: /^Put both together/ }).click();
    await expect.poll(async () => { const now = await saved(p.id); return [now.name, now.titles.map((t: { text: string }) => t.text)]; }, long).toEqual(['Mine', ['Hi', 'Theirs']]);
    await expect.poll(() => question.count()).toBe(0);

    await collide('Mine again', 'Theirs again');
    await read();
    // It can wait, and the state says how to come back to it.
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Changed somewhere else' }).click();
    await page.getByRole('button', { name: 'Decide what to keep' }).click();
    await read();
    await question.getByRole('button', { name: /^Use the other version/ }).click();
    await expect.poll(() => nameField(page).inputValue(), long).toBe('Theirs again');

    await collide('A third one', 'Other third');
    await read();
    await question.getByRole('button', { name: /^Keep both as two projects/ }).click();
    await expect.poll(() => idOf(page), long).not.toBe(p.id);
    expect((await saved(p.id)).name).toBe('Other third');
    expect((await saved(idOf(page))).name).toMatch(/^A third one/);
    expect(problems).toEqual([]);
  });

  it('takes files that are dropped or pasted anywhere, and says what went wrong with others', async ({ expect }) => {
    const p = await bench.api.create(project({ name: 'Files' }));
    const { page, problems } = await bench.visit(`/?project=${p.id}`);
    await ready(page);
    const drag = (type: string, list: { name: string; text?: string; bytes?: number[] }[]) => page.evaluate(({ type, list }) => {
      const data = new DataTransfer();
      for (const f of list) data.items.add(new File([f.bytes ? new Uint8Array(f.bytes) : f.text ?? ''], f.name));
      document.querySelector('header')!.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }));
    }, { type, list });
    await drag('dragover', [{ name: 'x.jpg' }]);
    await page.getByText('Drop to add to your library').waitFor();
    await drag('drop', [{ name: 'a photo.jpg', bytes: [...readFileSync(`${files}photo.jpg`)] }, { name: 'notes.txt', text: 'words' }]);
    expect(await page.getByText('Drop to add to your library').count()).toBe(0);
    await page.evaluate((bytes) => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(bytes)], 'pasted.jpg', { type: 'image/jpeg' }));
      document.body.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
    }, [...readFileSync(`${files}photo.jpg`)]);
    const names = async () => ((await bench.api.get('/api/media')).body.media as { name: string }[]).map((m) => m.name);
    await expect.poll(names, long).toContain('a photo.jpg');
    await expect.poll(names, long).toContain('pasted.jpg');
    expect(await names()).not.toContain('notes.txt');
    const tray = page.getByRole('region', { name: 'Imports' });
    await tray.getByText('1 file could not be imported').waitFor(long);
    // It will never be a video, so there is nothing to try again.
    expect(await tray.getByRole('button', { name: /^Try / }).count()).toBe(0);
    // A window lies over the list, and never the other way round.
    const reachable = () => page.locator('[aria-label="Imports"]').evaluate((t) => { const r = t.getBoundingClientRect(); return t.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); });
    expect(await reachable()).toBe(true);
    await page.keyboard.press('ControlOrMeta+,');
    await page.getByRole('dialog', { name: 'Project settings' }).waitFor();
    expect(await reachable()).toBe(false);
    await page.keyboard.press('Escape');
    await expect.poll(reachable).toBe(true);
    await tray.getByRole('button', { name: 'Dismiss', exact: true }).click();
    await expect.poll(() => tray.count()).toBe(0);
    expect(problems).toEqual([]);
  });

  it('ticks off the first steps, and the list can be closed for good', async ({ expect }) => {
    const p = await bench.api.create(project({ name: 'Steps' }));
    const { page } = await bench.visit(`/?project=${p.id}`);
    await ready(page);
    const list = page.getByRole('region', { name: 'Your first video' });
    await page.keyboard.press('t');
    // While something is selected, only the next step is left of the list.
    await list.getByRole('heading', { name: /^Next: / }).waitFor();
    await expect.poll(async () => { await page.keyboard.press('Escape'); return list.getByRole('heading', { name: 'Your first video' }).count(); }, long).toBe(1);
    await list.getByRole('button', { name: /Add a title\s?, done/ }).waitFor();
    await list.getByRole('button', { name: 'Hide this list' }).click();
    await page.reload();
    await ready(page);
    expect(await list.count()).toBe(0);
  });
});

describe.concurrent('keyboard only', () => {
  it('opens every window, keeps the focus in it and gives it back', async ({ expect }) => {
    const p = await bench.api.create(project({ name: 'Keys', titles: [title('Hi')] }));
    const { page, problems } = await bench.visit(`/?project=${p.id}`);
    await ready(page);
    const windows: [string, string | RegExp][] = [
      ['ControlOrMeta+e', 'Export'], ['Shift+?', 'Keyboard shortcuts'], ['ControlOrMeta+,', 'Project settings'], ['Alt+,', 'Preferences'], ['Alt+n', 'New project'],
    ];
    const exportButton = page.getByRole('banner').getByRole('button', { name: 'Export', exact: true });
    for (const [keys, name] of windows) {
      await exportButton.focus();
      await page.keyboard.press(keys);
      const dialog = page.getByRole('dialog', { name });
      await dialog.waitFor();
      for (let i = 0; i < 6; i++) await page.keyboard.press('Tab');
      expect(await dialog.evaluate((d) => d.contains(document.activeElement)), `${String(name)}: focus inside`).toBe(true);
      await page.keyboard.press('Escape');
      await expect.poll(() => dialog.count()).toBe(0);
      expect(await focused(page), `${String(name)}: focus back`).toBe('Export');
    }
    for (const [words, name] of [['how rushes works', 'How Rushes works'], ['about rushes', 'About Rushes'], ['version history', 'Version history']]) {
      await exportButton.focus();
      await command(page, words);
      await page.getByRole('dialog', { name }).waitFor();
      await page.keyboard.press('Escape');
      await expect.poll(() => page.getByRole('dialog', { name }).count()).toBe(0);
      expect(await focused(page), `${name}: focus back`).toBe('Export');
    }
    expect(problems).toEqual([]);
  });

  it('goes from part to part and to the messages, and a window closes what is open', async ({ expect }) => {
    const p = await bench.api.create(project({ name: 'Parts', titles: [title('Hi')] }));
    const { page, problems } = await bench.visit(`/?project=${p.id}`);
    await ready(page);
    const parts = new Set<string>();
    for (let i = 0; i < 8; i++) { await page.keyboard.press('F6'); parts.add(await focused(page)); }
    expect(parts.size).toBeGreaterThan(3);
    const now = await focused(page);
    await page.keyboard.press('F6');
    await page.keyboard.press('Shift+F6');
    expect(await focused(page)).toBe(now);
    await page.keyboard.press('ControlOrMeta+s');
    await page.getByRole('region', { name: 'Messages' }).getByText('Saved').first().waitFor();
    await page.keyboard.press('F8');
    expect(await page.getByRole('region', { name: 'Messages' }).evaluate((r) => r.contains(document.activeElement))).toBe(true);

    await page.getByRole('button', { name: /^Size: / }).click();
    await page.getByRole('radiogroup', { name: 'How clips fit' }).waitFor();
    await page.keyboard.press('ControlOrMeta+e');
    await page.getByRole('dialog', { name: 'Export' }).waitFor();
    await expect.poll(() => page.getByRole('radiogroup', { name: 'How clips fit' }).count()).toBe(0);
    expect(problems).toEqual([]);
  });

  it('changes the size of the project, with one step to undo', async ({ expect }) => {
    const p = await bench.api.create(project({ name: 'Size', titles: [title('Hi')] }));
    const { page } = await bench.visit(`/?project=${p.id}`);
    await ready(page);
    await command(page, 'shorts');
    await expect.poll(async () => { const { width, height } = await saved(p.id); return [width, height]; }, long).toEqual([1080, 1920]);
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(async () => { const { width, height } = await saved(p.id); return [width, height]; }, long).toEqual([1280, 720]);
  });

  it('makes everything larger on request, and remembers it', async ({ expect }) => {
    const p = await bench.api.create(project({ name: 'Large' }));
    const { page } = await bench.visit(`/?project=${p.id}`);
    await ready(page);
    const height = () => page.getByRole('banner').getByRole('button', { name: 'Export', exact: true }).evaluate((b) => b.getBoundingClientRect().height), before = await height();
    await command(page, 'interface size 120');
    await expect.poll(height).toBeGreaterThan(before * 1.1);
    await page.reload();
    await ready(page);
    expect(await height()).toBeGreaterThan(before * 1.1);
  });

  it('finds markers, titles and times', async ({ expect }) => {
    const p = await bench.api.create(project({ name: 'Places', titles: [title('Lighthouse', 6), title('End', 20)], markers: [{ id: 'm1', t: 12, name: 'Sunset' }] }));
    const { page } = await bench.visit(`/?project=${p.id}`);
    await ready(page);
    const frame = () => page.evaluate("import('/engine/player.ts').then((m) => m.player.state.frame)");
    await command(page, 'sunset');
    await expect.poll(frame).toBe(360);
    await command(page, 'lighth');
    await expect.poll(frame).toBe(195);
    await command(page, '0:03');
    await expect.poll(frame).toBe(90);
  });
});

// Last and alone: nobody else can work while the server is away.
describe('a server that goes away', () => {
  it('goes on without it, and saves when it is back', async ({ expect }) => {
    const p = await bench.api.create(project({ name: 'Offline', titles: [title('Hi')] }));
    const { page, problems } = await bench.visit(`/?project=${p.id}`);
    await ready(page);
    await bench.server.stop();
    await nameField(page).fill('Changed without a server');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Offline, kept on this computer' }).waitFor(long);
    const line = page.getByText('The server does not answer.', { exact: true });
    await line.waitFor(long);
    // It takes a line of its own and covers nothing.
    const [end, start] = [await line.evaluate((e) => e.closest('[role=status]')!.getBoundingClientRect().bottom), await page.getByRole('banner').evaluate((e) => e.getBoundingClientRect().top)];
    expect(end).toBeLessThanOrEqual(start);
    // The list of versions waits for the server, too.
    await command(page, 'version history');
    const versions = page.getByRole('dialog', { name: 'Version history' });
    await versions.getByText('The versions could not be loaded').waitFor(long);
    bench.server = await bench.server.restart();
    await versions.getByRole('option').first().waitFor(long);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Saved', exact: true }).waitFor(long);
    expect((await saved(p.id)).name).toBe('Changed without a server');
    await expect.poll(() => page.getByText('The server does not answer.', { exact: true }).count()).toBe(0);

    // Started without a server, the page goes on by itself.
    await bench.server.stop();
    await page.reload();
    await page.getByRole('heading', { name: /cannot reach its server/ }).or(nameField(page)).first().waitFor(long);
    bench.server = await bench.server.restart();
    await expect.poll(() => nameField(page).inputValue().catch(() => ''), long).toBe('Changed without a server');
    expect(problems).toEqual([]);
  });

  it('goes on with an export when it is back', async ({ expect }) => {
    const video = await bench.api.upload(`${files}small25.mp4`);
    await bench.api.prepared(video.id);
    const p = await bench.api.create(project({ name: 'Long one', width: 1920, height: 1080, clips: Array.from({ length: 60 }, (_, i) => ({ mediaId: video.id, start: i * 7.5, out: 7.5, look: { id: 'teal-orange', amount: 0.8 } })) }));
    const { page, problems } = await bench.visit(`/?project=${p.id}`);
    await ready(page);
    await page.keyboard.press('ControlOrMeta+e');
    const dialog = page.getByRole('dialog', { name: 'Export' });
    await dialog.getByRole('button', { name: 'Export', exact: true }).click();
    await dialog.getByRole('button', { name: 'Cancel export' }).waitFor();
    await page.keyboard.press('Escape');
    bench.server = await bench.server.restart();
    await page.reload();
    await ready(page);
    await page.getByRole('button', { name: /^Exporting 1 video/ }).click();
    const jobs = async () => (await bench.api.get(`/api/exports?projectId=${p.id}`)).body.exports as ExportJob[];
    expect((await jobs()).map((j) => j.status)).not.toContain('failed');
    await dialog.getByRole('button', { name: 'Cancel export' }).click();
    await dialog.getByRole('heading', { name: 'This export was cancelled' }).waitFor();
    expect(await jobs()).toMatchObject([{ status: 'cancelled' }]);
    expect(problems).toEqual([]);
  });
});
