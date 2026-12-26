// End-to-end test of the booking API against the built app: npm run build && npm test
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

const PORT = 4965;
const base = `http://localhost:${PORT}/api`;
const DATA_DIR = path.join(mkdtempSync(path.join(tmpdir(), "room-")), "nested", "data");
const HOLD_SECONDS = "2";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server;

async function start() {
  server = spawn("node", ["node_modules/next/dist/bin/next", "start"], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR, HOLD_SECONDS },
    stdio: "ignore",
  });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${base}/room`)).ok) return;
    } catch {}
    await sleep(100);
  }
  throw new Error("server did not start");
}
async function stop(signal = "SIGKILL") {
  const gone = new Promise((r) => server.once("exit", r));
  server.kill(signal);
  await gone;
}
async function call(method, url, body) {
  const res = await fetch(base + url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  const json = await res.json();
  if (res.status >= 400) assert.equal(typeof json.error, "string");
  return { status: res.status, body: json };
}
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const book = (a, b, extra = {}, guestName = "Ada") =>
  call("POST", "/bookings", { guestName, checkIn: day(a), checkOut: day(b), ...extra });
const get = async (id) => (await call("GET", `/bookings/${id}`)).body;

before(start);
after(async () => {
  await stop();
  rmSync(path.dirname(path.dirname(DATA_DIR)), { recursive: true, force: true });
});

test("room and empty system", async () => {
  const room = (await call("GET", "/room")).body;
  assert.ok(Number.isInteger(room.pricePerNight) && room.pricePerNight > 0);
  assert.deepEqual((await call("GET", "/bookings")).body, { bookings: [] });
  assert.equal((await call("GET", "/nothing")).status, 404);
});

test("invalid requests are 400", async () => {
  const ok = { guestName: "A", checkIn: day(1), checkOut: day(2) };
  for (const bad of [
    "{", "[]", "null", "", { ...ok, guestName: "   " }, { ...ok, guestName: "x".repeat(101) }, { ...ok, guestName: 5 },
    { ...ok, checkIn: "2027-02-30", checkOut: "2027-03-02" }, { ...ok, checkIn: "2027-1-1" }, { ...ok, checkIn: day(-1) },
    { ...ok, checkOut: day(1) }, { ...ok, checkOut: day(0) }, { ...ok, checkOut: day(32) }, { ...ok, hold: "yes" },
    { ...ok, waitlist: null }, { ...ok, hold: true, waitlist: true }, { guestName: "A" },
  ]) assert.equal((await call("POST", "/bookings", bad)).status, 400, JSON.stringify(bad));
  for (const q of ["", "?from=2027-01-01", "?from=2027-02-30&to=2027-03-03", "?from=2027-01-05&to=2027-01-01", "?from=0001-01-01&to=9999-01-01"])
    assert.equal((await call("GET", `/availability${q}`)).status, 400, q);
  assert.deepEqual((await call("GET", "/bookings")).body.bookings, []);
});

test("book, back to back, price, availability, name limits", async () => {
  const { pricePerNight } = (await call("GET", "/room")).body;
  const a = await book(100, 103, { totalPrice: 1, pricePerNight: 1 }, `  ${"é".repeat(100)}  `);
  assert.equal(a.status, 201);
  assert.deepEqual(a.body, {
    id: a.body.id, guestName: "é".repeat(100), checkIn: day(100), checkOut: day(103), totalPrice: 3 * pricePerNight,
    status: "confirmed", holdExpiresAt: null, refundAmount: 0,
  });
  assert.equal((await book(102, 104)).status, 409);
  assert.equal((await book(103, 104)).status, 201);
  assert.equal((await book(99, 100)).status, 201);
  assert.equal((await book(110, 140)).status, 201);
  const nights = (await call("GET", `/availability?from=${day(98)}&to=${day(106)}`)).body.nights;
  assert.deepEqual(nights.map((n) => n.available), [true, false, false, false, false, false, true, true]);
  assert.equal(nights[0].date, day(98));
});

test("move", async () => {
  const a = (await book(200, 204)).body;
  await book(206, 208);
  const waiting = (await book(200, 202, { waitlist: true })).body;
  assert.equal(waiting.status, "waiting");
  const url = `/bookings/${a.id}`;
  assert.equal((await call("PATCH", url, { checkIn: day(203), checkOut: day(207) })).status, 409);
  assert.deepEqual(await get(a.id), a);
  assert.equal((await call("PATCH", url, { checkIn: day(203) })).status, 400);
  assert.equal((await call("PATCH", "/bookings/nope", { checkIn: day(203), checkOut: day(204) })).status, 404);
  assert.equal((await call("PATCH", `/bookings/${waiting.id}`, { checkIn: day(220), checkOut: day(221) })).status, 409);
  const moved = await call("PATCH", url, { checkIn: day(202), checkOut: day(205) });
  assert.equal(moved.status, 200);
  assert.equal(moved.body.id, a.id);
  assert.equal(moved.body.totalPrice * 4, a.totalPrice * 3);
  assert.equal((await get(waiting.id)).status, "confirmed");
});

test("cancel and refunds", async () => {
  for (const [days, share] of [[8, 1], [7, 1], [6, 0.5], [2, 0.5], [1, 0], [0, 0]]) {
    const b = (await book(days, days + 1)).body;
    const c = await call("DELETE", `/bookings/${b.id}`);
    assert.equal(c.status, 200);
    assert.equal(c.body.status, "cancelled");
    assert.equal(c.body.refundAmount, Math.floor(b.totalPrice * share), `${days} days`);
    assert.deepEqual((await call("DELETE", `/bookings/${b.id}`)).body, c.body);
    assert.equal((await call("POST", `/bookings/${b.id}/confirm`)).status, 409);
  }
  assert.equal((await call("DELETE", "/bookings/nope")).status, 404);
  assert.equal((await call("POST", "/bookings/nope/confirm")).status, 404);
});

test("waiting list is served in order and skips what does not fit", async () => {
  const a = (await book(300, 303)).body;
  const b = (await book(303, 305)).body;
  const big = (await book(301, 305, { waitlist: true })).body;
  const first = (await book(300, 302, { waitlist: true })).body;
  const second = (await book(301, 303, { waitlist: true })).body;
  const third = (await book(302, 303, { waitlist: true })).body;
  assert.equal((await call("POST", `/bookings/${big.id}/confirm`)).status, 409);
  await call("DELETE", `/bookings/${a.id}`);
  const states = async () => (await Promise.all([big, first, second, third].map((x) => get(x.id)))).map((x) => x.status);
  assert.deepEqual(await states(), ["waiting", "confirmed", "waiting", "confirmed"]);
  await call("DELETE", `/bookings/${b.id}`);
  await call("DELETE", `/bookings/${first.id}`);
  assert.deepEqual(await states(), ["waiting", "cancelled", "waiting", "confirmed"]);
  await call("DELETE", `/bookings/${third.id}`);
  assert.deepEqual(await states(), ["confirmed", "cancelled", "waiting", "cancelled"]);
});

test("holds confirm, expire, and hand over to the waiting list", async () => {
  const kept = (await book(400, 401, { hold: true })).body;
  const lost = (await book(401, 403, { hold: true })).body;
  assert.equal(kept.status, "held");
  assert.match(kept.holdExpiresAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  const waiting = (await book(402, 403, { waitlist: true })).body;
  const confirmed = await call("POST", `/bookings/${kept.id}/confirm`);
  assert.equal(confirmed.body.status, "confirmed");
  assert.equal(confirmed.body.holdExpiresAt, null);
  assert.equal((await call("POST", `/bookings/${kept.id}/confirm`)).status, 200);
  await sleep(Date.parse(lost.holdExpiresAt) - Date.now() + 2);
  assert.equal((await book(402, 403)).status, 409);
  assert.equal((await get(waiting.id)).status, "confirmed");
  const gone = await get(lost.id);
  assert.equal(gone.status, "expired");
  assert.equal(gone.holdExpiresAt, null);
  assert.equal((await call("POST", `/bookings/${lost.id}/confirm`)).status, 409);
  assert.equal((await call("DELETE", `/bookings/${lost.id}`)).status, 409);
  assert.equal((await book(401, 402)).status, 201);
});

test("staggered expiries while the app is down replay in order", async () => {
  const h1 = (await book(501, 502, { hold: true })).body;
  await sleep(300);
  const h2 = (await book(500, 501, { hold: true })).body;
  const both = (await book(500, 502, { waitlist: true })).body; // oldest, but only fits after both expire
  const early = (await book(501, 502, { waitlist: true })).body; // fits as soon as h1 expires
  await stop();
  await sleep(2100);
  await start();
  const list = (await call("GET", "/bookings")).body.bookings;
  const status = (x) => list.find((b) => b.id === x.id).status;
  assert.deepEqual([h1, h2, both, early].map(status), ["expired", "expired", "waiting", "confirmed"]);
});

test("a race for the same night has one winner, and nothing is lost on a crash", async () => {
  const results = await Promise.all(
    Array.from({ length: 80 }, (_, i) => book(600 + (i % 3), 603, { waitlist: i % 2 === 1, hold: false }, `G${i}`)),
  );
  const before = (await call("GET", "/bookings")).body.bookings;
  const live = before.filter((b) => ["held", "confirmed"].includes(b.status));
  const nights = live.flatMap((b) => {
    const out = [];
    for (let t = Date.parse(b.checkIn); t < Date.parse(b.checkOut); t += 86400000) out.push(t);
    return out;
  });
  assert.equal(new Set(nights).size, nights.length);
  assert.ok(results.every((r) => [201, 409].includes(r.status)));
  await stop();
  await start();
  assert.deepEqual((await call("GET", "/bookings")).body.bookings, before);
});
