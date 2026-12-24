// Run after npm run build. The browser and server both work offline.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";

test("explore the embedded room, replay the train and manage a stay", { timeout: 90000 }, async (t) => {
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  await new Promise((done) => socket.close(done));
  const directory = mkdtempSync(resolve("tests/browser-"));
  const url = "http://127.0.0.1:" + port;
  const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1"], {
    env: {
      ...process.env,
      PORT: String(port),
      DATA_DIR: directory,
      HOLD_SECONDS: "600",
      NEXT_TELEMETRY_DISABLED: "1",
    },
    stdio: "inherit",
  });
  const stopped = once(server, "exit");
  t.after(async () => {
    server.kill("SIGTERM");
    await stopped;
    rmSync(directory, { recursive: true, force: true });
  });
  for (let i = 0; i < 100; i++) {
    if ((await fetch(url + "/api/room").catch(() => null))?.ok) break;
    await delay(100);
  }
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 780 } });
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.setDefaultTimeout(9000);
  await page.setContent(
    '<iframe style="border:0;position:fixed;inset:0;width:100%;height:100%" src="' + url + '/"></iframe>',
  );
  const room = page.frameLocator("iframe");
  const button = (name) => room.getByRole("button", { name, exact: true });
  const press = (name) => button(name).click();
  const booking = async (id) => (await page.request.get(url + "/api/bookings/" + id)).json();
  const reference = () => room.locator("#stay-id").inputValue();
  const next = new Date();
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const month = next.toISOString().slice(0, 8);
  const night = (d) => room.locator("#night-" + month + d).click();
  const select = async (name) => {
    await press("Next month");
    await night(12);
    await night(15);
    await room.getByPlaceholder("Full name").fill(name);
  };

  const plunger = button("Press the red button");
  await plunger.waitFor();
  const initial = await plunger.boundingBox();
  await press("Turn on sound");
  await press("Turn off lights");
  await press("Turn on lights");
  await page.mouse.click(646, 362);
  await page.keyboard.down("w");
  await button("Reset view").waitFor();
  await page.waitForTimeout(300);
  await page.keyboard.up("w");
  const moved = await plunger.boundingBox();
  assert.ok(moved && Math.abs(initial.x - moved.x) > 5);
  await page.mouse.move(640, 345);
  await page.mouse.down();
  await page.mouse.move(802, 333, { steps: 3 });
  await page.mouse.up();
  await press("Reset view");
  await plunger.click();
  assert.equal(await plunger.isDisabled(), true);
  await plunger.click({ timeout: 32000 });
  assert.equal(await plunger.isDisabled(), true);
  await press("Mute sound");

  await press("Book a stay");
  await select("Holly");
  await press("Hold dates");
  const first = await reference();
  assert.equal((await booking(first)).status, "held");
  await press("Confirm booking");
  await button("Change dates").waitFor();
  assert.equal((await booking(first)).status, "confirmed");
  await press("New stay");
  await select("Evergreen");
  await press("Join waiting list");
  await button("Leave waiting list").waitFor();
  const second = await reference();
  assert.equal((await booking(second)).status, "waiting");
  await press("Manage stays");
  await room.getByText("Holly", { exact: true }).click();
  await press("Change dates");
  await night(19);
  await night(21);
  await press("Save changes");
  await button("Change dates").waitFor();
  assert.equal((await booking(first)).checkIn, month + "19");
  assert.equal((await booking(second)).status, "confirmed");
  const cancel = async () => {
    await press("Cancel booking");
    await press("Confirm cancellation");
    await room.getByText("Stay cancelled").waitFor();
  };
  await cancel();
  const cancelled = await booking(first);
  assert.equal(cancelled.refundAmount, cancelled.totalPrice);
  await press("Close reservations");
  await page
    .frames()
    .find((f) => f.url() === url + "/")
    .evaluate(() => location.reload());
  await press("Book a stay");
  await press("Manage stays");
  await room.getByPlaceholder("Booking reference").fill(second);
  await press("Find");
  await button("Cancel booking").waitFor();
  assert.equal(await reference(), second);
  await cancel();
  await press("New stay");
  await select("Hearth");
  await press("Book now");
  await button("Cancel booking").waitFor();
  assert.equal((await booking(await reference())).status, "confirmed");
  await cancel();
  await page.keyboard.press("Escape");
  await room.locator("dialog").waitFor({ state: "detached" });
  assert.deepEqual(errors, []);
});
