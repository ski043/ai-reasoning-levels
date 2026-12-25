import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { test } from "node:test";

const date = (delta) => new Date(Date.now() + 86_400_000 * delta).toISOString().slice(0, 10);
const stay = (start, end, extra) => ({
  guestName: "Ada Lovelace",
  checkIn: date(start),
  checkOut: date(end),
  ...extra,
});
const booking = (id) => "/bookings/" + id;
const availability = (start, end) => "/availability?from=" + date(start) + "&to=" + date(end);

async function start(directory, seconds, instant) {
  const portFinder = createServer();
  portFinder.listen(0, "127.0.0.1");
  await once(portFinder, "listening");
  const port = portFinder.address().port;
  await new Promise((resolve) => portFinder.close(resolve));
  const options = [];
  if (instant !== undefined) {
    // This clock is injected into a test process only. It lets us reproduce
    // simultaneous expirations and a reboot across UTC midnight without waiting.
    const fixture = resolve(directory, "clock.cjs");
    await writeFile(fixture, "Date.now = () => " + instant + ";");
    options.push("--require", fixture);
  }
  const child = spawn(
    process.execPath,
    [...options, "node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1"],
    {
      env: { ...process.env, DATA_DIR: directory, HOLD_SECONDS: seconds, PORT: String(port) },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let log = "";
  child.stdout.on("data", (data) => (log += data));
  child.stderr.on("data", (data) => (log += data));
  const close = async (signal = "SIGTERM") => {
    if (child.exitCode !== null || child.signalCode) return;
    child.kill(signal);
    await once(child, "exit");
  };
  const request = async (route, method = "GET", payload, expected = 200) => {
    const response = await fetch("http://127.0.0.1:" + port + "/api" + route, {
      method,
      body: typeof payload === "string" ? payload : JSON.stringify(payload),
      headers: { "content-type": "application/json" },
    });
    const value = await response.json();
    if (response.status >= 500) assert.fail(method + " " + route + " failed\n" + log);
    if (expected !== null)
      assert.equal(response.status, expected, method + " " + route + " " + JSON.stringify(value));
    if (response.status >= 400) {
      assert.deepEqual(Object.keys(value), ["error"]);
      assert.ok(typeof value.error === "string" && value.error.length);
    }
    return expected === null ? { status: response.status, value } : value;
  };
  for (let i = 0; i < 200 && child.exitCode === null; i++) {
    try {
      await request("/room");
      return { request, close };
    } catch {
      await pause(50);
    }
  }
  await close();
  throw new Error("Server failed to start\n" + log);
}

test("Hotel API on an empty database", async (t) => {
  const directory = await mkdtemp(resolve(".test-data-"));
  let server = await start(directory, undefined);
  const request = (...args) => server.request(...args);
  const make = (data, status = 201) => request("/bookings", "POST", data, status);
  const get = (b) => request(booking(b.id));
  const cancel = (b, expected) => request(booking(b.id), "DELETE", undefined, expected);
  const confirm = (b, expected) => request(booking(b.id) + "/confirm", "POST", undefined, expected);
  const available = async (start, end) =>
    (await request(availability(start, end))).nights.map(({ available }) => available);
  t.after(async () => {
    await server.close();
    await rm(directory, { recursive: true, force: true });
  });

  const room = await request("/room");
  assert.ok(
    room.name && room.description && Number.isInteger(room.pricePerNight) && room.pricePerNight > 0,
  );
  const rate = room.pricePerNight;
  assert.deepEqual(await request("/bookings"), { bookings: [] });

  await t.test("invalid requests, calendar edge cases and missing stays", async () => {
    for (const data of [
      null,
      false,
      [],
      {},
      "x",
      "{",
      '""',
      stay(-1, 2),
      stay(1, 1),
      stay(4, 3),
      stay(2, 33),
      ...[
        { guestName: "   " },
        { guestName: "x".repeat(101) },
        { guestName: true },
        { guestName: null },
        { checkIn: true },
        { checkOut: "2028-2-3" },
        { hold: null },
        { hold: 1 },
        { waitlist: "true" },
        { checkIn: "2030-02-29", checkOut: "2030-03-02" },
        { checkOut: "2031-11-31" },
        { checkIn: "2030-03-01T00:00:00Z" },
        { hold: true, waitlist: true },
      ].map((extra) => stay(1, 2, extra)),
    ])
      await make(data, 400);
    for (const query of [
      "/availability",
      availability(3, 2),
      availability(2, 2),
      "/availability?from=2030-02-29&to=2030-03-02",
    ]) {
      await request(query, "GET", undefined, 400);
    }
    for (const method of ["GET", "PATCH", "DELETE", "POST"]) {
      await request(
        "/bookings/missing" + (method === "POST" ? "/confirm" : ""),
        method,
        method === "PATCH" ? stay(1, 2) : undefined,
        404,
      );
    }
    assert.deepEqual(await request("/bookings"), { bookings: [] });
    const calendar = (await request(availability(-5, 1201))).nights;
    assert.equal(calendar.length, 1206);
    assert.deepEqual(calendar[1205], { date: date(1200), available: true });
    const leap = await request("/availability?from=2032-02-28&to=2032-03-02");
    assert.equal(leap.nights[1].date, "2032-02-29");
    assert.equal(leap.nights.length, 3);
  });

  await t.test(
    "fixed prices, adjacent stays, self-overlap, conflict rollback and field validation",
    async () => {
      const a = await make(
        stay(40, 43, { guestName: "  Éloïse  ", pricePerNight: 1, totalPrice: -1, status: "expired" }),
      );
      assert.deepEqual(a, {
        id: a.id,
        ...stay(40, 43),
        guestName: "Éloïse",
        totalPrice: rate * 3,
        status: "confirmed",
        holdExpiresAt: null,
        refundAmount: 0,
      });
      assert.equal(typeof a.id, "string");
      await make(stay(41, 44), 409);
      const b = await make(stay(43, 45, { waitlist: true }));
      assert.equal(b.status, "confirmed");
      assert.deepEqual(await available(39, 46), [true, false, false, false, false, false, true]);
      const moved = await request(
        booking(a.id),
        "PATCH",
        stay(39, 43, { guestName: "Other", totalPrice: 0 }),
      );
      assert.deepEqual(moved, { ...a, checkIn: date(39), totalPrice: 4 * rate });
      await request(booking(a.id), "PATCH", stay(41, 44), 409);
      for (const args of [
        { checkIn: date(31) },
        { checkOut: date(32) },
        stay(-1, 1),
        stay(44, 43),
        stay(31, 62),
      ]) {
        await request(booking(a.id), "PATCH", args, 400);
      }
      assert.deepEqual(await get(a), moved);
      assert.deepEqual(await confirm(a), moved);
      const waiting = await make(stay(39, 40, { waitlist: true }));
      await request(booking(a.id), "PATCH", stay(40, 42));
      assert.equal((await get(waiting)).status, "confirmed");
      assert.deepEqual(await available(38, 46), [true, false, false, false, true, false, false, true]);
      const long = await make(stay(100, 130, { guestName: " " + "❄".repeat(100) + " " }));
      assert.equal(long.totalPrice, 30 * rate);
    },
  );

  await t.test("cancellations and UTC refund boundaries are idempotent", async () => {
    for (const [delta, factor] of [
      [0, 0],
      [1, 0],
      [2, 0.5],
      [6, 0.5],
      [7, 1],
      [9, 1],
    ]) {
      const b = await make(stay(delta, delta + 3));
      const cancelled = await cancel(b);
      assert.deepEqual(cancelled, {
        ...b,
        status: "cancelled",
        refundAmount: Math.floor(3 * rate * factor),
      });
      assert.deepEqual(await cancel(b), cancelled);
      await confirm(b, 409);
      await request(booking(b.id), "PATCH", stay(2, 4), 409);
      assert.deepEqual(await available(delta, delta + 3), [true, true, true]);
    }
  });

  await t.test("ordered promotion, skips, hold cancellation and confirmation", async () => {
    const a = await make(stay(50, 52, { hold: true }));
    assert.ok(Math.abs(Date.parse(a.holdExpiresAt) - Date.now() - 600000) < 3000);
    const b = await make(stay(52, 54, { hold: true }));
    assert.equal(a.status, "held");
    await request(booking(a.id), "PATCH", stay(60, 65), 409);
    const first = await make(stay(50, 54, { waitlist: true }));
    const second = await make(stay(50, 52, { waitlist: true }));
    const third = await make(stay(52, 54, { waitlist: true }));
    const fourth = await make(stay(51, 52, { waitlist: true }));
    assert.equal((await cancel(fourth)).refundAmount, 0);
    await confirm(first, 409);
    await request(booking(first.id), "PATCH", stay(10, 12), 409);
    assert.equal((await cancel(a)).refundAmount, 0);
    assert.equal((await get(first)).status, "waiting");
    assert.equal((await get(second)).status, "confirmed");
    assert.equal((await get(b)).status, "held");
    const confirmed = await confirm(b);
    assert.equal(confirmed.holdExpiresAt, null);
    assert.deepEqual(await confirm(b), confirmed);
    await cancel(second);
    await cancel(b);
    assert.equal((await get(first)).status, "confirmed");
    assert.equal((await get(third)).status, "waiting");
    assert.equal((await get(fourth)).status, "cancelled");
  });

  await t.test("simultaneous clients, including two app processes sharing one DATA_DIR", async () => {
    const other = await start(directory);
    try {
      const responses = await Promise.all(
        Array.from({ length: 60 }, (_, i) =>
          (i % 2 ? other : server).request(
            "/bookings",
            "POST",
            stay(250, 255, { guestName: "Guest " + i }),
            null,
          ),
        ),
      );
      assert.equal(responses.filter((r) => r.status === 201).length, 1);
      assert.equal(responses.filter((r) => r.status === 409).length, 59);
      const winner = responses.find((r) => r.status === 201).value;
      const queued = await Promise.all(
        Array.from({ length: 20 }, (_, i) =>
          (i % 2 ? other : server).request(
            "/bookings",
            "POST",
            stay(251, 254, { waitlist: true, guestName: "Queue " + i }),
            201,
          ),
        ),
      );
      assert.equal(new Set(queued.map((b) => b.id)).size, 20);
      const earliest = (await request("/bookings")).bookings.find((b) => b.guestName.startsWith("Queue "));
      await Promise.all([
        cancel(winner),
        ...Array.from({ length: 16 }, () => other.request("/bookings", "POST", stay(252, 253), 409)),
      ]);
      assert.equal((await get(earliest)).status, "confirmed");
    } finally {
      await other.close();
    }
  });

  await t.test("durability, offline expiration in chronological order, and no queue jumping", async () => {
    const before = await request("/bookings");
    await server.close();
    server = await start(directory, "1.6");
    assert.deepEqual(await request("/bookings"), before);
    const a = await make(stay(300, 301, { hold: true }));
    await pause(55);
    const b = await make(stay(301, 302, { hold: true }));
    const first = await make(stay(300, 302, { waitlist: true }));
    const second = await make(stay(300, 301, { waitlist: true }));
    const third = await make(stay(301, 302, { waitlist: true }));
    await server.close();
    await pause(Math.max(0, Date.parse(b.holdExpiresAt) + 50 - Date.now()));
    server = await start(directory, "0.35");
    await make(stay(300, 302), 409);
    assert.deepEqual(await available(300, 302), [false, false]);
    for (const hold of [a, b]) {
      assert.deepEqual(await get(hold), { ...hold, status: "expired", holdExpiresAt: null });
      await cancel(hold, 409);
      await confirm(hold, 409);
    }
    assert.equal((await get(first)).status, "waiting");
    assert.equal((await get(second)).status, "confirmed");
    assert.equal((await get(third)).status, "confirmed");
    const last = await make(stay(345, 348, { hold: true }));
    assert.deepEqual(await available(345, 348), [false, false, false]);
    await pause(Math.max(0, Date.parse(last.holdExpiresAt) + 5 - Date.now()));
    assert.deepEqual(await available(345, 348), [true, true, true]);
    assert.equal((await get(last)).status, "expired");
  });
});

test("simultaneous expirations across midnight survive an abrupt stop", async (t) => {
  const directory = await mkdtemp(resolve(".test-data-"));
  const midnight = Date.parse(date(0) + "T00:00:00Z");
  let server = await start(directory, "2", midnight - 1000);
  t.after(async () => {
    await server.close();
    await rm(directory, { recursive: true, force: true });
  });
  const make = (a, b, options) => server.request("/bookings", "POST", stay(a, b, options), 201);
  const left = await make(-1, 1, { hold: true });
  const right = await make(1, 2, { hold: true });
  assert.equal(left.holdExpiresAt, new Date(midnight + 1000).toISOString());
  assert.equal(left.holdExpiresAt, right.holdExpiresAt);
  const old = await make(-1, 2, { waitlist: true });
  const first = await make(0, 2, { waitlist: true });
  const later = await make(0, 1, { waitlist: true });
  const original = await make(8, 11);
  const cancelled = await server.request(booking(original.id), "DELETE");
  assert.equal(cancelled.refundAmount, cancelled.totalPrice);
  await server.close("SIGKILL");

  server = await start(directory, "600", midnight + 999);
  assert.equal((await server.request(booking(left.id))).status, "held");
  assert.equal((await server.request(booking(right.id))).status, "held");
  await server.close();
  server = await start(directory, "600", midnight + 1000);
  const statuses = (await server.request("/bookings")).bookings.map((s) => s.status);
  assert.deepEqual(statuses, ["expired", "expired", "waiting", "confirmed", "waiting", "cancelled"]);
  assert.equal((await server.request(booking(old.id))).status, "waiting");
  assert.equal((await server.request(booking(first.id))).status, "confirmed");
  await server.request(booking(first.id), "DELETE");
  assert.equal((await server.request(booking(later.id))).status, "confirmed");
  assert.equal((await server.request(booking(old.id))).status, "waiting");
  await server.close();

  server = await start(directory, "7200", midnight + 8 * 86400000);
  assert.deepEqual(await server.request(booking(original.id), "DELETE"), cancelled);
  const records = (await server.request("/bookings")).bookings;
  assert.deepEqual(
    records.map((b) => b.id),
    [left, right, old, first, later, original].map((b) => b.id),
  );
  assert.equal(records[2].status, "waiting");
});

test("cancelling a waiting guest never frees someone else's stay", async (t) => {
  const directory = await mkdtemp(resolve(".test-data-"));
  const server = await start(directory, "7");
  t.after(async () => {
    await server.close();
    await rm(directory, { recursive: true, force: true });
  });
  const send = server.request;
  const create = (a, b, opts) => send("/bookings", "POST", stay(a, b, opts), 201);
  const owner = await create(600, 607);
  const queued = await Promise.all(
    Array.from({ length: 32 }, (_, i) =>
      create(600 + (i % 6), 602 + (i % 6), { guestName: "W" + i, waitlist: true }),
    ),
  );
  for (const b of queued) assert.equal(b.status, "waiting");
  await Promise.all(queued.map((b) => send(booking(b.id), "DELETE")));
  assert.equal((await send(booking(owner.id))).status, "confirmed");
  assert.ok((await send(availability(600, 607))).nights.every((n) => !n.available));
  const moved = await Promise.all(Array.from({ length: 21 }, (_, i) => create(620 + i * 2, 622 + i * 2)));
  const attempts = await Promise.all(moved.map((b) => send(booking(b.id), "PATCH", stay(710, 719), null)));
  assert.equal(attempts.filter((r) => r.status === 200).length, 1);
  for (const [i, r] of attempts.entries()) {
    if (r.status === 409) assert.deepEqual(await send(booking(moved[i].id)), moved[i]);
    else assert.equal(r.status, 200);
  }
  const all = (await send("/bookings")).bookings;
  const nights = new Set();
  for (const b of all.filter((b) => b.status === "held" || b.status === "confirmed")) {
    for (let d = Date.parse(b.checkIn); d < Date.parse(b.checkOut); d += 86400000) {
      assert.equal(nights.has(d), false, "duplicate allocation on " + new Date(d).toISOString());
      nights.add(d);
    }
  }
});

test("four processes racing on first use share one durable queue", async (t) => {
  const parent = await mkdtemp(resolve(".test-data-"));
  const directory = resolve(parent, "new", "empty");
  const peers = [];
  t.after(async () => {
    await Promise.all(peers.map((server) => server.close()));
    await rm(parent, { recursive: true, force: true });
  });
  await Promise.all(Array.from({ length: 4 }, async () => peers.push(await start(directory))));
  const submitted = await Promise.all(
    Array.from({ length: 36 }, (_, i) =>
      peers[i % 4].request(
        "/bookings",
        "POST",
        stay(18, 20, { guestName: "Passenger " + i, waitlist: true }),
        201,
      ),
    ),
  );
  const { bookings } = await peers[0].request("/bookings");
  assert.equal(bookings.length, submitted.length);
  assert.deepEqual(new Set(bookings.map((b) => b.id)), new Set(submitted.map((b) => b.id)));
  assert.equal(bookings[0].status, "confirmed");
  assert.ok(bookings.slice(1).every((b) => b.status === "waiting"));

  // Repeated cancellation across processes must refund the same total exactly
  // once in the record and advance only one place in the queue.
  const released = await Promise.all(peers.map((peer) => peer.request(booking(bookings[0].id), "DELETE")));
  for (const item of released)
    assert.deepEqual(item, { ...bookings[0], status: "cancelled", refundAmount: item.totalPrice });
  for (const peer of peers) {
    const after = (await peer.request("/bookings")).bookings;
    assert.deepEqual(after[1], { ...bookings[1], status: "confirmed" });
    assert.deepEqual(after.slice(2), bookings.slice(2));
  }
});

test("replay uses the calendar day of each release, even if the room was offline for days", async (t) => {
  const directory = await mkdtemp(resolve(".test-data-"));
  const midnight = Date.parse(date(0) + "T00:00:00Z");
  let server = await start(directory, "1", midnight - 1500);
  t.after(async () => {
    await server.close();
    await rm(directory, { recursive: true, force: true });
  });
  const make = (left, right, extra) => server.request("/bookings", "POST", stay(left, right, extra), 201);
  const early = await make(-1, 1, { hold: true });
  const first = await make(-1, 1, { waitlist: true });
  await server.close();
  server = await start(directory, "2", midnight - 1000);
  const late = await make(1, 2, { hold: true });
  const second = await make(0, 2, { waitlist: true });
  const third = await make(1, 2, { waitlist: true });
  await server.close("SIGKILL");

  server = await start(directory, "600", midnight + 5 * 86400000);
  await server.request(booking(early.id) + "/confirm", "POST", undefined, 409);
  await server.request(booking(late.id), "DELETE", undefined, 409);
  assert.deepEqual(await server.request(booking(first.id)), { ...first, status: "confirmed" });
  assert.deepEqual(await server.request(booking(second.id)), second);
  assert.deepEqual(await server.request(booking(third.id)), { ...third, status: "confirmed" });
  await server.request(booking(first.id), "DELETE");
  await server.request(booking(third.id), "DELETE");
  assert.deepEqual(await server.request(booking(second.id)), second);
});
