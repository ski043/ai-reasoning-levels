// Renders tools/textures/labels/<name>.html to tools/textures/out/<name>.png (transparent where the page is).
// node tools/textures/label.mjs <name> <width> <height> [scale]
import { createRequire } from "node:module";
import path from "node:path";
const root = path.join(import.meta.dirname, "..", "..");
const { chromium } = createRequire(path.join(root, ".dev/"))("playwright-core");
const [name, width, height, scale = "1"] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome" }).catch(() => chromium.launch());
const page = await browser.newPage({ viewport: { width: +width, height: +height }, deviceScaleFactor: +scale });
await page.goto("file://" + path.join(root, "tools/textures/labels", name + ".html"));
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: path.join(root, "tools/textures/out", name + ".png"), omitBackground: true });
await browser.close();
console.log(`tools/textures/out/${name}.png ${width * scale}x${height * scale}`);
