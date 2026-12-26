// End-to-end tests of the booking API. Run after `npm run build`: npm test
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const PORT = 4700 + Math.floor(Math.random() * 200);
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = path.join(mkdtempSync(path.join(tmpdir(), "room72-")), "nested", "data");
const HOLD = 3;
let server;

const start = async () => {
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start"], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR, HOLD_SECONDS: String(HOLD) },
    stdio: "ignore",
  });
  for (let i = 0; i < 100; i++) {
    try { await fetch(`${BASE}/api/room`); return; } catch { await sleep(150); }
  }
  throw new Error("server did not start");
};
const stop = () => new Promise((done) => { server.once("exit", done); server.kill("SIGKILL"); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

async function api(method, url, body) {
  const res = await fetch(BASE + url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}
const book = (from, to, extra = {}, guestName = "Ada Lovelace") =>
  api("POST", "/api/bookings", { guestName, checkIn: day(from), checkOut: day(to), ...extra });
const get = async (id) => (await api("GET", `/api/bookings/${id}`)).body;

before(start);
after(async () => { await stop(); rmSync(path.dirname(path.dirname(DATA_DIR)), { recursive: true, force: true }); });

test("room details and an empty start", async () => {
  const room = await api("GET", "/api/room");
  assert.equal(room.status, 200);
  assert.ok(room.body.pricePerNight > 0 && room.body.name && room.body.description);
  assert.deepEqual((await api("GET", "/api/bookings")).body, { bookings: [] });
});

test("invalid requests get 400 with a message", async () => {
  const bad = [
    "not json", "[]", "null", {},
    { guestName: "  ", checkIn: day(1), checkOut: day(2) },
    { guestName: "x".repeat(101), checkIn: day(1), checkOut: day(2) },
    { guestName: 7, checkIn: day(1), checkOut: day(2) },
    { guestName: "A", checkIn: "2027-02-30", checkOut: "2027-03-02" },
    { guestName: "A", checkIn: "2027-3-1", checkOut: "2027-03-02" },
    { guestName: "A", checkIn: day(-1), checkOut: day(2) },
    { guestName: "A", checkIn: day(2), checkOut: day(2) },
    { guestName: "A", checkIn: day(2), checkOut: day(33) },
    { guestName: "A", checkIn: day(2), checkOut: day(3), hold: true, waitlist: true },
    { guestName: "A", checkIn: day(2), checkOut: day(3), hold: "yes" },
  ];
  for (const body of bad) {
    const res = await api("POST", "/api/bookings", body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal(typeof res.body.error, "string");
  }
  for (const q of ["", "?from=2027-01-01", "?from=2027-01-05&to=2027-01-01", "?from=x&to=y"]) {
    assert.equal((await api("GET", "/api/availability" + q)).status, 400, q);
  }
  assert.equal((await api("GET", "/api/bookings")).body.bookings.length, 0);
  for (const [m, u] of [["GET", "/api/bookings/nope"], ["POST", "/api/bookings/nope/confirm"], ["DELETE", "/api/bookings/nope"]]) {
    assert.equal((await api(m, u)).status, 404);
  }
  assert.equal((await api("PATCH", "/api/bookings/nope", { checkIn: day(1), checkOut: day(2) })).status, 404);
});

test("book, check-out day is free, availability, price, trimming", async () => {
  const a = await book(10, 13, { totalPrice: 1, pricePerNight: 1 }, "  Ada  ");
  assert.equal(a.status, 201);
  assert.equal(a.body.guestName, "Ada");
  assert.equal(a.body.totalPrice, 3 * 36000);
  assert.equal(a.body.status, "confirmed");
  assert.equal(a.body.holdExpiresAt, null);
  assert.equal(a.body.refundAmount, 0);
  assert.equal((await book(12, 14)).status, 409);
  assert.equal((await book(13, 14)).status, 201);
  assert.equal((await book(9, 10)).status, 201);
  const { nights } = (await api("GET", `/api/availability?from=${day(8)}&to=${day(15)}`)).body;
  assert.deepEqual(nights.map((n) => n.available), [true, false, false, false, false, false, true]);
  assert.equal(nights[0].date, day(8));
});

test("forty guests want the same night: exactly one gets it", async () => {
  const results = await Promise.all(Array.from({ length: 40 }, () => book(20, 21)));
  assert.equal(results.filter((r) => r.status === 201).length, 1);
  assert.equal(results.filter((r) => r.status === 409).length, 39);
});

test("move: overlap own nights, conflicts leave it unchanged, waiting list is served", async () => {
  const a = (await book(30, 33)).body;
  const b = (await book(34, 36)).body;
  const clash = await api("PATCH", `/api/bookings/${a.id}`, { checkIn: day(33), checkOut: day(35) });
  assert.equal(clash.status, 409);
  assert.deepEqual(await get(a.id), a);
  assert.equal((await api("PATCH", `/api/bookings/${a.id}`, { checkIn: day(-3), checkOut: day(1) })).status, 400);
  const w = (await book(30, 31, { waitlist: true })).body;
  assert.equal(w.status, "waiting");
  const moved = await api("PATCH", `/api/bookings/${a.id}`, { checkIn: day(31), checkOut: day(34) });
  assert.equal(moved.status, 200);
  assert.equal(moved.body.id, a.id);
  assert.equal(moved.body.totalPrice, 3 * 36000);
  assert.equal((await get(w.id)).status, "confirmed");
  assert.equal((await get(b.id)).status, "confirmed");
});

test("waiting list order: skip what does not fit, keep its place", async () => {
  const a = (await book(40, 42)).body;
  const b = (await book(42, 44)).body;
  const big = (await book(40, 44, { waitlist: true }, "big")).body;
  const first = (await book(40, 41, { waitlist: true }, "first")).body;
  const second = (await book(40, 42, { waitlist: true }, "second")).body;
  await api("DELETE", `/api/bookings/${a.id}`);
  assert.equal((await get(big.id)).status, "waiting");
  assert.equal((await get(first.id)).status, "confirmed");
  assert.equal((await get(second.id)).status, "waiting");
  assert.equal((await api("POST", `/api/bookings/${big.id}/confirm`)).status, 409);
  await api("DELETE", `/api/bookings/${first.id}`);
  assert.equal((await get(second.id)).status, "confirmed");
  await api("DELETE", `/api/bookings/${second.id}`);
  await api("DELETE", `/api/bookings/${b.id}`);
  assert.equal((await get(big.id)).status, "confirmed");
  assert.equal((await book(46, 47, { waitlist: true })).body.status, "confirmed");
});

test("refunds, cancel twice, cancel a waiting place", async () => {
  for (const [from, share] of [[60, 1], [7, 1], [6, 0.5], [2, 0.5], [1, 0], [0, 0]]) {
    await Promise.all((await api("GET", "/api/bookings")).body.bookings
      .filter((x) => x.status === "confirmed" && x.checkIn <= day(from) && x.checkOut > day(from))
      .map((x) => api("DELETE", `/api/bookings/${x.id}`)));
    const a = (await book(from, from + 1)).body;
    const c = await api("DELETE", `/api/bookings/${a.id}`);
    assert.equal(c.body.refundAmount, 36000 * share, `days ${from}`);
    assert.deepEqual((await api("DELETE", `/api/bookings/${a.id}`)).body, c.body);
    assert.equal((await api("POST", `/api/bookings/${a.id}/confirm`)).status, 409);
    assert.equal((await api("PATCH", `/api/bookings/${a.id}`, { checkIn: day(70), checkOut: day(71) })).status, 409);
  }
  await book(65, 66);
  const w = (await book(65, 66, { waitlist: true })).body;
  const c = await api("DELETE", `/api/bookings/${w.id}`);
  assert.equal(c.body.status, "cancelled");
  assert.equal(c.body.refundAmount, 0);
});

test("holds: confirm, expire, hand over to the waiting list", async () => {
  const kept = (await book(80, 81, { hold: true })).body;
  assert.equal(kept.status, "held");
  assert.ok(Math.abs(Date.parse(kept.holdExpiresAt) - Date.now() - HOLD * 1000) < 1500);
  assert.equal((await book(80, 81)).status, 409);
  const confirmed = await api("POST", `/api/bookings/${kept.id}/confirm`);
  assert.equal(confirmed.body.status, "confirmed");
  assert.equal(confirmed.body.holdExpiresAt, null);
  assert.equal((await api("POST", `/api/bookings/${kept.id}/confirm`)).status, 200);

  const lapse = (await book(82, 83, { hold: true })).body;
  const w = (await book(82, 83, { waitlist: true })).body;
  await sleep(HOLD * 1000 + 300);
  assert.equal((await book(82, 83)).status, 409, "the waiting guest comes first");
  assert.equal((await get(w.id)).status, "confirmed");
  assert.equal((await get(lapse.id)).status, "expired");
  assert.equal((await get(lapse.id)).holdExpiresAt, null);
  assert.equal((await api("POST", `/api/bookings/${lapse.id}/confirm`)).status, 409);
  assert.equal((await api("DELETE", `/api/bookings/${lapse.id}`)).status, 409);
});

test("restart keeps everything; holds expire in order while the app is off", async () => {
  // Hold A (nights 90-92) ends before hold B (nights 92-94). The guest who wants 90-94
  // is older than the one who wants 90-92, but only the younger one fits when A ends.
  const a = (await book(90, 92, { hold: true })).body;
  await sleep(700);
  const b = (await book(92, 94, { hold: true })).body;
  const wide = (await book(90, 94, { waitlist: true }, "wide")).body;
  const narrow = (await book(90, 92, { waitlist: true }, "narrow")).body;
  const before = (await api("GET", "/api/bookings")).body.bookings.length;
  await stop();
  await sleep(HOLD * 1000 + 300);
  await start();
  const all = (await api("GET", "/api/bookings")).body.bookings;
  assert.equal(all.length, before);
  const status = (x) => all.find((y) => y.id === x.id).status;
  assert.deepEqual([status(a), status(b), status(narrow), status(wide)], ["expired", "expired", "confirmed", "waiting"]);
});

test("a waiting booking whose check-in has passed is never confirmed", async () => {
  const a = (await book(95, 96)).body;
  const w = (await book(95, 96, { waitlist: true })).body;
  const db = new DatabaseSync(path.join(DATA_DIR, "hotel.db"));
  db.prepare("UPDATE bookings SET check_in = ?, check_out = ? WHERE id IN (?, ?)").run(day(-2), day(-1), a.id, w.id);
  db.close();
  await api("DELETE", `/api/bookings/${a.id}`);
  assert.equal((await get(w.id)).status, "waiting");
});
