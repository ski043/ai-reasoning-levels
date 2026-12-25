// Editing in a real browser: inserting at the playhead, locked tracks, music that fills the
// video, a Short from the marked part, fullscreen and the track headers. Needs the built app
// (npm run build, or WEB_DIST=<folder of a build>) and an installed Chrome:
//   node --test test/e2e/editing-app.test.ts
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import type { Browser, Page } from 'playwright-core';
import { ffmpeg, ROOT, scratch, sleep, startServer } from '../api/helpers.ts';
import type { Server } from '../api/helpers.ts';
import type { MediaItem, ProjectData } from '../../shared/types.ts';

type Saved = ProjectData & { id: string; version: number };

const work = scratch('editing-e2e');
let server: Server;
let browser: Browser;
let video: MediaItem, music: MediaItem;
const file = (name: string) => path.join(work.dir, name);

before(async () => {
  const dist = process.env.WEB_DIST ?? path.join(ROOT, 'web/dist');
  assert.ok(existsSync(path.join(dist, 'index.html')), 'run "npm run build" first');
  await ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=40', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=40', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', file('talk.mp4')]);
  await ffmpeg(['-f', 'lavfi', '-i', 'sine=frequency=220:duration=25', file('music.wav')]);
  server = await startServer(file('data'));
  video = await server.ready((await server.add(file('talk.mp4'))).id);
  music = await server.ready((await server.add(file('music.wav'))).id);
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--disable-audio-output'] });
});

after(async () => {
  await browser?.close();
  await server?.stop();
  work.remove();
});

const clip = (id: string, start: number, dur: number) => ({ id, mediaId: video.id, start, in: start, out: start + dur, volume: 1, fadeIn: 0, fadeOut: 0 });
const bed = (dur: number) => ({ id: 'm1', mediaId: music.id, start: 0, in: 0, out: dur, volume: 0.5, fadeIn: 0, fadeOut: 0, role: 'music' });

async function open(extra: Partial<ProjectData>): Promise<{ page: Page; id: string; errors: string[] }> {
  const made = await server.request('POST', '/api/projects', {
    body: { name: 'Editing', width: 1920, height: 1080, fps: 30, clips: [clip('c1', 0, 10), clip('c2', 10, 10), clip('c3', 20, 10), clip('c4', 30, 10)], audio: [], titles: [], ...extra },
  });
  assert.equal(made.status, 201, made.body.toString());
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${server.url}/?project=${made.json.id}`);
  await page.locator('.tl-header.main').waitFor();
  await sleep(300);
  return { page, id: made.json.id, errors };
}

async function saved(page: Page, id: string): Promise<Saved> {
  await page.keyboard.press('ControlOrMeta+s');
  await sleep(600);
  return (await server.request('GET', `/api/projects/${id}`)).json;
}

async function seek(page: Page, timecode: string): Promise<void> {
  const input = page.locator('input[aria-label="Current time"]');
  await input.fill(timecode);
  await input.press('Enter');
  await sleep(100);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

test('insert at playhead splits the clip there', async () => {
  const { page, id, errors } = await open({});
  await seek(page, '00:14:00');
  const card = page.locator('.media-grid > *').first();
  await card.hover();
  await card.getByRole('button', { name: /More|Actions/i }).click();
  await page.getByText('Insert at playhead').click();
  await sleep(300);
  const clips = (await saved(page, id)).clips;
  assert.equal(clips.length, 6);
  assert.deepEqual(clips.slice(1, 3).map((c) => [c.start, c.out - c.in]), [[10, 4], [14, 40]]);
  assert.deepEqual(errors, []);
  await page.context().close();
});

test('with the main track locked, S, Q and W say so and leave the music alone', async () => {
  const { page, id } = await open({ audio: [bed(25) as never], tracks: { main: { locked: true } } });
  await seek(page, '00:08:00');
  for (const key of ['s', 'q', 'w']) await page.keyboard.press(key);
  await sleep(200);
  assert.match(await page.locator('.toasts').innerText(), /main track is locked/);
  const after = await saved(page, id);
  assert.deepEqual(after.audio.map((a) => [a.start, a.in, a.out]), [[0, 0, 25]]);
  await page.context().close();
});

test('short music can be looped to the end of the video from the notice and the menu', async () => {
  const { page, id, errors } = await open({});
  await page.getByRole('radio', { name: /All media/ }).click();
  await page.locator('.media-grid > *', { hasText: 'music' }).dblclick();
  await page.getByRole('button', { name: 'Fill the video with it' }).click();
  await sleep(400);
  const filled = (await saved(page, id)).audio.sort((a, b) => a.start - b.start);
  assert.equal(filled.length, 2);
  assert.ok(Math.abs(filled[1].start - 25) < 0.05 && Math.abs(filled[1].start + filled[1].out - 40) < 0.05, JSON.stringify(filled));
  assert.ok(filled[1].fadeOut > 0);
  // a cut in the video: the music still ends with it (with nothing selected, Delete cuts the range)
  await page.keyboard.press('Escape');
  await seek(page, '00:05:00');
  await page.keyboard.press('i');
  await seek(page, '00:15:00');
  await page.keyboard.press('o');
  await page.keyboard.press('Delete');
  const cut = (await saved(page, id)).audio.sort((a, b) => a.start - b.start);
  assert.ok(Math.abs(cut.at(-1)!.start + cut.at(-1)!.out - 30) < 0.05, JSON.stringify(cut));
  assert.deepEqual(errors, []);
  await page.context().close();
});

test('a vertical version can be made of the marked part only', async () => {
  const { page, id, errors } = await open({ audio: [bed(25) as never] });
  await seek(page, '00:12:00');
  await page.keyboard.press('i');
  await seek(page, '00:22:00');
  await page.keyboard.press('o');
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('Make a vertical version');
  await page.keyboard.press('Enter');
  await page.getByRole('dialog').getByRole('button', { name: /Marked range/ }).click();
  await page.waitForURL((url) => url.searchParams.get('project') !== id);
  await sleep(600);
  const made = await saved(page, new URL(page.url()).searchParams.get('project')!);
  assert.deepEqual([made.width, made.height], [1080, 1920]);
  assert.deepEqual(made.clips.map((c) => [c.start, c.in, c.out]), [[0, 12, 20], [8, 20, 22]]);
  assert.deepEqual(made.audio.map((a) => [a.start, a.in, a.out]), [[0, 12, 22]]);
  const original = (await server.request('GET', `/api/projects/${id}`)).json as Saved;
  assert.equal(original.clips.length, 4);
  assert.equal(original.width, 1920);
  assert.deepEqual(errors, []);
  await page.context().close();
});

test('dialogs and messages show over the fullscreen preview', async () => {
  const { page } = await open({});
  await page.keyboard.press('f');
  await page.waitForFunction(() => document.body.classList.contains('preview-full'));
  await page.keyboard.press('ControlOrMeta+e');
  await page.locator('.modal').waitFor();
  const onTop = await page.evaluate(() => {
    const dialog = document.querySelector('.modal')!;
    const box = dialog.getBoundingClientRect();
    return dialog.contains(document.elementFromPoint(box.x + box.width / 2, box.y + 20));
  });
  assert.ok(onTop, 'the export dialog is in front');
  await page.context().close();
});

test('track headers reached by keyboard bring the timeline along instead of sliding off their rows', async () => {
  const overlays = [1, 2, 3, 4].map((t) => ({ ...clip(`o${t}`, t, 4), track: t }));
  const { page } = await open({ overlays, captions: [{ id: 'k', start: 1, end: 3, text: 'hi' }], titles: [{ id: 't', text: 'Hi', start: 1, end: 3, x: 0.5, y: 0.5, size: 0.1, color: '#fff' }] });
  await page.getByRole('button', { name: 'Lock Main' }).focus();
  await page.getByRole('button', { name: 'Lock Titles' }).focus();
  await sleep(200);
  assert.equal(await page.evaluate(() => document.querySelector('.tl-headers')!.scrollTop), 0);
  const row = (await page.locator('.tl-header', { hasText: 'Titles' }).boundingBox())!;
  const corner = (await page.locator('.tl-corner').boundingBox())!;
  assert.ok(row.y >= corner.y + corner.height - 1, 'the focused row is in view under the ruler');
  await page.context().close();
});
