import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(5000);
  page.on("pageerror", (e) => console.log("ERROR", e));
  page.on("console", (e) => {
    if (e.type() === "error") console.log(e.text());
  });
  const url = "http://localhost:" + (process.env.PORT || 41893) + "/";
  await page.goto(url);
  await page.waitForSelector(".stage");
  await page.waitForTimeout(450);
  await page.screenshot({ path: "tests/start.png" });
  await page.click(".brand");
  await page.getByText("New project", { exact: true }).click();
  await page.waitForTimeout(500);
  await page.setInputFiles("#files", [
    "tests/sample.mp4",
    "tests/still.png",
    "tests/music.wav",
  ]);
  await page.waitForFunction(
    () =>
      document.querySelectorAll(".asset").length >= 3 &&
      !document.querySelector(".busy"),
  );
  for (const x of ["sample.mp4", "still.png", "music.wav"])
    await page
      .locator(".asset")
      .filter({ hasText: x })
      .last()
      .locator(".plus")
      .click();
  await page.keyboard.press("Home");
  await page.keyboard.press("t");
  await page.locator("textarea").fill("Adventure");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Space");
  await page.waitForTimeout(1100);
  await page.keyboard.press("Space");
  await page.waitForFunction(
    () =>
      document
        .querySelector("canvas")
        .getContext("2d")
        .getImageData(100, 100, 1, 1).data[0] > 20,
  );
  await page.screenshot({ path: "tests/edit.png" });
  await page.keyboard.press("s");
  assert.equal(await page.locator(".clip.clips").count(), 3);
  await page.keyboard.press("Meta+z");
  assert.equal(await page.locator(".clip.clips").count(), 2);
  await page.waitForTimeout(600);
  await page.reload();
  await page.waitForSelector(".clip.titles");
  assert.equal(await page.locator(".clip").count(), 4);
  await page.locator(".titleHit").dblclick();
  await page.waitForFunction(() => document.activeElement.isContentEditable);
  await page.keyboard.type("A new title");

  await page.locator(".viewerHead b").click();
  assert.equal(
    await page.locator(".titles .clipName").innerText(),
    "A new title",
  );
  const handle = await page
    .locator(".clip.clips .handle.right")
    .last()
    .boundingBox();
  await page.mouse.move(handle.x + 2, handle.y + 10);
  await page.mouse.down();
  await page.mouse.move(handle.x - 60, handle.y + 10, { steps: 8 });
  await page.mouse.up();
  assert.ok(
    (await page.locator(".clip.clips").last().boundingBox()).width < 260,
  );
  await page.keyboard.press("Meta+z");
  await page.locator(".asset").first().click();
  await page.waitForSelector(".source video");
  await page.getByText("Overlay at playhead").click();
  await page.waitForSelector(".clip.overlays");
  await page.waitForSelector(".titleHit.chosen");
  await page.keyboard.press("Meta+z");
  assert.equal(await page.locator(".clip.overlays").count(), 0);
  await page.click("header .primary");
  await page.click(".dialog .primary");
  await page.waitForSelector("a[download]", { timeout: 30000 });
  const download = page.waitForEvent("download");
  await page.locator("a[download]").first().click();
  assert.equal(await (await download).failure(), null);
  console.log(
    "Browser import, playback, edit, undo, reload and download passed",
  );
} finally {
  await browser.close();
}
