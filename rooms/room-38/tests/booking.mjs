// Run against the production build with a disposable database, including a cold restart.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

const dir = await mkdtemp(process.cwd() + "/.test-bookings-");
const socket = createServer().listen(0, "127.0.0.1");
await once(socket, "listening");
const port = socket.address().port;
await new Promise((resolve) => socket.close(resolve));
const root = "http://127.0.0.1:" + port + "/api/";
let server;
async function start() {
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1"], {
    env: { ...process.env, PORT: String(port), DATA_DIR: dir, HOLD_SECONDS: "2" },
    stdio: "inherit",
  });
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error("Server failed");
    if (await fetch(root.slice(0, -4)).catch(() => null)) return;
    await delay(100);
  }
  throw Error("Server did not start");
}
async function stop() {
  if (server?.exitCode === null && !server.killed) {
    server.kill("SIGTERM");
    await once(server, "exit");
  }
}
const date = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const dates = (a, b) => ({ checkIn: date(a), checkOut: date(b) });
const stay = (a, b, extra) => ({ guestName: "  R. Frost  ", ...dates(a, b), ...extra });
async function request(path, method = "GET", body, status = 200) {
  const res = await fetch(root + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (status) assert.equal(res.status, status, path + " " + JSON.stringify(data));
  if (res.status >= 400) assert.ok(data.error);
  return data;
}
const create = (body, status = 201) => request("bookings", "POST", body, status);
const item = (booking, ...args) => request("bookings/" + booking.id, ...args);
const cancel = (booking) => item(booking, "DELETE");
const confirm = (booking, status) =>
  request("bookings/" + booking.id + "/confirm", "POST", undefined, status);
const list = async () => (await request("bookings")).bookings;
const free = async (a, b) =>
  (await request("availability?from=" + date(a) + "&to=" + date(b))).nights.map((n) => n.available);
try {
  await start();
  const { pricePerNight: price } = await request("room");
  assert.ok(price > 0);
  assert.deepEqual(await list(), []);
  for (const bad of [
    null,
    [],
    {},
    stay(-1, 1),
    stay(0, 31),
    stay(1, 1),
    stay(2, 1),
    ...[
      { guestName: "  " },
      { guestName: 0 },
      { guestName: "a".repeat(101) },
      { checkOut: "2030-02-30" },
      { checkIn: 123 },
      { hold: null },
      { waitlist: 1 },
      { hold: true, waitlist: true },
    ].map((x) => stay(0, 1, x)),
  ])
    await create(bad, 400);
  await request("availability?from=oops", "GET", undefined, 400);
  await item({ id: "unknown" }, "GET", undefined, 404);
  await item({ id: "unknown" }, "DELETE", undefined, 404);
  await item({ id: "unknown" }, "PATCH", dates(2, 3), 404);
  await confirm({ id: "unknown" }, 404);
  const malformed = await fetch(root + "bookings", {
    method: "POST",
    body: "{",
    headers: { "Content-Type": "application/json" },
  });
  assert.equal(malformed.status, 400);
  assert.ok((await malformed.json()).error);
  const one = await create(stay(1, 3, { pricePerNight: 0, totalPrice: 3 }));
  assert.equal(one.totalPrice, price * 2);
  assert.equal(one.guestName, "R. Frost");
  const two = await create(stay(3, 5, { hold: true }));
  assert.deepEqual(await free(0, 6), [true, false, false, false, false, true]);
  const booked = await confirm(two);
  assert.equal(booked.holdExpiresAt, null);
  assert.deepEqual(await confirm(two), booked);
  await item(one, "PATCH", dates(2, 4), 409);
  assert.deepEqual(await item(one), one);
  const queue = await create(stay(1, 2, { waitlist: true }));
  await confirm(queue, 409);
  const moved = await item(one, "PATCH", dates(2, 3));
  assert.equal(moved.totalPrice, price);
  assert.equal((await item(queue)).status, "confirmed");
  assert.equal((await cancel(queue)).refundAmount, 0);
  const cancelled = await cancel(moved);
  assert.equal(cancelled.refundAmount, Math.floor(price / 2));
  assert.deepEqual(await cancel(one), cancelled);
  const race = await Promise.all(
    Array.from({ length: 40 }, (_, i) => create(stay(10, 13, { guestName: "guest " + i }), 0)),
  );
  const winners = race.filter((b) => b.id);
  assert.equal(winners.length, 1);
  const wait1 = await create(stay(11, 13, { waitlist: true }));
  const wait2 = await create(stay(11, 13, { waitlist: true }));
  assert.equal((await cancel(winners[0])).refundAmount, price * 3);
  assert.equal((await item(wait1)).status, "confirmed");
  assert.equal((await item(wait2)).status, "waiting");
  await cancel(wait2);
  const fullMonth = await create(stay(31, 61, { guestName: "a".repeat(100), waitlist: true }));
  assert.equal(fullMonth.status, "confirmed");
  assert.equal(fullMonth.totalPrice, price * 30);
  assert.equal((await cancel(fullMonth)).refundAmount, price * 30);
  await confirm(fullMonth, 409);
  await item(fullMonth, "PATCH", dates(41, 43), 409);
  const temporary = await create(stay(40, 45, { hold: true }));
  await item(temporary, "PATCH", dates(42, 47), 409);
  await item(temporary, "PATCH", { checkIn: date(41) }, 400);
  const early = await create(stay(40, 42, { waitlist: true }));
  const late = await create(stay(42, 45, { waitlist: true }));
  assert.equal((await cancel(temporary)).refundAmount, 0);
  assert.equal((await item(early)).status, "confirmed");
  assert.equal((await item(late)).status, "confirmed");
  assert.equal(
    (await item(early, "PATCH", { ...dates(39, 42), totalPrice: 1, guestName: "X" })).totalPrice,
    3 * price,
  );
  assert.equal((await item(early)).guestName, early.guestName);
  const hold1 = await create(stay(20, 21, { hold: true }));
  await delay(140);
  const hold2 = await create(stay(21, 22, { hold: true }));
  const long = await create(stay(20, 22, { waitlist: true }));
  const short = await create(stay(20, 21, { waitlist: true }));
  const before = await list();
  assert.ok(Date.parse(hold1.holdExpiresAt) < Date.parse(hold2.holdExpiresAt));
  assert.equal(hold1.status, "held");
  assert.equal(before.at(-1).id, short.id);
  await stop();
  await delay(Math.max(0, Date.parse(hold2.holdExpiresAt) - Date.now() + 10));
  await start();
  await create(stay(20, 21), 409);
  assert.deepEqual(
    (await list()).map((b) => b.id),
    before.map((b) => b.id),
  );
  assert.equal((await item(hold1)).status, "expired");
  await confirm(hold2, 409);
  await item(hold2, "DELETE", undefined, 409);
  assert.equal((await item(long)).status, "waiting");
  assert.equal((await item(short)).status, "confirmed");
  assert.deepEqual(await free(20, 22), [false, true]);
  await cancel(short);
  assert.equal((await item(long)).status, "confirmed");
  console.log(
    "Passed validation, pricing, refunds, transitions, 40 simultaneous requests, FIFO and expiry replay after restart.",
  );
} finally {
  await stop();
  await rm(dir, { recursive: true, force: true });
}
