// End-to-end check of the booking API against the production build: `npm run build && node tests/api.test.mjs`
import { spawn } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import assert from "node:assert/strict";
import path from "node:path";

const PORT = 3911;
const DIR = path.resolve("tests/.data/nested");
const BASE = `http://127.0.0.1:${PORT}`;
rmSync(path.resolve("tests/.data"), { recursive: true, force: true });

let server;
async function start(holdSeconds = 3) {
  server = spawn("node", ["node_modules/next/dist/bin/next", "start"], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: DIR, HOLD_SECONDS: String(holdSeconds) },
    stdio: ["ignore", "ignore", "pipe"],
  });
  server.stderr.on("data", (d) => process.stderr.write(d));
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${BASE}/api/room`)).ok) return;
    } catch {}
    await sleep(100);
  }
  throw new Error("server did not start");
}
const stop = (signal = "SIGKILL") =>
  new Promise((done) => {
    server.on("exit", done);
    server.kill(signal);
  });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function call(method, url, body) {
  const res = await fetch(BASE + url, { method, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
  const data = await res.json();
  if ([400, 404, 409].includes(res.status)) assert.equal(typeof data.error, "string", `${method} ${url} error body`);
  return { s: res.status, d: data };
}
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const book = (a, b, extra = {}, name = "Ada") => call("POST", "/api/bookings", { guestName: name, checkIn: day(a), checkOut: day(b), ...extra });
const get = async (id) => (await call("GET", `/api/bookings/${id}`)).d;

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log("ok -", name);
}

try {
  await start();
  const price = (await call("GET", "/api/room")).d.pricePerNight;
  assert.ok(price > 0);
  assert.ok(existsSync(DIR), "DATA_DIR created");

  await test("validation", async () => {
    const bad = [
      {}, [], "not json", "null",
      { guestName: "  ", checkIn: day(1), checkOut: day(2) },
      { guestName: "x".repeat(101), checkIn: day(1), checkOut: day(2) },
      { guestName: 5, checkIn: day(1), checkOut: day(2) },
      { guestName: "a", checkIn: "2027-02-30", checkOut: "2027-03-02" },
      { guestName: "a", checkIn: "2027-2-3", checkOut: "2027-03-02" },
      { guestName: "a", checkIn: day(-1), checkOut: day(2) },
      { guestName: "a", checkIn: day(2), checkOut: day(2) },
      { guestName: "a", checkIn: day(3), checkOut: day(2) },
      { guestName: "a", checkIn: day(1), checkOut: day(32) },
      { guestName: "a", checkIn: day(1), checkOut: day(2), hold: true, waitlist: true },
      { guestName: "a", checkIn: day(1), checkOut: day(2), hold: "yes" },
    ];
    for (const b of bad) assert.equal((await call("POST", "/api/bookings", b)).s, 400, JSON.stringify(b));
    for (const q of ["", "?from=2027-01-01", "?from=2027-02-30&to=2027-03-02", "?from=2027-03-02&to=2027-03-01"])
      assert.equal((await call("GET", "/api/availability" + q)).s, 400, q);
    for (const [m, u] of [["GET", "/api/bookings/nope"], ["DELETE", "/api/bookings/nope"], ["PATCH", "/api/bookings/nope"], ["POST", "/api/bookings/nope/confirm"]])
      assert.equal((await call(m, u, m === "PATCH" ? {} : undefined)).s, 404, `${m} ${u}`);
    assert.deepEqual((await call("GET", "/api/bookings")).d, { bookings: [] });
  });

  await test("book, overlap, check-out day, price, availability, limits", async () => {
    const a = await book(10, 13, { totalPrice: 1 }, "  " + "y".repeat(100) + "  ");
    assert.equal(a.s, 201);
    assert.deepEqual(Object.keys(a.d).sort(), ["checkIn", "checkOut", "guestName", "holdExpiresAt", "id", "refundAmount", "status", "totalPrice"]);
    assert.equal(a.d.guestName.length, 100);
    assert.equal(a.d.totalPrice, 3 * price);
    assert.equal(a.d.status, "confirmed");
    assert.equal(a.d.holdExpiresAt, null);
    assert.equal((await book(12, 14)).s, 409);
    assert.equal((await book(9, 14)).s, 409);
    assert.equal((await book(13, 15)).s, 201);
    assert.equal((await book(8, 10)).s, 201);
    assert.equal((await book(40, 70)).s, 201);
    assert.equal((await book(0, 1)).s, 201);
    const nights = (await call("GET", `/api/availability?from=${day(9)}&to=${day(17)}`)).d.nights;
    assert.deepEqual(nights.map((n) => n.available), [false, false, false, false, false, false, true, true]);
    assert.equal(nights[0].date, day(9));
  });

  await test("move", async () => {
    const a = (await book(100, 103)).d;
    const b = (await book(105, 107)).d;
    let r = await call("PATCH", `/api/bookings/${a.id}`, { checkIn: day(101), checkOut: day(105) });
    assert.equal(r.s, 200);
    assert.equal(r.d.totalPrice, 4 * price);
    assert.equal(r.d.id, a.id);
    r = await call("PATCH", `/api/bookings/${a.id}`, { checkIn: day(104), checkOut: day(106) });
    assert.equal(r.s, 409);
    assert.equal((await get(a.id)).checkIn, day(101));
    assert.equal((await call("PATCH", `/api/bookings/${a.id}`, { checkIn: day(101) })).s, 400);
    const h = (await book(110, 111, { hold: true })).d;
    assert.equal((await call("PATCH", `/api/bookings/${h.id}`, { checkIn: day(120), checkOut: day(121) })).s, 409);
    await call("DELETE", `/api/bookings/${b.id}`);
    assert.equal((await call("PATCH", `/api/bookings/${b.id}`, { checkIn: day(130), checkOut: day(131) })).s, 409);
  });

  await test("refund rules", async () => {
    for (const [from, factor] of [[200, 1], [7, 1], [6, 0.5], [2, 0.5], [1, 0]]) {
      // make sure the night is free first
      const all = (await call("GET", "/api/bookings")).d.bookings;
      for (const x of all) if (x.status !== "cancelled" && x.status !== "expired" && x.checkIn < day(from + 1) && x.checkOut > day(from)) await call("DELETE", `/api/bookings/${x.id}`);
      const b = (await book(from, from + 1)).d;
      const c = await call("DELETE", `/api/bookings/${b.id}`);
      assert.equal(c.d.status, "cancelled");
      assert.equal(c.d.refundAmount, Math.floor(price * factor), `${from} days`);
      const again = await call("DELETE", `/api/bookings/${b.id}`);
      assert.equal(again.s, 200);
      assert.deepEqual(again.d, c.d);
      assert.equal((await call("POST", `/api/bookings/${b.id}/confirm`)).s, 409);
    }
  });

  await test("hold, confirm, expiry", async () => {
    const h = (await book(300, 302, { hold: true })).d;
    assert.equal(h.status, "held");
    assert.ok(Math.abs(Date.parse(h.holdExpiresAt) - Date.now() - 3000) < 500);
    assert.equal((await book(301, 303)).s, 409);
    let r = await call("POST", `/api/bookings/${h.id}/confirm`);
    assert.equal(r.d.status, "confirmed");
    assert.equal(r.d.holdExpiresAt, null);
    assert.equal((await call("POST", `/api/bookings/${h.id}/confirm`)).s, 200);
    const h2 = (await book(310, 312, { hold: true })).d;
    const held = (await book(315, 316, { hold: true })).d;
    const rel = await call("DELETE", `/api/bookings/${held.id}`);
    assert.equal(rel.d.refundAmount, 0);
    assert.equal(rel.d.holdExpiresAt, null);
    await sleep(3200);
    const x = await get(h2.id);
    assert.equal(x.status, "expired");
    assert.equal(x.holdExpiresAt, null);
    assert.equal((await call("POST", `/api/bookings/${h2.id}/confirm`)).s, 409);
    assert.equal((await call("DELETE", `/api/bookings/${h2.id}`)).s, 409);
    assert.equal((await book(310, 312)).s, 201);
  });

  await test("waiting list order, skipping, cancel and move free nights", async () => {
    const free = (await book(400, 401, { waitlist: true })).d;
    assert.equal(free.status, "confirmed");
    const a = (await book(410, 415)).d;
    const big = (await book(410, 420, { waitlist: true }, "big")).d;
    const blocker = (await book(418, 419)).d;
    const w1 = (await book(411, 413, { waitlist: true }, "w1")).d;
    const w2 = (await book(412, 414, { waitlist: true }, "w2")).d;
    const w3 = (await book(413, 415, { waitlist: true }, "w3")).d;
    assert.equal(w1.status, "waiting");
    assert.equal((await call("POST", `/api/bookings/${w1.id}/confirm`)).s, 409);
    assert.equal((await call("PATCH", `/api/bookings/${w1.id}`, { checkIn: day(450), checkOut: day(451) })).s, 409);
    await call("DELETE", `/api/bookings/${a.id}`);
    assert.deepEqual(await Promise.all([big, w1, w2, w3].map(async (b) => (await get(b.id)).status)), ["waiting", "confirmed", "waiting", "confirmed"]);
    await call("PATCH", `/api/bookings/${w1.id}`, { checkIn: day(430), checkOut: day(431) });
    assert.equal((await get(w2.id)).status, "waiting"); // 413 is still w3's
    await call("PATCH", `/api/bookings/${w3.id}`, { checkIn: day(432), checkOut: day(433) });
    assert.equal((await get(w2.id)).status, "confirmed");
    const gone = await call("DELETE", `/api/bookings/${big.id}`);
    assert.equal(gone.d.refundAmount, 0);
    assert.ok(blocker);
  });

  await test("staggered expiries while the app is down are replayed in order", async () => {
    await stop();
    await start(2);
    const h1 = (await book(500, 502, { hold: true })).d; // expires first
    await stop();
    await start(4);
    const h2 = (await book(502, 504, { hold: true })).d; // expires second
    const first = (await book(500, 504, { waitlist: true }, "needs both")).d;
    const second = (await book(500, 502, { waitlist: true }, "needs first")).d;
    await stop();
    await sleep(4500);
    await start(600);
    // at h1's expiry only `second` fits; when h2 runs out `first` no longer does
    assert.equal((await get(first.id)).status, "waiting");
    assert.equal((await get(second.id)).status, "confirmed");
    assert.equal((await get(h1.id)).status, "expired");
    assert.equal((await get(h2.id)).status, "expired");
  });

  await test("restart keeps bookings and does not extend holds", async () => {
    const h = (await book(600, 601, { hold: true })).d;
    const before = (await call("GET", "/api/bookings")).d;
    await stop("SIGTERM");
    await start(5);
    assert.deepEqual((await call("GET", "/api/bookings")).d, before);
    assert.equal((await get(h.id)).holdExpiresAt, h.holdExpiresAt);
  });

  await test("many guests at once", async () => {
    const results = await Promise.all(Array.from({ length: 60 }, (_, i) => book(700, 703, { hold: i % 2 === 0 }, `g${i}`)));
    assert.equal(results.filter((r) => r.s === 201).length, 1);
    assert.equal(results.filter((r) => r.s === 409).length, 59);
    const mixed = await Promise.all(Array.from({ length: 80 }, (_, i) => book(720 + (i % 11), 722 + (i % 11), { waitlist: i % 3 === 0 }, `m${i}`)));
    assert.ok(mixed.every((r) => r.s === 201 || r.s === 409));
    const winners = results.concat(mixed).map((r) => r.d).filter((b) => b.status === "confirmed" || b.status === "held");
    await Promise.all(winners.slice(0, 5).map((b) => call("DELETE", `/api/bookings/${b.id}`)));
    const all = (await call("GET", "/api/bookings")).d.bookings.filter((b) => ["confirmed", "held"].includes(b.status));
    all.sort((a, b) => a.checkIn.localeCompare(b.checkIn));
    for (let i = 1; i < all.length; i++) assert.ok(all[i - 1].checkOut <= all[i].checkIn, "no double booking");
  });

  console.log(`\n${passed} groups passed`);
} finally {
  server?.kill("SIGKILL");
  rmSync(path.resolve("tests/.data"), { recursive: true, force: true });
}
