import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

mkdirSync(".test-runs", { recursive: true });
const data = mkdtempSync(resolve(".test-runs/db-"));
async function freePort() {
  const listener = createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  const port = String(listener.address().port);
  listener.close();
  return port;
}
const port = await freePort();
const endpoint = (port) => "http://127.0.0.1:" + port + "/api/";
const base = endpoint(port);
const servers = new Map();
async function start(seconds = 600, listen = port) {
  const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1"], {
    stdio: "inherit",
    env: { ...process.env, PORT: listen, HOLD_SECONDS: String(seconds), DATA_DIR: data },
  });
  servers.set(listen, server);
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error("Server exited");
    if (
      await fetch(endpoint(listen) + "room")
        .then((r) => r.ok)
        .catch(() => false)
    )
      return;
    await delay(100);
  }
  throw Error("Server timed out");
}
async function stop(listen = port) {
  const server = servers.get(listen);
  servers.delete(listen);
  if (server.exitCode === null && !server.signalCode) {
    server.kill();
    await once(server, "exit");
  }
}
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const dates = (n, m) => ({ checkIn: day(n), checkOut: day(m) });
async function request(url, status = 200, method = "GET", body, server = base) {
  const res = await fetch(server + url, {
    method,
    body: method === "GET" ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
  const result = await res.json();
  if (status) assert.equal(res.status, status, method + " " + url + " " + JSON.stringify(result));
  else assert.ok([201, 409].includes(res.status));
  if (!res.ok) assert.ok(result.error);
  return result;
}
const create = (a, b, options = {}, status = 201) =>
  request("bookings", status, "POST", { guestName: "  Kai  ", ...dates(a, b), ...options });
const at = (b) => "bookings/" + b.id;
const cancel = (b, status) => request(at(b), status, "DELETE");
const move = (b, a, d, status) => request(at(b), status, "PATCH", dates(a, d));
const confirm = (b, status) => request(at(b) + "/confirm", status, "POST");
const availability = (a, b) => request("availability?from=" + day(a) + "&to=" + day(b));
try {
  await start();
  const { pricePerNight: price } = await request("room");
  assert.ok(Number.isInteger(price) && price > 0);
  assert.deepEqual(await request("bookings"), { bookings: [] });
  for (const offset of [0, 1, 2, 6, 7]) {
    const b = await create(offset, offset + 1, { totalPrice: 0, pricePerNight: 1, status: "cancelled", id: "test" });
    assert.equal(b.guestName, "Kai");
    assert.equal(b.totalPrice, price);
    assert.deepEqual(await confirm(b), b);
    const cancelled = await cancel(b);
    assert.equal(cancelled.refundAmount, offset < 2 ? 0 : offset < 7 ? Math.floor(price / 2) : price);
    assert.deepEqual(await cancel(b), cancelled);
    await confirm(b, 409);
    await move(b, 3, 4, 409);
  }
  for (const b of [
    { guestName: " " },
    { guestName: 123 },
    { guestName: "a".repeat(101) },
    { checkIn: "2036-02-30" },
    { checkIn: "2027-1-01" },
    { hold: 1 },
    { waitlist: null },
    { hold: true, waitlist: true },
    dates(3, 3),
    dates(3, 2),
    dates(-1, 1),
    dates(1, 32),
  ]) {
    await create(1, 3, b, 400);
  }
  for (const body of ["{", null, [], "no", ""]) await request("bookings", 400, "POST", body);
  for (const method of ["GET", "DELETE", "PATCH"]) await request("bookings/no", 404, method, {});
  await request("bookings/no/confirm", 404, "POST");
  await request("availability?from=2040-02-30&to=2040-03-01", 400);
  const b = await create(10, 13, { waitlist: true });
  assert.equal(b.status, "confirmed");
  const next = await create(13, 14, { hold: true });
  assert.equal(next.status, "held");
  assert.ok(Math.abs(Date.parse(next.holdExpiresAt) - Date.now() - 600000) < 3000);
  await move(next, 3, 4, 409);
  await move(b, 12, 15, 409);
  assert.deepEqual(await request(at(b)), b);
  await create(9, 11, {}, 409);
  const w1 = await create(10, 13, { waitlist: true });
  const w2 = await create(10, 11, { waitlist: true });
  const w3 = await create(10, 11, { waitlist: true });
  await confirm(w2, 409);
  const changed = await move(b, 11, 13);
  assert.equal(changed.totalPrice, price * 2);
  assert.equal(changed.id, b.id);
  assert.equal((await request(at(w1))).status, "waiting");
  assert.equal((await request(at(w2))).status, "confirmed");
  assert.equal((await request(at(w3))).status, "waiting");
  assert.equal((await cancel(w3)).refundAmount, 0);
  assert.deepEqual(
    (await availability(9, 15)).nights.map((n) => n.available),
    [true, false, false, false, false, true],
  );
  assert.equal((await availability(10, 710)).nights.length, 700);
  assert.equal((await confirm(next)).holdExpiresAt, null);
  const second = await freePort();
  await start(600, second);
  // Send overlapping requests to two separate Next processes sharing DATA_DIR.
  const race = await Promise.all(
    Array.from({ length: 100 }, (_, i) =>
      request("bookings", null, "POST", { guestName: "Guest " + i, ...dates(20, 50) }, i % 2 ? base : endpoint(second)),
    ),
  );
  assert.equal(race.filter((r) => r.id).length, 1);
  const original = (await request("bookings")).bookings;
  assert.deepEqual(
    original.slice(-6, -1).map((r) => r.id),
    [b, next, w1, w2, w3].map((r) => r.id),
  );
  const holder = await create(75, 78, { hold: true });
  const waiters = await Promise.all(
    Array.from({ length: 18 }, (_, i) =>
      request(
        "bookings",
        201,
        "POST",
        { guestName: "Waiting " + i, ...dates(75, 78), waitlist: true },
        i % 2 ? base : endpoint(second),
      ),
    ),
  );
  assert.ok(waiters.every((b) => b.status === "waiting"));
  const queue = (await request("bookings")).bookings.filter((b) => b.checkIn === day(75) && b.status === "waiting");
  assert.equal(queue.length, 18);
  await Promise.all([
    cancel(holder),
    ...Array.from({ length: 32 }, (_, i) =>
      request("bookings", 409, "POST", { guestName: "New guest", ...dates(75, 78) }, i % 2 ? base : endpoint(second)),
    ),
  ]);
  assert.equal((await request(at(queue[0]))).status, "confirmed");
  assert.equal((await request(at(queue[1]))).status, "waiting");
  await stop(second);
  const snapshot = (await request("bookings")).bookings;
  await stop();
  await start(2);
  assert.deepEqual((await request("bookings")).bookings, snapshot);
  const h1 = await create(60, 61, { hold: true });
  await delay(90);
  const h2 = await create(61, 62, { hold: true });
  const older = await create(60, 62, { waitlist: true });
  const younger = await create(60, 61, { waitlist: true });
  const liveHold = await create(83, 85, { hold: true });
  await stop();
  await delay(Date.parse(h2.holdExpiresAt) - Date.now() + 50);
  await start(0.35);
  await create(60, 61, {}, 409);
  assert.equal((await request(at(older))).status, "waiting");
  assert.equal((await request(at(younger))).status, "confirmed");
  assert.equal((await request(at(h1))).status, "expired");
  await cancel(h1, 409);
  await confirm(h2, 409);
  await cancel(younger);
  assert.equal((await request(at(older))).status, "confirmed");
  assert.equal((await request(at(liveHold))).status, "expired");
  const instant = await create(90, 92, { hold: true });
  const pending = await create(90, 91, { waitlist: true });
  await delay(Date.parse(instant.holdExpiresAt) - Date.now() + 8);
  assert.deepEqual(
    (await availability(90, 92)).nights.map((n) => n.available),
    [false, true],
  );
  assert.equal((await request(at(pending))).status, "confirmed");
  await confirm(instant, 409);
  assert.equal((await request(at(instant))).holdExpiresAt, null);
  console.log("API, two-process races, persistence, live expiry and expiry replay passed");
} finally {
  await Promise.all([...servers.keys()].map(stop));
  rmSync(data, { recursive: true, force: true });
}
