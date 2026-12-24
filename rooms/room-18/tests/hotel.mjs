// Run after npm run build. Only touches a throwaway DATA_DIR in this project.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { resolve } from "node:path";
import { createServer } from "node:net";

const listener = createServer().listen(0, "127.0.0.1");
await once(listener, "listening");
const port = listener.address().port;
listener.close();
const directory = await mkdtemp(resolve(".test-data-"));
let child;
const api = "http://127.0.0.1:" + port + "/api/";
async function start() {
  child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1"], {
    env: { ...process.env, DATA_DIR: directory, PORT: String(port), HOLD_SECONDS: "2" },
    stdio: "inherit",
  });
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw Error("Server failed");
    try {
      if ((await fetch(api + "room")).ok) return;
    } catch {}
    await delay(100);
  }
  throw Error("Server not ready");
}
async function stop() {
  if (child?.exitCode === null) {
    child.kill("SIGTERM");
    await once(child, "exit");
  }
}
const date = (i) => new Date(Date.now() + 86400000 * i).toISOString().slice(0, 10);
const stay = (a, b) => ({ checkIn: date(a), checkOut: date(b) });
async function request(route, status = 200, method = "GET", data) {
  const res = await fetch(api + route, {
    method,
    headers: { "content-type": "application/json" },
    body: typeof data === "string" ? data : JSON.stringify(data),
  });
  const value = await res.json();
  assert.equal(res.status, status, route + " returned " + JSON.stringify(value));
  if (status >= 400) assert.equal(typeof value.error, "string");
  return value;
}
const book = (a, b, options = {}, code = 201) =>
  request("bookings", code, "POST", { guestName: "  Lua  ", ...stay(a, b), ...options });
const entry = (b) => "bookings/" + b.id;
const cancel = (b) => request(entry(b), 200, "DELETE");
const change = (b, a, c, status = 200) => request(entry(b), status, "PATCH", stay(a, c));
const confirm = (b, status = 200) => request(entry(b) + "/confirm", status, "POST");
const read = (b) => request(entry(b));
try {
  await start();
  const { pricePerNight: price } = await request("room");
  assert.deepEqual(await request("bookings"), { bookings: [] });
  for (const body of [null, [], {}, "malformed"]) await request("bookings", 400, "POST", body);
  for (const options of [
    { hold: "true" },
    { waitlist: null },
    { hold: true, waitlist: true },
    { guestName: 3 },
    { guestName: "   " },
    { guestName: "a".repeat(101) },
    { checkIn: "2031-02-29" },
    { checkOut: "2028-1-1" },
  ])
    await book(1, 3, options, 400);
  for (const [a, b] of [
    [-1, 3],
    [1, 1],
    [2, 1],
    [1, 32],
  ])
    await book(a, b, {}, 400);
  await request("availability?from=2029-02-30&to=2029-03-05", 400);
  await request("bookings/x", 404);
  await request("bookings/x/confirm", 404, "POST");
  const first = await book(8, 11, { totalPrice: 1, pricePerNight: 1, status: "cancelled" });
  assert.equal(first.guestName, "Lua");
  assert.equal(first.totalPrice, 3 * price);
  assert.equal(first.status, "confirmed");
  assert.deepEqual(await confirm(first), first);
  const next = await book(11, 12);
  await book(10, 13, {}, 409);
  const availability = await request("availability?from=" + date(7) + "&to=" + date(13));
  assert.deepEqual(
    availability.nights.map((n) => n.available),
    [true, false, false, false, false, true],
  );
  const waiting = await book(8, 9, { waitlist: true });
  assert.equal(waiting.status, "waiting");
  await confirm(waiting, 409);
  await change(waiting, 13, 14, 409);
  await change(first, 9, 12, 409);
  assert.deepEqual(await read(first), first);
  const updated = await change(first, 9, 11);
  assert.equal(updated.totalPrice, price * 2);
  assert.equal((await read(waiting)).status, "confirmed");
  assert.equal((await cancel(updated)).refundAmount, price * 2);
  await confirm(updated, 409);
  await cancel(next);
  for (const lead of [0, 1, 2, 6, 7]) {
    const b = await book(lead, lead + 1, { waitlist: true });
    const cancelled = await cancel(b);
    assert.equal(cancelled.refundAmount, lead >= 7 ? price : lead >= 2 ? Math.floor(price / 2) : 0);
    assert.deepEqual(await cancel(b), cancelled);
  }
  const hold = await book(21, 51, { hold: true });
  assert.equal(hold.status, "held");
  assert.equal((await confirm(hold)).holdExpiresAt, null);
  const queued = await book(21, 51, { waitlist: true });
  assert.equal((await cancel(queued)).refundAmount, 0);
  const races = await Promise.all(
    Array.from({ length: 60 }, () =>
      fetch(api + "bookings", {
        method: "POST",
        body: JSON.stringify({ guestName: "Ray", ...stay(55, 58) }),
      }),
    ),
  );
  assert.equal(races.filter((r) => r.status === 201).length, 1);
  assert.equal(races.filter((r) => r.status === 409).length, 59);
  const a = await book(60, 61, { hold: true });
  await delay(50);
  const b = await book(61, 62, { hold: true });
  const both = await book(60, 62, { waitlist: true });
  const left = await book(60, 61, { waitlist: true });
  const right = await book(61, 62, { waitlist: true });
  const later = await book(61, 62, { waitlist: true });
  assert.ok(b.holdExpiresAt > a.holdExpiresAt);
  const before = (await request("bookings")).bookings;
  await stop();
  await delay(2100);
  await start();
  const after = (await request("bookings")).bookings;
  assert.deepEqual(
    before.map((b) => b.id),
    after.map((b) => b.id),
  );
  assert.equal((await read(a)).status, "expired");
  assert.equal((await read(a)).holdExpiresAt, null);
  await confirm(a, 409);
  await request(entry(a), 409, "DELETE");
  assert.deepEqual(await Promise.all([both, left, right, later].map(async (b) => (await read(b)).status)), [
    "waiting",
    "confirmed",
    "confirmed",
    "waiting",
  ]);
  await cancel(left);
  await cancel(right);
  assert.equal((await read(both)).status, "confirmed");
  assert.equal((await read(later)).status, "waiting");
  const pending = await book(78, 83, { hold: true });
  const group = await Promise.all(
    Array.from({ length: 12 }, (_, i) => book(78, 83, { guestName: "Guest " + i, waitlist: true })),
  );
  const order = (await request("bookings")).bookings.filter((b) => group.some((g) => g.id === b.id));
  assert.equal((await cancel(pending)).refundAmount, 0);
  for (const expected of order) {
    assert.equal((await read(expected)).status, "confirmed");
    await cancel(expected);
  }
  const temp = await book(91, 94, { hold: true });
  const firstInLine = await book(92, 93, { waitlist: true });
  await delay(2100);
  await book(92, 93, {}, 409);
  assert.equal((await read(temp)).status, "expired");
  assert.equal((await read(firstInLine)).status, "confirmed");
  assert.equal((await book(91, 92)).status, "confirmed");
  assert.equal((await book(93, 94)).status, "confirmed");
  const leap = await request("availability?from=2028-02-28&to=2028-03-01");
  assert.deepEqual(
    leap.nights.map((n) => n.date),
    ["2028-02-28", "2028-02-29"],
  );
  await request(entry(firstInLine), 400, "PATCH", { checkIn: date(88) });
  await request(entry(firstInLine), 400, "PATCH", { ...stay(88, 89), checkIn: "2030-02-29" });
  assert.equal((await read(firstInLine)).checkIn, date(92));
  console.log("Hotel API checks passed");
} finally {
  await stop();
  await rm(directory, { recursive: true, force: true });
}
