import assert from 'node:assert/strict';
import path from 'node:path';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import type { MediaItem, Project } from '../../shared/model/types.ts';
import { MEDIA } from '../lib/app.ts';
import { App, clipOf, Editor, near, sleep } from './lib.ts';

/** Nothing gets lost: by itself, after a reload, without the server, and with two windows. */

const app = new App();
let ed: Editor;
let a: MediaItem;
let project: Project;
const extra: Editor[] = [];

before(async () => {
  await app.start();
  a = await app.upload('landscape.mp4');
  ed = await Editor.start(app);
});
after(async () => { await ed.close(); await app.stop(); });
beforeEach(async () => {
  project = await app.create({ name: 'Trip', width: 1280, height: 720, clips: [clipOf(a.id, 'one', 0, 1, 5), clipOf(a.id, 'two', 4, 6, 9)], titles: [{ id: 't', text: 'Title', start: 0, end: 3, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff' }] });
  await ed.go(`/?project=${project.id}`);
});
afterEach(async () => {
  for (const e of extra.splice(0)) { e.clean(); await e.context.close(); }
  ed.clean();
});

const stored = async (id = project.id): Promise<Project> => (await app.call<Project>('GET', `/api/projects/${id}`)).body;
const reload = async (e = ed) => { await e.page.reload(); await e.ready(); };

describe('saving', () => {
  test('a new project is created with the first file and gets an address', async () => {
    await ed.go('/');
    const chooser = ed.page.waitForEvent('filechooser');
    await ed.page.click('.panel .btn:has-text("Import")');
    await (await chooser).setFiles(path.join(MEDIA, 'tiny.mp4'));
    await ed.page.locator('.card.media', { hasText: 'tiny.mp4' }).waitFor();
    await ed.page.locator('.card.media', { hasText: 'tiny.mp4' }).hover();
    await ed.page.locator('.card.media', { hasText: 'tiny.mp4' }).locator('.plus').click();
    await ed.until('clip', (q) => q.clips.length === 1);
    await ed.page.waitForURL(/\?project=/);
    await ed.saved();
    const id = new URL(ed.page.url()).searchParams.get('project')!;
    assert.equal((await stored(id)).clips.length, 1);
    await reload();
    assert.equal((await ed.doc()).clips.length, 1);
    await ed.keys('Meta+z');
    assert.equal((await ed.doc()).clips.length, 1, 'nothing to take back after a reload');
  });

  test('a reload right after a change loses nothing', async () => {
    await ed.select('t');
    await ed.keys('Backspace');
    await ed.page.reload();
    await ed.ready();
    assert.equal((await ed.doc()).titles.length, 0);
    await ed.saved();
    await sleep(700);
    assert.equal((await stored()).titles.length, 0);
  });

  test('without the server work goes on, and everything is saved later', async () => {
    await app.halt('SIGKILL');
    await ed.select('two');
    await ed.keys('Backspace');
    await ed.page.waitForFunction(() => (window as never as { kerf: { editor: { store: { get: () => { save: string } } } } }).kerf.editor.store.get().save === 'offline', null, { timeout: 5000 });
    assert.match(await ed.page.locator('.topbar').innerText(), /offline|connection|server/i);
    await ed.seek(1);
    await ed.keys('s');
    await app.start();
    await ed.saved();
    const p = await stored();
    assert.equal(p.clips.length, 2);
    near(p.clips.reduce((n, c) => n + c.out - c.in, 0), 4);
  });

  test('two windows: different changes are put together', async () => {
    const other = await ed.another(`/?project=${project.id}`);
    extra.push(other);
    await ed.select('t');
    await ed.page.locator('.inspector textarea[aria-label="Text"]').fill('From the first');
    await other.select('one');
    await other.tab('Picture');
    await other.type('Opacity value', '40');
    await ed.saved();
    await other.saved();
    await sleep(1200);
    const p = await stored();
    assert.equal(p.titles[0].text, 'From the first');
    assert.equal(p.clips[0].opacity, 0.4);
    // The first window sees the other change as soon as it is used again.
    await ed.page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await ed.until('caught up', (q) => q.clips[0].opacity === 0.4);
    // Undo only takes back what was done in this window.
    await ed.keys('Escape');
    await ed.page.locator('.topbar [aria-label^="Undo"]').click();
    const back = await ed.until('undone', (q) => q.titles[0].text === 'Title');
    assert.equal(back.clips[0].opacity, 0.4);
    await ed.saved();
    await sleep(600);
    assert.deepEqual([(await stored()).titles[0].text, (await stored()).clips[0].opacity], ['Title', 0.4]);
  });

  test('two windows change the same title and the order at the same time', async () => {
    const other = await ed.another(`/?project=${project.id}`);
    extra.push(other);
    // Both save on top of the same version. Whoever comes second puts both together.
    await Promise.all([
      (async () => { await ed.select('t'); await ed.page.locator('.inspector textarea[aria-label="Text"]').fill('Mine'); await ed.select('one'); await ed.keys('Meta+d'); })(),
      (async () => { await other.select('t'); await other.page.locator('.inspector textarea[aria-label="Text"]').fill('Theirs'); await other.select('two'); await other.keys('Meta+d'); })(),
    ]);
    await ed.saved();
    await other.saved();
    await sleep(1500);
    const p = await stored();
    assert.equal(p.clips.length, 4);
    assert.ok(['Mine', 'Theirs'].includes(p.titles[0].text));
    const sorted = [...p.clips].sort((x, y) => x.start - y.start);
    for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i].start >= sorted[i - 1].start + sorted[i - 1].out - sorted[i - 1].in - 0.01, 'nothing lies on top of each other');
  });

  test('a project that was deleted meanwhile is saved again', async () => {
    await app.call('DELETE', `/api/projects/${project.id}`);
    await ed.select('t');
    await ed.keys('Backspace');
    await ed.page.waitForFunction((old) => { const id = new URL(location.href).searchParams.get('project'); return id && id !== old; }, project.id, { timeout: 6000 });
    await ed.saved();
    const id = new URL(ed.page.url()).searchParams.get('project')!;
    assert.equal((await stored(id)).titles.length, 0);
  });

  test('undo does not bring back a file that was deleted, and everything else is saved', async () => {
    const short = await app.upload('coded25.mp4', 'short.mp4');
    const added = (p: Project): boolean => p.clips.some((c) => c.mediaId === short.id);
    await ed.go(`/?project=${project.id}`);
    await ed.page.locator('.card.media [aria-label^="short.mp4."]').dblclick();
    await ed.until('added', added);
    await ed.keys('Meta+z');
    await ed.until('gone', (p) => !added(p));
    await sleep(600);
    await ed.saved();
    // Somebody else deletes the file. This window does not know that yet.
    assert.equal((await app.call('DELETE', `/api/media/${short.id}`)).status, 204);
    await ed.keys('Meta+Shift+z');
    await ed.page.locator('.toast', { hasText: 'A file was deleted in the meantime.' }).waitFor();
    await ed.until('taken out again', (p) => !added(p) && p.clips.length === 2);
    await ed.select('one');
    await ed.keys('v');
    await sleep(600);
    await ed.saved();
    const p = await stored();
    assert.deepEqual([p.clips.length, p.clips.find((c) => c.id === 'one')!.disabled, p.titles.length], [2, true, 1]);
    // Now that it is known, the file is left out at once.
    await ed.keys('Meta+z', 'Meta+z', 'Meta+Shift+z');
    await ed.page.locator('.toast', { hasText: 'what was made from it cannot come back' }).waitFor();
    assert.ok(!added(await ed.doc()));
    await sleep(600);
    await ed.saved();
  });

  test('an earlier version comes back, and can be undone', async () => {
    // Kept versions lie a while apart, so a large change is saved by the first window as a replacement.
    await ed.select('one', 'two', 't');
    await ed.keys('Backspace');
    await ed.saved();
    await sleep(600);
    await ed.page.click('.topbar [aria-label="Project menu"]');
    await ed.page.click('.menu >> text=Earlier versions');
    const versions = ed.page.locator('.versions button');
    await versions.first().waitFor();
    await versions.last().click();
    await ed.page.click('.sheet button:has-text("Use this version")');
    let p = await ed.until('back', (q) => q.clips.length === 2);
    assert.equal(p.titles.length, 1);
    await ed.keys('Meta+z');
    p = await ed.until('undone', (q) => q.clips.length === 0);
  });

  test('the window with all projects: rename, copy, open, delete', async () => {
    await ed.keys('Meta+o');
    const card = ed.page.locator('.project.on');
    await card.waitFor();
    await card.locator('strong').dblclick();
    await ed.page.keyboard.type('Holiday');
    await ed.keys('Enter');
    await ed.until('renamed', (q) => q.name === 'Holiday');
    await ed.page.locator('.project.on strong', { hasText: 'Holiday' }).waitFor();
    await card.locator('.icon').click();
    await ed.page.click('.menu >> text=Duplicate');
    const copy = ed.page.locator('.project', { hasText: 'Holiday copy' });
    await copy.waitFor();
    await copy.locator('.cover').click();
    await ed.ready();
    await ed.until('opened', (q) => q.name === 'Holiday copy');
    assert.equal((await ed.doc()).clips.length, 2);
    assert.notEqual((await ed.doc()).id, project.id);
    await ed.keys('Meta+o');
    await copy.locator('.icon').click();
    await ed.page.click('.menu >> text=Delete');
    await ed.page.click('.sure button:has-text("Delete")');
    await copy.waitFor({ state: 'detached' });
  });
});
