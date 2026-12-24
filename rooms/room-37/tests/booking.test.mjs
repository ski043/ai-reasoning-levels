import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

async function start(dir, seconds = 600) {
  const socket = createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  socket.close();
  const server = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1"],
    {
      env: { ...process.env, PORT: String(port), DATA_DIR: dir, HOLD_SECONDS: String(seconds) },
    },
  );
  let log = "";
  server.stdout.on("data", (d) => (log += d));
  server.stderr.on("data", (d) => (log += d));
  const endpoint = "http://127.0.0.1:" + port + "/api/";
  const stop = async () => {
    if (server.exitCode !== null || server.signalCode) return;
    const exited = once(server, "exit");
    server.kill("SIGTERM");
    await exited;
  };
  for (let i = 0; i < 200; i++) {
    if (server.exitCode !== null) break;
    if (
      await fetch(endpoint + "room")
        .then((r) => r.ok)
        .catch(() => false)
    )
      return { stop, endpoint };
    await delay(75);
  }
  await stop();
  throw Error("Could not start test server. Build the app first.\n" + log);
}

test("Hotel contract against a production Next.js server", async (t) => {
  const base = resolve(".testing");
  await mkdir(base, { recursive: true });
  const dir = await mkdtemp(base + "/contract-");
  let app;
  t.after(async () => {
    await app?.stop();
    await rm(dir, { recursive: true, force: true });
  });
  app = await start(dir);
  const today = Date.parse(new Date().toISOString().slice(0, 10));
  const date = (n) => new Date(today + n * 86400000).toISOString().slice(0, 10);
  const dates = (a, b) => ({ checkIn: date(a), checkOut: date(b) });
  const send = async (path, method = "GET", body, expected = 200) => {
    const result = await fetch(app.endpoint + path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
    const data = await result.json();
    assert.equal(result.status, expected, method + " " + path + " " + JSON.stringify(data));
    if (expected >= 400) assert.ok(typeof data.error === "string" && data.error);
    return data;
  };
  const post = (name, a, b, opts = {}, code = 201) =>
    send("bookings", "POST", { guestName: name, ...dates(a, b), ...opts }, code);
  const cancel = (b, expected) => send("bookings/" + b.id, "DELETE", undefined, expected);
  const move = (b, a, z, expected) => send("bookings/" + b.id, "PATCH", dates(a, z), expected);
  const confirm = (b, expected) => send("bookings/" + b.id + "/confirm", "POST", undefined, expected);
  const get = (b) => send("bookings/" + b.id);
  const nights = async (a, b) => (await send("availability?from=" + date(a) + "&to=" + date(b))).nights;
  const { pricePerNight: price } = await send("room");
  assert.ok(Number.isInteger(price) && price > 0);
  assert.deepEqual(await send("bookings"), { bookings: [] });

  await t.test("validation, nonexistent bookings and untrusted prices", async () => {
    for (const data of [
      "{",
      "null",
      [],
      {},
      ...[
        { guestName: " " },
        { guestName: "a".repeat(101) },
        { guestName: null },
        { checkIn: "2028-02-30" },
        { checkOut: "2027-2-20" },
        { checkIn: "2027-11-01T12:00Z" },
        { hold: true, waitlist: true },
        { hold: 1 },
        { waitlist: "true" },
        dates(-1, 1),
        dates(0, 0),
        dates(1, 0),
        dates(0, 31),
      ].map((m) => ({ guestName: "Guest", ...dates(1, 2), ...m })),
    ])
      await send("bookings", "POST", data, 400);
    for (const path of [
      "availability",
      "availability?from=bad&to=bad",
      "availability?from=2027-03-03&to=2027-03-02",
    ])
      await send(path, "GET", undefined, 400);
    for (const [path, verb] of [
      ["missing", "GET"],
      ["missing", "PATCH"],
      ["missing", "DELETE"],
      ["missing/confirm", "POST"],
    ])
      await send("bookings/" + path, verb, verb === "PATCH" ? dates(10, 11) : undefined, 404);
    const a = await post("  Max  ", 300, 330, {
      pricePerNight: 1,
      totalPrice: -2,
      status: "waiting",
      refundAmount: 999,
    });
    assert.deepEqual(a, {
      id: a.id,
      guestName: "Max",
      ...dates(300, 330),
      totalPrice: price * 30,
      status: "confirmed",
      refundAmount: 0,
      holdExpiresAt: null,
    });
    await send("bookings/" + a.id, "PATCH", { checkIn: date(302) }, 400);
    assert.deepEqual(await get(a), a);
    await cancel(a);
  });

  await t.test("non-overlapping night boundaries, moves and holds", async () => {
    const a = await post("One", 10, 14),
      b = await post("Two", 14, 15, { hold: true });
    assert.equal(b.status, "held");
    assert.ok(Math.abs(Date.parse(b.holdExpiresAt) - Date.now() - 600000) < 3000);
    await post("Three", 12, 16, {}, 409);
    await move(a, 13, 16, 409);
    await move(b, 15, 16, 409);
    assert.deepEqual(await get(a), a);
    const changed = await move(a, 11, 14);
    assert.deepEqual(changed, { ...a, ...dates(11, 14), totalPrice: 3 * price });
    assert.deepEqual(
      await nights(10, 16),
      [true, false, false, false, false, true].map((available, i) => ({ date: date(i + 10), available })),
    );
    const c = await confirm(b);
    assert.deepEqual(c, { ...b, status: "confirmed", holdExpiresAt: null });
    assert.deepEqual(await confirm(b), c);
    await cancel(a);
    await cancel(b);
    await confirm(a, 409);
  });

  await t.test("UTC refund boundaries, including idempotent cancellations", async () => {
    for (const [lead, part] of [
      [0, 0],
      [1, 0],
      [2, 0.5],
      [6, 0.5],
      [7, 1],
      [15, 1],
    ]) {
      const a = await post("Ada", lead, lead + 1);
      const b = await cancel(a);
      assert.deepEqual(b, { ...a, status: "cancelled", refundAmount: Math.floor(price * part) });
      assert.deepEqual(await cancel(a), b);
    }
    const hold = await post("Hold", 8, 9, { hold: true });
    const cancelled = await cancel(hold);
    assert.equal(cancelled.holdExpiresAt, null);
    assert.equal(cancelled.refundAmount, 0);
  });

  await t.test("concurrent writers and first fitting guest in creation order", async () => {
    const attempts = await Promise.all(
      Array.from({ length: 50 }, (_, i) =>
        fetch(app.endpoint + "bookings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ guestName: "Racer " + i, ...dates(20, 23) }),
        }),
      ),
    );
    assert.equal(attempts.filter((r) => r.status === 201).length, 1);
    assert.equal(attempts.filter((r) => r.status === 409).length, 49);
    const winner = await attempts.find((r) => r.status === 201).json();
    const adjacent = await post("Adjacent", 23, 26, { waitlist: true });
    assert.equal(adjacent.status, "confirmed");
    const broad = await post("Oldest", 20, 24, { waitlist: true });
    const first = await post("First", 20, 22, { waitlist: true });
    const second = await post("Second", 20, 22, { waitlist: true });
    const fits = await post("Fits", 22, 23, { waitlist: true });
    for (const b of [broad, first, second, fits]) assert.equal(b.status, "waiting");
    await confirm(first, 409);
    await move(first, 25, 26, 409);
    await Promise.all([
      move(winner, 45, 48),
      ...Array.from({ length: 10 }, () => post("Late", 20, 22, {}, 409)),
    ]);
    for (const b of [first, fits]) assert.equal((await get(b)).status, "confirmed");
    for (const b of [second, broad]) assert.equal((await get(b)).status, "waiting");
    assert.equal((await cancel(second)).refundAmount, 0);
    await cancel(adjacent);
    await cancel(first);
    await cancel(fits);
    assert.equal((await get(broad)).status, "confirmed");
    const all = (await send("bookings")).bookings;
    assert.deepEqual(
      all.slice(-6).map((b) => b.id),
      [winner, adjacent, broad, first, second, fits].map((b) => b.id),
    );
  });

  await t.test("chronological hold expiry while offline and restart durability", async () => {
    const before = await send("bookings");
    await app.stop();
    app = await start(dir, 2);
    assert.deepEqual(await send("bookings"), before);
    const early = await post("Early", 51, 52, { hold: true });
    await delay(95);
    const late = await post("Late", 52, 53, { hold: true });
    const needsBoth = await post("Both", 51, 53, { waitlist: true });
    const needsFirst = await post("First only", 51, 52, { waitlist: true });
    const needsLast = await post("Last only", 52, 53, { waitlist: true });
    await app.stop();
    await delay(Math.max(1, Date.parse(late.holdExpiresAt) - Date.now() + 100));
    app = await start(dir);
    await post("Newcomer", 51, 53, {}, 409);
    for (const b of [early, late]) {
      assert.deepEqual(await get(b), { ...b, status: "expired", holdExpiresAt: null });
      await confirm(b, 409);
      await cancel(b, 409);
    }
    assert.equal((await get(needsBoth)).status, "waiting");
    for (const b of [needsFirst, needsLast]) assert.equal((await get(b)).status, "confirmed");
    await cancel(needsFirst);
    await cancel(needsLast);
    assert.equal((await get(needsBoth)).status, "confirmed");
  });
});
