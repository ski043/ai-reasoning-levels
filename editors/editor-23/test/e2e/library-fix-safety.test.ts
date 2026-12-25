// Recording, captions, uploads and dialogs in a real browser: the ways work used to get lost.
// Needs the built app and Chrome:
//   node --test test/e2e/library-fix-safety.test.ts
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { WEB_DIST } from '../../server/config.ts';
import type { MediaItem, ProjectData } from '../../shared/types.ts';
import { ffmpeg, scratch, sleep, startServer } from '../api/helpers.ts';
import type { Server } from '../api/helpers.ts';

const skip = existsSync(path.join(WEB_DIST, 'index.html')) ? false : 'needs the built app (npm run build)';
const work = scratch('library-fix-safety');
const file = (name: string) => path.join(work.dir, name);
let server: Server;
let browser: Browser;
let video: MediaItem;

/**
 * Headless Chrome has no camera, screen or microphone: moving pictures and a tone stand in.
 * `test:micDelay` in localStorage makes the microphone slow to answer.
 */
const FAKE_CAPTURE = `if (navigator.mediaDevices) {
  window.__streams = [];
  const tone = () => { const ctx = new AudioContext(); const out = ctx.createMediaStreamDestination(); const osc = ctx.createOscillator(); const gain = ctx.createGain(); gain.gain.value = localStorage.getItem('test:silentMic') ? 0 : 1; osc.connect(gain).connect(out); osc.start(); void ctx.resume(); return out.stream; };
  const picture = (w, h) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); let n = 0;
    setInterval(() => { g.fillStyle = 'hsl(' + (n * 7) % 360 + ',60%,40%)'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 400; i++) { g.fillStyle = 'rgb(' + (Math.random() * 255 | 0) + ',' + (Math.random() * 255 | 0) + ',0)'; g.fillRect(Math.random() * w, Math.random() * h, 8, 8); } n++; }, 33);
    return c.captureStream(30);
  };
  navigator.mediaDevices.getUserMedia = async (wanted) => {
    const delay = Number(localStorage.getItem('test:micDelay') || 0);
    if (wanted.audio && delay) await new Promise((r) => setTimeout(r, delay));
    const s = wanted.video ? picture(640, 360) : tone(); window.__streams.push(s); return s;
  };
  navigator.mediaDevices.getDisplayMedia = async () => { const s = picture(1280, 720); window.__streams.push(s); return s; };
}`;

interface Session {
  page: Page;
  context: BrowserContext;
  id: string;
  errors: string[];
}

async function makeProject(name: string, withClip = true): Promise<string> {
  const clips = withClip ? [{ id: 'c1', mediaId: video.id, start: 0, in: 0, out: 8, volume: 1, fadeIn: 0, fadeOut: 0 }] : [];
  const made = await server.request('POST', '/api/projects', { body: { name, width: 1920, height: 1080, fps: 30, clips, audio: [], titles: [] } });
  assert.equal(made.status, 201, made.body.toString());
  return made.json.id;
}

async function open(name: string, { withClip = true, url = server.url, prefs = {} as Record<string, unknown> } = {}): Promise<Session> {
  const id = await makeProject(name, withClip);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(FAKE_CAPTURE);
  await context.addInitScript(`for (const [k, v] of Object.entries(${JSON.stringify(prefs)})) if (!localStorage.getItem('rs:ui:' + k)) localStorage.setItem('rs:ui:' + k, JSON.stringify(v));`);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${url}/?project=${id}`);
  await page.locator('.tl-header.main').waitFor();
  await sleep(200);
  return { page, context, id, errors };
}

const stored = async (id: string): Promise<ProjectData> => (await server.request('GET', `/api/projects/${id}`)).json;

async function until<T>(read: () => Promise<T>, ok: (value: T) => boolean, what: string, ms = 30000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (ok(value)) return value;
    assert.ok(Date.now() < end, `${what}: ${JSON.stringify(value)?.slice(0, 1500)}`);
    await sleep(150);
  }
}

const tab = (page: Page, name: string) => page.getByRole('tab', { name }).click();
const media = async (): Promise<MediaItem[]> => (await server.request('GET', '/api/media')).json.media;
const takesStored = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const open = indexedDB.open('reelsmith', 2);
        open.onsuccess = () => {
          const get = open.result.transaction(['takes', 'live'], 'readonly');
          let n = 0;
          get.objectStore('takes').count().onsuccess = (e) => (n += (e.target as IDBRequest<number>).result);
          get.objectStore('live').count().onsuccess = (e) => (n += (e.target as IDBRequest<number>).result);
          get.oncomplete = () => resolve(n);
        };
      }),
  );

before(async () => {
  if (skip) return;
  await ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=8', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=8', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', file('base.mp4')]);
  // a screen recorder that keeps two sounds apart
  await ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=4', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=4', '-f', 'lavfi', '-i', 'sine=frequency=900:duration=4', '-map', '0:v', '-map', '1:a', '-map', '2:a', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', file('two-sounds.mp4')]);
  server = await startServer(file('data'));
  video = await server.ready((await server.add(file('base.mp4'))).id);
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    // "studio-box" is this computer under a plain http name, as on a home network
    args: ['--disable-audio-output', '--host-resolver-rules=MAP studio-box 127.0.0.1'],
  });
});

after(async () => {
  await browser?.close();
  await server?.stop();
  work.remove();
});

test('a new caption is ready to be typed over and typing edits nothing else', { skip }, async () => {
  const { page, context, id } = await open('caption');
  await tab(page, 'Captions');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const before = await stored(id);
  await page.keyboard.type('Welcome to the channel');
  await page.keyboard.press('Enter');
  const after = await until(() => stored(id), (p) => p.captions?.[0]?.text === 'Welcome to the channel', 'the text did not go into the caption');
  assert.deepEqual(after.clips, before.clips.length ? before.clips : after.clips);
  assert.equal(after.clips[0].out, 8);
  assert.equal(after.titles.length, 0);
  assert.equal(after.markers?.length ?? 0, 0);
  await context.close();
});

test('a destructive question never has the focus on the destructive answer', { skip }, async () => {
  const { page, context, id } = await open('confirm');
  await tab(page, 'Captions');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'More caption options' }).click();
  await page.getByRole('menuitem', { name: 'Delete all captions' }).click();
  await page.getByRole('dialog').waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Cancel');
  await page.keyboard.press('Enter');
  await sleep(500);
  assert.equal((await stored(id)).captions?.length, 1);
  await context.close();
});

test('the same background is made once', { skip }, async () => {
  const { page, context, id } = await open('colour');
  await tab(page, 'Elements');
  const white = page.getByRole('button', { name: 'Add #ffffff background' });
  for (const n of [2, 3]) {
    await white.click();
    await until(() => stored(id), (p) => p.clips.length === n, 'the background was not added');
  }
  assert.equal((await media()).filter((m) => m.name.startsWith('Color #ffffff')).length, 1);
  await context.close();
});

test('over plain http recording says why it cannot, and the editor stays', { skip }, async () => {
  const { page, context, errors } = await open('lan', { url: `http://studio-box:${server.port}` });
  assert.equal(await page.evaluate(() => isSecureContext), false);
  await tab(page, 'Audio');
  await page.getByRole('radio', { name: 'Record' }).or(page.getByRole('button', { name: 'Record', exact: true })).first().click();
  await page.getByText('Recording needs a secure address').waitFor();
  await page.getByRole('button', { name: 'Camera', exact: true }).click();
  await page.getByRole('dialog').getByText('Recording needs a secure address').waitFor();
  assert.ok(await page.getByRole('dialog').getByRole('button', { name: 'Start recording' }).isDisabled());
  await page.keyboard.press('Escape');
  await page.locator('.tl-header.main').waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

test('recording waits for a slow microphone', { skip }, async () => {
  const { page, context } = await open('slow-mic');
  await page.evaluate(() => localStorage.setItem('test:micDelay', '2500'));
  await tab(page, 'Audio');
  await page.getByRole('radio', { name: 'Record' }).or(page.getByRole('button', { name: 'Record', exact: true })).first().click();
  await page.getByRole('button', { name: 'Camera', exact: true }).click();
  const start = page.getByRole('button', { name: 'Start recording' });
  await page.getByText('Waiting for the microphone…').waitFor();
  assert.ok(await start.isDisabled());
  await until(() => start.isEnabled(), Boolean, 'start stayed off');
  assert.equal(await page.getByRole('meter', { name: 'Microphone level' }).count(), 1);
  await context.close();
});

test('discarding a voice-over asks first, and a lost microphone saves what was said', { skip }, async () => {
  const { page, context, id } = await open('voice');
  await tab(page, 'Audio');
  await page.getByRole('radio', { name: 'Record' }).or(page.getByRole('button', { name: 'Record', exact: true })).first().click();
  const record = page.getByRole('button', { name: /^Record from/ });
  await record.click();
  await page.getByRole('button', { name: /^Stop ·/ }).first().waitFor();
  await sleep(1200);
  await page.getByRole('button', { name: 'Discard' }).first().click();
  await page.getByRole('dialog').getByRole('heading', { name: 'Discard this recording?' }).waitFor();
  await page.getByRole('button', { name: 'Keep recording' }).click();
  await page.getByRole('button', { name: /^Stop ·/ }).first().waitFor();
  // pausing stops the clock, resuming carries on
  await page.locator('.voice-actions').getByRole('button', { name: 'Pause' }).click();
  const clock = page.locator('.voice-actions .destructive');
  const held = await clock.innerText();
  await sleep(1300);
  assert.equal(await clock.innerText(), held);
  await page.locator('.voice-actions').getByRole('button', { name: 'Resume' }).click();
  await until(() => clock.innerText(), (t) => t !== held, 'the clock did not carry on');
  await sleep(600);
  // the microphone is unplugged
  await page.evaluate(() => {
    for (const s of (window as unknown as { __streams: MediaStream[] }).__streams) {
      for (const t of s.getAudioTracks()) {
        t.stop();
        t.dispatchEvent(new Event('ended'));
      }
    }
  });
  await page.getByText('The microphone was disconnected, so the recording stopped.').waitFor();
  const saved = await until(() => stored(id), (p) => p.audio.length === 1, 'the voice-over was not saved');
  assert.ok(saved.audio[0].out > 1, `only ${saved.audio[0].out} s`);
  assert.equal(await record.count(), 1);
  await context.close();
});

test('a long take comes in parts that follow each other, and the dialog closes once it is safe', { skip, timeout: 120_000 }, async () => {
  const { page, context, id, errors } = await open('long', { withClip: false, prefs: { recordPartBytes: 1_500_000 } });
  await tab(page, 'Audio');
  await page.getByRole('radio', { name: 'Record' }).or(page.getByRole('button', { name: 'Record', exact: true })).first().click();
  await page.getByRole('button', { name: 'Both', exact: true }).click();
  await page.getByRole('button', { name: /Choose what to share/ }).click();
  const start = page.getByRole('button', { name: 'Start recording' });
  await until(() => start.isEnabled(), Boolean, 'start stayed off');
  await start.click();
  await page.getByText(/part 3/).waitFor({ timeout: 60_000 });
  // pausing stops the clock
  await page.getByRole('button', { name: 'Pause' }).click();
  const paused = await page.locator('.rec-time').innerText();
  await sleep(1500);
  assert.equal(await page.locator('.rec-time').innerText(), paused);
  assert.match(paused, /^Paused \d/);
  await page.getByRole('button', { name: 'Resume' }).click();
  await sleep(800);
  // uploads are held back: the dialog does not wait for them
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route((url) => url.pathname === '/api/media', async (route) => {
    if (route.request().method() === 'POST') await gate;
    await route.continue();
  });
  await page.getByRole('button', { name: 'Stop and save' }).click();
  await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 5000 });
  await page.getByText(/Saving your recording|Preparing your recording/).waitFor();
  release();
  const done = await until(() => stored(id), (p) => p.clips.length >= 3, 'the parts did not arrive', 90_000);
  const clips = [...done.clips].sort((a, b) => a.start - b.start);
  const overlays = [...(done.overlays ?? [])].sort((a, b) => a.start - b.start);
  assert.equal(overlays.length, clips.length);
  let end = 0;
  for (const [i, c] of clips.entries()) {
    assert.ok(Math.abs(c.start - end) < 0.001, `part ${i + 1} starts at ${c.start}, not ${end}`);
    assert.ok(Math.abs(overlays[i].start - c.start) < 0.001, 'the camera is not with its screen');
    assert.equal(overlays[i].track, overlays[0].track);
    end = c.start + (c.out - c.in);
  }
  const names = (await media()).filter((m) => m.name.startsWith('Screen recording')).map((m) => m.name);
  assert.ok(names.some((n) => / part 1\./.test(n)) && names.some((n) => / part 3\./.test(n)), names.join());
  await until(() => takesStored(page), (n) => n === 0, 'the take stayed behind in the browser');
  assert.deepEqual(errors, []);
  await context.close();
});

test('a recording found after a reload says which video it is for and can go into this one', { skip, timeout: 90_000 }, async () => {
  const { page, context, id } = await open('first video');
  const second = await makeProject('second video');
  await tab(page, 'Audio');
  await page.getByRole('radio', { name: 'Record' }).or(page.getByRole('button', { name: 'Record', exact: true })).first().click();
  await page.getByRole('button', { name: /^Record from/ }).click();
  await page.getByRole('button', { name: /^Stop ·/ }).first().waitFor();
  await sleep(2500);
  page.once('dialog', (d) => void d.accept());
  await page.goto(`${server.url}/?project=${second}`);
  await page.locator('.tl-header.main').waitFor();
  const card = page.locator('.take');
  await card.getByText('For “first video”').waitFor();
  await card.getByRole('button', { name: 'Add to this video' }).click();
  await until(() => stored(second), (p) => p.audio.length === 1, 'the recording was not added');
  assert.equal((await stored(id)).audio.length, 0);
  await context.close();
});

test('a failed upload stays in the list with "Try again"', { skip }, async () => {
  const { page, context } = await open('upload', { withClip: false });
  let failures = 0;
  await page.route((url) => url.pathname === '/api/media', async (route) => {
    if (route.request().method() === 'POST' && !failures++) await route.abort();
    else await route.continue();
  });
  await tab(page, 'Media');
  const data = readFileSync(file('two-sounds.mp4')).toString('base64');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Import', exact: true }).first().click()]);
  await chooser.setFiles({ name: 'two-sounds.mp4', mimeType: 'video/mp4', buffer: Buffer.from(data, 'base64') });
  const row = page.locator('.uploads li.failed');
  await row.getByText('two-sounds.mp4').waitFor();
  await row.getByRole('button', { name: 'Try again' }).click();
  await until(media, (m) => m.some((x) => x.name === 'two-sounds.mp4' && x.status === 'ready'), 'the second attempt did not arrive');
  assert.equal(await row.count(), 0);
  await context.close();
});

/** how loud the tone of `hz` is in the exported file */
async function toneIn(projectId: string, hz: number): Promise<number> {
  const started = await server.request('POST', `/api/projects/${projectId}/exports`, { body: { height: 180, quality: 'small' } });
  assert.equal(started.status, 202, started.body.toString());
  const done = await until(
    async () => (await server.request('GET', `/api/exports/${started.json.id}`)).json,
    (e) => e.status !== 'queued' && e.status !== 'running', 'the export did not end');
  assert.equal(done.status, 'done', done.error);
  writeFileSync(file('tone.mp4'), (await server.request('GET', `/api/exports/${done.id}/file`)).body);
  await ffmpeg(['-i', file('tone.mp4'), '-vn', '-ac', '1', '-ar', '8000', '-f', 'f32le', file('tone.raw')]);
  const raw = readFileSync(file('tone.raw'));
  let re = 0, im = 0;
  const n = Math.floor(raw.length / 4);
  for (let i = 0; i < n; i++) {
    const v = raw.readFloatLE(i * 4);
    re += v * Math.cos((2 * Math.PI * hz * i) / 8000);
    im += v * Math.sin((2 * Math.PI * hz * i) / 8000);
  }
  return (2 * Math.hypot(re, im)) / n;
}

test('a further sound track becomes part of the clip and stays with it', { skip, timeout: 120_000 }, async () => {
  const two = (await media()).find((m) => m.name === 'two-sounds.mp4') ?? (await server.ready((await server.add(file('two-sounds.mp4'))).id));
  const { page, context, id } = await open('tracks', { withClip: false });
  await server.request('PUT', `/api/projects/${id}`, { body: { ...(await stored(id)), clips: [{ id: 'c2', mediaId: two.id, start: 0, in: 1, out: 3, volume: 1, fadeIn: 0, fadeOut: 0 }] } });
  await page.reload();
  await page.locator('.tl-header.main').waitFor();
  await tab(page, 'Media');
  await page.getByRole('button', { name: 'two-sounds.mp4 has 2 sound tracks' }).click();
  await page.getByRole('menuitem', { name: 'Add sound track 2 to the timeline' }).click();
  const done = await until(() => stored(id), (p) => !!p.clips[0].extraSound, 'the sound track was not added');
  assert.equal(done.audio.length, 0);
  assert.equal(done.clips[0].extraSound!.length, 1);
  // its level is set on the clip, and a cut gives both pieces both sounds
  await page.keyboard.press('Home');
  for (let i = 0; i < 30; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('s');
  const cut = await until(() => stored(id), (p) => p.clips.length === 2, 'the clip was not split');
  assert.ok(cut.clips.every((c) => c.extraSound?.length === 1), JSON.stringify(cut.clips));
  assert.ok((await toneIn(id, 900)) > 0.02, 'the second sound track is not in the export');
  assert.ok((await toneIn(id, 300)) > 0.02, 'the first sound track is not in the export');
  await context.close();
});

test('automatic captions survive a failed request and a reload', { skip, timeout: 120_000 }, async () => {
  const { page, context, id } = await open('captions');
  let jobRequests = 0;
  await page.route('**/api/jobs/*', async (route) => {
    jobRequests++;
    await route.abort();
  });
  // a job that looks as if it were still running, so that the page has to ask about it
  await page.route('**/transcribe', async (route) => {
    await route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ id: 'slow', mediaId: video.id, status: 'running', progress: 0.3 }) });
  });
  await tab(page, 'Captions');
  await page.getByRole('button', { name: 'Caption automatically' }).click();
  await until(async () => jobRequests, (n) => n >= 2, 'the job was not asked about again');
  assert.equal(await page.locator('.toast').filter({ hasText: 'Cannot reach' }).count(), 0);
  // reload in the middle: the captions are still wanted
  await page.unroute('**/api/jobs/*');
  await page.unroute('**/transcribe');
  await page.route('**/transcribe', async (route) => {
    await route.fulfill({
      status: 202,
      contentType: 'application/json',
      body: JSON.stringify({ id: 'done', mediaId: video.id, status: 'done', progress: 1, words: [{ text: 'Hello', start: 1, end: 1.4 }] }),
    });
  });
  await page.reload();
  const done = await until(() => stored(id), (p) => !!p.captions?.length, 'the captions were not picked up after the reload');
  assert.equal(done.captions![0].text, 'Hello');
  await context.close();
});

test('captioning new footage only keeps what was corrected', { skip }, async () => {
  const { page, context, id } = await open('new-footage');
  await server.request('PUT', `/api/projects/${id}`, {
    body: { ...(await stored(id)), captions: [{ id: 's1', start: 0.5, end: 2, text: 'My own words', words: [{ text: 'My', start: 0.5, end: 1 }, { text: 'own words', start: 1, end: 2 }] }] },
  });
  await page.route('**/transcribe', async (route) => {
    await route.fulfill({
      status: 202,
      contentType: 'application/json',
      body: JSON.stringify({ id: 'x', mediaId: video.id, status: 'done', progress: 1, words: [{ text: 'mein', start: 0.6, end: 1.2 }, { text: 'Later', start: 5, end: 5.4 }, { text: 'words.', start: 5.4, end: 6 }] }),
    });
  });
  await page.reload();
  await page.locator('.tl-header.main').waitFor();
  await tab(page, 'Captions');
  await page.getByRole('button', { name: 'More caption options' }).click();
  await page.getByRole('menuitem', { name: /Caption new footage only/ }).click();
  const done = await until(() => stored(id), (p) => (p.captions?.length ?? 0) > 1, 'nothing was added');
  assert.deepEqual(done.captions!.map((c) => c.text), ['My own words', 'Later words.']);
  await context.close();
});

const openRecordTab = async (page: Page) => {
  await tab(page, 'Audio');
  await page.getByRole('radio', { name: 'Record' }).or(page.getByRole('button', { name: 'Record', exact: true })).first().click();
};

test('a dead microphone is pointed out during the take, and a lost camera saves it', { skip, timeout: 90_000 }, async () => {
  const { page, context, id, errors } = await open('silent', { withClip: false });
  await page.evaluate(() => localStorage.setItem('test:silentMic', '1'));
  await openRecordTab(page);
  await page.getByRole('button', { name: 'Camera', exact: true }).click();
  const start = page.getByRole('button', { name: 'Start recording' });
  await until(() => start.isEnabled(), Boolean, 'start stayed off');
  await start.click();
  await page.getByText('No sound from the microphone. Check that it is not muted.').waitFor({ timeout: 20_000 });
  await page.evaluate(() => {
    for (const s of (window as unknown as { __streams: MediaStream[] }).__streams) {
      for (const t of s.getVideoTracks()) t.dispatchEvent(new Event('ended'));
    }
  });
  await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 10_000 });
  const done = await until(() => stored(id), (p) => p.clips.length === 1, 'the take was not saved');
  assert.ok(done.clips[0].out > 5);
  assert.deepEqual(errors, []);
  await context.close();
});

test('camera and microphone can be chosen', { skip }, async () => {
  const { page, context } = await open('devices');
  await page.evaluate(() => {
    const device = (kind: string, deviceId: string, label: string) => ({ kind, deviceId, label, groupId: '', toJSON: () => ({}) });
    navigator.mediaDevices.enumerateDevices = async () =>
      [device('videoinput', 'cam-a', 'Built-in camera'), device('videoinput', 'cam-b', 'Desk camera'), device('audioinput', 'mic-a', 'Built-in microphone'), device('audioinput', 'mic-b', 'Headset')] as MediaDeviceInfo[];
    const real = navigator.mediaDevices.getUserMedia;
    const asked: MediaStreamConstraints[] = [];
    Object.assign(window, { __asked: asked });
    navigator.mediaDevices.getUserMedia = (c) => (asked.push(c!), real(c));
  });
  await openRecordTab(page);
  await page.getByRole('button', { name: 'Camera', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', { name: 'Camera' }).selectOption('cam-b');
  await dialog.getByRole('combobox', { name: 'Microphone' }).selectOption('mic-b');
  await until(
    () => page.evaluate(() => JSON.stringify((window as unknown as { __asked: unknown[] }).__asked)),
    (asked) => asked.includes('cam-b') && asked.includes('mic-b'),
    'the chosen devices were not asked for',
  );
  await context.close();
});

test('a dialog that fails to draw is closed and the editor stays', { skip }, async () => {
  const { page, context } = await open('broken');
  await page.route('**/api/projects', async (route) => {
    if (route.request().method() === 'GET') await route.fulfill({ status: 200, contentType: 'application/json', body: '{"projects":[null]}' });
    else await route.continue();
  });
  await page.getByRole('button', { name: 'Projects' }).click();
  await page.getByText('That window ran into a problem and was closed').waitFor();
  await page.locator('.tl-header.main').waitFor();
  assert.equal(await page.getByRole('dialog').count(), 0);
  // recording: what fails stays inside its own window
  await page.evaluate(() => Object.defineProperty(navigator, 'mediaDevices', { configurable: true, get: () => { throw new Error('devices broke'); } }));
  await tab(page, 'Media');
  await page.getByRole('button', { name: 'Record', exact: true }).first().click();
  await page.getByRole('menuitem').first().click();
  await page.getByRole('dialog').getByRole('heading', { name: 'Recording ran into a problem' }).waitFor();
  await page.keyboard.press('Escape');
  await tab(page, 'Audio');
  await page.getByRole('radio', { name: 'Record' }).or(page.getByRole('button', { name: 'Record', exact: true })).first().click();
  await page.getByText('This panel ran into a problem.').waitFor();
  await page.locator('.tl-header.main').waitFor();
  await context.close();
});
