// The whole way with real speech in a real browser: captions from what is said, the spoken word marked on its frame in
// the preview and in the exported video, words cut out of the video by its text, and back.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { MediaItem, Project, Title } from '../src/shared/types';
import { dir } from './fixtures.mjs';
import { exporter } from './helpers/exports';
import { startWorld, type Editor, type World } from './library/page';
import { canSpeak, speech, wordErrors, type Speech } from './speech-server/speech';

const hears = canSpeak && existsSync('assets/speech/whisper-base');
/** Frames until a mark, which fades in, is well seen. */
const FADE = 1;
const FPS = 30, WIDTH = 480, HEIGHT = 270;
const SAID: [string, number][] = [['Hello and welcome back to my channel.', 0.7], ['My garden has seven old apple trees.', 0.8], ['Sound matters too.', 0.9], ['Thank you for watching this video.', 0.5]];

const captions = (p: Project): Title[] => p.titles.filter((t) => t.caption).sort((a, b) => a.start - b.start);

/** From the left to the right edge of the blue mark behind the spoken word, as parts of the width. */
function markIn(file: string, frame = 0): [number, number] | null {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `select=eq(n\\,${frame}),scale=${WIDTH}:${HEIGHT}`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 24 });
  let left = WIDTH, right = -1;
  for (let x = 0; x < WIDTH; x++) {
    let blue = 0;
    for (let y = 0; y < HEIGHT; y++) { const i = (y * WIDTH + x) * 3; if (raw[i + 2] - raw[i] > 50 && raw[i + 2] - raw[i + 1] > 30) blue++; }
    if (blue > 2) { left = Math.min(left, x); right = x; }
  }
  return right < 0 ? null : [left / WIDTH, (right + 1) / WIDTH];
}

describe.skipIf(!hears)('speech in the editor', () => {
  let w: World, e: Editor, talk: Speech, item: MediaItem;
  beforeAll(async () => {
    talk = speech('client-talk', 'Samantha', SAID);
    const video = join(dir, 'speech/client-talk.mp4');
    if (!existsSync(video)) execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `color=black:s=640x360:r=${FPS}`, '-i', talk.path, '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', video]);
    w = await startWorld();
    item = await w.copy('speech/client-talk.mp4', 'talk.mp4');
    e = await w.open({ project: { width: 1920, height: 1080, fps: FPS, clips: [{ id: 'talk', mediaId: item.id, start: 0, in: 0, out: Math.floor(talk.duration * FPS - 1) / FPS, volume: 1, fadeIn: 0, fadeOut: 0 }], audio: [], titles: [] } });
  }, 240_000);
  afterAll(() => { for (const n of [0, 1]) rmSync(shotPath(n), { force: true }); return w?.stop(); });

  const word = (text: string): Locator => e.lib.locator('[data-w]').filter({ hasText: new RegExp(`^${text}[.,]?\\s*$`) }).first();

  it('writes captions from what is said, marks each word on its frame, and the export shows the same', async () => {
    await e.panel('Captions');
    await e.button('Write captions from speech').click();
    await e.page.getByRole('dialog', { name: 'Write captions from speech' }).getByRole('button', { name: 'Write captions', exact: true }).click();
    // The work goes on without the panel.
    await e.panel('Titles');
    await e.page.getByText(/^\d captions written$/).waitFor({ timeout: 200_000 });
    expect(await e.step()).toBe('1 Write captions from speech');
    const list = captions(await e.project());
    expect(wordErrors(talk.phrases, list.flatMap((c) => c.text.split(/\s+/)).map((text) => ({ text, start: 0, end: 0 })))).toBeLessThan(0.1);
    for (const phrase of talk.phrases) expect(Math.min(...list.map((c) => Math.abs(c.start - phrase.start))), phrase.text).toBeLessThan(0.15);
    list.forEach((c, i) => { expect(c.wordTimes).toHaveLength(c.text.split(/\s+/).length); expect(c.end).toBeLessThanOrEqual((list[i + 1]?.start ?? Infinity) + 1e-6); });

    await e.panel('Captions');
    await e.view('Look');
    await e.lib.getByRole('button', { name: /Marked word/ }).first().click();
    await expect.poll(async () => captions(await e.project())[0].highlight?.mode).toBe('box');
    // Small enough for one line.
    await e.page.evaluate(() => { Rushes.commit('Smaller captions', (p) => ({ ...p, titles: p.titles.map((t) => ({ ...t, size: 0.05 })) })); });
    const made = exporter(new URL(e.page.url()).origin);
    try {
      await e.page.getByText('Saved', { exact: true }).waitFor();
      const file = await made.download(await made.export((await e.project()).id, undefined, 200_000)), c = captions(await e.project())[1], stage = e.page.locator('[data-stage] canvas').first();
      let before: [number, number] | null = null;
      for (const [k, at] of c.wordTimes!.entries()) {
        // The first frame whose middle is not before the word.
        const frame = Math.max(Math.round(c.start * FPS), Math.ceil((c.start + at) * FPS - 0.5));
        await e.seek((frame + FADE) / FPS);
        await e.page.waitForTimeout(250);
        const shown = markIn(await shot(stage, k)), exported = markIn(file, frame + FADE);
        expect(shown, `word ${k} in the preview`).not.toBeNull();
        expect(exported, `word ${k} in the export`).not.toBeNull();
        for (const side of [0, 1]) expect(Math.abs(shown![side] - exported![side]), `word ${k} at ${frame}`).toBeLessThan(0.012);
        // The mark goes on to the right with every word, and not a frame too early.
        if (before) {
          expect(shown![0]).toBeGreaterThan(before[1] - 0.012);
          const late = markIn(file, frame - 1)!;
          expect(Math.abs(late[0] - before[0]), `word ${k} one frame too early`).toBeLessThan(0.012);
        }
        before = shown;
      }
    } finally { made.clean(); }
  }, 400_000);

  it('searches from the first place on, and offers the pauses that are there', async () => {
    await e.panel('Transcript');
    const field = e.lib.getByPlaceholder('Search what is said'), hits = e.lib.getByRole('status').filter({ hasText: / of \d+$/ });
    const time = () => e.page.evaluate(() => Rushes.player.state.frame / Rushes.getProject()!.fps);
    await field.fill('my');
    await field.press('Enter');
    await expect.poll(() => hits.textContent()).toBe('1 of 2');
    await field.press('Enter');
    await expect.poll(() => hits.textContent()).toBe('2 of 2');
    await expect.poll(time).toBeGreaterThan(talk.phrases[1].start - 0.3);
    // Another search begins at its first place, whatever was found before.
    await field.fill('m');
    await expect.poll(() => hits.textContent()).toMatch(/^1 of /);
    await field.press('Enter');
    await expect.poll(time).toBeLessThan(talk.phrases[0].end);
    expect(await hits.textContent()).toMatch(/^1 of /);
    await field.fill('');

    await e.lib.getByRole('button', { name: 'Pauses', exact: true }).click();
    const list = e.lib.getByRole('region', { name: 'Remove pauses' });
    await list.getByRole('button', { name: /^Remove [23] pauses$/ }).waitFor();
    await list.getByRole('slider', { name: 'Longer than' }).press('End');
    await list.getByText('No pause is that long').waitFor();
    expect(await list.getByRole('button', { name: 'Remove pauses', exact: true }).isDisabled()).toBe(true);
    await list.getByRole('button', { name: 'Show it' }).click();
    await list.getByRole('button', { name: /^Remove \d pauses?$/ }).waitFor();
    await list.getByRole('button', { name: 'Back to the text' }).click();
    expect(e.problems).toEqual([]);
  });

  it('cuts words out of the video, with their sound, picture and captions, and brings them back', async () => {
    const { phrases } = talk, before = await e.project();
    await e.panel('Transcript');
    await word('garden').click();
    await expect.poll(() => e.page.evaluate(() => Rushes.player.state.frame / Rushes.getProject()!.fps)).toBeGreaterThan(phrases[1].start);
    await word('Sound').click();
    await word('too').click({ modifiers: ['Shift'] });
    const range = await e.page.evaluate(() => Rushes.useEditor.getState().range!);
    await e.page.keyboard.press('Delete');
    await expect.poll(async () => (await e.project()).clips.length).toBe(2);
    const after = await e.project(), [a, b] = after.clips;
    // The phrase is gone, its neighbours are not touched, and what was marked on the timeline is what went.
    expect(a.out).toBeGreaterThan(phrases[1].end - 0.03);
    expect(a.out).toBeLessThan(phrases[2].start + 0.03);
    expect(b.in).toBeGreaterThan(phrases[2].end - 0.03);
    expect(b.in).toBeLessThan(phrases[3].start + 0.03);
    expect([a.out, b.in]).toEqual([expect.closeTo(range.start, 5), expect.closeTo(range.end, 5)]);
    expect(b.start).toBeCloseTo(a.start + a.out - a.in, 5);
    for (const t of [a.out, b.in]) expect(t * FPS).toBeCloseTo(Math.round(t * FPS), 3);
    expect(await e.lib.locator('[data-w]').allInnerTexts().then((x) => x.join(' '))).not.toContain('matters');
    expect(captions(after).map((c) => c.text).join(' ')).not.toContain('matters');
    const thanks = (p: Project) => captions(p).find((c) => c.text.startsWith('Thank'))!;
    expect(thanks(after).start).toBeCloseTo(thanks(before).start - (b.in - a.out), 5);
    expect(thanks(after).wordTimes).toEqual(thanks(before).wordTimes);
    expect(await e.step()).toBe('4 Cut 3 words');

    await e.page.keyboard.press('ControlOrMeta+z');
    await expect.poll(async () => (await e.project()).clips.length).toBe(1);
    const { version: _, ...now } = await e.project(), { version: __, ...was } = before;
    expect(now).toEqual(was);
    await word('matters').waitFor();
    expect(e.problems).toEqual([]);
  });

  it('finds what is said through the search for files, and shows the file there', async () => {
    await e.page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: 'Media', exact: true }).click();
    await e.page.getByPlaceholder('Search files').fill('GARDEN');
    const place = e.page.getByRole('region', { name: 'Said in your files' }).getByRole('button');
    await expect.poll(() => place.count()).toBe(1);
    await place.click();
    const time = () => e.page.getByRole('dialog').locator('video').evaluate((v: HTMLVideoElement) => v.currentTime);
    await expect.poll(time).toBeGreaterThan(talk.phrases[1].start - 0.3);
    expect(await time()).toBeLessThan(talk.phrases[1].end);
    await e.page.keyboard.press('Escape');
    expect(e.problems).toEqual([]);
  });
});

const shotPath = (n: number) => join(dir, `speech/client-shot-${process.pid}-${n}.png`);
async function shot(stage: Locator, n: number): Promise<string> {
  const path = shotPath(n % 2);
  await stage.screenshot({ path });
  expect(readFileSync(path).length).toBeGreaterThan(0);
  return path;
}
