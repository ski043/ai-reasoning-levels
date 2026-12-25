// Never losing work, seen from the user's side: stale leftovers, files deleted under a video,
// saves that failed, conflicts, an unreachable server, version history, deleted projects and
// finished exports. Needs the built app (npm run build) and an installed Chrome:
//   node --test test/e2e/data-fix-saving.test.ts
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { ffmpeg, ROOT, scratch, sleep, startServer } from '../api/helpers.ts';
import type { Server } from '../api/helpers.ts';
import type { MediaItem, ProjectData } from '../../shared/types.ts';

type Saved = ProjectData & { id: string; version: number; parked?: { clips?: unknown[] } };

const work = scratch('data-fix-e2e');
let server: Server;
let browser: Browser;
/** 8 s with two silent gaps, at 2-4 s and 5.5-7 s */
let video: MediaItem;
const file = (name: string) => path.join(work.dir, name);
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

before(async () => {
  const dist = process.env.WEB_DIST ?? path.join(ROOT, 'web/dist');
  assert.ok(existsSync(path.join(dist, 'index.html')), 'run "npm run build" first');
  await ffmpeg([
    '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=8',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=8',
    '-af', "volume='if(between(t,2,4)+between(t,5.5,7),0,4)':eval=frame",
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', file('talk.mp4'),
  ]);
  await ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=s=640x360', '-frames:v', '1', file('photo.jpg')]);
  server = await startServer(file('data'));
  video = await server.ready((await server.add(file('talk.mp4'))).id);
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--disable-audio-output'] });
});

after(async () => {
  await browser?.close();
  await server?.stop();
  work.remove();
});

const clip = (mediaId: string, out: number) => ({ id: 'c1', mediaId, start: 0, in: 0, out, volume: 1, fadeIn: 0, fadeOut: 0 });
const title = (text: string) => ({ id: 't1', text, start: 0, end: 2, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff' });

async function project(name: string, over: Record<string, unknown> = {}): Promise<Saved> {
  const made = await server.request('POST', '/api/projects', {
    body: { name, width: 640, height: 360, fps: 30, clips: [], audio: [], titles: [], ...over },
  });
  assert.equal(made.status, 201, made.body.toString());
  return made.json;
}
const stored = async (id: string): Promise<Saved> => (await server.request('GET', `/api/projects/${id}`)).json;
const versions = async (id: string): Promise<{ reason: string; summary: { titles: number } }[]> =>
  (await server.request('GET', `/api/projects/${id}/versions`)).json.versions;

async function newContext(): Promise<{ context: BrowserContext; errors: string[] }> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const errors: string[] = [];
  context.on('page', (page) => page.on('pageerror', (e) => errors.push(e.message)));
  return { context, errors };
}
async function openPage(context: BrowserContext, id: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`${server.url}/?project=${id}`);
  await page.locator('.tl-header.main').waitFor();
  await sleep(400);
  return page;
}

/** waits until what `read` returns passes */
async function until<T>(read: () => Promise<T>, ok: (value: T) => boolean, what: string, ms = 20000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (ok(value)) return value;
    assert.ok(Date.now() < end, `${what}: ${JSON.stringify(value)}`);
    await sleep(100);
  }
}
const status = (page: Page) => page.locator('.save-status').first().innerText();
const shows = (page: Page, text: string) => until(() => status(page), (s) => s.trim() === text, `the status should read "${text}"`);
const texts = async (id: string) => (await stored(id)).titles.map((t) => t.text).sort();

/** adds a title at the playhead, the way a user does */
async function addTitle(page: Page, text: string): Promise<void> {
  await page.bringToFront();
  await page.keyboard.press('t');
  await sleep(300);
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
  await sleep(900);
}

test('stale work from a closed tab never replaces newer saved work: it is offered and kept', async () => {
  const p = await project('stale leftovers');
  const { context, errors } = await newContext();
  const a = await openPage(context, p.id);
  const b = await openPage(context, p.id);
  await addTitle(a, 'from A');
  await addTitle(b, 'from B'); // a conflict: B keeps it for itself
  b.on('dialog', (d) => void d.accept());
  await b.close({ runBeforeUnload: true });
  await a.bringToFront();
  await a.keyboard.press('End');
  await addTitle(a, 'A two');
  await shows(a, 'Saved');

  await a.reload();
  await a.locator('.tl-header.main').waitFor();
  await a.locator('.toast', { hasText: 'Unsaved work from' }).waitFor();
  assert.equal(await a.getByRole('heading', { name: 'This project changed somewhere else' }).count(), 0);
  await shows(a, 'Saved');
  assert.deepEqual(await texts(p.id), ['A two', 'from A']);
  const kept = await until(() => versions(p.id), (v) => v.some((x) => x.reason === 'recovered'), 'the old work is in the history');
  assert.equal(kept.find((x) => x.reason === 'recovered')!.summary.titles, 1);
  assert.deepEqual(errors, []);
  await context.close();
});

test('deleting a file another video has in its library says so, and that video keeps saving', async () => {
  const photo: MediaItem = await server.ready((await server.add(file('photo.jpg'), 'shared-photo.jpg')).id);
  const p = await project('Video P', { library: [photo.id], clips: [clip(photo.id, 3)] });
  const q = await project('Video Q');
  const { context, errors } = await newContext();
  const mine = await openPage(context, p.id);
  await mine.keyboard.press(`${MOD}+a`);
  await mine.keyboard.press('Backspace'); // off the timeline, so nothing but the library holds it
  await until(() => stored(p.id), (s) => s.clips.length === 0, 'the clip is removed');

  const other = await openPage(context, q.id);
  await other.getByRole('radio', { name: /All media/ }).click();
  await other.locator('.media-card', { hasText: 'shared-photo.jpg' }).click({ button: 'right' });
  await other.getByRole('menuitem', { name: /Delete/ }).click();
  const dialog = other.locator('.modal.confirm');
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /“Video P”/);
  await dialog.locator('.btn.destructive').click();
  await until(async () => (await server.request('GET', `/api/media/${photo.id}`)).status, (s) => s === 404, 'the file is deleted');

  await mine.bringToFront();
  await mine.keyboard.press(`${MOD}+z`); // the clip comes back, its file does not
  await mine.locator('.toast', { hasText: 'was deleted in another window' }).waitFor();
  await mine.keyboard.press('End');
  await addTitle(mine, 'still saving');
  const after = await until(() => stored(p.id), (s) => s.titles.length === 1, 'the title reaches the server');
  assert.equal(after.clips.length, 0);
  assert.equal(after.parked?.clips?.length, 1, 'the clip of the missing file is kept aside');
  await shows(mine, 'Saved');

  await mine.reload();
  await mine.locator('.tl-header.main').waitFor();
  await mine.getByRole('button', { name: 'Export', exact: true }).click();
  await mine.locator('.export-dialog .notice').first().waitFor(); // the clip is still there, marked missing
  assert.equal(await mine.locator('.export-dialog button[type=submit]').isDisabled(), true);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a project that came back after one of its files was deleted can be copied and renamed', async () => {
  const photo: MediaItem = await server.ready((await server.add(file('photo.jpg'), 'short-lived.jpg')).id);
  const p = await project('came back', { clips: [clip(photo.id, 3)] });
  const other = await project('elsewhere');
  assert.equal((await server.request('DELETE', `/api/projects/${p.id}`)).status, 204);
  assert.equal((await server.request('DELETE', `/api/media/${photo.id}`)).status, 204);
  assert.equal((await server.request('POST', `/api/deleted-projects/${p.id}/restore`)).status, 200);
  const { context, errors } = await newContext();
  const page = await openPage(context, other.id);
  const names = async (): Promise<string[]> => (await server.request('GET', '/api/projects')).json.projects.map((x: Saved) => x.name);
  await page.getByRole('button', { name: 'Projects', exact: true }).click();
  await page.getByRole('button', { name: 'Duplicate came back', exact: true }).click();
  await until(names, (n) => n.includes('came back copy'), 'the copy is made');
  await page.getByRole('button', { name: 'Rename came back', exact: true }).click();
  await page.getByLabel('Project name').last().fill('came back, renamed');
  await page.getByLabel('Project name').last().press('Enter');
  await until(names, (n) => n.includes('came back, renamed'), 'the new name is saved');
  assert.equal((await stored(p.id)).parked?.clips?.length, 1);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a change that could not be saved is still sent after another video is opened', async () => {
  const a = await project('left behind');
  await project('the next one');
  const { context, errors } = await newContext();
  const page = await openPage(context, a.id);
  const only = (url: URL) => url.pathname === `/api/projects/${a.id}`;
  await context.route(only, (route) => (route.request().method() === 'PUT' ? route.abort() : route.continue()));
  await addTitle(page, 'typed while away');
  await shows(page, 'Offline');
  await page.getByRole('button', { name: 'Projects', exact: true }).click();
  await page.getByRole('button', { name: 'Open the next one' }).click();
  await page.locator('.save-status', { hasText: '1 other video not saved' }).waitFor();
  await context.unroute(only);
  await until(() => texts(a.id), (t) => t.length === 1, 'the title is sent in the background', 30000);
  await page.locator('.save-status', { hasText: 'other video' }).waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
  await context.close();
});

test('saving by hand during a conflict asks again, and the choice can be undone', async () => {
  const p = await project('conflict');
  const { context, errors } = await newContext();
  const page = await openPage(context, p.id);
  const theirs = await stored(p.id);
  assert.equal((await server.request('PUT', `/api/projects/${p.id}`, { body: { ...theirs, titles: [title('theirs')] } })).status, 200);
  const question = page.getByRole('heading', { name: 'This project changed somewhere else' });
  await page.keyboard.press('m');
  await question.waitFor();
  await page.keyboard.press('Escape');
  await question.waitFor({ state: 'detached' });
  await page.keyboard.press(`${MOD}+s`);
  await question.waitFor();
  await page.getByRole('button', { name: 'Keep mine' }).click();
  await until(() => stored(p.id), (s) => s.titles.length === 0 && s.markers?.length === 1, 'mine is saved');
  assert.ok((await versions(p.id)).some((v) => v.summary.titles === 1), 'theirs is in the history');
  await page.keyboard.press(`${MOD}+z`);
  await until(() => texts(p.id), (t) => t[0] === 'theirs', 'undo brings theirs back');
  assert.deepEqual(errors, []);
  await context.close();
});

test('an unreachable server is said in plain words, and Retry shows the projects again', async () => {
  const p = await project('still here');
  const { context, errors } = await newContext();
  const page = await openPage(context, p.id);
  const all = (url: URL) => url.pathname.startsWith('/api/');
  await context.route(all, (route) => route.abort());
  await page.getByRole('button', { name: 'Projects', exact: true }).click();
  const dialog = page.locator('.modal-body');
  await dialog.getByText('Cannot reach the server. Your projects are safe.').waitFor();
  assert.doesNotMatch(await page.locator('body').innerText(), /Failed to fetch/);
  await context.unroute(all);
  const retry = dialog.getByRole('button', { name: 'Retry' });
  if (await retry.count()) await retry.click().catch(() => {}); // it also retries by itself
  await dialog.getByRole('button', { name: 'Open still here' }).waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

test('the playhead stays on the same picture when Tidy up cuts footage away', async () => {
  const p = await project('tidy', { clips: [clip(video.id, 8)] });
  const { context, errors } = await newContext();
  const page = await openPage(context, p.id);
  const clock = page.locator('.timecode input');
  await clock.click();
  await clock.fill('00:07:15');
  await clock.press('Enter');
  await page.getByRole('button', { name: 'Tidy up', exact: true }).click();
  await page.getByRole('button', { name: /^Cut \d+ place/ }).click();
  const after = await until(() => stored(p.id), (s) => s.clips.length > 1, 'the pauses are cut out');
  const last = [...after.clips].sort((a, b) => a.start - b.start).at(-1)!;
  assert.ok(last.in < 7.5 && last.out > 7.5, 'source time 7.5 s is in the last piece');
  const [minutes, seconds, frames] = (await clock.inputValue()).split(':').map(Number);
  const at = minutes * 60 + seconds + frames / 30;
  assert.ok(Math.abs(at - (last.start + 7.5 - last.in)) < 0.05, `the playhead is at ${at}, the picture it was on at ${last.start + 7.5 - last.in}`);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a version can be named and restored, and restoring can be undone', async () => {
  const p = await project('versions', { titles: [title('first idea')] });
  const { context, errors } = await newContext();
  const page = await openPage(context, p.id);
  await page.getByRole('button', { name: 'Version history' }).click();
  await page.getByLabel('Name for this version').fill('Before the rewrite');
  await page.getByRole('button', { name: 'Keep this version' }).click();
  const row = page.locator('.history-list li', { hasText: 'Before the rewrite' });
  await row.waitFor();
  await page.keyboard.press('Escape');
  await page.keyboard.press(`${MOD}+a`);
  await page.keyboard.press('Backspace');
  await until(() => texts(p.id), (t) => t.length === 0, 'the title is deleted');
  await page.getByRole('button', { name: 'Version history' }).click();
  await row.getByRole('button', { name: 'Restore' }).click();
  await until(() => texts(p.id), (t) => t[0] === 'first idea', 'the version is restored');
  await page.keyboard.press(`${MOD}+z`);
  await until(() => texts(p.id), (t) => t.length === 0, 'undo takes the restore back');
  assert.deepEqual(errors, []);
  await context.close();
});

test('projects can be searched and sorted; a deleted one comes back; its exports stay reachable', async () => {
  const gone = await project('Alpha delete me', { titles: [title('pineapple')] });
  const open = await project('Zulu stays');
  const { context, errors } = await newContext();
  const page = await openPage(context, gone.id);

  // two exports, told apart by their time and a mark on the newest
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const start = page.locator('.export-dialog button[type=submit]');
  await start.click();
  await page.locator('.export-job.done').waitFor({ timeout: 120000 });
  await start.click();
  await page.locator('.export-job.done').nth(1).waitFor({ timeout: 120000 });
  const rows = page.locator('.export-dialog .export-job');
  assert.match(await rows.nth(0).innerText(), /Latest[\s\S]*Rendered \d\d:\d\d/);
  assert.doesNotMatch(await rows.nth(1).innerText(), /Latest/);
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Projects', exact: true }).click();
  const names = () => page.locator('.project-card strong').allInnerTexts();
  await page.getByLabel('Search projects').fill('PINEAPP');
  await until(names, (n) => n.length === 1 && n[0] === 'Alpha delete me', 'search finds a title text');
  await page.getByLabel('Search projects').fill('');
  await page.getByLabel('Sort projects').selectOption('name');
  const sorted = await until(names, (n) => n.length > 1, 'all are back');
  assert.deepEqual(sorted, [...sorted].sort((a, b) => a.localeCompare(b)));

  await page.getByRole('button', { name: 'Delete Alpha delete me' }).click();
  await page.getByRole('button', { name: 'Delete project' }).click();
  await until(async () => (await server.request('GET', `/api/projects/${gone.id}`)).status, (s) => s === 404, 'it is deleted');
  await page.getByRole('radio', { name: 'Finished exports' }).click();
  const all = page.locator('.projects .export-job', { hasText: 'From Alpha delete me (deleted)' });
  await all.first().waitFor();
  assert.equal(await all.count(), 2);
  const href = await all.first().locator('a').getAttribute('href');
  assert.equal((await server.request('GET', href!)).status, 200);

  await page.getByRole('radio', { name: 'Recently deleted' }).click();
  await page.getByRole('button', { name: 'Restore Alpha delete me' }).click();
  await until(async () => (await server.request('GET', `/api/projects/${gone.id}`)).status, (s) => s === 200, 'it is back');
  assert.equal((await stored(open.id)).name, 'Zulu stays');
  assert.deepEqual(errors, []);
  await context.close();
});
