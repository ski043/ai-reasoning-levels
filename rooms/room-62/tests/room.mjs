// Exercise the production app inside an iframe using local Chrome and a disposable database.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { start, cleanup } from "./server.mjs";

let browser;
try {
  const base = await start(120);
  browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--enable-webgl", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  const root = new URL("/", base).href;
  await page.setContent(
    '<iframe style="border:none;position:fixed;inset:0;width:100%;height:100%" src="' + root + '"></iframe>',
  );
  const app = page.frameLocator("iframe");
  const button = (name) => app.getByRole("button", { name, exact: true }).first();
  const click = (name) => button(name).click();
  const check = (text) => app.getByText(text, { exact: true }).first().waitFor({ state: "visible" });
  const date = (i) => app.locator(".days button:not([disabled])").nth(i).click();
  const guest = (name) => app.getByPlaceholder("Full name").fill(name);

  await button("Lights off").waitFor();
  await click("Lights off");
  await click("Lights on");
  await click("Turn on sound");
  const view = app.locator(".scene canvas");
  await view.focus();
  await page.keyboard.down("w");
  await button("Back inside").waitFor();
  await page.keyboard.up("w");
  await click("Back inside");
  await button("Step outside").waitFor();
  await click("Step outside");
  await click("Back inside");
  await button("Step outside").waitFor();
  await page.mouse.move(664, 343);
  await page.mouse.down();
  await page.mouse.move(1001, 401, { steps: 10 });
  await page.mouse.up();
  await click("Stop gramophone");
  await page.keyboard.press("r");
  await button("Step outside").waitFor();
  await click("Red button");
  await app.locator("time").filter({ hasText: "00:00:" }).waitFor();
  await button("Red button").waitFor({ timeout: 23000 });
  await click("Red button");
  await app.locator("time").filter({ hasText: "23:59:" }).waitFor();
  console.log("Passed embedded room, controls, sound, balcony and midnight replay.");

  await click("Book a stay");
  await click("Next month");
  await date(9);
  await date(12);
  await guest("Lena Foxtrot");
  await click("Hold dates");
  await check("Your dates are on hold");
  await click("Confirm booking");
  await check("Your stay is booked");
  await click("Change dates");
  await date(10);
  await date(14);
  await click("Save new dates");
  await check("Your stay is booked");
  await check("4 nights");
  const id = await app.locator(".code button").textContent();
  await click("My stays");
  await click("New stay");
  await click("Next month");
  await date(10);
  await date(12);
  await guest("First in line");
  await click("Join waiting list");
  await check("You’re on the list");
  const waitId = await app.locator(".code button").textContent();
  await click("Close reservations");
  await click("Book a stay");
  await app.locator("nav button").last().click();
  await app.locator(".list .waiting").waitFor();
  await click("Close reservations");
  await page.frames()[1].goto(root);
  await click("Book a stay");
  await app.locator("nav button").last().click();
  await app.getByPlaceholder("Reservation ID").fill(id.trim());
  await click("Find");
  await click("Cancel stay");
  await click("Confirm cancellation");
  await check("Stay cancelled");
  await click("My stays");
  // Third-party storage may be blocked. Both stays must be recoverable by ID.
  await app.getByPlaceholder("Reservation ID").fill(waitId.trim());
  await click("Find");
  await check("First in line");
  await check("Your stay is booked");
  await click("Cancel stay");
  await click("Confirm cancellation");
  await check("Stay cancelled");
  await page.keyboard.press("Escape");
  await app.locator("dialog").waitFor({ state: "detached" });
  await click("Book a stay");
  await guest("One more night");
  await click("Book now");
  await check("Your stay is booked");
  assert.deepEqual(errors, []);
  console.log(
    "Passed calendar, hold, confirmation, move, waiting list, lookup after reload, cancellation, promotion and instant booking.",
  );
} finally {
  await browser?.close();
  await cleanup();
}
