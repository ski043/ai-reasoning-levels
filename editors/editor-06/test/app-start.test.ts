// Start, addresses, and moving between projects, in a real browser.
import { readFileSync } from 'node:fs';
import type { Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { project } from './helpers/api';
import { command, idOf, nameField, ready, startBench, type Bench } from './app/browser';
import { fixtures } from './fixtures.mjs';

const files = fixtures(['photo.jpg']);
let bench: Bench;
beforeAll(async () => { bench = await startBench('start'); });
afterAll(() => bench?.close());
const listed = async () => (await bench.api.get('/api/overview')).body.projects as { id: string; name: string; blank: boolean }[];
const isBlank = async (id: string) => (await listed()).find((p) => p.id === id)?.blank;
/** What people see in the list. */
const names = async () => (await listed()).filter((p) => !p.blank).map((p) => p.name).sort();
const long = { timeout: 15_000 };

describe('start', () => {
  it('opens an empty editor, once, which is no project yet for anybody', async () => {
    const { page, problems } = await bench.visit('/');
    await ready(page);
    expect([(await listed()).length, await names()]).toEqual([1, []]);
    await expect.poll(() => page.title()).toBe('Untitled - Rushes');
    const first = idOf(page);
    await page.reload();
    await ready(page);
    expect([idOf(page), (await listed()).length]).toEqual([first, 1]);

    const other = await bench.api.create(project({ name: 'Real one', titles: [{ text: 'Hi', end: 4 }] }));
    await command(page, 'all projects');
    await expect.poll(() => page.locator('[data-project]').count()).toBe(1);
    await page.getByRole('link', { name: /^Real one/ }).click();
    await expect.poll(() => nameField(page).inputValue()).toBe('Real one');
    expect(idOf(page)).toBe(other.id);
    expect(await names()).toEqual(['Real one']);

    // "/" comes back to the project used last.
    await page.goto(bench.url);
    await ready(page);
    expect(idOf(page)).toBe(other.id);
    expect(problems).toEqual([]);
  });
});

describe('a browser that knows no project', () => {
  it('starts in the empty editor, which offers the projects changed last', async () => {
    const newest = await bench.api.create(project({ name: 'Newest one', titles: [{ text: 'N', end: 4 }] })), all = await names();
    const recent = (page: Page) => page.getByRole('group', { name: 'Projects changed last' });
    const { page, problems } = await bench.visit('/', { width: 1440, height: 900 });
    await ready(page);
    expect(await nameField(page).inputValue()).toBe('Untitled');
    await recent(page).getByRole('link').first().waitFor();
    await recent(page).getByRole('button', { name: /^All projects/ }).click();
    await page.getByRole('heading', { name: 'Projects', exact: true }).waitFor();
    await page.keyboard.press('Escape');
    await recent(page).getByRole('link', { name: /^Open Newest one/ }).click();
    await expect.poll(() => nameField(page).inputValue()).toBe('Newest one');
    expect([idOf(page), await recent(page).count()]).toEqual([newest.id, 0]);
    // The empty one was only a place to start from.
    expect(await names()).toEqual(all);
    await page.goBack();
    expect(page.url()).not.toContain('project=');
    await page.goto(bench.url);
    await ready(page);
    expect(idOf(page)).toBe(newest.id);
    expect(problems).toEqual([]);
  });

  it('gets its own empty project again and never the one of somebody else', async () => {
    const anna = await bench.visit('/');
    await ready(anna.page);
    const first = idOf(anna.page);
    await anna.page.close();
    const ben = await bench.visit('/');
    await ready(ben.page);
    expect(idOf(ben.page)).not.toBe(first);
    const again = await anna.tab('/');
    await ready(again);
    expect([idOf(again), await isBlank(first)]).toEqual([first, true]);
    await again.close();

    // Ben gets the address from Anna and makes something of the project. She has not worked on it.
    await ben.page.goto(`${bench.url}/?project=${first}`);
    await ready(ben.page);
    await nameField(ben.page).fill('For Anna, a surprise');
    await ben.page.keyboard.press('Enter');
    await expect.poll(names, long).toContain('For Anna, a surprise');
    expect((await bench.api.get(`/api/projects/${first}`)).body).not.toHaveProperty('blank');
    const later = await anna.tab('/');
    await ready(later);
    expect(idOf(later)).not.toBe(first);
    await ben.page.goto(bench.url);
    await ready(ben.page);
    expect(idOf(ben.page)).toBe(first);
    expect([...anna.problems, ...ben.problems]).toEqual([]);
  });

  it('does not share its project with another one that comes at the same moment', async () => {
    const visits = await Promise.all([0, 0, 50, 100].map(async (ms) => { await new Promise((r) => setTimeout(r, ms)); return bench.visit('/'); }));
    for (const { page } of visits) await ready(page);
    expect(new Set(visits.map(({ page }) => idOf(page))).size).toBe(visits.length);
    for (const { page, problems } of visits) { expect(problems).toEqual([]); await page.close(); }
  });

  it('leaves alone what somebody made in the New project window', async () => {
    const maker = await bench.visit('/?projects');
    await maker.page.getByRole('button', { name: 'New project' }).click();
    await maker.page.getByRole('radio', { name: /Shorts/ }).click();
    await maker.page.getByRole('button', { name: 'Create project' }).click();
    await ready(maker.page);
    const made = idOf(maker.page);
    expect((await bench.api.get(`/api/projects/${made}`)).body).toMatchObject({ width: 1080, height: 1920, name: 'Untitled' });
    await maker.page.close();

    const { page, problems } = await bench.visit('/', { width: 1440, height: 900 });
    await ready(page);
    expect(idOf(page)).not.toBe(made);
    await page.getByRole('group', { name: 'Projects changed last' }).getByRole('link').first().click();
    await expect.poll(() => nameField(page).inputValue()).not.toBe('Untitled');
    expect(await isBlank(made)).toBe(false);
    const back = await maker.tab('/');
    await ready(back);
    expect(idOf(back)).toBe(made);
    expect([...problems, ...maker.problems]).toEqual([]);
  });

  it('counts files as work, and does not ask about an empty project that was cleared away', async () => {
    const { page, problems, tab } = await bench.visit('/');
    await ready(page);
    const first = idOf(page);
    // As the server does with one that nobody has touched for a day.
    await bench.api.del(`/api/projects/${first}`);
    await expect.poll(() => idOf(page), long).not.toBe(first);
    await ready(page);
    expect(await page.getByRole('dialog').count()).toBe(0);
    const second = idOf(page);
    await page.close();
    await bench.api.del(`/api/projects/${second}`);
    const later = await tab(`/?project=${second}`);
    await expect.poll(() => idOf(later), long).not.toBe(second);
    await ready(later);
    expect((await bench.api.get('/api/deleted')).body.projects).toEqual([]);

    const third = idOf(later);
    await bench.api.post(`/api/media?name=mine.jpg&project=${third}`, readFileSync(`${files}photo.jpg`), { 'Content-Type': 'application/octet-stream' });
    await later.getByText('mine.jpg').first().waitFor();
    expect(await isBlank(third)).toBe(false);
    await later.close();
    const again = await tab('/');
    await ready(again);
    expect(idOf(again)).toBe(third);
    expect(problems).toEqual([]);
  });
});

describe.concurrent('addresses', () => {
  it('back and forward move between projects, and each keeps its work', async ({ expect }) => {
    const a = await bench.api.create(project({ name: 'Alpha', titles: [{ text: 'A', end: 4 }] })), b = await bench.api.create(project({ name: 'Beta', titles: [{ text: 'B', end: 4 }] }));
    const { page, problems } = await bench.visit(`/?project=${a.id}`);
    await ready(page);
    await nameField(page).fill('Alpha two');
    await page.keyboard.press('Enter');
    await command(page, 'Beta', /^Beta/);
    await expect.poll(() => nameField(page).inputValue(), long).toBe('Beta');
    expect(await page.title()).toBe('Beta - Rushes');
    // It was saved on the way out.
    expect((await bench.api.get(`/api/projects/${a.id}`)).body.name).toBe('Alpha two');
    await page.goBack();
    await expect.poll(() => nameField(page).inputValue(), long).toBe('Alpha two');
    expect(idOf(page)).toBe(a.id);
    await page.goForward();
    await expect.poll(() => nameField(page).inputValue(), long).toBe('Beta');
    expect(idOf(page)).toBe(b.id);
    // The list of projects is a place of its own in the history.
    await command(page, 'all projects');
    await page.getByRole('heading', { name: 'Projects' }).waitFor();
    expect(page.url()).toContain('?projects');
    // The editor is still there underneath, but keys do not reach it.
    await page.keyboard.press('m');
    await page.goBack();
    await expect.poll(() => page.getByRole('heading', { name: 'Projects' }).count()).toBe(0);
    expect(idOf(page)).toBe(b.id);
    expect(await page.getByRole('button', { name: 'Steps so far' }).isDisabled()).toBe(true);
    expect(problems).toEqual([]);
  });

  it('a wrong address leads to a friendly page with ways on', async ({ expect }) => {
    const { page, problems } = await bench.visit('/?project=doesnotexist');
    await page.getByRole('heading', { name: 'This project cannot be opened' }).waitFor();
    await page.getByRole('button', { name: 'New project' }).click();
    await page.getByRole('dialog', { name: 'New project' }).waitFor();
    await page.keyboard.type('From nowhere');
    await page.keyboard.press('Enter');
    await expect.poll(() => nameField(page).inputValue(), long).toBe('From nowhere');
    expect(problems).toEqual([]);
  });

  it('projects can be made, renamed, copied, deleted and brought back', async ({ expect }) => {
    const made = await bench.api.create(project({ name: 'Zebra walk', titles: [{ text: 'Z', end: 9 }] }));
    const { page, problems } = await bench.visit('/?projects');
    const card = (name: string) => page.locator('[data-project]').filter({ hasText: name });
    await page.getByRole('searchbox').fill('zebra');
    await expect.poll(() => page.locator('[data-project]').count()).toBe(1);
    await page.getByRole('link', { name: /^Zebra walk/ }).focus();
    await page.keyboard.press('F2');
    await page.keyboard.type('Zebra run');
    await page.keyboard.press('Enter');
    await card('Zebra run').waitFor();
    expect((await bench.api.get(`/api/projects/${made.id}`)).body.name).toBe('Zebra run');
    await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '')).toMatch(/^Zebra run/);

    await page.keyboard.press('Delete');
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete project' }).click();
    await expect.poll(() => card('Zebra run').count()).toBe(0);
    expect((await bench.api.get(`/api/projects/${made.id}`)).status).toBe(404);
    await page.getByRole('button', { name: 'Undo' }).click();
    await card('Zebra run').waitFor();
    expect((await bench.api.get(`/api/projects/${made.id}`)).body.titles[0].text).toBe('Z');

    await page.getByRole('button', { name: 'Actions for Zebra run' }).click();
    await page.getByRole('menuitem', { name: 'Duplicate' }).click();
    await expect.poll(() => nameField(page).inputValue().catch(() => ''), long).toBe('Zebra run copy');
    expect(problems).toEqual([]);
  });

  it('a project that was deleted some time ago comes back from below the list', async ({ expect }) => {
    const gone = await bench.api.create(project({ name: 'Missed later', titles: [{ text: 'M', end: 9 }] }));
    await bench.api.del(`/api/projects/${gone.id}`);
    const { page, problems } = await bench.visit('/?projects');
    const deleted = page.getByRole('region', { name: 'Deleted in the last 24 hours' }), card = page.locator('[data-project]').filter({ hasText: 'Missed later' });
    await deleted.getByRole('button', { name: 'Bring back Missed later' }).click();
    await card.waitFor();
    await expect.poll(() => deleted.getByText('Missed later').count()).toBe(0);
    expect((await bench.api.get(`/api/projects/${gone.id}`)).body.titles[0].text).toBe('M');
    expect(problems).toEqual([]);
  });

  it('a project that comes back without some of its files says what is missing', async ({ expect }) => {
    const photo = await bench.api.upload(`${files}photo.jpg`, 'gone.jpg'), clips = [0, 2].map((start) => ({ mediaId: photo.id, start, out: 2 }));
    const [one, two] = await Promise.all(['Lost file', 'Lost again'].map((name) => bench.api.create(project({ name, clips, titles: [{ text: 'L', end: 4 }] }))));
    const { page, problems } = await bench.visit('/?projects');
    const card = (name: string) => page.locator('[data-project]').filter({ hasText: name });
    const why = '2 items are missing, because gone.jpg was deleted for good.';
    await bench.api.del(`/api/projects/${one.id}`);
    await card('Lost again').getByRole('link').focus();
    await page.keyboard.press('Delete');
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete project' }).click();
    await expect.poll(() => card('Lost again').count()).toBe(0);
    await bench.api.del(`/api/media/${photo.id}`);
    await bench.api.post('/api/storage/empty-trash');
    await page.getByRole('button', { name: 'Undo' }).click();
    await page.getByText(`Lost again is back. ${why}`).waitFor();
    await page.getByRole('button', { name: 'Bring back Lost file' }).click();
    await page.getByText(`Lost file is back. ${why}`).waitFor();
    for (const p of [one, two]) expect((await bench.api.get(`/api/projects/${p.id}`)).body).toMatchObject({ clips: [], titles: [{ text: 'L' }] });
    expect(problems).toEqual([]);
  });

  it('the list opened by its address knows what was exported', async ({ expect }) => {
    const p = await bench.api.create(project({ name: 'Finished one', width: 320, height: 180, titles: [{ text: 'F', end: 1 }] }));
    expect((await bench.api.export(p.id)).status).toBe('done');
    const { page, problems } = await bench.visit('/?projects');
    await page.getByRole('link', { name: /^Finished one/ }).focus();
    await page.keyboard.press('Delete');
    await page.getByRole('checkbox', { name: /^Also delete its 1 finished export/ }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete project' }).click();
    await expect.poll(async () => (await bench.api.get(`/api/exports?projectId=${p.id}`)).body.exports, long).toEqual([]);
    expect(problems).toEqual([]);
  });

  it('files dropped on the list start a new project', async ({ expect }) => {
    const { page, problems } = await bench.visit('/?projects');
    await page.getByRole('heading', { name: 'Projects' }).waitFor();
    await page.evaluate((bytes) => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(bytes)], 'first.jpg'));
      for (const type of ['dragover', 'drop']) document.querySelector('main')!.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }));
    }, [...readFileSync(`${files}photo.jpg`)]);
    await ready(page);
    await expect.poll(async () => ((await bench.api.get('/api/media')).body.media as { name: string }[]).map((m) => m.name), long).toContain('first.jpg');
    expect(problems).toEqual([]);
  });

  it('shows changes that others make to the list', async ({ expect }) => {
    const { page } = await bench.visit('/?projects');
    await page.getByRole('heading', { name: 'Projects' }).waitFor();
    const p = await bench.api.create(project({ name: 'Live from elsewhere' }));
    const card = page.locator('[data-project]').filter({ hasText: 'Live from elsewhere' });
    await card.waitFor();
    await bench.api.del(`/api/projects/${p.id}`);
    await expect.poll(() => card.count(), long).toBe(0);
  });
});
