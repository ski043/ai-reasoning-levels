// Removing filler words and chosen words in the real app, then listening to the export with
// the speech model: the fillers are gone and the words next to them are whole. Needs the built
// app, Chrome, the macOS `say` command and the speech model.
//   node --test test/e2e/library-fix-captions.test.ts
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';
import type { Browser, Page } from 'playwright-core';
import { MODEL_DIR, WEB_DIST } from '../../server/config.ts';
import { loadSpeechModel, missingModelFiles } from '../../server/captions/model.ts';
import type { SpeechModel } from '../../server/captions/model.ts';
import { recognize } from '../../server/captions/recognize.ts';
import type { ProjectData } from '../../shared/types.ts';
import { ffmpeg, ROOT, scratch, sleep, startServer } from '../api/helpers.ts';
import type { Server } from '../api/helpers.ts';

const skip = !existsSync('/usr/bin/say')
  ? 'needs the macOS say command'
  : missingModelFiles(MODEL_DIR).length
    ? 'the speech model is not installed'
    : !existsSync(path.join(WEB_DIST, 'index.html'))
      ? 'needs the built app (npm run build)'
      : false;

const TEXT =
  '[[slnc 600]] Welcome back to the channel. Um, today we talk about sharpening knives. [[slnc 600]] You will need, uh, a stone and some water. ' +
  'The angle matters most. [[slnc 500]] Keep it, um, at fifteen degrees. It is really very important. [[slnc 900]]';
const FILLER = /^(u+h*m+|u+h+|e+r+m*|h+m+|a+h+)$/;

const work = scratch('library-fix-captions');
const file = (name: string) => path.join(work.dir, name);
let server: Server;
let browser: Browser;
let model: SpeechModel;
let page: Page;
let projectId = '';
let spoken: string[] = [];

const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const stored = async (): Promise<ProjectData> => (await server.request('GET', `/api/projects/${projectId}`)).json;

async function until<T>(read: () => Promise<T>, ok: (value: T) => boolean, what: string, ms = 90000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (ok(value)) return value;
    assert.ok(Date.now() < end, `${what}: ${JSON.stringify(value).slice(0, 2000)}`);
    await sleep(200);
  }
}

/** export the project as it is and write down what can be heard in it */
async function listen(name: string): Promise<string[]> {
  const started = await server.request('POST', `/api/projects/${projectId}/exports`, { body: { height: 180, quality: 'small' } });
  assert.equal(started.status, 202, started.body.toString());
  const done = await until(
    async () => (await server.request('GET', `/api/exports/${started.json.id}`)).json,
    (e) => e.status === 'done' || e.status === 'failed',
    'the export did not finish',
  );
  assert.equal(done.status, 'done', done.error);
  const movie = await server.request('GET', `/api/exports/${done.id}/file`);
  writeFileSync(file(`${name}.mp4`), movie.body);
  await ffmpeg(['-i', file(`${name}.mp4`), '-vn', '-f', 's16le', '-ar', '48000', '-ac', '2', file(`${name}.pcm`)]);
  return (await recognize(async () => model, file(`${name}.pcm`), 'en')).words.map((w) => plain(w.text)).filter(Boolean);
}

/** how many of `words` are heard, in this order */
function heard(words: string[], got: string[]): number {
  const row = new Array<number>(got.length + 1).fill(0);
  for (const word of words) {
    let diagonal = 0;
    for (let j = 1; j <= got.length; j++) {
      const up = row[j];
      row[j] = word === got[j - 1] ? diagonal + 1 : Math.max(up, row[j - 1]);
      diagonal = up;
    }
  }
  return row[got.length];
}

before(async () => {
  if (skip) return;
  execFileSync('say', ['-v', 'Samantha', '-r', '175', '-o', file('talk.aiff'), TEXT]);
  await ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30', '-i', file('talk.aiff'), '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', file('talk.mp4')]);
  server = await startServer(file('data'));
  const video = await server.ready((await server.add(file('talk.mp4'))).id);
  const length = Math.floor(video.duration * 30) / 30;
  const made = await server.request('POST', '/api/projects', {
    body: { name: 'talk', width: 1920, height: 1080, fps: 30, clips: [{ id: 'c1', mediaId: video.id, start: 0, in: 0, out: length, volume: 1, fadeIn: 0, fadeOut: 0 }], audio: [], titles: [] },
  });
  assert.equal(made.status, 201, made.body.toString());
  projectId = made.json.id;
  model = await loadSpeechModel(MODEL_DIR, { threads: 4 });
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--disable-audio-output'] });
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`${server.url}/?project=${projectId}`);
  await page.locator('.tl-header.main').waitFor();
});

after(async () => {
  await browser?.close();
  await model?.dispose();
  await server?.stop();
  work.remove();
});

test('clean up speech removes every filler and nothing else', { skip, timeout: 300_000 }, async () => {
  await page.getByRole('tab', { name: 'Captions' }).click();
  await page.getByRole('button', { name: 'Caption automatically' }).click();
  const captioned = await until(stored, (p) => !!p.captions?.length, 'no captions were made');
  const words = captioned.captions!.flatMap((c) => c.words!.map((w) => plain(w.text)));
  assert.ok(words.filter((w) => FILLER.test(w)).length >= 3, `the model heard no fillers: ${words.join(' ')}`);
  spoken = words.filter((w) => !FILLER.test(w));

  await page.getByRole('button', { name: 'More caption options' }).click();
  await page.getByRole('menuitem', { name: 'Remove filler words…' }).click();
  await page.getByRole('button', { name: 'Cut them out' }).click();
  await until(stored, (p) => p.clips.length >= 4, 'nothing was cut');

  const got = await listen('cleaned');
  assert.deepEqual(got.filter((w) => FILLER.test(w)), [], got.join(' '));
  assert.ok(heard(spoken, got) >= spoken.length - 1, `expected ${spoken.join(' ')}\nheard ${got.join(' ')}`);
});

test('captions made again after the cut do not bring a filler back', { skip, timeout: 300_000 }, async () => {
  const before = JSON.stringify((await stored()).captions);
  await page.getByRole('button', { name: 'More caption options' }).click();
  await page.getByRole('menuitem', { name: 'Caption everything again…' }).click();
  await page.getByRole('button', { name: 'Replace captions' }).click();
  const again = await until(stored, (p) => !!p.captions?.length && JSON.stringify(p.captions) !== before, 'the captions were not made again');
  const words = again.captions!.flatMap((c) => c.words!.map((w) => plain(w.text)));
  assert.deepEqual(words.filter((w) => FILLER.test(w)), [], words.join(' '));
});

test('cutting one chosen word leaves the words next to it', { skip, timeout: 300_000 }, async () => {
  await page.getByRole('radio', { name: 'Edit by text' }).or(page.getByRole('button', { name: 'Edit by text' })).click();
  await page.locator('.transcript [role="option"]', { hasText: /^really$/ }).click();
  const clips = (await stored()).clips.length;
  await page.locator('.transcript').press('Delete');
  await until(stored, (p) => p.clips.length > clips, 'the word was not cut');

  const got = await listen('cut');
  assert.ok(!got.includes('really'), got.join(' '));
  for (const word of ['it', 'is', 'very', 'important']) assert.ok(got.includes(word), `"${word}" is gone: ${got.join(' ')}`);
});
