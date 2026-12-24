import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import { once } from "node:events";
import { spawn, execFileSync } from "node:child_process";
const dir = fs.mkdtempSync("./.ui-");
const socket = net.createServer();
socket.listen(0, "127.0.0.1");
await once(socket, "listening");
const port = socket.address().port;
socket.close();
const srv = spawn("./start.sh", {
  env: { ...process.env, PORT: String(port), DATA_DIR: dir },
  stdio: ["ignore", "pipe", "inherit"],
});
let browser;
try {
  await once(srv.stdout, "data");
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({
    viewport: { width: 1280, height: 760 },
    acceptDownloads: true,
  });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(r.url() + " " + r.status());
  });
  await page.goto("http://127.0.0.1:" + port);
  const click = (x) => page.locator(x).first().click(),
    count = (x) => page.locator(x).count();
  await page.waitForSelector(".clips .clip");
  assert.equal(await count(".clips .clip"), 4);
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.locator("#screen").dblclick();
  await page.fill(".inline-title", "On screen");
  await page.keyboard.press("Enter");
  await click("#play");
  await page.waitForTimeout(750);
  await click("#play");
  assert.notEqual(await page.innerText("#time"), "00:00:00");
  await click(".clips .clip");
  await page.keyboard.press("s");
  assert.equal(await count(".clips .clip"), 5);
  await click("#undo");
  assert.equal(await count(".clips .clip"), 4);
  await click("#redo");
  assert.equal(await count(".clips .clip"), 5);
  await click("#undo");
  const drag = async (x, y, dx, dy) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 8 });
    await page.mouse.up();
  };
  const rect = await page.locator(".clips .clip").first().boundingBox();
  await drag(rect.x + rect.width - 3, rect.y + 12, -55, 0);
  assert(
    (await page.locator(".clips .clip").first().boundingBox()).width <
      rect.width - 30,
  );
  await click("#undo");
  await drag(rect.x + 20, rect.y + 12, rect.width + 10, 0);
  assert(
    (await page.locator(".clips .clip").first().textContent()).includes(
      "Blue Ridge",
    ),
  );
  await click("#undo");
  await click("#tabLayers");
  await click(".asset");
  assert.equal(await count(".layers .clip"), 1);
  await click("#tabText");
  await page.setInputFiles("#subfile", {
    name: "test.srt",
    mimeType: "text/plain",
    buffer: Buffer.from(
      "1\n00:00:01,000 --> 00:00:02,000\nFirst line\n\n2\n00:00:02,000 --> 00:00:03,000\nSecond line",
    ),
  });
  await page.getByText("Second line").first().waitFor();
  await page.waitForTimeout(250);
  await page.reload();
  await page.getByText("On screen").first().waitFor();
  await page.getByText("Second line").first().waitFor();
  await click("#projects");
  await click("#new");
  await page.waitForSelector("#name");
  await page.waitForSelector("#import");
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=size=480x270:rate=25",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=400",
    "-t",
    "2",
    "-c:v",
    "libx264",
    "-c:a",
    "aac",
    dir + "/sample.mp4",
  ]);
  await page.setInputFiles("#files", dir + "/sample.mp4");
  await page
    .locator(".asset")
    .filter({ hasText: "sample.mp4" })
    .first()
    .click();
  await page.waitForSelector(".inline");
  await click("#play");
  await page.waitForTimeout(750);
  await click("#play");
  assert(
    await page.evaluate(() =>
      document
        .getElementById("screen")
        .getContext("2d")
        .getImageData(0, 0, 300, 100)
        .data.some((x, i) => i % 4 !== 3 && x > 20),
    ),
  );
  await click("#detach");
  assert.equal(await count(".audio .clip"), 1);
  await click("#export");
  const link = page.locator("dialog a");
  await link.waitFor({ timeout: 30000 });
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    link.click(),
  ]);
  assert((await download.path()) && !(await download.failure()));
  assert.deepEqual(errors, []);
  console.log(
    "Passed editing, timeline trim and reorder, inline text, overlays, captions, persistence, preview and export download.",
  );
} finally {
  await browser?.close();
  srv.kill();
  await once(srv, "exit");
  fs.rmSync(dir, { force: true, recursive: true });
}
