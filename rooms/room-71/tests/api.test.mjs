// Run after `npm run build`:  node --test tests/api.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";

const PORT = 3971;
const DIR = ".test-data";
const BASE = `http://127.0.0.1:${PORT}`;
let server;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function start() {
  server = spawn("node_modules/.bin/next", ["start"], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: DIR, HOLD_SECONDS: "2" },
    stdio: "ignore",
  });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(BASE + "/api/room")).ok) return;
    } catch {}
    await sleep(100);
  }
  throw new Error("server did not start");
}
async function stop() {
  const done = new Promise((r) => server.once("exit", r));
  server.kill("SIGKILL"); // as rude as a power cut
  await done;
}
before(async () => {
  rmSync(DIR, { recursive: true, force: true });
  await start();
});
after(async () => {
  await stop();
  rmSync(DIR, { recursive: true, force: true });
});

async function call(method, path, body, raw) {
  const res = await fetch(BASE + path, { method, body: raw ?? (body && JSON.stringify(body)) });
  return { status: res.status, body: await res.json() };
}
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const book = (a, b, extra = {}) => call("POST", "/api/bookings", { guestName: "Ada", checkIn: day(a), checkOut: day(b), ...extra });
const status = async (b) => (await call("GET", `/api/bookings/${b.body.id}`)).body.status;

test("room and availability", async () => {
  const room = (await call("GET", "/api/room")).body;
  assert.ok(room.name && room.description && room.pricePerNight > 0);
  const a = await call("GET", `/api/availability?from=${day(1)}&to=${day(4)}`);
  assert.deepEqual(a.body.nights, [1, 2, 3].map((n) => ({ date: day(n), available: true })));
});

test("invalid requests are refused with a message", async () => {
  const good = { guestName: "Ada", checkIn: day(5), checkOut: day(6) };
  const bad = [
    {}, [], "text", { ...good, guestName: "   " }, { ...good, guestName: "x".repeat(101) }, { ...good, guestName: 4 },
    { ...good, checkIn: "2027-02-30" }, { ...good, checkIn: day(-1) }, { ...good, checkOut: day(5) },
    { ...good, checkOut: day(36) }, { ...good, hold: true, waitlist: true }, { ...good, hold: "yes" },
  ];
  for (const b of bad) {
    const r = await call("POST", "/api/bookings", b);
    assert.equal(r.status, 400, JSON.stringify(b));
    assert.equal(typeof r.body.error, "string");
  }
  assert.equal((await call("POST", "/api/bookings", null, "{oops")).status, 400);
  assert.equal((await call("GET", "/api/availability?from=nope&to=2027-01-01")).status, 400);
  assert.equal((await call("GET", "/api/bookings/nobody")).status, 404);
  assert.equal((await call("DELETE", "/api/bookings/nobody")).status, 404);
  assert.equal((await call("POST", "/api/bookings/nobody/confirm")).status, 404);
  assert.equal((await call("PATCH", "/api/bookings/nobody", good)).status, 404);
});

test("one guest per night, check-out day is free, price is the hotel's", async () => {
  const a = await book(10, 13, { totalPrice: 1, guestName: "  Ada  " });
  assert.equal(a.status, 201);
  assert.equal(a.body.guestName, "Ada");
  assert.equal(a.body.totalPrice, 3 * 24000);
  assert.equal(a.body.holdExpiresAt, null);
  assert.equal((await book(12, 14)).status, 409);
  assert.equal((await book(13, 14)).status, 201);
  assert.equal((await book(9, 10)).status, 201);
});

test("refunds follow the table", async () => {
  for (const [start, share] of [[0, 0], [1, 0], [2, 0.5], [6, 0.5], [7, 1]]) {
    const b = await book(start, start + 1);
    assert.equal(b.status, 201, "day " + start);
    const c = await call("DELETE", `/api/bookings/${b.body.id}`);
    assert.equal(c.body.refundAmount, b.body.totalPrice * share, "day " + start);
    assert.deepEqual((await call("DELETE", `/api/bookings/${b.body.id}`)).body, c.body);
  }
});

test("moving a booking", async () => {
  const a = await book(20, 23);
  const other = await book(25, 27);
  const clash = await call("PATCH", `/api/bookings/${a.body.id}`, { checkIn: day(24), checkOut: day(26) });
  assert.equal(clash.status, 409);
  assert.deepEqual((await call("GET", `/api/bookings/${a.body.id}`)).body, a.body);
  const moved = await call("PATCH", `/api/bookings/${a.body.id}`, { checkIn: day(21), checkOut: day(25) });
  assert.equal(moved.status, 200);
  assert.equal(moved.body.id, a.body.id);
  assert.equal(moved.body.totalPrice, 4 * 24000);
  assert.equal((await call("PATCH", `/api/bookings/${a.body.id}`, { checkIn: day(21) })).status, 400);
  await call("DELETE", `/api/bookings/${other.body.id}`);
  assert.equal((await call("PATCH", `/api/bookings/${other.body.id}`, { checkIn: day(40), checkOut: day(41) })).status, 409);
});

test("waiting list is served in order, skipping those who do not fit", async () => {
  const owner = await book(50, 55);
  const big = await book(50, 58, { waitlist: true });
  const first = await book(50, 52, { waitlist: true });
  const second = await book(51, 53, { waitlist: true });
  const third = await book(52, 55, { waitlist: true });
  const blocker = await book(56, 57);
  for (const w of [big, first, second, third]) assert.equal(w.body.status, "waiting");
  assert.equal((await call("POST", `/api/bookings/${first.body.id}/confirm`)).status, 409);
  await call("DELETE", `/api/bookings/${owner.body.id}`);
  assert.deepEqual(await Promise.all([big, first, second, third].map(status)), ["waiting", "confirmed", "waiting", "confirmed"]);
  assert.equal(blocker.status, 201);
});

test("moving away frees nights for the waiting list", async () => {
  const a = await book(60, 62);
  const w = await book(60, 62, { waitlist: true });
  await call("PATCH", `/api/bookings/${a.body.id}`, { checkIn: day(63), checkOut: day(65) });
  assert.equal(await status(w), "confirmed");
});

test("holds: confirm, expire, and serve the waiting list", async () => {
  const kept = await book(70, 71, { hold: true });
  assert.equal(kept.body.status, "held");
  assert.ok(Date.parse(kept.body.holdExpiresAt) > Date.now());
  assert.equal((await call("POST", `/api/bookings/${kept.body.id}/confirm`)).body.status, "confirmed");
  assert.equal((await call("POST", `/api/bookings/${kept.body.id}/confirm`)).status, 200);

  const hold = await book(72, 74, { hold: true });
  const w = await book(72, 74, { waitlist: true });
  await sleep(2300);
  assert.equal((await book(72, 73)).status, 409, "the waiting guest comes before a new one");
  assert.equal(await status(hold), "expired");
  assert.equal(await status(w), "confirmed");
  assert.equal((await call("POST", `/api/bookings/${hold.body.id}/confirm`)).status, 409);
  assert.equal((await call("DELETE", `/api/bookings/${hold.body.id}`)).status, 409);
});

test("expiries while the app is off are replayed in time order, and nothing is lost", async () => {
  // A holds nights 80-81, B holds 81-82 a little later. W1 wants 80-82 (needs both),
  // W2 wants only 80. At A's expiry only W2 fits, so it must win even though W1 is older.
  await book(80, 81, { hold: true });
  await sleep(600);
  await book(81, 82, { hold: true });
  const w1 = await book(80, 82, { waitlist: true });
  const w2 = await book(80, 81, { waitlist: true });
  const before = (await call("GET", "/api/bookings")).body.bookings;
  await stop();
  await sleep(2500);
  await start();
  assert.equal(await status(w2), "confirmed");
  assert.equal(await status(w1), "waiting");
  const after = (await call("GET", "/api/bookings")).body.bookings;
  assert.deepEqual(after.map((b) => b.id), before.map((b) => b.id));
});

test("many guests at once: exactly one wins each night", async () => {
  const results = await Promise.all(Array.from({ length: 60 }, (_, i) => book(100 + (i % 3), 103 + (i % 3))));
  assert.equal(results.filter((r) => r.status === 201).length, 1);
  assert.equal(results.filter((r) => r.status === 409).length, 59);
});
