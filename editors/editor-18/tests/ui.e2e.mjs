/**
 * Drives the editor in a real browser with mouse and keyboard.
 * Needs a running server and test media:
 *   BASE=http://localhost:4000 MEDIA=/folder/with/files SHOTS=/folder node tests/ui.e2e.mjs
 */
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:3000';
const MEDIA = process.env.MEDIA;
const SHOTS = process.env.SHOTS ?? MEDIA;
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (p) => (await fetch(`${BASE}/api${p}`)).json();

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--autoplay-policy=no-user-gesture-required'], defaultViewport: { width: 1440, height: 900 } });
const page = await browser.newPage();
const logs = [];
page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => logs.push(`PAGEERROR ${e.stack}`));
page.on('response', (r) => { if (r.status() >= 400) logs.push(`HTTP ${r.status()} ${r.url()}`); });
await page.goto(BASE, { waitUntil: 'networkidle0' });

const project = async () => { await wait(900); return api(`/projects/${new URL(page.url()).searchParams.get('project')}`); };
const show = async (label) => {
  const p = await project();
  console.log(label.padEnd(16), '| clips', p.clips.map((c) => `${c.start.toFixed(2)}[${c.in.toFixed(2)}-${c.out.toFixed(2)}]`).join(' '),
    '| over', (p.overlays ?? []).length, 'audio', p.audio.length, 'titles', p.titles.length, 'v', p.version);
  return p;
};
const seek = (t) => page.evaluate((t) => window.cutroom.player.seek(t), t);
const chord = async (key, ...mods) => { for (const m of mods) await page.keyboard.down(m); await page.keyboard.press(key); for (const m of mods) await page.keyboard.up(m); };
const box = async (sel) => (await page.$(sel)).boundingBox();
const mainClip = async (i) => { const all = await page.$$('.row.main .item'); return all.at(i).boundingBox(); };
const drag = async (x, y, x2, y2) => {
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) { await page.mouse.move(x + ((x2 - x) * i) / 8, y + ((y2 - y) * i) / 8); await wait(20); }
  await page.mouse.up();
  await wait(200);
};
const shot = (n) => page.screenshot({ path: `${SHOTS}/${n}.png` });
const tab = async (i) => { const tabs = await page.$$('.library nav button'); await tabs[i].click(); await wait(500); };

await wait(1000);
await page.locator('::-p-text(Videos)').click(); await wait(400);
await page.locator('.newrow button').click(); await wait(800);
const input = await page.$('input[type=file][multiple]');
await input.uploadFile(...['land.mp4', 'noaudio_60.mp4', 'music.mp3', 'pic.png', 'broken.mp4'].map((f) => `${MEDIA}/${f}`));
await wait(5000);
console.log('toasts', await page.$$eval('.toasts div', (d) => d.map((x) => x.textContent)));
for (const name of ['land.mp4', 'noaudio_60.mp4', 'pic.png', 'music.mp3']) {
  for (const card of await page.$$('.card')) {
    if ((await card.evaluate((e) => e.querySelector('.name').textContent)) === name) { await card.click({ count: 2 }); await wait(300); break; }
  }
}
await show('added');
await page.keyboard.press('Escape');
await seek(3); await page.keyboard.press('s'); await show('split');
await chord('z', 'Meta'); await show('undo');
await chord('z', 'Meta', 'Shift'); await show('redo');
await seek(5); await (await page.$$('.row.main .item'))[1].click();
await page.keyboard.press('Backspace'); await show('ripple delete');
await chord('z', 'Meta'); await show('undo delete');

let b = await mainClip(0);
await drag(b.x + b.width - 3, b.y + 30, b.x + b.width * 0.67, b.y + 30); await show('trim right');
b = await mainClip(0);
await drag(b.x + 3, b.y + 30, b.x + 3 + b.width / 4, b.y + 30); await show('trim left');
b = await mainClip(0);
const b2 = await mainClip(1);
await drag(b.x + b.width / 2, b.y + 20, b2.x + b2.width * 0.9, b.y + 20); await show('reorder');
b = await mainClip(-1);
await drag(b.x + b.width / 2, b.y + 20, b.x + b.width / 2 - 100, b.y - 15); await show('to overlay');

await seek(1); await page.keyboard.press('t'); await wait(500);
await page.keyboard.type('My great video'); await page.keyboard.press('Enter'); await wait(300);
let p = await project();
console.log('title', JSON.stringify(p.titles[0]?.text), p.titles[0]?.x, p.titles[0]?.y);
const stage = await box('.stage');
await drag(stage.x + stage.width * 0.5, stage.y + stage.height * 0.5, stage.x + stage.width * 0.3, stage.y + stage.height * 0.75);
p = await project();
console.log('title moved', p.titles[0].x.toFixed(2), p.titles[0].y.toFixed(2), p.titles[0].size);
const h = await box('.handles .br');
await drag(h.x + 5, h.y + 5, h.x + 60, h.y + 30);
p = await project();
console.log('title size', p.titles[0].size.toFixed(3));
await shot('e1');
await (await page.$$('.row.main .item'))[0].click(); await wait(300);
await shot('e2');

await seek(0.5); await page.keyboard.press('s');
const before = await page.$$eval('.item', (x) => x.length);
await page.reload({ waitUntil: 'networkidle0' }); // at once, before autosave
await wait(1500);
console.log('items before/after reload', before, await page.$$eval('.item', (x) => x.length));
await show('after reload');
await chord('z', 'Meta'); await show('undo after reload');

for (const [i, n] of ['titles', 'transitions', 'looks', 'effects', 'captions', 'audio'].entries()) { await tab(i + 1); await shot(`p_${n}`); }
await tab(2); await (await page.$('.panel .tile')).click(); await wait(300);
p = await project();
console.log('transitions', p.clips.filter((c) => c.transition).length);
await tab(6); await (await page.$('.panel .chips button')).click(); await wait(2500);
await show('sound effect');

await page.locator('.top button.primary').click(); await wait(400);
await page.locator('.export-new button.primary').click();
await page.waitForSelector('.job.done', { timeout: 90000 });
await shot('e3');
console.log('download', await page.$eval('.job a', (a) => a.getAttribute('href')));
console.log(logs.join('\n'));
await browser.close();
