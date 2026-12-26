// Run after npm run build. The app is local and has a disposable database.
import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright";
import { temporaryHotel } from "./server.mjs";

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const button = (frame, name) => frame.getByRole("button", { name, exact: true });
const click = (frame, name) => button(frame, name).click();

async function launch(t, hold = 60) {
  const hotel = temporaryHotel();
  t.after(hotel.cleanup);
  const base = await hotel.start(hold);
  const origin = new URL(base).origin;
  const browser = await chromium.launch({
    channel: "chrome",
    args: process.env.SOFTWARE_GL ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : [],
  });
  t.after(() => browser.close());
  const errors = [];
  t.after(() => assert.deepEqual(errors, []));
  async function pageForGuest() {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    page.setDefaultTimeout(18000);
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text().slice(0, 512));
    });
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.protocol.startsWith("http") && url.origin !== origin) errors.push("Off-site request " + url.origin);
    });
    return page;
  }
  return { base, origin, pageForGuest };
}

test("Explore the room inside a hotel iframe", { timeout: 120000 }, async (t) => {
  const { origin, pageForGuest } = await launch(t);
  const page = await pageForGuest();
  // Tap the last audio connection to verify the actual signal follows the mute button.
  await page.addInitScript(() => {
    const original = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (target, ...args) {
      if (target instanceof AudioDestinationNode) {
        const analyser = this.context.createAnalyser();
        original.call(this, analyser);
        const data = new Float32Array(analyser.fftSize);
        window.signalPeak = () => {
          analyser.getFloatTimeDomainData(data);
          return data.reduce((peak, value) => Math.max(peak, Math.abs(value)), 0);
        };
      }
      return original.call(this, target, ...args);
    };
  });
  await page.setContent(
    `<style>*{margin:0;border:0}</style><iframe name="room" width="1366" height="768" src="${origin}"></iframe>`
  );
  const room = page.frame({ name: "room" });
  await room.waitForSelector(".ready");
  const key = (k) => page.keyboard.press(k);
  const tap = (name) => click(room, name);
  const clock = (time) => room.locator(".time").filter({ hasText: time }).waitFor({ timeout: 32000 });
  const brightness = () =>
    room.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => {
            const canvas = document.querySelector("canvas"),
              gl = canvas.getContext("webgl2");
            const pixels = new Uint8Array(16 * 16 * 4);
            gl.readPixels(
              Math.floor(canvas.width * 0.18),
              Math.floor(canvas.height * 0.68),
              16,
              16,
              gl.RGBA,
              gl.UNSIGNED_BYTE,
              pixels
            );
            resolve(pixels.reduce((sum, value) => sum + value, 0) / pixels.length);
          })
        )
    );
  const lit = await brightness();
  await tap("Turn off lights");
  await button(room, "Turn on lights").waitFor();
  await page.waitForTimeout(750);
  const dark = await brightness();
  assert.ok(lit - dark > 60, `The lamp should dim (${lit} to ${dark})`);
  await key("l");
  await button(room, "Turn off lights").waitFor();
  await tap("Enable sound");
  await room.waitForFunction(() => window.signalPeak?.() > 0.0005);
  await tap("Read the tea note");
  await room.getByText("One last minute").waitFor();
  await key("Escape");
  await tap("Exploration guide");
  await room.getByText("Exploring Tsukimi").waitFor();
  await room.locator(".guide-list button").first().click();
  await button(room, "Back inside").waitFor();
  await tap("Back inside");
  await button(room, "Balcony").waitFor();
  await page.waitForTimeout(2800);
  await tap("Press red button");
  await clock("12:00");
  await clock("11:59");
  await tap("Mute sound");
  await page.waitForTimeout(1600);
  assert.ok((await room.evaluate(() => window.signalPeak())) < 0.0001);
  await tap("Press red button");
  await clock("12:00");
  await page.waitForTimeout(1200);
  // Return, turn to the phone and open the desk without using the HUD.
  await key("Home");
  await page.waitForTimeout(1750);
  await page.mouse.move(766, 350);
  await page.mouse.down();
  await page.mouse.move(210, 373, { steps: 10 });
  await page.mouse.up();
  await tap("Call the front desk");
  await room.getByRole("dialog", { name: "Tsukimi reservations" }).waitFor();
  await key("Escape");
  await room.locator("dialog").waitFor({ state: "detached" });
  await key("Home");
  await page.waitForTimeout(2050);
  await page.mouse.click(650, 305);
  await button(room, "Back inside").waitFor();
  await page.keyboard.down("s");
  try {
    await button(room, "Balcony").waitFor();
  } finally {
    await page.keyboard.up("s");
  }
});

async function openDesk(origin, pageForGuest) {
  const page = await pageForGuest();
  await page.goto(origin);
  await page.waitForSelector(".ready");
  const tap = (name) => click(page, name);
  const status = (s) => page.locator(".message .status." + s).waitFor();
  const id = () => page.locator("#booking-code").inputValue();
  async function date(n) {
    for (let step = 0; step < 4; step++) {
      const option = page.locator('[data-day="' + day(n) + '"]');
      if (await option.count()) return option.click();
      await tap("Next month");
    }
    throw Error("Date not reachable " + day(n));
  }
  async function dates(start, end) {
    await date(start);
    await date(end);
  }
  async function guest(name) {
    await page.getByLabel("Guest name").fill(name);
  }
  await tap("Book a stay");
  return { page, tap, guest, dates, status, id };
}

test("Two guests manage reservations through the room", { timeout: 90000 }, async (t) => {
  const { base, origin, pageForGuest } = await launch(t);
  const lookup = (id) => fetch(base + "/bookings/" + id).then((r) => r.json());
  const { pricePerNight: rate } = await fetch(base + "/room").then((r) => r.json());
  const a = await openDesk(origin, pageForGuest);
  await a.dates(12, 15);
  await a.guest("Mika");
  await a.tap("Cancellation policy");
  assert.match(await a.page.locator(".terms").innerText(), /50% refund/);
  await a.tap("Cancellation policy");
  await a.tap("Hold dates");
  await a.status("held");
  const first = await a.id();
  await a.tap("Confirm booking");
  await a.status("confirmed");
  assert.equal((await lookup(first)).totalPrice, 3 * rate);
  await a.tap("Change dates");
  await a.dates(13, 16);
  await a.tap("Save date change");
  await a.status("confirmed");
  assert.equal((await lookup(first)).checkOut, day(16));
  const b = await openDesk(origin, pageForGuest);
  await b.dates(13, 15);
  await b.guest("Rin");
  await b.tap("Join waiting list");
  await b.status("waiting");
  const second = await b.id();
  await a.tap("Cancel stay");
  await a.tap("Yes, cancel");
  await a.status("cancelled");
  assert.equal((await lookup(first)).refundAmount, 3 * rate);
  await b.status("confirmed");
  await a.page.reload();
  await a.page.waitForSelector(".ready");
  await a.tap("Book a stay");
  await a.tap("My stays");
  await a.page.getByText("Mika").waitFor();
  assert.equal(await a.page.getByText("Rin", { exact: true }).count(), 0);
  await a.page.locator("#lookup").fill(second);
  await a.tap("Find");
  await a.status("confirmed");
  assert.equal(await a.id(), second);
  await a.tap("Cancel stay");
  await a.tap("Yes, cancel");
  await a.status("cancelled");
  await a.tap("Choose new dates");
  await a.dates(5, 7);
  await a.guest("Haru");
  await a.tap("Book now");
  await a.status("confirmed");
  const third = await a.id();
  await a.tap("Cancel stay");
  await a.tap("Yes, cancel");
  await a.status("cancelled");
  assert.equal((await lookup(third)).refundAmount, rate);
});

test("An expired hold updates in the open desk", { timeout: 45000 }, async (t) => {
  const { origin, pageForGuest } = await launch(t, 2);
  const a = await openDesk(origin, pageForGuest);
  await a.dates(2, 4);
  await a.guest("Chiyo");
  await a.tap("Hold dates");
  await a.status("held");
  await a.status("expired");
  await a.tap("Choose new dates");
  await a.dates(2, 4);
  await a.guest("Mori");
  await a.tap("Book now");
  await a.status("confirmed");
});
