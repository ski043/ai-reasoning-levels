// After a production build, exercise the complete room inside an iframe.
// Uses the installed Chrome and an isolated local database.
import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { chromium } from "playwright";
import { dir, start, stopAll } from "./server.mjs";

const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const day = (offset) => iso(Date.now() + offset * 86400000);
const errors = [];
let browser;
try {
  const base = await start(600);
  const origin = new URL(base).origin;
  browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  page.setDefaultTimeout(45000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("request", (r) => assert.ok(r.url().startsWith(origin), "Unexpected external resource"));
  await page.route(origin + "/test-host", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<body style="margin:0"><iframe style="width:100%;height:100%;border:none" src="/"></iframe>',
    }),
  );
  await page.goto(origin + "/test-host");
  const room = page.frameLocator("iframe");
  const button = (name) => room.getByRole("button", { name, exact: true });
  const select = async (start, end) => {
    for (const d of [start, end]) {
      const cell = room.locator('[data-day="' + d + '"]');
      if (!(await cell.count())) await button("Next month").click();
      await cell.click();
    }
  };
  const bookings = async () => (await (await fetch(base + "/bookings")).json()).bookings;
  await room.locator(".guide").waitFor();
  await button("Switch lights off").click();
  await button("Switch lights on").click();
  await button("Enable sound").click();
  await button("Press red button").click();
  await page.mouse.move(799, 270);
  await page.waitForTimeout(2250);
  await button("Press red button").click();
  await button("Mute sound").click();
  await page.keyboard.press("Home");
  await page.keyboard.down("w");
  await room.getByText(/BALCONY/).waitFor();
  await page.keyboard.up("w");
  await page.keyboard.press("Home");
  await room.getByText(/NEW YEAR/).waitFor();
  await button("Book a stay").click();
  await select(day(9), day(12));
  await room.getByPlaceholder("Full name").fill("Alpine guest");
  await button("Hold dates").click();
  await button("Confirm hold").waitFor();
  assert.equal((await bookings())[0].status, "held");
  await button("Confirm hold").click();
  await button("Change dates").click();
  await select(day(10), day(12));
  await button("Save dates").click();
  await button("Change dates").waitFor();
  const [first] = await bookings();
  assert.equal(first.checkIn, day(10));
  assert.equal(first.totalPrice, 96000);
  await button("Reserve").click();
  await select(day(10), day(12));
  await room.getByPlaceholder("Full name").fill("Waitlisted guest");
  await button("Join waitlist").click();
  await button("Leave waitlist").waitFor();
  assert.equal((await bookings())[1].status, "waiting");
  await button("Cancel stay").click();
  await button("Go back").waitFor();
  await button("Cancel stay").click();
  await room.getByText(/Refund amount/).waitFor();
  const [cancelled, promoted] = await bookings();
  assert.equal(cancelled.refundAmount, 96000);
  assert.equal(promoted.status, "confirmed");
  await page.keyboard.press("Escape");
  await room.getByRole("dialog").waitFor({ state: "hidden" });
  await button("Book a stay").click();
  await button("My stays").click();
  await button("Change dates").waitFor();
  await button("Reserve").click();
  await select(day(12), day(13));
  await room.getByPlaceholder("Full name").fill("Adjacent guest");
  await button("Book now").click();
  await room.getByText("Adjacent guest", { exact: true }).waitFor();
  assert.equal((await bookings())[2].status, "confirmed");
  assert.deepEqual(errors, []);
  console.log("Room, controls, balcony, sound, repeat button, reservations and waitlist passed in Chrome.");
} catch (error) {
  if (errors.length) console.error(errors);
  throw error;
} finally {
  await browser?.close();
  await stopAll();
  await rm(dir, { recursive: true, force: true });
}
