// Draws art/textures.html in a headless browser and saves the pictures. Usage: node art/textures.mjs <path to playwright> [names...]
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const { chromium } = createRequire(process.argv[2] + "/")("playwright");
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
// One browser per page: pages of the same origin would share a single thread.
const browsers = [];
const open = async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  browsers.push(browser);
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.error(e));
  await page.goto("file://" + here("textures.html"));
  return page;
};
const names = process.argv.length > 3 ? process.argv.slice(3) : await (await open()).evaluate(() => Object.keys(make));
// Six browsers side by side, each drawing its share.
const shares = Array.from({ length: 6 }, (_, i) => names.filter((_, k) => k % 6 === i)).filter((s) => s.length);
const all = Object.assign({}, ...(await Promise.all(shares.map(async (s) => (await open()).evaluate((n) => run(n), s)))));
mkdirSync(here("../public/room/tex"), { recursive: true });
for (const [name, url] of Object.entries(all)) writeFileSync(here(`../public/room/tex/${name}.webp`), Buffer.from(url.split(",")[1], "base64"));
await Promise.all(browsers.map((b) => b.close()));
