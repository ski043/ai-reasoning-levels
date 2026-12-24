/**
 * Uses every feature of the editor once, then exports and compares the export with the preview.
 *   BASE=http://localhost:4000 MEDIA=/folder/with/files SHOTS=/folder node tests/features.e2e.mjs
 */
import puppeteer from 'puppeteer-core';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const BASE = process.env.BASE ?? 'http://localhost:3000';
const MEDIA = process.env.MEDIA;
const SHOTS = process.env.SHOTS ?? MEDIA;
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (p) => (await fetch(`${BASE}/api${p}`)).json();

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--autoplay-policy=no-user-gesture-required'], defaultViewport: { width: 1440, height: 900 } });
const page = await browser.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warn') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`PAGEERROR ${e.stack}`));
page.on('response', (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url()}`); });
await page.goto(BASE, { waitUntil: 'networkidle0' });
await wait(1000);

const projectId = () => new URL(page.url()).searchParams.get('project');
const project = async () => { await wait(900); return api(`/projects/${projectId()}`); };
const seek = async (t) => { await page.evaluate((t) => window.cutroom.player.seek(t), t); await wait(150); };
const chord = async (key, ...mods) => { for (const m of mods) await page.keyboard.down(m); await page.keyboard.press(key); for (const m of mods) await page.keyboard.up(m); };
const click = async (sel, text) => {
  const ok = await page.evaluate((sel, text) => {
    const el = [...document.querySelectorAll(sel)].find((e) => !text || e.textContent.trim() === text || e.textContent.trim().startsWith(text));
    el?.click();
    return !!el;
  }, sel, text);
  if (!ok) errors.push(`NOT FOUND ${sel} ${text}`);
  await wait(250);
};
const tab = (name) => click('.library nav button', name);
const item = async (row, i) => { const all = await page.$$(`.row${row} .item`); await all.at(i).click(); await wait(250); };
const choose = async (label, value) => {
  const ok = await page.evaluate((label, value) => {
    const f = [...document.querySelectorAll('.inspector .field')].find((e) => e.querySelector('.name')?.textContent === label);
    const s = f?.querySelector('select');
    if (!s) return false;
    s.value = value;
    s.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }, label, value);
  if (!ok) errors.push(`NO SELECT ${label}`);
  await wait(250);
};
const type = async (label, value) => {
  const h = await page.evaluateHandle((label) => [...document.querySelectorAll('.inspector .field')].find((e) => e.querySelector('.name')?.textContent === label)?.querySelector('input:not([type=range]):not([type=checkbox])'), label);
  const el = h.asElement();
  if (!el) return errors.push(`NO INPUT ${label}`);
  await el.click({ count: 3 });
  await page.keyboard.type(String(value));
  await page.keyboard.press('Enter');
  await wait(250);
};
const check = (label) => click('.inspector label', label).then(() => wait(100));
const openSection = (name) => page.evaluate((name) => { const b = [...document.querySelectorAll('.inspector .fold')].find((e) => e.textContent.includes(name)); if (b?.getAttribute('aria-expanded') === 'false') b.click(); }, name);
const step = async (name) => {
  const p = await project();
  console.log(name.padEnd(18), `clips ${p.clips.length} over ${p.overlays?.length ?? 0} audio ${p.audio.length} titles ${p.titles.length} fx ${p.effects?.length ?? 0} cap ${p.captions?.length ?? 0} v${p.version}`);
  return p;
};

await click('.top button', 'Videos');
await click('.newrow button');
await wait(800);

// drag files in from the desktop
await page.evaluate(() => { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.id = 'dnd'; i.style.display = 'none'; document.body.append(i); });
await (await page.$('#dnd')).uploadFile(...['talk.mp4', 'phone_rot.mp4', 'photo.heic', 'hdr.mov', 'h.png', 'anim.gif'].map((f) => `${MEDIA}/${f}`));
await page.evaluate(() => {
  const dt = new DataTransfer();
  for (const f of document.querySelector('#dnd').files) dt.items.add(f);
  for (const type of ['dragenter', 'dragover', 'drop']) window.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
});
for (let i = 0; i < 60; i++) {
  await wait(1000);
  const busy = await page.$$eval('.upload, .card .prep:not(.bad)', (x) => x.length);
  if (!busy) break;
}
const card = async (name, action = 'Add to the timeline') => {
  const ok = await page.evaluate((name, action) => { const c = [...document.querySelectorAll('.card')].find((e) => e.querySelector('.name').textContent === name); c?.querySelector(`[title="${action}"]`).click(); return !!c; }, name, action);
  if (!ok) errors.push(`NO CARD ${name}`);
  await wait(400);
};
await click('.top button', null); await page.keyboard.press('Escape');

await choose('Size', '1080x1920');
for (const f of ['talk.mp4', 'phone_rot.mp4', 'photo.heic', 'hdr.mov']) await card(f);
await card('h.png', 'Add on top (picture in picture)');
await page.keyboard.press('Escape'); await chord('z', 'Shift'); await wait(300);
await step('added');

await item('.main', 0);
await openSection('Remove silences');
await click('.inspector button.primary', 'Remove silences'); await wait(800);
await step('silences removed');

await item('.main', -1);
await click('.inspector .chips button', '2×');
await type('Fade in', 0.5); await type('Fade out', 0.5);
await step('speed + fades');

await item('.main', 0);
await check('Blurred background behind');
await openSection('Movement'); await choose('Slow movement', 'zoom-in');
await openSection('Color'); await choose('Look', (await page.evaluate(() => [...document.querySelectorAll('.inspector .field select option')].find((o) => o.closest('.field').querySelector('.name')?.textContent === 'Look' && o.value)?.value)) ?? '');
await check('Reduce background noise'); await check('Enhance voice');
await step('clip settings');

// keyframes: scale 100 % at the start, 160 % a second later
await seek(0.1);
const diamond = () => page.evaluate(() => [...document.querySelectorAll('.inspector .field')].find((e) => e.querySelector('.name')?.textContent === 'Scale').querySelector('.kf').click());
await diamond(); await seek(1.1); await type('Scale', 160);
let p = await step('keyframes');
console.log('  scale keys', JSON.stringify(p.clips[0].keyframes?.scale));

await seek(2); await page.keyboard.press('Escape'); await page.keyboard.press('h'); await wait(500);
await step('freeze frame');

await tab('Transitions'); await seek(1.4); await click('.panel .tile span', 'Cross dissolve'); await click('.panel button', 'Dissolve on all cuts');
p = await step('transitions');
console.log('  with transition', p.clips.filter((c) => c.transition).length);

await tab('Titles');
await seek(0.3); await click('.panel .tile', null);
await seek(3.5); await click('.panel .stickers button', null);
await step('titles');

await tab('Effects');
for (const [i, name] of ['Zoom', 'Blur', 'Pixelate', 'Spotlight', 'Arrow', 'Box', 'Circle', 'Highlight', 'Progress'].entries()) { await seek(0.5 + i * 0.9); await click('.panel .row-btn', name); }
await step('effects');

await tab('Captions');
await click('.panel button', 'From script');
await page.type('.modal textarea', 'Hello and welcome to the channel. Today we test every single feature of this editor, one after another.');
await click('.modal button.primary', 'Make captions');
await click('.panel .chips button', 'Word pop');
await step('captions');

await tab('Sounds'); await click('.panel .row-btn', 'Upbeat vlog'); await wait(5000);
await step('music');

await page.keyboard.press('Escape'); await item('.overlay', 0);
await click('.inspector .chips button', '↗');
await check('Drop shadow');
await openSection('Green screen'); await check('Remove a background color');
await step('overlay settings');

await seek(4); await page.keyboard.press('Escape'); await page.keyboard.press('m');
await page.keyboard.press(' '); await wait(2500); await page.keyboard.press(' ');
console.log('played to', (await page.evaluate(() => window.cutroom.player.time)).toFixed(2));
const final = await step('final');
await page.screenshot({ path: `${SHOTS}/features.png` });

// preview frames, to compare with the export
const total = await page.evaluate(() => window.cutroom.player.duration());
const times = [0.6, 1.5, 3.6, 5.2, 7.3, total - 0.7].map((t) => Math.round(t * final.fps) / final.fps);
await page.setViewport({ width: 1440, height: 1500, deviceScaleFactor: 2 });
for (const [i, t] of times.entries()) {
  await seek(t + 0.001); await wait(900);
  const url = await page.$eval('.stage canvas', (c) => c.toDataURL('image/png'));
  writeFileSync(`${SHOTS}/pre${i}.png`, Buffer.from(url.split(',')[1], 'base64'));
}
await page.setViewport({ width: 1440, height: 900 });

await click('.top button.primary', 'Export');
await click('.export-new button.primary');
await page.waitForSelector('.job.done, .job.failed', { timeout: 300000 });
const href = await page.$eval('.job a', (a) => a.getAttribute('href')).catch(() => null);
console.log('export', href, times.map((t) => t.toFixed(2)).join(' '), 'duration', total.toFixed(2));
if (href) {
  writeFileSync(`${SHOTS}/out.mp4`, Buffer.from(await (await fetch(BASE + href)).arrayBuffer()));
  for (const [i, t] of times.entries()) {
    const frame = Math.round(t * final.fps);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', `${SHOTS}/out.mp4`, '-vf', `select=eq(n\\,${frame}),scale=360:640`, '-frames:v', '1', `${SHOTS}/exp${i}.png`]);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', `${SHOTS}/pre${i}.png`, '-vf', 'scale=360:640', `${SHOTS}/pres${i}.png`]);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', `${SHOTS}/pres${i}.png`, '-i', `${SHOTS}/exp${i}.png`, '-filter_complex', 'hstack', `${SHOTS}/pair${i}.png`]);
  }
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...[0, 1, 2, 3, 4, 5].flatMap((i) => ['-i', `${SHOTS}/pair${i}.png`]), '-filter_complex', '[0][1][2]hstack=3[a];[3][4][5]hstack=3[b];[a][b]vstack', `${SHOTS}/pairs.png`]);
}
await click('.modal header button'); await page.keyboard.press('Escape');

// every change can be undone, and redone
const strip = (x) => JSON.stringify({ ...x, version: 0, updatedAt: 0 });
let undos = 0;
while (undos < 200 && (await page.$eval('[title^="Undo"]', (b) => !b.disabled))) { await chord('z', 'Meta'); await wait(30); undos++; }
p = await step(`after ${undos} undos`);
while (await page.$eval('[title^="Redo"]', (b) => !b.disabled)) { await chord('z', 'Meta', 'Shift'); await wait(30); }
p = await step('after redos');
console.log('redo restores everything', strip(p) === strip(final));

await click('.top button', 'Videos'); await wait(500); await page.screenshot({ path: `${SHOTS}/projects.png` });
await page.keyboard.press('Escape'); await page.keyboard.press('?'); await wait(300); await page.screenshot({ path: `${SHOTS}/keys.png` });
console.log('ERRORS', errors.length, '\n' + errors.join('\n'));
await browser.close();
