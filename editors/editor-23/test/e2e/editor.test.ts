// The editor in a real browser, for the failures that only happen between the interface, the
// save queue and the server. Needs the built app (npm run build) and an installed Chrome:
//   node --test test/e2e/editor.test.ts
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { ffmpeg, ROOT, scratch, sleep, startServer } from '../api/helpers.ts';
import type { Server } from '../api/helpers.ts';
import type { MediaItem, ProjectData } from '../../shared/types.ts';

type Saved = ProjectData & { id: string; version: number };

const work = scratch('editor-e2e');
let server: Server;
let browser: Browser;
let video: MediaItem;
const file = (name: string) => path.join(work.dir, name);
/** headless Chrome cannot capture from real devices, so recordings come from a tone */
const FAKE_CAPTURE = `navigator.mediaDevices.getUserMedia = async () => {
  const ctx = new AudioContext(); const out = ctx.createMediaStreamDestination();
  const osc = ctx.createOscillator(); osc.connect(out); osc.start(); void ctx.resume();
  return out.stream;
};`;
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

before(async () => {
  assert.ok(existsSync(path.join(ROOT, 'web/dist/index.html')), 'run "npm run build" first');
  const clip = (name: string, seconds: number, extra: string[] = []) =>
    ffmpeg(['-f', 'lavfi', '-i', `testsrc2=s=640x360:r=30:d=${seconds}`, '-f', 'lavfi', '-i', `sine=frequency=440:duration=${seconds}`, ...extra, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', file(name)]);
  await clip('base.mp4', 8);
  await clip('one.mp4', 2);
  await clip('two.mp4', 3);
  await clip('long.mp4', 90);
  server = await startServer(file('data'));
  video = await server.add(file('base.mp4'));
  video = await server.ready(video.id);
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--disable-audio-output'] });
});

after(async () => {
  await browser?.close();
  await server?.stop();
  work.remove();
});

interface Session { page: Page; context: BrowserContext; id: string; errors: string[] }

/** a fresh browser (own storage) on a new project holding one 8 s clip */
async function open(name: string): Promise<Session> {
  const made = await server.request('POST', '/api/projects', {
    body: { name, width: 1920, height: 1080, fps: 30, clips: [{ id: 'c1', mediaId: video.id, start: 0, in: 0, out: 8, volume: 1, fadeIn: 0, fadeOut: 0 }], audio: [], titles: [] },
  });
  assert.equal(made.status, 201, made.body.toString());
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  await context.addInitScript(FAKE_CAPTURE);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${server.url}/?project=${made.json.id}`);
  await page.locator('.tl-header.main').waitFor();
  await sleep(300);
  return { page, context, id: made.json.id, errors };
}

const stored = async (id: string): Promise<Saved> => (await server.request('GET', `/api/projects/${id}`)).json;
const status = (page: Page) => page.locator('.save-status').innerText();

/** waits until the server holds what the test expects */
async function until<T>(read: () => Promise<T>, ok: (value: T) => boolean, what: string, ms = 20000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (ok(value)) return value;
    assert.ok(Date.now() < end, `${what}: ${JSON.stringify(value)}`);
    await sleep(100);
  }
}
const storedWhen = (id: string, ok: (p: Saved) => boolean, what: string) => until(() => stored(id), ok, what);
const savedStatus = (page: Page) => until(() => status(page), (s) => s.trim() === 'Saved', 'the editor did not reach "Saved"');

/** drag real files onto a point of the page, as from the desktop */
async function drop(page: Page, names: string[], x: number, y: number): Promise<void> {
  const data = names.map((n) => ({ name: n, b64: readFileSync(file(n)).toString('base64') }));
  await page.evaluate(({ data, x, y }) => {
    const dt = new DataTransfer();
    for (const d of data) dt.items.add(new File([Uint8Array.from(atob(d.b64), (c) => c.charCodeAt(0))], d.name, { type: 'video/mp4' }));
    const el = document.elementFromPoint(x, y)!;
    for (const type of ['dragenter', 'dragover', 'drop']) el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: dt }));
  }, { data, x, y });
}

/** a point on the main track, and the x of the right edge of its last clip */
async function mainTrack(page: Page): Promise<{ y: number; end: number; left: number }> {
  const header = (await page.locator('.tl-header.main').boundingBox())!;
  const scroller = page.locator('.tl-scroller');
  const box = (await scroller.boundingBox())!;
  const y = header.y + header.height / 2;
  let end = 0;
  for (let x = box.x + 4; x < box.x + box.width - 4; x += 3) {
    await page.mouse.move(x, y);
    if ((await scroller.evaluate((el) => (el as HTMLElement).style.cursor)) === 'ew-resize') end = x;
  }
  assert.ok(end > box.x + 60, 'no trim handle found at the end of the clip');
  return { y, end, left: box.x };
}

async function importFile(page: Page, name: string): Promise<void> {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Import', exact: true }).click()]);
  await chooser.setFiles(file(name));
}

/** holds back every upload until released */
async function holdUploads(page: Page): Promise<() => void> {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route((url) => url.pathname === '/api/media', async (route) => {
    if (route.request().method() === 'POST') await gate;
    await route.continue();
  });
  return release;
}

test('what arrives while a clip is being trimmed survives the release, and undo works step by step', async () => {
  const { page, context, id, errors } = await open('trim');
  const release = await holdUploads(page);
  const track = await mainTrack(page);
  await drop(page, ['one.mp4'], track.left + 200, track.y);
  await page.mouse.move(track.end, track.y);
  await page.mouse.down();
  await page.mouse.move(track.end - 150, track.y, { steps: 8 });
  release(); // the upload finishes while the button is held
  await storedWhen(id, (p) => p.clips.length === 2, 'the dropped file did not arrive during the drag');
  await page.mouse.move(track.end - 160, track.y);
  await page.mouse.up();
  const first = (p: Saved) => p.clips.find((c) => c.id === 'c1')!;
  const after = await storedWhen(id, (p) => p.clips.length === 2 && first(p).out < 7.9, 'the trim or the dropped file was lost');
  const [a, b] = [...after.clips].sort((x, y) => x.start - y.start);
  assert.ok(Math.abs(b.start - (a.start + a.out - a.in)) < 0.002, 'the two clips should still follow each other');

  await page.keyboard.press(`${MOD}+z`); // the trim
  const undone = await storedWhen(id, (p) => first(p).out > 7.9, 'undo did not restore the trimmed clip');
  assert.equal(undone.clips.length, 2);
  await page.keyboard.press(`${MOD}+z`); // the file that arrived
  await storedWhen(id, (p) => p.clips.length === 1, 'a second undo should take the added file off');
  assert.deepEqual(errors, []);
  await context.close();
});

test('files dropped together are one undo step even when one takes long', async () => {
  const { page, context, id } = await open('drop');
  let posts = 0;
  await page.route((url) => url.pathname === '/api/media', async (route) => {
    if (route.request().method() === 'POST' && ++posts === 2) await sleep(5500);
    await route.continue();
  });
  const track = await mainTrack(page);
  await drop(page, ['one.mp4', 'two.mp4'], track.left + 700, track.y);
  await storedWhen(id, (p) => p.clips.length === 3, 'both files should be on the timeline');
  await savedStatus(page);
  await page.keyboard.press(`${MOD}+z`);
  await storedWhen(id, (p) => p.clips.length === 1, 'one undo should take both files off again');
  await context.close();
});

test('a voice-over whose upload fails is kept, also over a reload, and can be saved later', async () => {
  const { page, context, id } = await open('take');
  const fail = (url: URL) => url.pathname === '/api/media';
  await page.route(fail, (route) => (route.request().method() === 'POST' ? route.abort() : route.continue()));
  await page.locator('.rail button', { hasText: 'Audio' }).click();
  await page.getByText('Record', { exact: true }).click();
  await page.getByRole('button', { name: /Record from/ }).click();
  await page.getByRole('button', { name: /Stop/ }).first().waitFor({ timeout: 15000 });
  await sleep(1500);
  await page.getByRole('button', { name: /Stop/ }).first().click();
  await page.getByRole('button', { name: 'Try again' }).waitFor({ timeout: 30000 });

  await page.reload();
  await page.getByRole('button', { name: 'Try again' }).waitFor({ timeout: 15000 });
  await page.unroute(fail);
  await page.getByRole('button', { name: 'Try again' }).click();
  const after = await storedWhen(id, (p) => p.audio.length === 1, 'the recording was not placed');
  assert.equal((after.audio[0] as any).role, 'voice');
  await page.getByRole('button', { name: 'Try again' }).waitFor({ state: 'detached' });
  await context.close();
});

test('a conflict is still a conflict after reloading, and nothing is overwritten', async () => {
  const { page, context, id } = await open('conflict');
  const theirs = await stored(id);
  assert.equal((await server.request('PUT', `/api/projects/${id}`, { body: { ...theirs, name: 'their version' } })).status, 200);
  const conflict = page.getByRole('heading', { name: 'This project changed somewhere else' });
  await page.keyboard.press('m');
  await conflict.waitFor();
  for (const key of ['t', 'End']) {
    // reload, then carry on editing with the question put aside, and reload again
    await page.reload();
    await conflict.waitFor();
    await page.keyboard.press('Escape');
    await conflict.waitFor({ state: 'detached' });
    await page.keyboard.press(key);
    await sleep(1500);
    assert.equal((await stored(id)).name, 'their version');
  }
  await page.reload();
  await conflict.waitFor();
  assert.equal((await stored(id)).name, 'their version');
  await page.getByRole('button', { name: 'Keep mine' }).click();
  const kept = await storedWhen(id, (p) => (p as any).markers?.length === 1, '"Keep mine" did not save');
  assert.equal(kept.name, 'conflict');
  assert.equal(kept.titles.length, 1);
  await context.close();
});

test('the question about a conflict pops up by itself, so keys do not answer it', async () => {
  const { page, context, id } = await open('unprompted');
  const theirs = await stored(id);
  assert.equal((await server.request('PUT', `/api/projects/${id}`, { body: { ...theirs, name: 'their version' } })).status, 200);
  const conflict = page.getByRole('heading', { name: 'This project changed somewhere else' });
  await page.keyboard.press('m');
  await conflict.waitFor();
  // somebody who was about to play the video, or to type
  for (const key of ['Space', 'Enter', 'Space', 's', 'Enter']) await page.keyboard.press(key);
  await sleep(1500);
  const kept = await stored(id);
  assert.equal(kept.name, 'their version');
  assert.equal((kept as any).markers?.length ?? 0, 0);
  assert.ok(await conflict.isVisible(), 'the question should still be open');
  await context.close();
});

test('work a tab could not save survives a reload although another tab went on saving', async () => {
  const { page: first, context, id } = await open('two tabs');
  const second = await context.newPage(); // the same browser: the tabs share their storage
  await second.goto(`${server.url}/?project=${id}`);
  await second.locator('.tl-header.main').waitFor();
  await sleep(500);
  const conflict = second.getByRole('heading', { name: 'This project changed somewhere else' });
  const markers = (p: Saved) => (p as any).markers?.length ?? 0;

  await first.keyboard.press('m');
  await storedWhen(id, (p) => markers(p) === 1, 'the first tab did not save');
  await second.keyboard.press('t');
  await conflict.waitFor();
  await first.keyboard.press('End');
  await first.keyboard.press('m');
  await storedWhen(id, (p) => markers(p) === 2, 'the first tab did not save again');

  await second.reload();
  await conflict.waitFor();
  await second.getByRole('button', { name: 'Keep mine' }).click();
  await storedWhen(id, (p) => p.titles.length === 1, 'the title made in the second tab was lost');
  await context.close();
});

test('a save whose answer is lost is not taken for somebody else\'s change', async () => {
  const { page, context, id } = await open('lost');
  let lost = 0;
  await page.route(`**/api/projects/${id}`, async (route) => {
    if (route.request().method() !== 'PUT' || lost++) return route.continue();
    await route.fetch();
    await route.abort();
  });
  await page.keyboard.press('m');
  await storedWhen(id, (p) => (p as any).markers?.length === 1, 'the first save did not reach the server');
  await page.keyboard.press('t'); // another change on top
  await storedWhen(id, (p) => p.titles.length === 1, 'the change after the lost answer was not saved');
  await savedStatus(page);
  await context.close();
});

test('reloading while a save is on its way causes no conflict', async () => {
  const { page, context, id } = await open('inflight');
  let slow = true;
  await page.route(`**/api/projects/${id}`, async (route) => {
    if (route.request().method() !== 'PUT' || !slow) return route.continue();
    slow = false;
    const response = await route.fetch(); // the server has it, the page does not know yet
    await sleep(2500);
    await route.fulfill({ response }).catch(() => {});
  });
  const sent = page.waitForRequest((r) => r.method() === 'PUT');
  await page.keyboard.press('m');
  await sent;
  await page.keyboard.press('t'); // made while the save is in flight
  await sleep(200);
  await page.reload();
  await page.locator('.tl-header.main').waitFor();
  const after = await storedWhen(id, (p) => p.titles.length === 1, 'the change made during the save was lost');
  assert.equal((after as any).markers?.length, 1);
  await savedStatus(page);
  await context.close();
});

test('uploads finish on screen although asking about them fails now and then', async () => {
  const { page, context } = await open('poll');
  let failures = 4;
  await page.route((url) => url.pathname === '/api/media', (route) => (route.request().method() === 'GET' && failures-- > 0 ? route.abort() : route.continue()));
  await importFile(page, 'long.mp4'); // long enough to still be processing when the upload ends
  await page.locator('.media-name', { hasText: 'long.mp4' }).waitFor();
  await until(() => page.locator('.library-panel .thumb-state, .library-panel .uploads').count(), (n) => n === 0, 'still shown as processing', 90000);
  assert.ok(failures < 4, 'the test never made a poll fail, so it proved nothing');
  await context.close();
});

test('leaving while something is uploading asks first', async () => {
  const { page, context } = await open('leave');
  const asks = () => page.evaluate(() => {
    const e = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(e);
    return e.defaultPrevented;
  });
  assert.equal(await asks(), false, 'nothing is going on, so no question');
  const release = await holdUploads(page);
  await importFile(page, 'one.mp4');
  await sleep(300);
  assert.equal(await asks(), true, 'an upload is running');
  release();
  await until(asks, (v) => !v, 'the question should stop after the upload');
  await context.close();
});

test('save, export and search keys never open the browser\'s own dialogs, even in a text field', async () => {
  const { page, context } = await open('keys');
  await page.evaluate(() => {
    (window as any).seen = [];
    window.addEventListener('keydown', (e) => { if (e.metaKey || e.ctrlKey) (window as any).seen.push([e.key, e.defaultPrevented]); }, true);
  });
  await page.keyboard.press('t');
  const field = page.locator('.inspector textarea, .inspector input[type=text]').first();
  await field.click();
  for (const key of ['s', 'k', 'e']) {
    await field.focus().catch(() => {});
    await page.keyboard.press(`${MOD}+${key}`);
    await sleep(200);
    await page.keyboard.press('Escape');
  }
  const seen: [string, boolean][] = await page.evaluate(() => (window as any).seen);
  for (const key of ['s', 'k', 'e']) assert.ok(seen.some(([k, stopped]) => k === key && stopped), `${MOD}+${key} reached the browser: ${JSON.stringify(seen)}`);
  await context.close();
});

test('the inspector does not edit items on a locked track', async () => {
  const { page, context } = await open('locked');
  const track = await mainTrack(page);
  await page.mouse.click(track.end - 100, track.y);
  await page.locator('.insp-body').waitFor();
  assert.equal(await page.locator('.insp-body[inert]').count(), 0);
  await page.getByRole('button', { name: 'Lock Main' }).click();
  await page.locator('.insp-body[inert]').waitFor();
  await page.locator('.locked-note button').click();
  await page.locator('.insp-body[inert]').waitFor({ state: 'detached' });
  await context.close();
});

test('words typed into a field that saves on leaving it survive a reload', async () => {
  const { page, context, id } = await open('typing');
  const name = page.locator('.inspector input[aria-label="Project name"]');
  await name.fill('My holiday');
  await page.reload();
  await page.locator('.tl-header.main').waitFor();
  await storedWhen(id, (p) => p.name === 'My holiday', 'the typed name was lost');
  await context.close();
});
