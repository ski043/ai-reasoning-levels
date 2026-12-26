import { chromium } from "playwright-core";
import assert from "node:assert/strict";
export async function explore(origin) {
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--enable-unsafe-swiftshader"],
  });
  try {
    const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    p.on("pageerror", (e) => errors.push(e));
    p.on("console", (m) => {
      if (m.type() === "error") console.log("error", m.text().slice(0, 500));
    });
    p.on("response", (r) => {
      if (r.status() >= 400) console.log("HTTP", r.status(), r.url());
    });
    p.setDefaultTimeout(6000);
    await p.goto(origin);
    await p.locator(".loading").waitFor({ state: "detached" });
    const click = async (name) => p.getByRole("button", { name, exact: true }).click();
    const seen = async (text) => p.getByText(text, { exact: true }).first().waitFor();
    const label = (s) => p.getByLabel(s, { exact: true });
    const date = (n) => new Date(Date.now() + 86400000 * n).toISOString().slice(0, 10);
    async function choose(i, j) {
      await label("Check-in").fill(date(i));
      await label("Check-out").fill(date(j));
    }
    const articleByName = (s) => p.locator("article").filter({ hasText: s });
    const offset = 130;
    await click("Book a stay");
    await choose(offset, offset + 3);
    await label("Guest name").fill("River Moon");
    await click("Hold room");
    await articleByName("River Moon").getByText("held").waitFor();
    await articleByName("River Moon").getByText("Confirm stay").click();
    await articleByName("River Moon").getByText("confirmed").waitFor();
    await articleByName("River Moon").first().getByText("Change dates").click();
    await choose(offset + 1, offset + 4);
    await click("Save dates");
    await seen("Your dates have been updated.");
    await click("New stay");
    await choose(offset + 2, offset + 5);
    await label("Guest name").fill("Sun");
    await click("Join waiting list");
    await articleByName("Sun").getByText("waiting").waitFor();
    const article = articleByName;
    await article("River Moon").getByText("Cancel", { exact: true }).click();
    await click("Yes, cancel");
    await article("Sun").getByText("confirmed").waitFor();
    await article("Sun").getByText("Cancel", { exact: true }).click();
    await click("Yes, cancel");
    await click("New stay");
    await choose(offset, offset + 3);
    await label("Guest name").fill("Dawn");
    await click("Book now");
    await seen("Your stay is confirmed.");
    await click("Close reservations");
    console.log(
      "Booking form, hold, confirm, move, waitlist, cancellation and automatic confirmation passed.",
    );
    await click("Light switch");
    assert.equal(await label("Light switch").getAttribute("aria-pressed"), "false");
    await click("Light switch");
    await click("Enable sound");
    await click("Press red button");
    await p.locator(".wish").waitFor();
    await p.locator(".wish").waitFor({ state: "detached", timeout: 25000 });
    await click("Press red button");
    await p.locator(".wish").waitFor();
    await p.keyboard.press("Escape");
    await click("Reset view");
    await p.keyboard.down("w");
    await p.getByText("Private balcony", { exact: false }).waitFor({ timeout: 13000 });
    await p.keyboard.up("w");
    await p.mouse.move(120, 400);
    await p.mouse.down();
    await p.mouse.move(910, 460, { steps: 7 });
    await p.mouse.up();
    await p.keyboard.down("w");
    await p.getByText("Room 60", { exact: false }).waitFor();
    await p.keyboard.up("w");
    await click("Reset view");
    console.log(
      "Switch, sound control, two surprise activations, walking out and back, drag and home passed.",
    );
    const fps = await p.evaluate(
      () =>
        new Promise((resolve) => {
          let n = 0;
          const start = performance.now();
          function sample(t) {
            n++;
            if (t - start > 1500) resolve(((n - 1) * 1000) / (t - start));
            else requestAnimationFrame(sample);
          }
          requestAnimationFrame(sample);
        }),
    );
    console.log("Headless FPS:", fps);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
