// Run with node tests/api.mjs after npm run build.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const dir = mkdtempSync(resolve(".suite-test-"));
const port = 39651;
const url = "http://127.0.0.1:" + port + "/api/";
let app;
async function start(seconds) {
  app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1"], {
    env: { ...process.env, PORT: String(port), HOLD_SECONDS: String(seconds), DATA_DIR: dir },
    stdio: ["ignore", "ignore", "inherit"],
  });
  for (let i = 0; i < 100; i++) {
    await sleep(65);
    if (app.exitCode !== null) throw Error("Test server could not start.");
    try {
      if ((await fetch(url + "room")).ok) return;
    } catch {}
  }
  throw Error("Test server timed out.");
}
async function stop() {
  if (app && app.exitCode === null && app.signalCode === null) {
    const exited = once(app, "exit");
    app.kill("SIGTERM");
    await exited;
  }
}
const date = (n) => new Date(Date.now() + 86400000 * n).toISOString().slice(0, 10);
const stay = (a, b) => ({ checkIn: date(a), checkOut: date(b) });
async function call(method, path, body, code = 200) {
  const response = await fetch(url + path, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  assert.equal(response.status, code, method + " " + path + " " + JSON.stringify(result));
  if (code >= 400) assert.equal(typeof result.error, "string");
  return result;
}
const get = (b) => call("GET", "bookings/" + b.id);
const cancel = (b, code) => call("DELETE", "bookings/" + b.id, undefined, code);
const confirm = (b, code) => call("POST", "bookings/" + b.id + "/confirm", undefined, code);
const move = (b, a, z, code) => call("PATCH", "bookings/" + b.id, stay(a, z), code);
const book = (a, b, opts = {}, code = 201) =>
  call("POST", "bookings", { guestName: "  Guest  ", ...stay(a, b), ...opts }, code);
async function availability(a, b) {
  return (await call("GET", "availability?from=" + date(a) + "&to=" + date(b))).nights;
}
try {
  await start(3);
  const { pricePerNight: price } = await call("GET", "room");
  assert.ok(Number.isInteger(price) && price > 0);
  assert.deepEqual(await call("GET", "bookings"), { bookings: [] });
  for (const opts of [
    { guestName: " " },
    { guestName: "a".repeat(101) },
    { hold: 1 },
    { waitlist: null },
    { hold: true, waitlist: true },
    { checkIn: "2100-02-29" },
    { checkOut: "2028-02-30" },
    { checkIn: date(-1) },
    { checkOut: "bad" },
  ])
    await book(1, 2, opts, 400);
  for (const [a, b] of [
    [0, 0],
    [0, 31],
    [3, 1],
    [-1, 2],
  ])
    await book(a, b, {}, 400);
  for (const method of ["GET", "PATCH", "DELETE"])
    await call(method, "bookings/no-such-id", method === "PATCH" ? {} : undefined, 404);
  await call("POST", "bookings/bad/confirm", undefined, 404);
  await call("GET", "availability?from=not-a-date", undefined, 400);
  const bad = await fetch(url + "bookings", { method: "POST", body: "{" });
  assert.equal(bad.status, 400);
  assert.ok((await bad.json()).error);
  for (const [i, ratio] of [
    [0, 0],
    [1, 0],
    [2, 0.5],
    [6, 0.5],
    [7, 1],
  ]) {
    const b = await book(i, i + 2, { totalPrice: 1, pricePerNight: 1, status: "cancelled", id: "fake" });
    assert.equal(b.totalPrice, price * 2);
    assert.equal(b.guestName, "Guest");
    const cancelled = await cancel(b);
    assert.equal(cancelled.refundAmount, Math.floor(price * 2 * ratio));
    assert.deepEqual(cancelled, await cancel(b));
    await confirm(b, 409);
    await move(b, 3, 4, 409);
  }
  const a = await book(10, 13, { hold: true });
  assert.equal(a.status, "held");
  await move(a, 20, 21, 409);
  const b = await book(13, 15, { waitlist: true });
  assert.equal(b.status, "confirmed");
  await book(12, 13, {}, 409);
  const c = await book(10, 14, { waitlist: true });
  const d = await book(10, 11, { waitlist: true });
  const e = await book(10, 11, { waitlist: true });
  assert.deepEqual(
    (await availability(9, 16)).map((n) => n.available),
    [true, false, false, false, false, false, true],
  );
  await confirm(c, 409);
  await move(d, 20, 21, 409);
  const confirmed = await confirm(a);
  assert.deepEqual(confirmed, await confirm(a));
  assert.equal(confirmed.holdExpiresAt, null);
  await move(a, 11, 14, 409);
  assert.deepEqual(confirmed, await get(a));
  const moved = await move(a, 11, 13);
  assert.equal(moved.totalPrice, 2 * price);
  assert.equal(moved.id, a.id);
  assert.equal((await get(c)).status, "waiting");
  assert.equal((await get(d)).status, "confirmed");
  assert.equal((await get(e)).status, "waiting");
  await cancel(e);
  await cancel(a);
  await cancel(b);
  await cancel(d);
  assert.equal((await get(c)).status, "confirmed");
  const race = await Promise.all(
    Array.from(
      { length: 60 },
      async (_, i) =>
        (
          await fetch(url + "bookings", {
            method: "POST",
            body: JSON.stringify({ guestName: "race " + i, ...stay(40, 70) }),
          })
        ).status,
    ),
  );
  assert.equal(race.filter((s) => s === 201).length, 1);
  assert.equal(race.filter((s) => s === 409).length, 59);
  console.log("Validation, prices, refunds, moves, queue priority and 60 concurrent requests passed.");
  const first = await book(81, 82, { hold: true });
  await sleep(60);
  const second = await book(82, 83, { hold: true });
  const long = await book(81, 83, { waitlist: true });
  const short = await book(81, 82, { waitlist: true });
  const all = (await call("GET", "bookings")).bookings;
  await stop();
  await sleep(Math.max(1, Date.parse(second.holdExpiresAt) - Date.now() + 30));
  await start(600);
  await book(81, 82, {}, 409);
  assert.equal((await get(first)).status, "expired");
  assert.equal((await get(second)).status, "expired");
  assert.equal((await get(long)).status, "waiting");
  assert.equal((await get(short)).status, "confirmed");
  await cancel(first, 409);
  await confirm(first, 409);
  assert.deepEqual(
    (await call("GET", "bookings")).bookings.map((b) => b.id),
    all.map((b) => b.id),
  );
  const future = await book(101, 104, { hold: true });
  await stop();
  await start(1);
  assert.deepEqual(await get(future), future);
  console.log("Offline expiry ordering, restart persistence and original hold deadlines passed.");
  if (process.argv.includes("--browser")) {
    await stop();
    await start(600);
    const { explore } = await import("./browser.mjs");
    await explore(new URL(url).origin);
  }
} finally {
  await stop();
  rmSync(dir, { recursive: true, force: true });
}
