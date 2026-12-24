// The editor in a real browser: nothing is lost on reload, and what you see is
// what gets exported.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import {
  api, basicProject, clip, decodeFrames, delay, download, ensureFixtures, ffprobeJson, fixture, freePort, freshDataDir,
  ROOT, startServer, TMP, upload, waitReady, type Server,
} from './helpers.ts';

let server: Server;
let port: number;
let browser: Browser;
const dataDir = freshDataDir('ui');
const media: Record<string, string> = {};
const problems: string[] = [];

before(async () => {
  await ensureFixtures();
  port = await freePort();
  server = await startServer(dataDir, port);
  for (const name of ['landscape.mp4', 'second.mp4', 'music.mp3']) {
    const { body } = await upload(server, fixture(name));
    media[name] = body.id;
    await waitReady(server, body.id);
  }
  browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
});

after(async () => {
  await browser?.close();
  await server.stop();
});

async function editor(context: BrowserContext, projectId: string): Promise<Page> {
  const page = await context.newPage();
  page.on('pageerror', (e) => problems.push(e.message));
  await page.goto(`${server.url}/?project=${projectId}`);
  await ready(page);
  return page;
}

async function ready(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const s = (window as any).cutwright?.store.getState();
    return !!s?.data && s.mediaLoaded;
  });
}

async function newProject(overrides: Record<string, unknown> = {}): Promise<any> {
  const r = await api(server, 'POST', '/api/projects', basicProject({
    clips: [clip(media['landscape.mp4'], 0, 0, 4), clip(media['second.mp4'], 4, 0, 3)],
    ...overrides,
  }));
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}

const stored = async (id: string) => (await api(server, 'GET', `/api/projects/${id}`)).body;
const saveState = (page: Page) => page.evaluate(() => (window as any).cutwright.store.getState().saveState as string);
const clipCount = (page: Page) => page.evaluate(() => (window as any).cutwright.store.getState().data.clips.length as number);

async function until(check: () => Promise<boolean>, what: string, timeoutMs = 30_000): Promise<void> {
  const started = Date.now();
  while (!(await check())) {
    if (Date.now() - started > timeoutMs) throw new Error(`timed out waiting for ${what}`);
    await delay(100);
  }
}

/** Clicks a clip on the timeline canvas. */
async function selectClip(page: Page, id: string): Promise<void> {
  const r = await page.evaluate((id) => (window as any).cutwright.itemRect(id), id);
  await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
}

test('marks the beat of music so cuts can snap to it', async () => {
  const project = await newProject({ audio: [clip(media['music.mp3'], 1, 0, 6, { id: 'music' })] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await editor(context, project.id);
  await selectClip(page, 'music');
  await page.getByRole('button', { name: 'Mark the beat' }).click();
  await until(async () => ((await stored(project.id)).markers?.length ?? 0) > 0, 'markers to be saved');
  const times: number[] = (await stored(project.id)).markers.map((m: any) => m.time);
  // The music hits every half second, and the clip begins at 1 s.
  assert.ok(times.length >= 10 && times.length <= 13, `${times.length} markers: ${times.join(' ')}`);
  assert.ok(times[0] >= 0.98 && times.at(-1)! < 7, times.join(' '));
  for (const t of times) assert.ok(Math.abs(t * 2 - Math.round(t * 2)) / 2 < 0.05, `marker at ${t} is off the beat`);
  await page.getByRole('button', { name: 'Mark the beat' }).click();
  await until(async () => (await stored(project.id)).markers.length === 0, 'markers to be removed');
  await context.close();
});

test('cuts the silences out of a talking clip', { skip: process.platform !== 'darwin' }, async () => {
  const { body } = await upload(server, fixture('talking.mp4'));
  await waitReady(server, body.id);
  const length = body.duration as number;
  const project = await newProject({ clips: [clip(body.id, 0, 0, length)] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await editor(context, project.id);
  await page.getByRole('tab', { name: 'Transcript' }).click();
  await page.getByRole('button', { name: 'Remove silences' }).click();
  // Wait for the waveform to be read.
  await page.waitForFunction(() => /[1-9]\d* pause/.test(document.querySelector('[data-testid=silence-summary]')?.textContent ?? ''));
  await page.getByRole('button', { name: 'Cut them out' }).click();
  await until(async () => (await stored(project.id)).clips.length > 1, 'the cuts to be saved');
  const clips = (await stored(project.id)).clips;
  const kept = clips.reduce((n: number, c: any) => n + (c.out - c.in), 0);
  // One pause of a second and a half between the two sentences goes away.
  assert.ok(length - kept > 0.9 && length - kept < 2.6, `removed ${(length - kept).toFixed(2)} of ${length} s`);
  let at = 0;
  for (const c of clips) {
    assert.ok(Math.abs(c.start - at) < 0.002, 'the gaps are closed');
    at = c.start + c.out - c.in;
  }
  await context.close();
});

const speech = process.platform === 'darwin' && fs.existsSync(path.join(ROOT, 'models'));
test('deleting a word from the transcript cuts it out of the video', { skip: !speech }, async () => {
  const { body } = await upload(server, fixture('talking.mp4'));
  await waitReady(server, body.id);
  const length = body.duration as number;
  const project = await newProject({ clips: [clip(body.id, 0, 0, length)] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await editor(context, project.id);
  await page.getByRole('tab', { name: 'Transcript' }).click();
  await page.getByRole('button', { name: 'Transcribe', exact: true }).click();
  const transcript = page.getByTestId('transcript');
  await transcript.getByRole('button', { name: 'welcome' }).waitFor({ timeout: 120_000 });
  await transcript.getByRole('button', { name: /^Um/ }).click();
  await page.keyboard.press('Delete');
  await until(async () => (await stored(project.id)).clips.length === 2, 'the cut to be saved');
  const clips = (await stored(project.id)).clips;
  const kept = clips.reduce((n: number, c: any) => n + (c.out - c.in), 0);
  assert.ok(length - kept > 0.2 && length - kept < 0.8, `removed ${(length - kept).toFixed(2)} s`);
  // The word is gone from the text as well, and the rest is still there.
  await until(async () => (await transcript.getByRole('button', { name: /^Um/ }).count()) === 0, 'the word to leave the transcript');
  assert.equal(await transcript.getByRole('button', { name: /^today/ }).count(), 1);
  await context.close();
});

describe('nothing is lost', () => {
  test('a change survives reloading at once', async () => {
    const project = await newProject();
    const context = await browser.newContext({ viewport: { width: 1500, height: 900 } });
    const page = await editor(context, project.id);
    await selectClip(page, project.clips[1].id);
    await page.keyboard.press('Delete');
    await page.reload();
    await ready(page);
    assert.equal(await clipCount(page), 1);
    await until(async () => (await stored(project.id)).clips.length === 1, 'the server to have the change');
    await context.close();
  });

  test('changes made while the server is away are saved when it returns', async () => {
    const project = await newProject();
    const context = await browser.newContext({ viewport: { width: 1500, height: 900 } });
    const page = await editor(context, project.id);
    await server.stop();
    await page.evaluate(() => (window as any).cutwright.transport.seek(2));
    await page.keyboard.press('s');
    await until(async () => (await saveState(page)) === 'offline', 'the editor to notice');
    server = await startServer(dataDir, port);
    await until(async () => (await saveState(page)) === 'saved', 'the change to be saved');
    assert.equal((await stored(project.id)).clips.length, 3);
    await context.close();
  });

  test('closing the page while the server is away loses nothing', async () => {
    const project = await newProject();
    const context = await browser.newContext({ viewport: { width: 1500, height: 900 } });
    const page = await editor(context, project.id);
    await server.stop();
    await selectClip(page, project.clips[0].id);
    await page.keyboard.press('Delete');
    await delay(300);
    await page.close({ runBeforeUnload: true });
    server = await startServer(dataDir, port);
    const again = await editor(context, project.id);
    assert.equal(await clipCount(again), 1);
    await until(async () => (await stored(project.id)).clips.length === 1, 'the restored change to be saved');
    await context.close();
  });

  test('a save cut off by a reload is not mistaken for someone else’s', async () => {
    const project = await newProject();
    const context = await browser.newContext({ viewport: { width: 1500, height: 900 } });
    const page = await editor(context, project.id);
    // The server gets the first save, but the page never hears back.
    let reached = false;
    await page.route('**/api/projects/*', async (route) => {
      if (route.request().method() !== 'PUT' || reached) return route.continue();
      await route.fetch();
      reached = true;
    });
    await selectClip(page, project.clips[1].id);
    await page.keyboard.press('Delete');
    await until(async () => reached, 'the first save to arrive');
    await page.evaluate(() => (window as any).cutwright.transport.seek(1));
    await page.keyboard.press('s');
    await delay(400);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.reload();
    await ready(page);
    assert.equal(await clipCount(page), 2, 'both changes are there');
    await until(async () => (await stored(project.id)).clips.length === 2, 'the second change to be saved');
    const { body } = await api(server, 'GET', '/api/projects');
    assert.ok(!body.projects.some((p: any) => p.name.includes('(recovered)')), 'no stray copy');
    await context.close();
  });

  for (const reload of [false, true]) {
    test(`a save whose answer is lost is not mistaken for someone else’s${reload ? ', even after a reload' : ''}`, async () => {
      const project = await newProject();
      const context = await browser.newContext({ viewport: { width: 1500, height: 900 } });
      const page = await editor(context, project.id);
      // The first save arrives, but its answer is lost. With a reload, nothing
      // else gets through before the page is gone.
      let puts = 0;
      await page.route('**/api/projects/*', async (route) => {
        if (route.request().method() !== 'PUT') return route.continue();
        if (puts++ === 0) {
          await route.fetch();
          return route.abort('failed');
        }
        return reload ? route.abort('failed') : route.continue();
      });
      await selectClip(page, project.clips[1].id);
      await page.keyboard.press('Delete');
      await until(async () => (await saveState(page)) === 'offline', 'the lost answer');
      await page.evaluate(() => (window as any).cutwright.transport.seek(1));
      await page.keyboard.press('s');
      if (reload) {
        await delay(300);
        await page.reload();
        await page.unrouteAll({ behavior: 'ignoreErrors' });
        await ready(page);
      }
      await until(async () => (await stored(project.id)).clips.length === 2, 'the second change to be saved');
      assert.equal(await clipCount(page), 2);
      assert.equal(await page.evaluate(() => (window as any).cutwright.store.getState().modal), null, 'no conflict question');
      const { body } = await api(server, 'GET', '/api/projects');
      assert.ok(!body.projects.some((p: any) => p.name.includes('(recovered)')), 'no stray copy');
      await context.close();
    });
  }
});

describe('what you see is what you export', () => {
  test('preview frames match the exported video', async () => {
    const second = clip(media['second.mp4'], 4, 0, 3, { transition: { type: 'crossfade', duration: 0.8 }, look: { id: 'golden', amount: 1 }, fadeOut: 0.5 });
    const project = await newProject({
      width: 1280,
      height: 720,
      clips: [clip(media['landscape.mp4'], 0, 0, 4, { fadeIn: 0.5 }), second],
      titles: [
        { id: 't1', text: 'Hello 🔥 world', start: 0.5, end: 3, x: 0.5, y: 0.35, size: 0.11, color: '#ffffff', stroke: { color: '#000000', width: 0.08 } },
        { id: 't2', text: 'Second line\nof text', start: 4.5, end: 6.5, x: 0.3, y: 0.7, size: 0.08, color: '#ffd60a', box: { color: 'rgba(0,0,0,0.6)', padding: 0.3, radius: 0.2 } },
      ],
      audio: [{ id: 'a1', mediaId: media['music.mp3'], start: 0, in: 0, out: 7, volume: 0.5, fadeIn: 1, fadeOut: 1 }],
    });
    const context = await browser.newContext({ viewport: { width: 1600, height: 960 }, acceptDownloads: true });
    const page = await editor(context, project.id);
    const times = [0.2, 1.5, 3.8, 4.2, 5.5, 6.8];
    const shots: { frame: number; width: number; height: number; rgb: Buffer }[] = [];
    for (const t of times) {
      await page.evaluate((t) => (window as any).cutwright.transport.seek(t), t);
      await page.waitForFunction((f) => {
        const s = (window as any).cutwright.playback.stats;
        return s.frame === f && s.exact;
      }, Math.round(t * 30), { timeout: 15_000 });
      await delay(150);
      const shot = await page.evaluate(() => {
        const c = document.querySelector<HTMLCanvasElement>('[data-testid=preview-canvas]')!;
        const data = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
        let binary = '';
        for (let i = 0; i < data.length; i += 4) binary += String.fromCharCode(data[i], data[i + 1], data[i + 2]);
        return { frame: (window as any).cutwright.playback.stats.frame as number, width: c.width, height: c.height, b64: btoa(binary) };
      });
      shots.push({ frame: shot.frame, width: shot.width, height: shot.height, rgb: Buffer.from(shot.b64, 'base64') });
    }

    // Export from the editor and download what it offers.
    await page.getByRole('button', { name: 'Export', exact: true }).first().click();
    await page.getByRole('button', { name: 'Export MP4' }).click();
    await page.waitForSelector('[data-testid=export-status][data-status=done]', { timeout: 180_000 });
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Download/ }).first().click()]);
    const out = path.join(TMP, 'e2e', 'ui-export.mp4');
    await file.saveAs(out);
    const video = ffprobeJson(out).streams.find((s: any) => s.codec_type === 'video');
    assert.deepEqual([video.codec_name, video.width, video.height, Number(video.nb_read_frames)], ['h264', 1280, 720, 210]);

    const frames = decodeFrames(out, shots[0].width, shots[0].height);
    for (const [i, shot] of shots.entries()) {
      const exported = frames[shot.frame];
      let sum = 0;
      for (let k = 0; k < shot.rgb.length; k++) sum += (shot.rgb[k] - exported[k]) ** 2;
      const psnr = 10 * Math.log10((255 * 255) / (sum / shot.rgb.length));
      assert.ok(psnr > 30, `at ${times[i]} s the preview and the export differ (PSNR ${psnr.toFixed(1)} dB)`);
    }
    await context.close();
    fs.rmSync(out, { force: true });
  });

  test('the editor ran without script errors', () => {
    assert.deepEqual(problems, []);
  });
});

describe('project format', () => {
  async function addFirstClip(project: any): Promise<any> {
    const context = await browser.newContext({ viewport: { width: 1500, height: 900 } });
    const page = await editor(context, project.id);
    await page.locator('[data-testid=media-card]', { hasText: 'second.mp4' }).dblclick();
    await until(async () => (await stored(project.id)).clips.length === 1, 'the clip to be saved');
    const saved = await stored(project.id);
    await context.close();
    return saved;
  }

  test('an untouched project takes the first video’s format, a chosen one keeps its own', async () => {
    const empty = { clips: [], width: 1920, height: 1080 };
    const untouched = await addFirstClip(await newProject(empty));
    assert.deepEqual([untouched.width, untouched.height, untouched.fps], [1920, 1080, 25]);
    const chosen = await addFirstClip(await newProject({ ...empty, width: 1080, height: 1920, formatChosen: true }));
    assert.deepEqual([chosen.width, chosen.height, chosen.fps], [1080, 1920, 30]);
  });
});
