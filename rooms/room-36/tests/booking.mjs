// Runs against a fresh production server, using a disposable database in this project.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { strict as assert } from "node:assert";

const dir = mkdtempSync(".test-booking-");
const port = Number(process.env.TEST_PORT || 30436);
const base = "http://127.0.0.1:" + port + "/api/";
const date = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const stay = (i, o, extra = {}) => ({
  guestName: "  Snow  ",
  checkIn: date(i),
  checkOut: date(o),
  ...extra,
});
let server;
async function start(hold = 600) {
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1"], {
    env: { ...process.env, PORT: String(port), DATA_DIR: dir, HOLD_SECONDS: String(hold) },
    stdio: "inherit",
  });
  for (let i = 0; i < 150; i++) {
    if (server.exitCode !== null) throw Error("The server exited");
    try {
      if ((await fetch(base + "room")).ok) return;
    } catch {}
    await delay(100);
  }
  throw Error("The server did not start");
}
async function stop() {
  if (server && server.exitCode === null && !server.signalCode) {
    server.kill("SIGTERM");
    await once(server, "exit");
  }
}
async function request(path = "bookings", method = "GET", data, code = 200) {
  const res = await fetch(base + path, {
    method,
    body: typeof data === "string" ? data : JSON.stringify(data),
    headers: { "content-type": "application/json" },
  });
  const body = await res.json();
  assert.equal(res.status, code, JSON.stringify(body));
  if (code >= 400) assert.ok(body.error);
  return body;
}
const add = (data, code = 201) => request("bookings", "POST", data, code);
const get = (b) => request("bookings/" + b.id);
const cancel = (b, code) => request("bookings/" + b.id, "DELETE", undefined, code);
const confirm = (b, code) => request("bookings/" + b.id + "/confirm", "POST", undefined, code);
const move = (b, i, o, code) => request("bookings/" + b.id, "PATCH", stay(i, o, { totalPrice: 0 }), code);
const waiting = (i, o) => add(stay(i, o, { waitlist: true }));
const held = (i, o) => add(stay(i, o, { hold: true }));
try {
  await start();
  const { pricePerNight: rate } = await request("room");
  assert.ok(rate > 0);
  assert.deepEqual(await request(), { bookings: [] });
  for (const data of [
    null,
    [],
    1,
    "{",
    {},
    stay(-1, 2),
    stay(0, 0),
    stay(2, 1),
    stay(0, 31),
    ...[
      { guestName: "   " },
      { guestName: true },
      { guestName: "a".repeat(101) },
      { checkIn: "2030-02-30" },
      { checkOut: "2030-04-01T12:00Z" },
      { waitlist: null },
      { hold: 1 },
      { hold: true, waitlist: true },
    ].map((fields) => stay(0, 2, fields)),
  ])
    await add(data, 400);
  await request("availability?from=2027-02-29&to=2027-03-03", "GET", undefined, 400);
  for (const method of ["GET", "PATCH", "DELETE"])
    await request("bookings/missing", method, method === "PATCH" ? {} : undefined, 404);
  await confirm({ id: "missing" }, 404);
  const a = await add(stay(10, 13, { pricePerNight: 1, totalPrice: 2, status: "cancelled" }));
  assert.equal(a.guestName, "Snow");
  assert.equal(a.totalPrice, 3 * rate);
  assert.equal(a.status, "confirmed");
  const b = await held(13, 16);
  assert.equal(b.status, "held");
  assert.ok(Date.parse(b.holdExpiresAt) > Date.now());
  await move(b, 30, 31, 409);
  await add(stay(12, 14), 409);
  assert.deepEqual(
    (await request("availability?from=" + date(9) + "&to=" + date(17))).nights.map((x) => x.available),
    [true, false, false, false, false, false, false, true],
  );
  await move(a, 11, 14, 409);
  assert.deepEqual(await get(a), a);
  const c = await waiting(10, 16),
    d = await waiting(10, 11),
    e = await waiting(10, 11);
  assert.equal(c.status, "waiting");
  await confirm(c, 409);
  await move(a, 11, 13);
  assert.equal((await get(c)).status, "waiting");
  assert.equal((await get(d)).status, "confirmed");
  assert.equal((await get(e)).status, "waiting");
  assert.equal((await cancel(e)).refundAmount, 0);
  assert.equal((await cancel(b)).refundAmount, 0);
  assert.equal((await cancel(a)).refundAmount, 2 * rate);
  await cancel(d);
  assert.equal((await get(c)).status, "confirmed");
  assert.deepEqual(await confirm(c), await get(c));
  await cancel(c);
  await confirm(c, 409);
  assert.deepEqual(
    (await request()).bookings.map((x) => x.id),
    [a, b, c, d, e].map((x) => x.id),
  );
  for (const n of [0, 1, 2, 6, 7]) {
    const z = await waiting(n, n + 1);
    assert.equal(z.status, "confirmed");
    const refund = await cancel(z);
    assert.equal(refund.refundAmount, n < 2 ? 0 : n < 7 ? Math.floor(rate / 2) : rate);
    assert.deepEqual(await cancel(z), refund);
  }
  const lock = await held(28, 58);
  assert.equal((await confirm(lock)).holdExpiresAt, null);
  const results = await Promise.all(
    Array.from({ length: 50 }, () =>
      fetch(base + "bookings", { method: "POST", body: JSON.stringify(stay(65, 70)) }),
    ),
  );
  assert.equal(results.filter((r) => r.status === 201).length, 1);
  assert.equal(results.filter((r) => r.status === 409).length, 49);
  console.log("Passed validation, refunds, pricing, moves, waiting list and 50 concurrent writes.");
  await stop();
  await start(3);
  assert.equal((await get(lock)).status, "confirmed");
  const first = await held(80, 81);
  await delay(200);
  const second = await held(81, 82);
  const older = await waiting(80, 82),
    newer = await waiting(80, 81);
  const idList = (await request()).bookings.map((b) => b.id);
  await stop();
  await delay(Math.max(0, Date.parse(second.holdExpiresAt) - Date.now() + 50));
  await start();
  assert.equal((await get(first)).status, "expired");
  assert.equal((await get(second)).holdExpiresAt, null);
  assert.equal((await get(older)).status, "waiting");
  assert.equal((await get(newer)).status, "confirmed");
  assert.deepEqual(
    (await request()).bookings.map((b) => b.id),
    idList,
  );
  await cancel(second, 409);
  await confirm(first, 409);
  await cancel(newer);
  assert.equal((await get(older)).status, "confirmed");
  console.log("Passed persistence and chronological expiry across restarts.");
} finally {
  await stop();
  rmSync(dir, { recursive: true, force: true });
}
