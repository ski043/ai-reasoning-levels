import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import type { ExportDetails, MediaItem, Project } from '../../shared/model/types.ts';
import { level, rgbFrames, samples, tool } from '../lib/look.ts';
import { App, clipOf, Editor, near, sleep } from './lib.ts';

/** From the export window to the finished file, which has to look and sound like the preview. */

const app = new App();
let ed: Editor;
let a: MediaItem;
let b: MediaItem;
let photo: MediaItem;
let music: MediaItem;

before(async () => {
  await app.start();
  [a, b, photo, music] = [await app.upload('landscape.mp4'), await app.upload('phone.mov'), await app.upload('photo.jpg'), await app.upload('music.mp3')];
  ed = await Editor.start(app);
});
after(async () => { await ed.close(); await app.stop(); });
beforeEach(() => ed.page.evaluate(() => localStorage.clear()));
afterEach(() => ed.clean());

const film = (): Partial<Project> => ({
  name: 'Film', width: 1280, height: 720, fps: 30,
  clips: [
    clipOf(a.id, 'one', 0, 1, 3, { fadeIn: 0.5, color: { exposure: 0.2, contrast: 0.2, saturation: 0.3 } }),
    clipOf(b.id, 'two', 2, 0, 2, { transition: { type: 'dissolve', duration: 0.6 }, backdrop: { type: 'blur' }, look: { id: 'teal', amount: 0.8 } }),
    clipOf(a.id, 'three', 4, 5, 7, { effects: [{ id: 'fx1', type: 'vignette', params: {} }], transition: { type: 'slide', duration: 0.5 } }),
  ],
  overlays: [{ ...clipOf(photo.id, 'o', 0.5, 0, 3), x: 0.78, y: 0.28, scale: 0.35, radius: 0.1, shadow: { size: 0.3, opacity: 0.6 }, lane: 1 }],
  titles: [{ id: 't', text: 'The film', start: 1, end: 5.5, x: 0.5, y: 0.78, size: 0.13, color: '#ffe14d', font: 'Anton', stroke: { color: '#000000', width: 0.06 }, fadeIn: 0.3, lane: 2 }],
  shapes: [{ id: 's', kind: 'arrow', start: 2.5, end: 6, x: 0.2, y: 0.3, w: 0.4, h: 0.16, rotation: 25, fill: '#ff4f5e', lane: 3 }],
  audio: [{ ...clipOf(music.id, 'm', 0, 0, 6), volume: 0.6, fadeIn: 1, fadeOut: 1, audio: { role: 'music' } }],
});

const jobOf = async (p: Project): Promise<ExportDetails> => (await app.call<{ exports: ExportDetails[] }>('GET', `/api/projects/${p.id}/exports`)).body.exports[0];

/** Mean and largest difference of two pictures in small fields. */
function differ(x: Uint8Array, y: Uint8Array): { mean: number; worst: number } {
  let sum = 0;
  let worst = 0;
  for (let i = 0; i < x.length; i++) { const d = Math.abs(x[i] - y[i]); sum += d; if (d > worst) worst = d; }
  return { mean: sum / x.length, worst };
}

describe('export', () => {
  test('the finished MP4 looks like the preview', async () => {
    const p = await app.create(film());
    await ed.go(`/?project=${p.id}`);
    await ed.keys('Meta+e');
    await ed.page.waitForSelector('.sheet.exporting');
    await ed.page.click('.sheet .btn:text-is("Export")');
    await ed.page.waitForSelector('.running');
    const finished = ed.page.locator('.finished li').first();
    await finished.waitFor({ timeout: 60000 });
    assert.match(await finished.innerText(), /1280 × 720/);
    const wait = ed.page.waitForEvent('download');
    await finished.locator('button:has-text("Download")').click();
    const file = await wait;
    assert.equal(file.suggestedFilename(), 'Film.mp4');
    const target = path.join(app.dataDir, 'film.mp4');
    await file.saveAs(target);
    const info = JSON.parse((await tool('ffprobe', ['-show_streams', '-show_format', '-of', 'json', target])).toString()) as { streams: { codec_name: string; width?: number; height?: number; nb_frames?: string }[]; format: { duration: string } };
    assert.deepEqual(info.streams.map((s) => s.codec_name).sort(), ['aac', 'h264']);
    const picture = info.streams.find((s) => s.codec_name === 'h264')!;
    assert.deepEqual([picture.width, picture.height, Number(picture.nb_frames)], [1280, 720, 180]);
    await ed.keys('Escape');

    const { frames } = await rgbFrames(target, 160, 90);
    for (const n of [6, 25, 40, 58, 63, 80, 118, 121, 140, 170]) {
      const png = path.join(app.dataDir, 'still.png');
      await writeFile(png, await ed.picture((n + 0.5) / 30, 720));
      const still = (await rgbFrames(png, 160, 90)).frames[0];
      const d = differ(still, frames[n]);
      if ((d.mean >= 3 || d.worst >= 60) && process.env.TEST_SHOTS) await tool('ffmpeg', ['-y', '-i', png, '-i', target, '-filter_complex', `[1]select=eq(n\\,${n}),scale=960:-2,format=rgb24[b];[0]scale=960:-2,format=rgb24[a];[a][b]vstack`, '-frames:v', '1', path.join(process.env.TEST_SHOTS, `pair-${n}.png`)]);
      assert.ok(d.mean < 3 && d.worst < 60, `picture ${n}: mean ${d.mean.toFixed(2)}, worst ${d.worst}`);
    }
    const sound = await samples(target);
    near(sound.length / 48000, 6, 0.05);
    assert.ok(level(sound, 0, 0.2) < level(sound, 2.5, 3.5) / 2, 'fades in');
    assert.ok(level(sound, 5.85, 6) < level(sound, 2.5, 3.5) / 2, 'fades out');
  });

  test('a running export can be cancelled, and editing goes on meanwhile', async () => {
    const long = film();
    long.clips = Array.from({ length: 30 }, (_, i) => clipOf(a.id, `c${i}`, i * 10, 1, 11));
    const p = await app.create({ ...long, width: 1920, height: 1080 });
    await ed.go(`/?project=${p.id}`);
    await ed.keys('Meta+e');
    await ed.page.click('.sheet .btn:text-is("Export")');
    await ed.page.waitForSelector('.running');
    await ed.keys('Escape');
    // The number in the header goes up while the timeline is used.
    await ed.page.waitForFunction(() => /[1-9]\d* ?%/.test(document.querySelector('.topbar')!.textContent ?? ''), null, { timeout: 20000 });
    await ed.select('c0');
    await ed.keys('Backspace');
    await ed.until('edited', (q) => q.clips.length === 29);
    await ed.keys('Meta+e');
    await ed.page.click('.running button:has-text("Cancel")');
    await ed.page.waitForSelector('.running', { state: 'detached' });
    assert.equal((await jobOf(p)).status, 'cancelled');
    await ed.keys('Escape');
  });

  test('only a part, and only the sound', async () => {
    const p = await app.create(film());
    await ed.go(`/?project=${p.id}`);
    await ed.seek(1);
    await ed.keys('i');
    await ed.seek(3);
    await ed.keys('o', 'Meta+e');
    await ed.page.click('.formats button:has-text("WAV")');
    await ed.page.click('.seg button:text-is("Marked range")');
    await ed.page.click('.sheet .btn:text-is("Export")');
    const finished = ed.page.locator('.finished li').first();
    await finished.waitFor({ timeout: 30000 });
    const job = await jobOf(p);
    assert.deepEqual([job.format, job.status], ['wav', 'done']);
    const target = path.join(app.dataDir, 'part.wav');
    await writeFile(target, (await app.bytes(`/api/exports/${job.id}/file`)).data);
    near((await samples(target)).length / 48000, 2, 0.04);
    await finished.locator('[aria-label="More"]').click();
    await ed.page.click('.menu >> text=Delete this file');
    await finished.waitFor({ state: 'detached' });
    await sleep(100);
    assert.equal((await app.bytes(`/api/exports/${job.id}/file`)).status, 404);
    await ed.keys('Escape');
  });
});
