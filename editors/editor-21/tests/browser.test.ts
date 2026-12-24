// The editor in a real browser: what is on screen is what gets exported, and nothing is lost.
// Needs a built app (./setup.sh) and Google Chrome or a Playwright Chromium.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { type Browser, type Page, chromium } from 'playwright-core';
import { ROOT, type Server, barcodeVideo, beeps, cleanup, clip, dataDir, decodeFrames, download, project, readBarcode, solid, startServer, waitExport } from './helpers.ts';

function browserPath(): string | null {
  const candidates = [process.env.BROWSER_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'];
  try {
    candidates.push(chromium.executablePath());
  } catch {}
  return candidates.find((p): p is string => !!p && existsSync(p)) ?? null;
}

const executablePath = browserPath();

describe('editor in the browser', { skip: executablePath ? false : 'no Chrome or Chromium found (set BROWSER_PATH)' }, () => {
  let server: Server;
  let data: string;
  let browser: Browser;
  let page: Page;
  let projectId: string;
  const problems: string[] = [];

  const settle = async () => {
    await page.waitForTimeout(30);
    await page.waitForFunction(() => (window as any).kerf.player.settled, null, { timeout: 20_000 });
  };
  const seek = async (t: number) => {
    await page.evaluate((t) => (window as any).kerf.transport.getState().seek(t), t);
    await settle();
  };
  const state = () =>
    page.evaluate(() => {
      const s = (window as any).kerf.editor.getState();
      return { project: s.project, past: s.past.length as number };
    });
  const open = async () => {
    await page.goto(`${server.url}/?project=${projectId}`);
    await page.waitForFunction(() => (window as any).kerf?.editor.getState().project, null, { timeout: 30_000 });
  };
  /** The frame number written in the preview picture. */
  const onScreen = async (): Promise<number | null> => {
    const row = await page.evaluate(() => {
      const gl = document.querySelector<HTMLCanvasElement>('canvas[data-testid=preview]')!;
      const c = document.createElement('canvas');
      c.width = gl.width;
      c.height = gl.height;
      const g = c.getContext('2d')!;
      g.drawImage(gl, 0, 0);
      const y = Math.floor(c.height * 0.5);
      return { width: c.width, pixels: Array.from(g.getImageData(0, y, c.width, 1).data) };
    });
    const rgb = Buffer.alloc(row.width * 3);
    for (let i = 0; i < row.width; i++) rgb.set(row.pixels.slice(i * 4, i * 4 + 3), i * 3);
    return readBarcode({ width: row.width, height: 1, data: rgb });
  };

  before(async () => {
    if (!existsSync(path.join(ROOT, 'dist', 'index.html'))) execFileSync('npm', ['run', 'build'], { cwd: ROOT, stdio: 'ignore' });
    data = dataDir('browser');
    server = await startServer(data);
    const media: Record<string, string> = {};
    const files = {
      cfr: barcodeVideo('cfr30.mp4', '30', 300),
      ntsc: barcodeVideo('ntsc.mp4', '30000/1001', 300),
      pal: barcodeVideo('pal.mp4', '25', 250),
      beeps: beeps('beeps.wav', 10),
      red: solid('red.png', 'red', '200x100'),
    };
    for (const [key, file] of Object.entries(files)) {
      const r = await server.upload(file);
      assert.equal(r.status, 201, JSON.stringify(r.body));
      media[key] = r.body.id;
    }
    const p = await server.api(
      'POST',
      '/api/projects',
      project('Browser', 640, 360, 30, {
        clips: [
          clip('a', media.cfr!, 0, 1, 2.5),
          clip('b', media.ntsc!, 1.5, 0.5, 2),
          clip('c', media.pal!, 3, 2, 3.2),
          clip('fast', media.cfr!, 4.2, 3, 6, { speed: 2 }),
          clip('back', media.cfr!, 5.7, 1, 2.5, { reversed: true }),
          clip('red', media.red!, 7.2, 0, 1),
        ],
        audio: [{ ...clip('beeps', media.beeps!, 0, 0, 8), track: 1 }],
      }),
    );
    assert.equal(p.status, 201, JSON.stringify(p.body));
    projectId = p.body.id;
    browser = await chromium.launch({ executablePath: executablePath!, headless: true, timeout: 60_000, args: ['--autoplay-policy=no-user-gesture-required'] });
    page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && problems.push(m.text()));
    page.on('pageerror', (e) => problems.push(e.message));
    await open();
  });
  after(async () => {
    await browser?.close();
    await server?.stop('SIGTERM');
    cleanup(data);
  });

  test('the preview shows the same source frame as the export, at cuts, sped up and backwards', async () => {
    const e = await server.api('POST', `/api/projects/${projectId}/exports`);
    const done = await waitExport(server, e.body.id);
    assert.equal(done.status, 'done', done.error);
    const file = await download(server, `/api/exports/${e.body.id}/file`, path.join(data, 'out.mp4'));
    const video = decodeFrames(file);
    assert.equal(video.frames.length, 246);
    // Either side of every cut, and some in the middle. Jumping around tests seeking too.
    const probes = [0, 44, 45, 46, 89, 90, 125, 126, 127, 170, 171, 215, 10, 172, 200, 60, 130, 5];
    const wrong: string[] = [];
    for (const n of probes) {
      await seek((n + 0.4) / 30);
      const shown = await onScreen();
      const exported = readBarcode({ width: video.width, height: video.height, data: video.frames[n]! });
      if (shown !== exported || shown === null) wrong.push(`frame ${n}: preview ${shown}, export ${exported}`);
    }
    assert.deepEqual(wrong, []);
    // And the export itself is right: clip a starts at source second 1, the fast one steps by two.
    const at = (n: number) => readBarcode({ width: video.width, height: video.height, data: video.frames[n]! });
    assert.equal(at(0), 30);
    assert.equal(at(44), 74);
    assert.equal(at(127)! - at(126)!, 2);
    assert.equal(at(171), 74, 'reversed clip starts with its last frame');
    assert.equal(at(172), 73);
  });

  test('playback runs in time with the sound', async () => {
    await seek(0.5);
    await page.keyboard.press('Space');
    await page.waitForTimeout(2000);
    const played = await page.evaluate(() => (window as any).kerf.transport.getState().time);
    const level = await page.evaluate(async () => {
      let peak = 0;
      for (let i = 0; i < 25; i++) {
        peak = Math.max(peak, ...(window as any).kerf.audioLevels());
        await new Promise((r) => setTimeout(r, 50));
      }
      return peak;
    });
    await page.keyboard.press('Space');
    assert.ok(played > 1.8 && played < 3.2, `after two seconds the playhead is at ${played}`);
    assert.ok(level > 0.05, `the preview is silent (${level})`);
  });

  test('edits are undoable and survive a reload at any moment', async () => {
    await seek(0.8);
    await page.keyboard.press('s');
    assert.equal((await state()).project.clips.length, 7);
    // Reload immediately, before the save timer can have fired.
    await open();
    assert.equal((await state()).project.clips.length, 7, 'the split is still there');
    await page.keyboard.press('ControlOrMeta+z');
    assert.equal((await state()).project.clips.length, 6, 'and can still be undone');
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await page.keyboard.press('t');
    await page.waitForFunction(() => (window as any).kerf.editor.getState().saveState === 'saved', null, { timeout: 10_000 });
    const saved = await server.api('GET', `/api/projects/${projectId}`);
    assert.equal(saved.body.clips.length, 7);
    assert.equal(saved.body.titles.length, 1);
    assert.ok(saved.body.version > 1);
  });

  test('a change made elsewhere never overwrites work: both versions are kept', async () => {
    const theirs = (await server.api('GET', `/api/projects/${projectId}`)).body;
    assert.equal((await server.api('PUT', `/api/projects/${projectId}`, { ...theirs, name: 'Renamed elsewhere' })).status, 200);
    await seek(2);
    await page.keyboard.press('m');
    await page.waitForFunction((id) => (window as any).kerf.editor.getState().project.id !== id, projectId, { timeout: 10_000 });
    const all = (await server.api('GET', '/api/projects')).body.projects;
    assert.equal(all.length, 2);
    assert.equal(all[0].name, 'Renamed elsewhere');
    assert.equal(all[1].markers.length, 1);
    // The 409 that made this happen shows up in the console; that is expected.
    for (let i = problems.length - 1; i >= 0; i--) if (/409/.test(problems[i]!)) problems.splice(i, 1);
  });

  test('export from the editor, with progress and download', async () => {
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await page.getByTestId('start-export').click();
    await page.locator('[data-testid=export-row]').first().and(page.locator('[data-status=done]')).waitFor({ timeout: 120_000 });
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download').first().click()]);
    assert.match(file.suggestedFilename(), /\.mp4$/);
    const to = path.join(data, 'ui.mp4');
    await file.saveAs(to);
    assert.ok(decodeFrames(to).frames.length > 200);
    await page.keyboard.press('Escape');
  });

  test('nothing went wrong in the console', () => {
    assert.deepEqual(problems, []);
  });
});
