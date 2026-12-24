// Run after npm run build with: node --test tests/bookings.test.mjs
// Set NEXT_TEST_DEV=1 to run the single-server tests before building.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { resolve } from "node:path";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

const dev = process.env.NEXT_TEST_DEV === "1";
const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const stay = (start, end) => ({ checkIn: day(start), checkOut: day(end) });
const data = (start, end, extra) => ({ guestName: "Ada", ...stay(start, end), ...extra });

async function start(directory, seconds) {
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  await new Promise((done) => socket.close(done));
  const url = `http://127.0.0.1:${port}/api`;
  const child = spawn(
    process.execPath,
    [resolve("node_modules/next/dist/bin/next"), dev ? "dev" : "start", "--hostname", "127.0.0.1"],
    {
      env: {
        ...process.env,
        NEXT_TELEMETRY_DISABLED: "1",
        DATA_DIR: directory,
        PORT: String(port),
        HOLD_SECONDS: String(seconds),
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let logs = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (chunk) => {
      logs += chunk;
    });
  }
  const closed = once(child, "close");
  const stop = async () => {
    child.kill("SIGTERM");
    await closed;
  };
  for (let attempt = 0; attempt < 200 && child.exitCode === null; attempt++) {
    const response = await fetch(url + "/room").catch(() => null);
    if (response?.ok) return { url, stop };
    await sleep(75);
  }
  await stop();
  throw new Error("Test server failed to start.\n" + logs);
}

test("booking HTTP contract", async (t) => {
  const root = await mkdtemp(resolve("tests/.booking-test-"));
  const directory = resolve(root, "missing", "database");
  const servers = [];
  t.after(async () => {
    await Promise.all(servers.map((server) => server.stop()));
    await rm(root, { recursive: true, force: true });
  });
  const launch = async (seconds) => {
    const server = await start(directory, seconds);
    servers.push(server);
    return server;
  };
  const shutdown = async () => {
    await Promise.all(servers.splice(0).map((server) => server.stop()));
  };
  await launch(600);
  const request = async (method, path, body, expected = 200, server = 0) => {
    const res = await fetch(servers[server].url + path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
    const text = await res.text();
    assert.match(res.headers.get("Content-Type"), /application\/json/, text.slice(0, 300));
    const result = JSON.parse(text);
    assert.ok([expected].flat().includes(res.status), `${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
    if (res.status >= 400) {
      assert.deepEqual(Object.keys(result), ["error"]);
      assert.ok(typeof result.error === "string" && result.error.length > 0);
    }
    return result;
  };
  const book = (body, status = 201, server) => request("POST", "/bookings", body, status, server);
  const get = (id, status) => request("GET", "/bookings/" + id, undefined, status);
  const list = async () => (await request("GET", "/bookings")).bookings;
  const confirm = (id, status) => request("POST", "/bookings/" + id + "/confirm", undefined, status);
  const move = (id, dates, status) => request("PATCH", "/bookings/" + id, dates, status);
  const cancel = (id, status) => request("DELETE", "/bookings/" + id, undefined, status);
  const calendar = async (from, to) =>
    (await request("GET", `/availability?from=${day(from)}&to=${day(to)}`)).nights;
  const room = await request("GET", "/room");
  const price = room.pricePerNight;

  await t.test("empty store, validation, unknown IDs, valid calendar boundaries", async () => {
    assert.ok(room.name && room.description && Number.isInteger(price) && price > 0);
    assert.deepEqual(await list(), []);
    const valid = data(0, 1);
    for (const input of [
      null,
      [],
      {},
      "{",
      { ...stay(0, 1) },
      data(-1, 3),
      data(0, 0),
      data(3, 1),
      data(0, 31),
      ...["  ", null, 17, "ä".repeat(101)].map((guestName) => ({ ...valid, guestName })),
      ...["2099-02-29", "2099-04-31", "2099-03-01T00:00:00Z", null, 1].map((checkIn) => ({
        ...valid,
        checkIn,
        checkOut: "2099-05-01",
      })),
      { ...valid, hold: "true" },
      { ...valid, waitlist: 0 },
      { ...valid, waitlist: null },
      { ...valid, waitlist: true, hold: true },
    ])
      await book(input, 400);
    for (const query of [
      "",
      "from=2026-01-31",
      "from=2026-02-29&to=2026-03-01",
      "from=2026-01-02&to=2026-01-02",
      "from=2026-01-03&to=2026-01-01",
    ])
      await request("GET", "/availability?" + query, undefined, 400);
    await get("missing", 404);
    await move("missing", stay(0, 1), 404);
    await confirm("missing", 404);
    await cancel("missing", 404);
    assert.deepEqual(await list(), []);
    const leap = await request("GET", "/availability?from=2028-02-28&to=2028-03-01");
    assert.deepEqual(
      leap.nights.map((n) => n.date),
      ["2028-02-28", "2028-02-29"],
    );
    assert.equal((await calendar(0, 2049)).length, 2049);
  });

  await t.test("server pricing, exclusive checkout, order and changes restricted to dates", async () => {
    const first = await book(
      data(10, 12, {
        guestName: "  Ada  ",
        totalPrice: 1,
        pricePerNight: 1,
        refundAmount: 100,
        status: "cancelled",
      }),
    );
    assert.ok(first.id);
    assert.deepEqual(first, {
      id: first.id,
      ...data(10, 12),
      totalPrice: 2 * price,
      status: "confirmed",
      holdExpiresAt: null,
      refundAmount: 0,
    });
    assert.deepEqual(await confirm(first.id), first);
    const adjacent = await book(data(12, 13, { waitlist: true }));
    assert.equal(adjacent.status, "confirmed");
    await book(data(9, 11), 409);
    await book(data(11, 12, { hold: true }), 409);
    assert.deepEqual(await list(), [first, adjacent]);
    assert.deepEqual(
      await calendar(9, 14),
      [true, false, false, false, true].map((available, i) => ({ date: day(i + 9), available })),
    );
    for (const dates of [{ checkIn: day(11) }, stay(12, 12), stay(0, 31), stay(-1, 1)]) {
      await move(first.id, dates, 400);
    }
    await move(first.id, stay(11, 13), 409);
    assert.deepEqual(await get(first.id), first);
    const queue = await book(data(11, 12, { waitlist: true }));
    assert.equal(queue.status, "waiting");
    await move(queue.id, stay(17, 19), 409);
    await confirm(queue.id, 409);
    const moved = await move(first.id, { ...stay(8, 11), totalPrice: 1, guestName: "Other" });
    assert.deepEqual(moved, { ...first, ...stay(8, 11), totalPrice: 3 * price });
    assert.equal((await get(queue.id)).status, "confirmed");
    assert.deepEqual(await list(), [moved, adjacent, { ...queue, status: "confirmed" }]);
  });

  await t.test("cancellations and refunds at all UTC day thresholds", async () => {
    for (const days of [0, 1, 2, 6, 7, 30]) {
      const guestName = "🌊".repeat(100);
      const booking = await book(data(days, days + 1, { guestName: " " + guestName + " " }));
      assert.equal(booking.guestName, guestName);
      const refundAmount = days < 2 ? 0 : days < 7 ? Math.floor(price / 2) : price;
      const cancelled = await cancel(booking.id);
      assert.deepEqual(cancelled, { ...booking, status: "cancelled", refundAmount });
      assert.deepEqual(await cancel(booking.id), cancelled);
      await confirm(booking.id, 409);
      await move(booking.id, stay(24, 27), 409);
      assert.equal((await calendar(days, days + 1))[0].available, true);
    }
    const long = await book(data(30, 60));
    assert.equal((await cancel(long.id)).refundAmount, price * 30);
  });

  await t.test(
    "held nights, confirmation, cancellation, skipping a blocked waiter without reordering",
    async () => {
      const held = await book(data(40, 43, { hold: true }));
      assert.equal(held.status, "held");
      assert.ok(Math.abs(Date.parse(held.holdExpiresAt) - Date.now() - 600_000) < 5_000);
      await move(held.id, stay(56, 57), 409);
      const booked = await confirm(held.id);
      assert.deepEqual(booked, { ...held, status: "confirmed", holdExpiresAt: null });
      assert.deepEqual(await confirm(held.id), booked);
      const other = await book(data(43, 44, { hold: true }));
      const queue = [];
      for (const [start, end] of [
        [40, 44],
        [41, 42],
        [41, 42],
        [41, 42],
        [42, 43],
      ]) {
        queue.push(await book(data(start, end, { waitlist: true })));
      }
      const states = () => Promise.all(queue.map(async (entry) => (await get(entry.id)).status));
      assert.equal((await cancel(queue[1].id)).refundAmount, 0);
      await cancel(booked.id);
      assert.deepEqual(await states(), ["waiting", "cancelled", "confirmed", "waiting", "confirmed"]);
      assert.deepEqual(await cancel(other.id), { ...other, status: "cancelled", holdExpiresAt: null });
      await cancel(queue[4].id);
      await cancel(queue[2].id);
      assert.deepEqual(await states(), ["confirmed", "cancelled", "cancelled", "waiting", "cancelled"]);
    },
  );

  await t.test("concurrent requests and promotions are serialized across guests", async () => {
    if (!dev) await launch(600);
    const attempts = await Promise.all(
      Array.from({ length: 48 }, (_, i) =>
        book(data(90, 92, { guestName: "Guest " + i }), [201, 409], i % servers.length),
      ),
    );
    const winners = attempts.filter((entry) => entry.id);
    assert.equal(winners.length, 1);
    const waiters = await Promise.all(
      Array.from({ length: 24 }, (_, i) =>
        book(data(90, 92, { guestName: "Waiting " + i, waitlist: true }), 201, i % servers.length),
      ),
    );
    assert.ok(waiters.every((entry) => entry.status === "waiting"));
    const ordered = (await list()).filter((entry) => entry.checkIn === day(90));
    assert.equal(ordered.length, 25);
    await Promise.all([
      cancel(winners[0].id),
      ...Array.from({ length: 20 }, (_, i) => book(data(90, 91), 409, i % servers.length)),
    ]);
    assert.equal((await get(ordered[1].id)).status, "confirmed");
    assert.equal(
      (await list()).filter((entry) => entry.status === "waiting" && entry.checkIn === day(90)).length,
      23,
    );
  });

  await t.test(
    "restarts preserve all records and deadlines, replaying expired holds in time order",
    async () => {
      const durable = await book(data(70, 71, { hold: true }));
      const before = await list();
      await shutdown();
      await launch(3);
      assert.deepEqual(await list(), before);
      assert.deepEqual(await get(durable.id), durable);
      const early = await book(data(80, 81, { hold: true }));
      await sleep(100);
      const late = await book(data(81, 82, { hold: true }));
      assert.ok(early.holdExpiresAt < late.holdExpiresAt);
      const both = await book(data(80, 82, { waitlist: true }));
      const fitsEarly = await book(data(80, 81, { waitlist: true }));
      const fitsLate = await book(data(81, 82, { waitlist: true }));
      await shutdown();
      await sleep(Math.max(0, Date.parse(late.holdExpiresAt) - Date.now() + 30));
      await launch(1);
      await book(data(80, 81), 409);
      assert.equal((await get(both.id)).status, "waiting");
      assert.equal((await get(fitsEarly.id)).status, "confirmed");
      assert.equal((await get(fitsLate.id)).status, "confirmed");
      for (const held of [early, late]) {
        assert.deepEqual(await get(held.id), { ...held, status: "expired", holdExpiresAt: null });
        await cancel(held.id, 409);
        await confirm(held.id, 409);
        await move(held.id, stay(90, 91), 409);
      }
      const live = await book(data(82, 83, { hold: true }));
      await sleep(Math.max(0, Date.parse(live.holdExpiresAt) - Date.now() + 10));
      assert.equal((await calendar(82, 83))[0].available, true);
      assert.equal((await get(live.id)).status, "expired");
    },
  );
});
