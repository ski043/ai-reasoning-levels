// Uses the editor in a real browser: import, cut, undo, title, reload, export. Skipped when no Chrome is installed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Page } from 'playwright-core';
import { B, MEDIA, TMP, probe, setup, sleep } from './helper.ts';

const chrome = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((f) => f && fs.existsSync(f));
setup([]);

test('editor: import, cut, undo, title, reload, export', { skip: !chrome && 'no Chrome found', timeout: 120000 }, async () => {
  const b = await chromium.launch({ executablePath: chrome, args: ['--autoplay-policy=no-user-gesture-required'] });
  try {
    const p: Page = await b.newPage({ viewport: { width: 1440, height: 900 } }), errors: string[] = []; p.on('pageerror', (e) => errors.push(String(e))); p.setDefaultTimeout(20000);
    const doc = () => p.evaluate(() => (window as any).offcut.get().project), until = async (what: string, f: () => Promise<boolean>) => { for (let i = 0; i < 150; i++) { if (await f()) return; await sleep(100); } assert.fail(what); };
    const saved = () => until('saved', () => p.evaluate(() => (window as any).offcut.get().save === 'saved' && location.search !== ''));
    await p.goto(B); await p.waitForSelector('.app');
    const [ch] = await Promise.all([p.waitForEvent('filechooser'), p.click('.blank button')]); await ch.setFiles(['a.mp4', 'photo.jpg'].map((f) => path.join(MEDIA, f)));
    await until('two clips on the timeline', async () => (await doc()).clips.length === 2);
    await p.evaluate(() => (window as any).offcut.player.seek(1)); await p.keyboard.press('s'); assert.equal((await doc()).clips.length, 3, 'split');
    await p.keyboard.press('Backspace'); assert.equal((await doc()).clips.length, 2, 'delete');
    await p.keyboard.press('ControlOrMeta+z'); assert.equal((await doc()).clips.length, 3, 'undo');
    await p.click('.rail button:has-text("Titles")'); await p.locator('.shelf .tile').first().click(); const title = (await doc()).titles[0]; assert.ok(title, 'title added');
    await saved(); await p.reload(); await p.waitForSelector('.app'); const again = await doc(); assert.equal(again.clips.length, 3); assert.deepEqual(again.titles[0], title);
    await p.click('.top .btn.main'); await p.click('.dialog button:has-text("Export video")'); const link = p.locator('.exp.done a.btn'); await link.waitFor({ timeout: 90000 });
    const [d] = await Promise.all([p.waitForEvent('download'), link.click()]), f = path.join(TMP, 'editor.mp4'); await d.saveAs(f); const info = probe(f), end = Math.max(...again.clips.map((c: any) => c.start + c.out - c.in));
    assert.deepEqual(info.streams.map((s: any) => s.codec_name).sort(), ['aac', 'h264']); assert.ok(Math.abs(+info.format.duration - end) < 0.1, `length ${info.format.duration}, expected ${end}`); assert.deepEqual(errors, []);
  } finally { await b.close(); }
});
