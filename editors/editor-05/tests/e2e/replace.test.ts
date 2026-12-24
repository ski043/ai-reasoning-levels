import assert from 'node:assert/strict';
import path from 'node:path';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import type { AudioItem, Clip, MediaItem, Project } from '../../shared/model/types.ts';
import { MEDIA } from '../lib/app.ts';
import { App, clipOf, Editor, near } from './lib.ts';

/** Putting another file into a clip that is edited already. */

const app = new App();
let ed: Editor;
let a: MediaItem;
let b: MediaItem;
let photo: MediaItem;
let music: MediaItem;

const LOOKS = { scale: 0.7, rotation: 8, look: { id: 'teal', amount: 1 }, fadeIn: 0.5, volume: 0.5 };
const one = (p: Project): Clip => p.clips.find((c) => c.id === 'one')!;
const song = (p: Project): AudioItem => p.audio[0];

before(async () => {
  await app.start();
  [a, b, photo, music] = [await app.upload('landscape.mp4'), await app.upload('coded30.mp4'), await app.upload('photo.jpg'), await app.upload('music.mp3')];
  ed = await Editor.start(app);
});
after(async () => { await ed.close(); await app.stop(); });
beforeEach(async () => {
  const project = await app.create({
    width: 1280, height: 720, clips: [{ ...clipOf(a.id, 'one', 0, 1, 4), ...LOOKS }, clipOf(a.id, 'two', 3, 4, 6)],
    audio: [{ id: 'song', mediaId: music.id, start: 0, in: 0, out: 4, volume: 0.4, fadeIn: 0, fadeOut: 1 }], titles: [{ id: 't', text: 'Stays', start: 1, end: 2, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff' }],
  });
  await ed.go(`/?project=${project.id}`);
  await ed.keys('Shift+Z');
});
afterEach(() => ed.clean());

/** Everything about the clip is as before, except for its file. */
function swapped(p: Project, media: MediaItem, from = 0, to = 3): void {
  assert.deepEqual(one(p), { ...clipOf(media.id, 'one', 0, from, to), ...LOOKS });
  assert.deepEqual([p.clips[1].mediaId, p.clips[1].start, p.titles[0].start], [a.id, 3, 1]);
}

describe('replacing a file', () => {
  test('in the window, with a key and with the menu', async () => {
    await ed.clip('one').click();
    await ed.keys('Shift+E');
    const window = ed.page.locator('.sheet.replace');
    assert.equal(await window.locator(`[aria-label="Use ${a.name}"]`).count(), 0, 'the file that is there is not offered');
    await window.locator('input[type=search]').fill('coded');
    assert.equal(await window.locator('.card').count(), 1);
    await window.locator('.card').click();
    swapped(await ed.until('another file', (p) => one(p).mediaId === b.id), b);
    await ed.shot('replaced');
    // The preview shows the new file with the old look.
    const seen = await ed.picture(1);
    await ed.keys('Meta+z');
    await ed.until('back', (p) => one(p).mediaId === a.id);
    assert.ok(!seen.equals(await ed.picture(1)));
    await ed.clip('one').click({ button: 'right' });
    await ed.page.click('.menu button:has-text("Replace the file…")');
    await window.locator(`[aria-label="Use ${photo.name}"]`).click();
    swapped(await ed.until('a picture', (p) => one(p).mediaId === photo.id), photo);
  });

  test('with a file that is imported for it', async () => {
    await ed.clip('one').click();
    await ed.keys('Shift+E');
    const chooser = ed.page.waitForEvent('filechooser');
    await ed.page.click('.replace .btn:has-text("Import a file")');
    await (await chooser).setFiles(path.join(MEDIA, 'silent60.mp4'));
    const p = await ed.until('the new file', (q) => ![a.id, b.id, photo.id].includes(one(q).mediaId), 20000);
    const media = await ed.state<MediaItem>(`s.media.get(${JSON.stringify(one(p).mediaId)})`);
    assert.equal(media.name, 'silent60.mp4');
    swapped(p, media);
    assert.equal(await ed.page.locator('.sheet.replace').count(), 0);
  });

  test('by dropping it on the clip with ⌥, and only there', async () => {
    const card = await ed.box(`.card.media .pic[aria-label^="${b.name}"]`);
    const clip = await ed.box(ed.clip('one'));
    const from = { x: card.x + 40, y: card.y + 30 };
    await ed.drag(from, { x: clip.x + 80, y: clip.y + 30 }, { hold: ['Alt'], drop: false });
    await ed.page.waitForSelector('.clip.aimed[data-clip="one"]');
    assert.match(await ed.page.locator('.dragcard').innerText(), /^Replace “landscape\.mp4”$/);
    await ed.page.mouse.up();
    await ed.page.keyboard.up('Alt');
    swapped(await ed.until('another file', (p) => one(p).mediaId === b.id), b);
    assert.equal(await ed.page.locator('.clip.aimed').count(), 0);
    // A picture does not fit into a sound, and nothing is added next to the clips.
    const content = async () => { const { version: _version, ...rest } = await ed.doc(); return rest; };
    const before = await content();
    const still = await ed.box(`.card.media .pic[aria-label^="${photo.name}"]`);
    const sound = await ed.box(ed.clip('song'));
    await ed.drag({ x: still.x + 40, y: still.y + 30 }, { x: sound.x + 80, y: sound.y + 12 }, { hold: ['Alt'] });
    assert.deepEqual(await content(), before);
    // Without the key it is still inserted.
    await ed.drag(from, { x: await ed.xOf(3), y: clip.y + 30 });
    await ed.until('one more', (p) => p.clips.length === 3);
  });

  test('with the part that was marked in the source viewer', async () => {
    await ed.clip('one').click();
    await ed.page.locator(`.card.media .pic[aria-label^="${b.name}"]`).click();
    await ed.page.waitForSelector('.sourcebar');
    await ed.page.waitForFunction(() => (window as never as { kerf: { player: { duration: number } } }).kerf.player.duration > 3);
    await ed.seek(2);
    await ed.keys('i');
    await ed.page.click('.sourcebar .btn:has-text("Replace")');
    const p = await ed.until('another file', (q) => one(q).mediaId === b.id);
    near(one(p).in, 2, 0.05, 'in');
    swapped(p, b, one(p).in, one(p).in + 3);
    assert.equal(await ed.page.locator('.sourcebar').count(), 0, 'the project is shown again');
  });

  test('everywhere at once from the library', async () => {
    const card = ed.page.locator('.card.media', { has: ed.page.locator(`.pic[aria-label^="${a.name}"]`) });
    await card.click({ button: 'right' });
    await ed.page.click('.menu button:has-text("everywhere")');
    assert.match(await ed.page.locator('.sheet h2').innerText(), /“landscape\.mp4” in 2 clips/);
    await ed.page.click(`.replace [aria-label="Use ${b.name}"]`);
    const p = await ed.until('both clips', (q) => q.clips.every((c) => c.mediaId === b.id));
    // The second clip was a later part of the same shot, and still is.
    assert.deepEqual(p.clips.map((c) => [c.start, c.in, c.out]), [[0, 0, 3], [3, 3, 5]]);
    await ed.keys('Meta+z');
    await ed.until('one step back', (q) => q.clips.every((c) => c.mediaId === a.id));
    // The menu of a file offers it only while something fitting is selected.
    await ed.clip('song').click();
    await ed.page.locator('.card.media', { has: ed.page.locator(`.pic[aria-label^="${photo.name}"]`) }).click({ button: 'right' });
    assert.ok(await ed.page.locator('.menu button:has-text("in place of the selected clip")').isDisabled());
    await ed.keys('Escape');
  });

  test('music by other music, which can be heard first', async () => {
    await ed.clip('song').click();
    await ed.keys('Shift+E');
    await ed.page.locator('.replace .seg button:has-text("Music")').click();
    const row = ed.page.locator('.replace .sound').nth(1);
    await row.click();
    await ed.page.waitForSelector('.replace .sound.on');
    await row.hover();
    await row.locator('button:has-text("Use")').click();
    const p = await ed.until('another song', (q) => song(q).mediaId !== music.id, 10000);
    assert.deepEqual([song(p).in, song(p).out, song(p).volume, song(p).fadeOut], [0, 4, 0.4, 1]);
    assert.ok((await ed.state<string>(`s.media.get(${JSON.stringify(song(p).mediaId)}).details.library`)).startsWith('music'));
    // The same by dragging from the panel.
    await ed.page.click('.rail button:has-text("Audio")');
    await ed.page.locator('.panel .seg button:has-text("Music")').click();
    const other = await ed.box('.panel .sound >> nth=3');
    const place = await ed.box(ed.clip('song'));
    await ed.drag({ x: other.x + 90, y: other.y + 12 }, { x: place.x + 60, y: place.y + 12 }, { hold: ['Alt'] });
    const q = await ed.until('a third song', (x) => ![music.id, song(p).mediaId].includes(song(x).mediaId), 10000);
    assert.equal(q.audio.length, 1);
    assert.equal(song(q).volume, 0.4);
  });
});
