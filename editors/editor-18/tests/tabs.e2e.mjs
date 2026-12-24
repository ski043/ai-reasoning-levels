/**
 * The same video open in two tabs: neither person's changes may be lost.
 *   BASE=http://localhost:4000 node tests/tabs.e2e.mjs
 */
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:3000';
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (path, init) => (await fetch(`${BASE}/api${path}`, init)).json();

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
const made = await api('/projects', { method: 'POST', body: JSON.stringify({ name: 'Two tabs', width: 1280, height: 720, fps: 30, clips: [], audio: [], titles: [] }) });
const open = async () => {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  await page.goto(`${BASE}/?project=${made.id}`, { waitUntil: 'networkidle0' });
  await wait(800);
  return page;
};
const a = await open(), b = await open();
const title = async (page, t, text) => {
  await page.bringToFront();
  await page.evaluate((t) => window.cutroom.player.seek(t), t);
  await page.keyboard.press('t');
  await wait(300);
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
  await wait(1500);
};
await title(a, 0, 'from tab A');
await title(b, 0, 'from tab B');
await wait(1500);
const all = await api('/projects');
for (const p of all.projects.filter((p) => p.name.startsWith('Two tabs'))) console.log(p.name, '|', p.titles.map((t) => t.text).join(', '), '| v', p.version);
console.log('tab B says:', await b.$eval('.conflict', (d) => d.textContent).catch(() => 'nothing'));

// A keeps working and saving; B's unsaved title must still survive a reload of B
await title(a, 5, 'more from A');
await b.bringToFront();
await b.reload({ waitUntil: 'networkidle0' });
await wait(1500);
const after = (await api('/projects')).projects.filter((p) => p.name.startsWith('Two tabs') && p.createdAt >= made.createdAt);
for (const p of after) console.log('after reload:', p.name, '|', p.titles.map((t) => t.text).join(', '));
console.log('nothing lost', ['from tab A', 'from tab B', 'more from A'].every((text) => after.some((p) => p.titles.some((t) => t.text === text))));
await browser.close();
