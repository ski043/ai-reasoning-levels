// Run after npm run build. All traffic goes to isolated production servers.
import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const today = Date.parse(new Date().toISOString().slice(0, 10));
const date = (n) => new Date(today + n * 86400000).toISOString().slice(0, 10);
const stay = (a, b) => ({ checkIn: date(a), checkOut: date(b) });
const data = (guestName, a, b, extra) => ({ ...stay(a, b), guestName, ...extra });

async function launch(dir, seconds, serverTime) {
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  socket.close();
  await once(socket, "close");
  const env = { ...process.env, PORT: String(port), DATA_DIR: dir };
  if (seconds === undefined) delete env.HOLD_SECONDS;
  else env.HOLD_SECONDS = String(seconds);
  // A process-local clock makes simultaneous deadlines and the UTC date
  // change reproducible without any testing switches in the app.
  const clock =
    serverTime === undefined
      ? []
      : ["--import", "data:text/javascript," + encodeURIComponent("Date.now = () => " + serverTime)];
  const server = spawn(
    process.execPath,
    [...clock, "node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1"],
    {
      env,
      stdio: ["ignore", "ignore", "inherit"],
    },
  );
  const stop = async (signal = "SIGTERM") => {
    if (server.exitCode !== null || server.signalCode) return;
    server.kill(signal);
    await once(server, "exit");
  };
  const base = "http://127.0.0.1:" + port + "/api/";
  async function request(method, path, body, status = 200) {
    const response = await fetch(base + path, {
      method,
      body: typeof body === "string" ? body : JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    });
    assert.match(response.headers.get("Content-Type") || "", /^application\/json/);
    assert.match(response.headers.get("Cache-Control") || "", /no-store/);
    const json = await response.json();
    if (status === null) return { status: response.status, json };
    assert.equal(response.status, status, method + " " + path + " " + JSON.stringify(json));
    if (status >= 400) {
      assert.deepEqual(Object.keys(json), ["error"]);
      assert.ok(typeof json.error === "string" && json.error.length > 0);
    }
    return json;
  }
  for (let i = 0; i < 150; i++) {
    if (
      await fetch(base + "room")
        .then((res) => res.ok)
        .catch(() => false)
    ) {
      return {
        request,
        stop,
        get: (id, status) => request("GET", "bookings/" + id, undefined, status),
        create: (body, status = 201) => request("POST", "bookings", body, status),
        cancel: (id, status) => request("DELETE", "bookings/" + id, undefined, status),
        confirm: (id, status) => request("POST", "bookings/" + id + "/confirm", undefined, status),
        patch: (id, body, status) => request("PATCH", "bookings/" + id, body, status),
        list: () => request("GET", "bookings").then((r) => r.bookings),
        nights: (a, b) =>
          request("GET", "availability?from=" + date(a) + "&to=" + date(b)).then((r) => r.nights),
      };
    }
    await delay(50);
  }
  await stop();
  throw new Error("Could not start production server");
}

test("booking API", async (t) => {
  mkdirSync(".work", { recursive: true });
  const dir = mkdtempSync(resolve(".work/db-test-"));
  const servers = [];
  const start = async (seconds) => {
    const server = await launch(dir + "/data", seconds);
    servers.push(server);
    return server;
  };
  t.after(async () => {
    await Promise.all(servers.map((s) => s.stop()));
    rmSync(dir, { recursive: true, force: true });
  });
  const [a, b] = await Promise.all([start(), start()]);
  const { pricePerNight: rate } = await a.request("GET", "room");
  assert.ok(Number.isSafeInteger(rate) && rate > 0);
  assert.deepEqual(await Promise.all([a.list(), b.list()]), [[], []]);

  await t.test("leap years, long searches and the calendar limits", async () => {
    const range = async (from, to) =>
      a.request("GET", "availability?from=" + from + "&to=" + to).then((r) => r.nights);
    assert.deepEqual(
      (await range("2000-02-28", "2000-03-02")).map((n) => n.date),
      ["2000-02-28", "2000-02-29", "2000-03-01"],
    );
    assert.deepEqual(
      (await range("2100-02-28", "2100-03-01")).map((n) => n.date),
      ["2100-02-28"],
    );
    assert.deepEqual(await range("0001-01-01", "0001-01-02"), [{ date: "0001-01-01", available: true }]);
    assert.deepEqual(await range("9999-12-30", "9999-12-31"), [{ date: "9999-12-30", available: true }]);
    const nights = await a.nights(0, 4097);
    assert.equal(nights.length, 4097);
    nights.forEach((n, i) => assert.deepEqual(n, { date: date(i), available: true }));
    for (const query of [
      "from=2028-01-01&to=2028-01-01",
      "from=2100-02-29&to=2100-03-01",
      "from=2030-01-01&from=2030-01-02&to=2030-01-05",
      "to=2029-06-03",
    ]) {
      await b.request("GET", "availability?" + query, undefined, 400);
    }
  });

  await t.test("bad inputs never create records", async () => {
    for (const x of ["", " ", null, 1, [], true, "x".repeat(101)]) await a.create(data(x, 5, 6), 400);
    for (const body of [
      "{",
      "null",
      "[]",
      {},
      data("Ada", -1, 2),
      data("Ada", 1, 0),
      data("Ada", 6, 6),
      data("Ada", 1, 32),
      ...["2029-02-29", "2030-10-32", "2030-4-01", " 2030-01-01", 5, ["2030-01-01"], null].map((checkIn) =>
        data("A", 1, 3, { checkIn }),
      ),
      ...[{ hold: 1 }, { hold: null }, { waitlist: "yes" }, { hold: true, waitlist: true }].map((flags) =>
        data("A", 1, 2, flags),
      ),
    ])
      await a.create(body, 400);
    for (const q of ["", "from=2027-02-29&to=2027-03-03", "from=2028-03-01&to=2028-02-01"]) {
      await a.request("GET", "availability?" + q, undefined, 400);
    }
    await a.get("missing", 404);
    await a.patch("missing", stay(1, 2), 404);
    await a.cancel("missing", 404);
    await a.confirm("missing", 404);
    assert.deepEqual(await a.list(), []);
  });

  await t.test("server sets the price, check-out is exclusive, changes are atomic", async () => {
    const first = await a.create(
      data("  Ada Lovelace  ", 50, 80, {
        totalPrice: -9,
        pricePerNight: 1,
        status: "cancelled",
        id: "bad",
        refundAmount: 999,
      }),
    );
    assert.notEqual(first.id, "bad");
    assert.deepEqual(first, {
      ...data("Ada Lovelace", 50, 80),
      id: first.id,
      status: "confirmed",
      holdExpiresAt: null,
      refundAmount: 0,
      totalPrice: 30 * rate,
    });
    await a.create(data("Overlap", 49, 51), 409);
    const next = await b.create(data("😀".repeat(100), 80, 81, { waitlist: true }));
    assert.equal(next.status, "confirmed");
    assert.deepEqual(
      await b.nights(79, 82),
      [false, false, true].map((available, i) => ({ date: date(79 + i), available })),
    );
    await a.patch(first.id, { checkOut: date(54) }, 400);
    await a.patch(first.id, stay(51, 81), 409);
    assert.deepEqual(await b.get(first.id), first);
    const queued = await a.create(data("Earliest", 50, 51, { waitlist: true }));
    const moved = await b.patch(first.id, { ...stay(51, 56), guestName: "X", totalPrice: 1 });
    assert.deepEqual(moved, { ...first, ...stay(51, 56), totalPrice: 5 * rate });
    assert.equal((await b.get(queued.id)).status, "confirmed");
    assert.deepEqual(
      (await a.list()).map((x) => x.id),
      [first.id, next.id, queued.id],
    );
  });

  await t.test("refund boundaries and idempotent operations", async () => {
    for (const day of [0, 1, 2, 6, 7, 20]) {
      const guest = await a.create(data("Refund", day, day + 1));
      assert.deepEqual(await a.confirm(guest.id), guest);
      const cancelled = await b.cancel(guest.id);
      assert.deepEqual(cancelled, {
        ...guest,
        status: "cancelled",
        refundAmount: day < 2 ? 0 : day < 7 ? Math.floor(rate / 2) : rate,
      });
      assert.deepEqual(await a.cancel(guest.id), cancelled);
      await a.confirm(guest.id, 409);
      await b.patch(guest.id, stay(0, 1), 409);
    }
    const held = await b.create(data("Temporary", 0, 1, { hold: true }));
    assert.equal(held.status, "held");
    assert.ok(Math.abs(Date.parse(held.holdExpiresAt) - Date.now() - 600000) < 2000);
    await a.patch(held.id, stay(20, 21), 409);
    await a.create(data("Busy", 0, 2), 409);
    assert.deepEqual(await a.confirm(held.id), { ...held, status: "confirmed", holdExpiresAt: null });
    assert.deepEqual(await a.confirm(held.id), await b.get(held.id));
  });

  await t.test("FIFO with skipped stays, waiting and held cancellations", async () => {
    const block = await a.create(data("Blocker", 101, 104, { hold: true }));
    const other = await b.create(data("Other", 104, 105));
    const [long, fits, later, removed, short] = await (async () => {
      const result = [];
      for (const [i, [x, y]] of [
        [101, 105],
        [100, 102],
        [101, 103],
        [102, 104],
        [102, 104],
      ].entries()) {
        result.push(await a.create(data("W" + i, x, y, { waitlist: true })));
      }
      return result;
    })();
    await a.confirm(fits.id, 409);
    await b.patch(fits.id, stay(800, 805), 409);
    assert.equal((await b.cancel(removed.id)).refundAmount, 0);
    assert.equal((await a.cancel(block.id)).refundAmount, 0);
    for (const x of [fits, short]) assert.equal((await b.get(x.id)).status, "confirmed");
    for (const x of [long, later]) assert.equal((await b.get(x.id)).status, "waiting");
    for (const x of [other, fits, short]) await b.cancel(x.id);
    assert.equal((await b.get(long.id)).status, "confirmed");
    assert.equal((await b.get(later.id)).status, "waiting");
  });

  await t.test("two independent servers, concurrent race to occupy and reclaim", async () => {
    const race = await Promise.all(
      Array.from({ length: 100 }, (_, i) => (i % 2 ? a : b).create(data("Racer " + i, 206, 208), null)),
    );
    assert.equal(race.filter((r) => r.status === 409).length, 99);
    const winner = race.find((r) => r.status === 201).json;
    const wait = await b.create(data("First in line", 206, 209, { waitlist: true }));
    await Promise.all([
      a.cancel(winner.id),
      ...Array.from({ length: 50 }, (_, i) => (i % 2 ? a : b).create(data("Racer " + i, 207, 208), 409)),
    ]);
    assert.equal((await a.get(wait.id)).status, "confirmed");
    const many = await Promise.all(
      Array.from({ length: 60 }, (_, i) =>
        (i % 2 ? a : b).create(data("Concurrent " + i, 300 + i, 301 + i)),
      ),
    );
    const ids = new Set((await a.list()).map((x) => x.id));
    assert.ok(many.every((g) => ids.has(g.id)));
  });

  await t.test("competing moves keep the losing stay intact", async () => {
    const initial = await Promise.all([
      a.create(data("From A", 451, 453)),
      b.create(data("From B", 454, 456)),
    ]);
    const standby = await Promise.all(
      initial.map((g, i) => b.create({ ...g, guestName: "Backup " + i, waitlist: true })),
    );
    const results = await Promise.all([
      a.patch(initial[0].id, stay(470, 475), null),
      b.patch(initial[1].id, stay(472, 476), null),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    const loser = results.findIndex((r) => r.status === 409);
    assert.deepEqual(await b.get(initial[loser].id), initial[loser]);
    assert.deepEqual(await a.get(standby[loser].id), standby[loser]);
    assert.equal((await b.get(standby[1 - loser].id)).status, "confirmed");
  });

  await t.test("overlapping concurrent requests keep the same order as a serial allocation", async () => {
    const batch = await Promise.all(
      Array.from({ length: 80 }, (_, i) => {
        const first = 500 + ((i * 13) % 21);
        return (i % 2 ? a : b).create(data("Guest " + i, first, first + 1 + (i % 5), { waitlist: true }));
      }),
    );
    const ids = new Set(batch.map((item) => item.id));
    const model = (await a.list()).filter((g) => ids.has(g.id)).map((g) => ({ ...g, status: "waiting" }));
    assert.equal(model.length, batch.length);
    const days = (g) =>
      Array.from({ length: (Date.parse(g.checkOut) - Date.parse(g.checkIn)) / 86400000 }, (_, i) =>
        new Date(Date.parse(g.checkIn) + i * 86400000).toISOString().slice(0, 10),
      );
    for (let pass = 0; pass < 12; pass++) {
      if (pass > 0) {
        const active = model.filter((g) => g.status === "confirmed");
        const current = active[(pass * 11) % active.length];
        await a.cancel(current.id);
        current.status = "cancelled";
        current.refundAmount = current.totalPrice;
      }
      const booked = new Set(model.filter((g) => g.status === "confirmed").flatMap(days));
      for (const guest of model) {
        if (guest.status !== "waiting" || days(guest).some((d) => booked.has(d))) continue;
        guest.status = "confirmed";
        for (const d of days(guest)) booked.add(d);
      }
      assert.deepEqual(
        (await b.list()).filter((g) => ids.has(g.id)),
        model,
      );
      for (const n of await b.nights(500, 526)) assert.equal(n.available, !booked.has(n.date));
    }
  });

  await t.test("different hold deadlines are replayed chronologically across downtime", async () => {
    const before = await a.list();
    await Promise.all([a.stop(), b.stop()]);
    const c = await start(1.8);
    assert.deepEqual(await c.list(), before);
    const h1 = await c.create(data("Hold 1", 400, 401, { hold: true }));
    await delay(50);
    const h2 = await c.create(data("Hold 2", 401, 402, { hold: true }));
    const both = await c.create(data("Both", 400, 402, { waitlist: true }));
    const one = await c.create(data("One", 400, 401, { waitlist: true }));
    const two = await c.create(data("Two", 401, 402, { waitlist: true }));
    assert.equal((await c.get(one.id)).status, "waiting");
    await c.stop();
    assert.ok(Date.now() < Date.parse(h1.holdExpiresAt));
    await delay(Date.parse(h2.holdExpiresAt) - Date.now() + 30);
    const d = await start();
    await d.create(data("New guest", 400, 401), 409);
    for (const held of [h1, h2]) {
      assert.deepEqual(await d.get(held.id), { ...held, status: "expired", holdExpiresAt: null });
      await d.cancel(held.id, 409);
      await d.confirm(held.id, 409);
    }
    assert.deepEqual(await d.get(both.id), both);
    assert.equal((await d.get(one.id)).status, "confirmed");
    assert.equal((await d.get(two.id)).status, "confirmed");
    assert.deepEqual((await d.list()).slice(0, before.length), before);
  });
});

test("abrupt restart, tied hold deadlines and missed check-ins", async (t) => {
  mkdirSync(".work", { recursive: true });
  const dir = mkdtempSync(resolve(".work/clock-test-"));
  let server;
  t.after(async () => {
    if (server) await server.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  const noon = today + 12 * 3600 * 1000;
  server = await launch(dir, 60, noon);
  const left = await server.create(data("Left", 10, 11, { hold: true }));
  const right = await server.create(data("Right", 11, 12, { hold: true }));
  const first = await server.create(data("Both", 10, 12, { waitlist: true }));
  const later = await server.create(data("Later", 10, 11, { waitlist: true }));
  const block = await server.create(data("Late departure", 0, 3));
  const missed = await server.create(data("Yesterday", 0, 2, { waitlist: true }));
  const valid = await server.create(data("Tomorrow", 1, 2, { waitlist: true }));
  assert.equal(left.holdExpiresAt, new Date(noon + 60000).toISOString());
  assert.equal(right.holdExpiresAt, left.holdExpiresAt);
  const before = await server.list();
  await server.stop("SIGKILL");
  server = await launch(dir, 900, noon + 59999);
  assert.deepEqual(await server.list(), before);
  await server.stop();
  server = await launch(dir, 900, noon + 60000);
  await server.confirm(left.id, 409);
  assert.equal((await server.get(left.id)).status, "expired");
  assert.equal((await server.get(right.id)).status, "expired");
  assert.equal((await server.get(first.id)).status, "confirmed");
  assert.deepEqual(await server.get(later.id), later);
  await server.stop();
  server = await launch(dir, 900, today + 86400000);
  await server.cancel(block.id);
  assert.deepEqual(await server.get(missed.id), missed);
  assert.equal((await server.get(valid.id)).status, "confirmed");
  await server.create(data("Late", 0, 1), 400);
});

test("simultaneous first writes on four servers, then 50 contested queue handoffs", async (t) => {
  mkdirSync(".work", { recursive: true });
  const dir = mkdtempSync(resolve(".work/burst-test-"));
  const servers = [];
  t.after(async () => {
    await Promise.all(servers.map((s) => s.stop()));
    rmSync(dir, { recursive: true, force: true });
  });
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      servers.push(await launch(dir));
    }),
  );
  const server = (i) => servers[i % servers.length];
  async function burst(count, task) {
    let next = 0;
    const results = [];
    await Promise.all(
      Array.from({ length: 100 }, async () => {
        while (next < count) {
          const i = next++;
          results[i] = await task(i);
        }
      }),
    );
    return results;
  }
  const requests = await burst(1000, (i) => server(i).create(data("Same dates " + i, 10, 13), null));
  assert.equal(requests.filter((r) => r.status === 201).length, 1);
  assert.equal(requests.filter((r) => r.status === 409).length, 999);
  const stays = await burst(1000, (i) => server(i).create(data("Distinct " + i, 30 + i, 31 + i)));
  const wait = await burst(500, (i) => server(i).create(data("In line " + i, 10, 12, { waitlist: true })));
  assert.ok(wait.every((g) => g.status === "waiting"));
  const original = await server(0).list();
  const waiting = original.filter((g) => g.status === "waiting");
  assert.equal(original.length, 1501);
  assert.equal(waiting.length, 500);
  let current = original[0];
  for (let i = 0; i < 50; i++) {
    await Promise.all([
      server(i).cancel(current.id),
      ...Array.from({ length: 16 }, (_, j) => server(j).create(data("Late " + j, 10, 11), 409)),
    ]);
    current = await server(i + 1).get(waiting[i].id);
    assert.equal(current.status, "confirmed");
  }
  const result = await server(3).list();
  assert.deepEqual(
    result.map((g) => g.id),
    original.map((g) => g.id),
  );
  const ledger = new Map(result.map((g) => [g.id, g]));
  for (const stay of stays) assert.deepEqual(ledger.get(stay.id), stay);
  assert.equal(result.filter((g) => g.status === "confirmed").length, 1001);
  assert.equal(result.filter((g) => g.status === "cancelled").length, 50);
  assert.equal(result.filter((g) => g.status === "waiting").length, 450);
});
