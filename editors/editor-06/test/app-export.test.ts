// The export window: what it says before, during and after an export. Real exports, except for states that are hard to bring about.
import { statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, it } from 'vitest';
import type { ExportJob, MediaItem } from '../src/shared/types';
import { project } from './helpers/api';
import { command, putJob, ready, startBench, type Bench } from './app/browser';
import { fixtures } from './fixtures.mjs';

const files = fixtures(['small25.mp4', 'mono.wav']);
let bench: Bench, video: MediaItem, voice: MediaItem;
beforeAll(async () => {
  bench = await startBench('export');
  [video, voice] = await Promise.all([bench.api.upload(`${files}small25.mp4`), bench.api.upload(`${files}mono.wav`)]);
  await Promise.all([bench.api.prepared(video.id), bench.api.prepared(voice.id)]);
});
afterAll(() => bench?.close());
const long = { timeout: 60_000 };

describe.concurrent('export window', () => {
  it('exports, plays the result, and hands out the video, the captions and the chapters', async ({ expect }) => {
    const p = await bench.api.create(project({
      name: 'Harbour: day 1', width: 640, height: 360, fps: 25, clips: [{ mediaId: video.id, out: 6 }],
      titles: [{ text: 'We left early', start: 1, end: 3, y: 0.85, caption: true }],
      markers: [{ id: 'm1', t: 0, name: 'Start', chapter: true }, { id: 'm2', t: 3, name: 'Later', chapter: true }],
    }));
    const { page, problems } = await bench.visit(`/?project=${p.id}`);
    await ready(page);
    await page.keyboard.press('ControlOrMeta+e');
    const dialog = page.getByRole('dialog', { name: 'Export' });
    await dialog.getByRole('textbox', { name: 'File name' }).fill('My first film');
    await dialog.getByRole('radio', { name: 'Draft' }).click();
    await dialog.getByRole('button', { name: 'Export', exact: true }).click();
    await dialog.locator('video').waitFor(long);
    await expect.poll(() => dialog.locator('video').evaluate((v: HTMLVideoElement) => v.duration), long).toBeCloseTo(6, 0);
    const [job] = (await bench.api.get(`/api/exports?projectId=${p.id}`)).body.exports as ExportJob[];
    expect(job).toMatchObject({ status: 'done', width: 640, height: 360, options: { quality: 'draft', name: 'My first film' } });

    const download = async (name: string | RegExp) => { const wait = page.waitForEvent('download'); await dialog.getByRole('button', { name }).click(); return wait; };
    const film = await download(/^Download/);
    expect(film.suggestedFilename()).toBe('My first film.mp4');
    expect(statSync(await film.path()).size).toBe(job.size);
    // Changes after the export do not reach what goes with it.
    await page.evaluate("import('/state/store.ts').then((m) => m.commit('Delete everything', (p) => ({ ...p, titles: [], markers: [] })))");
    for (const [kind, name] of [['SRT', 'My first film.srt'], ['VTT', 'My first film.vtt']]) {
      await dialog.getByRole('button', { name: 'Captions' }).click();
      const wait = page.waitForEvent('download');
      await page.getByRole('menuitem', { name: new RegExp(kind) }).click();
      const captions = await wait;
      expect(captions.suggestedFilename()).toBe(name);
      expect(await readFile(await captions.path(), 'utf8')).toMatch(/00:00:01[,.]000 --> 00:00:03[,.]000\r?\nWe left early/);
    }
    const picture = await download('Save this picture');
    expect((await readFile(await picture.path())).subarray(1, 4).toString()).toBe('PNG');
    // Too short for YouTube to take the chapters, and it says so.
    expect(await dialog.getByRole('heading', { name: 'Chapters for the description' }).count()).toBe(1);
    await dialog.getByText('0:03 Later').waitFor();

    // It is still there after loading the page again.
    await page.reload();
    await ready(page);
    await command(page, 'finished exports');
    await dialog.getByRole('option', { name: /My first film/ }).waitFor();
    expect(problems).toEqual([]);
  });

  it('makes a podcast from the sound, says what stands in the way of a Short, and removes what nobody needs', async ({ expect }) => {
    const p = await bench.api.create(project({ name: 'Talk', width: 640, height: 360, fps: 25, clips: [{ mediaId: video.id, out: 4 }], audio: [{ mediaId: voice.id, out: 1 }] }));
    const { page, problems } = await bench.visit(`/?project=${p.id}`);
    await ready(page);
    await page.keyboard.press('ControlOrMeta+e');
    const dialog = page.getByRole('dialog', { name: 'Export' });
    await dialog.getByRole('radio', { name: 'Shorts' }).click();
    await dialog.getByRole('button', { name: 'Change to 9:16' }).click();
    await expect.poll(async () => { const now = (await bench.api.get(`/api/projects/${p.id}`)).body; return [now.width, now.height]; }, long).toEqual([1080, 1920]);
    await dialog.getByRole('radiogroup', { name: 'Made for' }).getByRole('radio', { name: 'Podcast' }).click();
    // Only for this export: the timeline gets no in and out points.
    await dialog.getByRole('radio', { name: 'From, to' }).click();
    await dialog.getByRole('button', { name: 'Export', exact: true }).click();
    await dialog.locator('audio').waitFor({ state: 'attached', ...long });
    expect(await page.evaluate("import('/state/store.ts').then((m) => m.useEditor.getState().range)")).toBeNull();
    const [job] = (await bench.api.get(`/api/exports?projectId=${p.id}`)).body.exports as ExportJob[];
    expect(job).toMatchObject({ status: 'done', options: { format: 'mp3', loudness: -16 } });
    const wait = page.waitForEvent('download');
    await dialog.getByRole('button', { name: /^Download/ }).click();
    expect((await wait).suggestedFilename()).toBe('Talk.mp3');
    await dialog.getByRole('button', { name: 'Remove Talk' }).first().click();
    await page.getByRole('button', { name: 'Remove export' }).click();
    await expect.poll(async () => (await bench.api.get(`/api/exports/${job.id}`)).status, long).toBe(404);
    await dialog.getByText('Nothing has been exported yet').waitFor();
    expect(problems).toEqual([]);
  });

  it('checks the video before, shows the places and repairs what it can', async ({ expect }) => {
    const p = await bench.api.create(project({
      name: 'Checks', fps: 25, clips: [{ mediaId: video.id, out: 2 }, { mediaId: video.id, start: 4, in: 2, out: 6 }],
      overlays: [{ id: 'narrow', kind: 'media', track: 1, mediaId: video.id, start: 1, in: 0, out: 1, volume: 0, fadeIn: 0, fadeOut: 0, crop: { l: 0.4, r: 0.4, t: 0, b: 0 } }],
      titles: [{ text: 'A title that is much too long for this picture', start: 5, end: 7, x: 0.9, size: 0.2 }],
    }));
    const { page, problems } = await bench.visit(`/?project=${p.id}`);
    await ready(page);
    const frame = () => page.evaluate("import('/engine/player.ts').then((m) => m.player.state.frame)");
    await page.keyboard.press('ControlOrMeta+e');
    const dialog = page.getByRole('dialog', { name: 'Export' });
    await dialog.getByText('A gap at 0:02').waitFor();
    await dialog.getByRole('button', { name: /^Show: .*sticks out of the picture/ }).click();
    await expect.poll(() => dialog.count()).toBe(0);
    await expect.poll(frame).toBe(150);
    await page.keyboard.press('ControlOrMeta+e');
    await dialog.getByText('What lies below shows on both sides.').waitFor();
    await dialog.getByRole('button', { name: 'Fill', exact: true }).click();
    await expect.poll(async () => (await bench.api.get(`/api/projects/${p.id}`)).body.overlays[0].fit, long).toBe('cover');
    await dialog.getByRole('button', { name: 'Close gap' }).click();
    await expect.poll(() => dialog.getByText('A gap at 0:02').count()).toBe(0);
    await expect.poll(async () => (await bench.api.get(`/api/projects/${p.id}`)).body.clips.map((c: { start: number }) => c.start), long).toEqual([0, 2]);
    expect(problems).toEqual([]);
  });

  it('shows progress everywhere, can be closed, and says when a video is ready or has failed', async ({ expect }) => {
    const p = await bench.api.create(project({ name: 'Progress', titles: [{ text: 'Hi', end: 60 }] }));
    const { page, problems } = await bench.visit(`/?project=${p.id}`);
    await ready(page);
    const job: ExportJob = { id: 'fake', projectId: p.id, status: 'running', progress: 0.42, error: null, name: 'Progress', createdAt: new Date().toISOString(), finishedAt: null, width: 1280, height: 720, fps: 30, duration: 60, size: null, options: {}, chapters: [], captionCount: 0, projectName: 'Progress' };
    await putJob(page, job);
    await expect.poll(() => page.title()).toBe('42 % Progress - Rushes');
    await page.getByRole('button', { name: 'Exporting 1 video, 42 %' }).click();
    const dialog = page.getByRole('dialog', { name: 'Export' });
    await dialog.getByRole('heading', { name: '42 %' }).waitFor();
    await page.keyboard.press('Escape');
    await expect.poll(() => dialog.count()).toBe(0);
    await putJob(page, { ...job, status: 'failed', error: 'The disk is full.' });
    await page.getByText('Progress was not exported', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Show', exact: true }).click();
    await dialog.getByText('The disk is full.').waitFor();
    await dialog.getByRole('button', { name: 'Try again' }).waitFor();
    expect(await page.title()).toBe('Progress - Rushes');
    // The list of projects shows what is being exported, whichever project it belongs to.
    await putJob(page, { ...job, id: 'fake-2', progress: 0.07 });
    await page.keyboard.press('Escape');
    await expect.poll(() => dialog.count()).toBe(0);
    await command(page, 'all projects');
    await page.locator(`[data-project="${p.id}"]`).getByText('exporting, 7 %').waitFor();
    expect(problems).toEqual([]);
  });

  it('stays with an export that is not removed after all', async ({ expect }) => {
    const p = await bench.api.create(project({ name: 'Three', clips: [{ mediaId: video.id, out: 2 }] }));
    const { page, problems } = await bench.visit(`/?project=${p.id}`);
    await ready(page);
    for (const [i, name] of ['Three', 'Two', 'One'].entries()) {
      await putJob(page, { id: `done-${i}`, projectId: p.id, status: 'done', progress: 1, error: null, name, createdAt: new Date(Date.now() - i * 1000).toISOString(), finishedAt: new Date().toISOString(), width: 1280, height: 720, fps: 30, duration: 2, size: 1000, options: {}, chapters: [], captionCount: 0, projectName: 'Three' } satisfies ExportJob);
    }
    await command(page, 'finished exports');
    const dialog = page.getByRole('dialog', { name: 'Export' }), question = page.getByRole('alertdialog');
    await dialog.getByRole('option', { name: /^Three/ }).click();
    await dialog.getByRole('button', { name: 'Remove this export' }).click();
    await question.getByRole('button', { name: 'Cancel' }).click();
    await expect.poll(() => question.count()).toBe(0);
    expect(await dialog.getByRole('option', { selected: true }).innerText()).toMatch(/^Three/);
    expect(problems).toEqual([]);
  });

  it('cancels, and several can wait at once', async ({ expect }) => {
    const p = await bench.api.create(project({ name: 'Twice', width: 1920, height: 1080, fps: 60, clips: Array.from({ length: 120 }, (_, i) => ({ mediaId: video.id, start: i * 7.5, out: 7.5, look: { id: 'teal-orange', amount: 0.8 } })) }));
    const { page, problems } = await bench.visit(`/?project=${p.id}`);
    await ready(page);
    const dialog = page.getByRole('dialog', { name: 'Export' });
    for (const name of ['One', 'Two']) {
      await page.keyboard.press('ControlOrMeta+e');
      await dialog.getByRole('textbox', { name: 'File name' }).fill(name);
      await dialog.getByRole('button', { name: 'Export', exact: true }).click();
      await dialog.getByRole('option', { name: new RegExp(name) }).waitFor();
      await dialog.getByRole('button', { name: 'Cancel export' }).waitFor();
      await page.keyboard.press('Escape');
      await expect.poll(() => dialog.count()).toBe(0);
    }
    await page.getByRole('button', { name: /^Exporting 2 videos/ }).click();
    for (const name of ['One', 'Two']) {
      await dialog.getByRole('option', { name: new RegExp(name) }).click();
      await dialog.getByRole('button', { name: 'Cancel export' }).click();
      await dialog.getByRole('heading', { name: 'This export was cancelled' }).waitFor();
    }
    await expect.poll(async () => ((await bench.api.get(`/api/exports?projectId=${p.id}`)).body.exports as ExportJob[]).map((j) => j.status), long).toEqual(['cancelled', 'cancelled']);
    expect(problems).toEqual([]);
  });
});
