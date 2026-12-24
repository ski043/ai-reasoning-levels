import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import type { MediaItem } from '../../shared/model/types.ts';
import { App, MEDIA, sleep } from '../lib/app.ts';

/** Words with times, heard by the server itself. */

interface Answer { language: string | null; words: { w: string; s: number; e: number; p: number }[]; ready: number; done: boolean; error?: string }

const app = new App();
const spoken = existsSync(path.join(MEDIA, 'speech.mp4'));
let media: MediaItem;
let able = false;
before(async () => {
  await app.start();
  able = spoken && (await app.call<{ speech: boolean }>('GET', '/api/status')).body.speech;
  if (able) media = await app.upload('speech.mp4');
});
after(() => app.stop());

const ask = async (id: string, query: string): Promise<Answer> => {
  for (const end = Date.now() + 90000; Date.now() < end;) {
    const { status, body } = await app.call<Answer>('GET', `/api/media/${id}/speech?${query}`);
    assert.equal(status, 200, body.error);
    assert.ok(body.ready >= 0 && body.ready <= 1);
    if (body.done) return body;
    await sleep(100);
  }
  throw new Error('This took too long.');
};
const plain = (a: Answer) => a.words.map((w) => w.w.toLowerCase().replace(/[^a-z]/g, '')).join(' ');

describe('speech', () => {
  test('every word is written down with its time', { timeout: 120000 }, async (t) => {
    if (!able) return t.skip('speech is not installed, or this computer cannot make a test recording');
    const heard = await ask(media.id, 'language=auto');
    assert.equal(heard.language, 'en');
    assert.match(plain(heard), /^hello and welcome to my workshop today we (um )?build a small wooden box first we cut the wood then we glue the parts together$/);
    for (const [i, w] of heard.words.entries()) {
      assert.ok(w.e > w.s && w.s >= 0 && w.e <= media.duration! + 0.05, w.w);
      if (i) assert.ok(w.s >= heard.words[i - 1].e - 1e-6);
    }
    // The pause of 1.8 seconds in the middle.
    const first = heard.words.findIndex((w) => w.w.startsWith('First'));
    const gap = heard.words[first].s - heard.words[first - 1].e;
    assert.ok(gap > 1.6 && gap < 2.4, String(gap));
  });

  test('a part can be asked for, and what is known comes at once', { timeout: 120000 }, async (t) => {
    if (!able) return t.skip('speech is not installed');
    const part = await ask(media.id, 'language=auto&from=6.5&to=9');
    assert.match(plain(part), /^first we cut the wood/);
    const began = Date.now();
    const again = await app.call<Answer>('GET', `/api/media/${media.id}/speech?language=auto&look`);
    assert.ok(again.body.done && again.body.words.length > 20);
    assert.ok(Date.now() - began < 1500);
    // Nobody has listened to it as German yet, and looking does not start that.
    assert.equal((await app.call<Answer>('GET', `/api/media/${media.id}/speech?language=de&look`)).body.done, false);
  });

  test('sound without speech has no words', { timeout: 120000 }, async (t) => {
    if (!able) return t.skip('speech is not installed');
    const beeps = await app.upload('beeps.wav');
    assert.deepEqual((await ask(beeps.id, 'language=auto')).words, []);
    const mute = await app.upload('silent60.mp4');
    const none = await app.call<Answer>('GET', `/api/media/${mute.id}/speech?language=auto`);
    assert.ok(none.status === 400 || (none.body.done && none.body.words.length === 0), String(none.status));
  });

  test('wrong questions get an answer people understand', async () => {
    assert.equal((await app.call('GET', '/api/media/nothing/speech')).status, able ? 404 : 503);
    if (!able) return;
    for (const query of ['language=klingon', 'from=5&to=2', 'from=-1']) {
      const { status, body } = await app.call<{ error: string }>('GET', `/api/media/${media.id}/speech?${query}`);
      assert.equal(status, 400, query);
      assert.ok(body.error.length > 5);
    }
  });
});
