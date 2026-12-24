import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import type { MediaItem, Project } from '../../shared/model/types.ts';
import { clipLength } from '../../shared/timeline/clip.ts';
import { MEDIA } from '../lib/app.ts';
import { App, clipOf, Editor, near, sleep } from './lib.ts';

/** Captions from speech, and cutting the video like a text. */

const app = new App();
let ed: Editor;
let video: MediaItem;
let able = false;

before(async () => {
  await app.start();
  able = existsSync(path.join(MEDIA, 'speech.mp4')) && (await app.call<{ speech: boolean }>('GET', '/api/status')).body.speech;
  if (able) video = await app.upload('speech.mp4');
  ed = await Editor.start(app);
});
after(async () => { await ed.close(); await app.stop(); });
beforeEach(async () => {
  if (!able) return;
  const project = await app.create({ width: 1280, height: 720, clips: [clipOf(video.id, 'talk', 0, 0, video.duration!)] });
  await ed.go(`/?project=${project.id}`);
});
afterEach(() => ed.clean());

const total = (p: Project) => p.clips.reduce((sum, c) => sum + clipLength(c), 0);
const word = (text: string) => ed.page.locator(`.script [data-i]:text-is("${text}")`).first();
const open = async () => {
  await ed.page.click('.rail button:has-text("Script")');
  // Known words are there at once, so the button is only needed the first time.
  await ed.page.waitForSelector('.script, .empty button:has-text("Write the script"):not([disabled])');
  await sleep(500);
  if (!await ed.page.locator('.script').count()) await ed.page.click('button:has-text("Write the script")');
  await ed.page.waitForSelector('.script', { timeout: 90000 });
};

describe('script', () => {
  test('deleting words cuts them out of the video', { timeout: 120000 }, async (t) => {
    if (!able) return t.skip('speech is not installed');
    await open();
    assert.match(await ed.page.locator('.script').innerText(), /welcome to my workshop/);
    const before = await ed.doc();
    // A click goes there.
    await word('small').click();
    near(await ed.time(), 3.95, 0.25);
    await word('box').or(word('box.')).first().click({ modifiers: ['Shift'] });
    await ed.shot('script-chosen');
    await ed.keys('Backspace');
    const cut = await ed.until('two clips', (p) => p.clips.length === 2);
    const gone = total(before) - total(cut);
    assert.ok(gone > 0.8 && gone < 1.7, `${gone} seconds are gone`);
    assert.equal(await word('small').count(), 0);
    assert.equal(await word('build').count(), 1);
    // The arrow keys and the letters in here are no shortcuts for the timeline.
    await word('First').click();
    await ed.keys('ArrowRight', 'Shift+ArrowRight');
    assert.match(await ed.page.locator('.panel .foot').innerText(), /2 words/);
    await ed.keys('Escape');
    await ed.keys('Meta+z');
    assert.equal((await ed.until('back again', (p) => p.clips.length === 1)).clips[0].id, 'talk');
    assert.equal(await word('small').count(), 1);
  });

  test('sounds like “um” and long pauses go with one click', { timeout: 120000 }, async (t) => {
    if (!able) return t.skip('speech is not installed');
    await open();
    const before = total(await ed.doc());
    const fill = ed.page.locator('.foot button:has-text("filler word")');
    if (await fill.count()) {
      await fill.click();
      await ed.until('no um', (p) => p.clips.length === 2);
      assert.doesNotMatch(await ed.page.locator('.script').innerText(), /\bum\b/i);
    }
    const middle = total(await ed.doc());
    await ed.page.click('.foot button:has-text("long pause")');
    const p = await ed.until('shorter pause', (q) => total(q) < middle - 1);
    assert.ok(before - total(p) > 1.3 && before - total(p) < 3.5);
    await ed.shot('script-clean');
  });

  test('something that was said is found', { timeout: 120000 }, async (t) => {
    if (!able) return t.skip('speech is not installed');
    await open();
    await ed.page.click('button[aria-label="Search in the script"]');
    await ed.page.fill('.panel input[type=search], .panel .search input', 'glue the par');
    await ed.keys('Enter');
    assert.match(await ed.page.locator('.found').innerText(), /1 place/);
    near(await ed.time(), 8.9, 0.3);
    assert.equal(await ed.page.locator('.script .on').count(), 3);
  });

  test('captions are written from the speech', { timeout: 120000 }, async (t) => {
    if (!able) return t.skip('speech is not installed');
    await ed.page.click('.rail button:has-text("Captions")');
    await ed.page.click('button:has-text("Write them from the speech")');
    await ed.page.click('.sheet .seg button:has-text("One line")');
    await ed.shot('transcribe');
    await ed.page.click('.sheet button:has-text("Write captions")');
    const p = await ed.until('captions', (q) => (q.captions?.cues.length ?? 0) > 3, 90000);
    const { cues } = p.captions!;
    assert.doesNotMatch(cues.map((c) => c.text).join(' '), /\bum\b/i);
    for (const [i, c] of cues.entries()) {
      assert.ok(c.text.length <= 34 && c.end > c.start && c.end <= total(p) + 0.01, c.text);
      assert.ok(c.words?.length, 'words keep their times');
      if (i) assert.ok(c.start >= cues[i - 1].end - 1e-6);
    }
    near(cues.find((c) => c.text.startsWith('First'))?.start, 7.15, 0.15);
    await ed.shot('captions-written');
    await ed.keys('Meta+z');
    assert.equal((await ed.doc()).captions?.cues.length ?? 0, 0);
  });
});
