import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
const probe = createServer().listen(0, "127.0.0.1");
await once(probe, "listening");
const port = probe.address().port;
probe.close();
const api = "http://127.0.0.1:" + port + "/api/";
const dir = mkdtempSync("./.reservation-test-");
let server;
async function start() {
  server = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1"],
    {
      env: {
        ...process.env,
        PORT: String(port),
        HOLD_SECONDS: "3",
        DATA_DIR: dir,
      },
      stdio: "inherit",
    },
  );
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw new Error("Server exited");
    try {
      if ((await fetch(api + "room")).ok) return;
    } catch {}
    await wait(100);
  }
  throw new Error("Server startup timed out");
}
async function stop() {
  if (server?.exitCode === null && server.signalCode === null) {
    const done = once(server, "exit");
    server.kill();
    await done;
  }
}
try {
  await start();

  const d = (n) =>
    new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  async function call(path, method = "GET", body, status = 200) {
    const res = await fetch(api + path, { method, body: JSON.stringify(body) });
    const obj = await res.json();
    if (status) assert.equal(res.status, status, JSON.stringify(obj));
    if (res.status >= 400) assert.ok(obj.error);
    return obj;
  }
  const stay = (a, b, extra = {}, status = 201) =>
    call(
      "bookings",
      "POST",
      { checkIn: d(a), checkOut: d(b), guestName: " Eve ", ...extra },
      status,
    );
  const get = (b, m = "GET", code = 200) =>
    call("bookings/" + b.id, m, undefined, code);
  const confirm = (b, code = 200) =>
    call("bookings/" + b.id + "/confirm", "POST", undefined, code);
  const move = (b, a, z, code = 200) =>
    call("bookings/" + b.id, "PATCH", { checkIn: d(a), checkOut: d(z) }, code);
  const p = (await call("room")).pricePerNight;
  for (const invalid of [
    { guestName: "" },
    { guestName: 5 },
    { guestName: " ".repeat(9) },
    { guestName: "x".repeat(101) },
    { hold: true, waitlist: true },
    { hold: null },
    { waitlist: 1 },
    { checkIn: "2027-02-29" },
    { checkIn: d(-1) },
    { checkOut: d(1) },
    { checkOut: d(32) },
  ])
    await stay(1, 2, invalid, 400);
  await call("availability?from=bad&to=bad", "GET", undefined, 400);
  await get({ id: "missing" }, "GET", 404);
  const race = await Promise.all(
    Array.from({ length: 55 }, () => stay(10, 13, { totalPrice: 1 }, 0)),
  );
  assert.equal(race.filter((o) => o.id).length, 1);
  const b = race.find((o) => o.id);
  assert.equal(b.totalPrice, 3 * p);
  assert.deepEqual(await confirm(b), b);
  const adj = await stay(13, 14);
  await move(b, 11, 14, 409);
  assert.deepEqual(await get(b), b);
  const w = await stay(10, 14, { waitlist: true });
  const v = await stay(10, 11, { waitlist: true });
  const q = await stay(10, 11, { waitlist: true });
  await confirm(w, 409);
  assert.equal((await move(b, 11, 13)).totalPrice, 2 * p);
  assert.equal((await get(v)).status, "confirmed");
  assert.equal((await get(q)).status, "waiting");
  await get(v, "DELETE");
  assert.equal((await get(q)).status, "confirmed");
  await get(q, "DELETE");
  await get(adj, "DELETE");
  assert.equal((await get(b, "DELETE")).refundAmount, 2 * p);
  assert.equal((await get(w)).status, "confirmed");
  for (const n of [0, 1, 2, 6, 7]) {
    const r = await stay(n, n + 1);
    const cancelled = await get(r, "DELETE");
    assert.equal(cancelled.refundAmount, n < 2 ? 0 : n < 7 ? p / 2 : p);
    assert.deepEqual(await get(r, "DELETE"), cancelled);
  }
  const hold = await stay(25, 26, { hold: true });
  assert.equal((await confirm(hold)).status, "confirmed");
  const first = await stay(30, 31, { hold: true });
  await wait(350);
  const second = await stay(31, 32, { hold: true });
  const older = await stay(30, 32, { waitlist: true });
  const younger = await stay(30, 31, { waitlist: true });
  await stop();
  await wait(3100);
  await start();
  assert.equal((await get(w)).status, "confirmed");
  assert.equal((await get(first)).status, "expired");
  assert.equal((await get(second)).status, "expired");
  assert.equal((await get(older)).status, "waiting");
  assert.equal((await get(younger)).status, "confirmed");
  await confirm(first, 409);
  await get(first, "DELETE", 409);
  assert.deepEqual(
    (await call("availability?from=" + d(30) + "&to=" + d(32))).nights.map(
      (n) => n.available,
    ),
    [false, true],
  );
  console.log(
    "Passed race, validation, pricing, moves, refunds, hold expiry and chronological promotion",
  );
} finally {
  await stop();
  rmSync(dir, { recursive: true, force: true });
}
