import assert from 'node:assert/strict';
import { after, afterEach, before, describe, test } from 'node:test';
import type { Project } from '../../shared/model/types.ts';
import { App, clipOf, Editor, near, sleep } from './lib.ts';

/** Whatever is open and however small the window is: every button and field is on the screen, and nothing lies on top of it. */

const app = new App();
let ed: Editor;
let full: Project;

const SIZES = [{ width: 1500, height: 950 }, { width: 1180, height: 700 }, { width: 1024, height: 600 }];

before(async () => {
  await app.start();
  const [a, b, picture, music, one, two] = await Promise.all(['landscape.mp4', 'coded30.mp4', 'photo.jpg', 'music.mp3', 'camera.mp4', 'camera2.mp4'].map((f) => app.upload(f)));
  // One project with everything that can lie on the timeline.
  full = await app.create({
    name: 'A project with a rather long name, as people like to write them', width: 1280, height: 720,
    clips: [{ ...clipOf(a.id, 'one', 0, 1, 4), transition: { type: 'dissolve', duration: 0.5 } }, clipOf(b.id, 'two', 3, 0, 3), { ...clipOf(picture.id, 'photo', 6, 0, 2) }, { ...clipOf(one.id, 'scene', 8, 0, 4), takes: [{ mediaId: one.id, shift: 0 }, { mediaId: two.id, shift: -3 }] }],
    overlays: [{ ...clipOf(b.id, 'over', 1, 0, 2), lane: 1, scale: 0.4 }],
    audio: [{ ...clipOf(music.id, 'sound', 0, 0, 9), audio: { role: 'music' } }],
    titles: [{ id: 'title', text: 'A title', start: 0, end: 4, x: 0.5, y: 0.5, size: 0.12, color: '#ffffff' }],
    shapes: [{ id: 'shape', kind: 'rect', start: 4, end: 6, x: 0.5, y: 0.5, w: 0.4, h: 0.3, fill: '#ffb224' }],
    adjustments: [{ id: 'layer', start: 2, end: 4, lane: 2, look: { id: 'teal', amount: 1 } }, { id: 'zoom', start: 5, end: 8, lane: 2, fadeIn: 0.5, fadeOut: 0.5, zoom: { x: 0.6, y: 0.4, by: 2 } }],
    captions: { cues: [{ id: 'cue', start: 1, end: 3, text: 'Something that is said' }], style: { x: 0.5, y: 0.86, size: 0.05, color: '#ffffff' } },
    markers: [{ id: 'mark', t: 2.5, name: 'Beginning', chapter: true }],
  } as Partial<Project>);
  ed = await Editor.start(app, `/?project=${full.id}`);
});
after(async () => { await ed.close(); await app.stop(); });
afterEach(() => ed.clean());

/** Everything that can be clicked or filled in, but lies outside of the window or below something else. */
const hidden = (): Promise<string[]> => ed.page.evaluate(() => {
  const nameOf = (el: Element) => `${el.tagName.toLowerCase()}${typeof el.className === 'string' && el.className ? `.${el.className.trim().split(/\s+/).join('.')}` : ''} “${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)}”`;
  const found: string[] = [];
  const window_ = document.querySelector('.sheet, .menu');
  for (const el of (window_ ?? document).querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], [role=slider]')) {
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || getComputedStyle(el).pointerEvents === 'none') continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    // Whatever was scrolled away, also by half, can be scrolled back.
    let away = false;
    for (let p = el.parentElement; p && !away; p = p.parentElement) {
      if (!/auto|scroll/.test(getComputedStyle(p).overflow)) continue;
      const box = p.getBoundingClientRect();
      away = r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1;
    }
    if (away) continue;
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) { found.push(`${nameOf(el)} is outside of the window`); continue; }
    const top = document.elementFromPoint(x, y);
    if (!top || !(el.contains(top) || top.closest('label')?.contains(el))) found.push(`${nameOf(el)} is covered by ${top ? nameOf(top) : 'nothing'}`);
  }
  return found;
});

/** Collects what is wrong at several places, so one run shows all of it. */
const wrong: string[] = [];
async function look(where: string): Promise<void> {
  await sleep(60);
  for (const what of await hidden()) wrong.push(`${where}: ${what}`);
}
const nothingWrong = (): void => { const list = [...new Set(wrong.splice(0))]; assert.equal(list.length, 0, `${list.length} are not in reach:\n${list.join('\n')}`); };

describe('the window', () => {
  for (const size of SIZES) {
    const at = `${size.width}×${size.height}`;

    test(`${at}: the whole library`, async () => {
      await ed.page.setViewportSize(size);
      for (const name of ['Audio', 'Script', 'Text', 'Captions', 'Shapes', 'Transitions', 'Effects', 'Looks', 'Media']) {
        const button = ed.page.locator(`.rail button:has-text("${name}")`);
        if (!(await button.count())) continue;
        await button.click();
        await look(name);
      }
      nothingWrong();
    });

    test(`${at}: all settings of everything on the timeline`, async () => {
      await ed.page.setViewportSize(size);
      await ed.seek(9);
      for (const id of [null, 'one', 'photo', 'scene', 'over', 'sound', 'title', 'shape', 'layer', 'zoom', 'cue']) {
        await ed.select(...(id ? [id] : []));
        const tabs = id ? await ed.page.locator('.inspector [role=tab]').allTextContents() : [];
        for (const tab of tabs.length ? tabs : ['']) {
          if (tab) await ed.tab(tab);
          // All groups open, one screen after the other.
          await ed.page.evaluate(() => { for (const b of document.querySelectorAll<HTMLElement>('.inspector .section:not(.open) header > button:first-child')) b.click(); });
          const scroll = ed.page.locator('.inspector .scroll');
          for (let step = 0; step < 12; step++) {
            await look(`${id ?? 'project'} ${tab}`);
            if (await scroll.evaluate((el) => { const from = el.scrollTop; el.scrollTop += el.clientHeight * 0.8; return el.scrollTop === from; })) break;
          }
        }
      }
      await ed.select();
      nothingWrong();
    });

    test(`${at}: every window`, async () => {
      await ed.page.setViewportSize(size);
      const scene = (await ed.doc()).clips.find((c) => c.id === 'scene')!;
      const windows = [
        { kind: 'export' }, { kind: 'projects' }, { kind: 'history' }, { kind: 'shortcuts' }, { kind: 'commands' }, { kind: 'settings' }, { kind: 'transcribe' },
        { kind: 'silence', id: 'one' }, { kind: 'replace', items: [scene.id] }, { kind: 'conflict', theirs: await ed.doc() },
        { kind: 'confirm', title: 'Delete it?', text: 'A question.', action: 'Delete', danger: true }, { kind: 'name', title: 'Name', value: 'A name', action: 'Save' },
      ];
      for (const dialog of windows) {
        await ed.page.evaluate((d) => (window as never as { kerf: { editor: { openDialog: (x: unknown) => void } } }).kerf.editor.openDialog(d), dialog);
        await ed.page.waitForSelector('.sheet');
        await sleep(250);
        const box = await ed.box('.sheet');
        if (box.x < 0 || box.y < 0 || box.x + box.width > size.width || box.y + box.height > size.height) wrong.push(`${dialog.kind}: the window is larger than the screen, ${JSON.stringify(box)}`);
        await look(dialog.kind);
        await ed.page.evaluate(() => (window as never as { kerf: { editor: { closeDialog: () => void } } }).kerf.editor.closeDialog());
      }
      nothingWrong();
    });

    test(`${at}: menus open inside of the window`, async () => {
      await ed.page.setViewportSize(size);
      await ed.page.locator('.rail button:has-text("Media")').click();
      if (await ed.page.locator('.work.folded').count()) await ed.page.locator('.rail button:has-text("Media")').click();
      await ed.page.evaluate(() => { document.querySelector('.tl-scroll')!.scrollTop = 1e6; });
      const places: [string, () => Promise<void>][] = [
        ['project', () => ed.page.click('button[aria-label="Project menu"]')],
        ['clip', () => ed.clip('one').click({ button: 'right' })],
        ['scene', () => ed.clip('scene').click({ button: 'right' })],
        ['sound', () => ed.clip('sound').click({ button: 'right' })],
        ['library', () => ed.page.locator('.panel .card.media').last().click({ button: 'right' })],
        ['preview size', () => ed.page.click('.zoomlevel')],
      ];
      for (const [where, open] of places) {
        await open();
        await ed.page.waitForSelector('.menu');
        const box = await ed.box('.menu');
        if (box.x < 0 || box.y < 0 || box.x + box.width > size.width || box.y + box.height > size.height) wrong.push(`${where}: the menu sticks out, ${JSON.stringify(box)}`);
        await look(where);
        await ed.keys('Escape');
        await ed.page.waitForSelector('.menu', { state: 'detached' });
      }
      nothingWrong();
    });
  }

  test('the library is folded away and comes back, and everything else stays in its place', async () => {
    await ed.page.setViewportSize(SIZES[0]);
    const media = ed.page.locator('.rail button:has-text("Media")');
    const before = { viewer: await ed.box('.viewer'), inspector: await ed.box('.inspector') };
    await media.click();
    await ed.page.waitForSelector('.work.folded');
    const [viewer, inspector] = [await ed.box('.viewer'), await ed.box('.inspector')];
    assert.deepEqual(inspector, before.inspector);
    assert.ok(viewer.width > before.viewer.width + 200, 'the preview gets the room');
    await look('folded');
    await media.click();
    assert.deepEqual(await ed.box('.viewer'), before.viewer);
    nothingWrong();
  });

  test('the command search keeps the keyboard, wherever somebody clicks', async () => {
    await ed.page.setViewportSize(SIZES[0]);
    await ed.select();
    await ed.keys('/');
    await ed.page.keyboard.type('backwards');
    // Without a selection there is nothing to turn around, so this one is grey.
    await ed.page.locator('.palette button.off').first().click({ force: true });
    await ed.page.keyboard.press('Backspace');
    assert.equal(await ed.page.locator('.palette input').inputValue(), 'backward');
    await ed.page.locator('.palette button.off').first().click({ force: true });
    await ed.keys('Escape');
    await ed.page.waitForSelector('.palette', { state: 'detached' });
  });

  test('the parts of the window get other sizes, which are kept and give way in a small window', async () => {
    await ed.page.setViewportSize(SIZES[0]);
    const grip = async (which: string) => { const b = await ed.box(`.split.${which}`); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
    const pull = async (which: string, dx: number, dy: number) => { const from = await grip(which); await ed.drag(from, { x: from.x + dx, y: from.y + dy }); };
    await pull('left', 160, 0);
    await pull('right', -140, 0);
    await pull('bottom', 0, -150);
    const sizes = async () => ({ left: (await ed.box('.panel')).width, right: (await ed.box('.inspector')).width, timeline: (await ed.box('.timeline')).height });
    const wide = await sizes();
    near(wide.left, 476, 3); near(wide.right, 444, 3); near(wide.timeline, 470, 3);
    await ed.page.reload();
    await ed.ready();
    assert.deepEqual(await sizes(), wide);
    await ed.page.setViewportSize(SIZES[2]);
    await look('small');
    assert.ok((await ed.box('.viewer')).width > 380);
    // A double click brings back the usual size.
    await ed.page.setViewportSize(SIZES[0]);
    for (const which of ['left', 'right', 'bottom']) { const at = await grip(which); await ed.page.mouse.dblclick(at.x, at.y); }
    assert.deepEqual(await sizes(), { left: 316, right: 304, timeline: 320 });
    nothingWrong();
  });
});
