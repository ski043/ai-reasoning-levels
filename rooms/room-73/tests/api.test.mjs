// Black-box tests of the booking API against a production server.
// Usage: npm run build && npm run test:api
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { after, describe, test } from "node:test";

const PORT = Number(process.env.TEST_PORT || 3917);
const BASE = `http://127.0.0.1:${PORT}`;
const ROOT = new URL("..", import.meta.url).pathname;
const DATA = `${ROOT}.work/test-data`;
let server;

async function start(env = {}) {
  server = spawn("node", ["node_modules/next/dist/bin/next", "start"], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA, ...env },
    stdio: ["ignore", "ignore", "inherit"],
  });
  for (let i = 0; i < 200; i++) {
    try {
      if ((await fetch(`${BASE}/api/room`)).ok) return;
    } catch {}
    await sleep(100);
  }
  throw new Error("server did not start");
}
async function stop() {
  if (!server) return;
  const gone = new Promise((done) => server.once("exit", done));
  server.kill("SIGKILL"); // a crash, not a polite shutdown
  await gone;
  server = undefined;
}
async function fresh(env) {
  await stop();
  rmSync(DATA, { recursive: true, force: true });
  await start(env);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

async function call(method, path, body, raw) {
  const response = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  const text = await response.text();
  const parsed = text ? JSON.parse(text) : null;
  if ([400, 404, 409].includes(response.status)) {
    assert.equal(typeof parsed.error, "string", `${method} ${path} needs an error message`);
    assert.deepEqual(Object.keys(parsed), ["error"]);
  }
  return { status: response.status, body: parsed };
}
const book = (from, to, extra = {}, name = "Ada Lovelace") =>
  call("POST", "/api/bookings", { guestName: name, checkIn: day(from), checkOut: day(to), ...extra });
const get = async (id) => (await call("GET", `/api/bookings/${id}`)).body;
const nights = async (from, to) =>
  (await call("GET", `/api/availability?from=${day(from)}&to=${day(to)}`)).body.nights;

mkdirSync(`${ROOT}.work`, { recursive: true });
after(async () => {
  await stop();
  rmSync(DATA, { recursive: true, force: true });
});

describe("rules", () => {
  test("room", async () => {
    await fresh();
    const { status, body } = await call("GET", "/api/room");
    assert.equal(status, 200);
    assert.ok(body.name && body.description && Number.isInteger(body.pricePerNight) && body.pricePerNight > 0);
  });

  test("availability", async () => {
    const list = await nights(3, 6);
    assert.deepEqual(list, [3, 4, 5].map((n) => ({ date: day(n), available: true })));
    assert.deepEqual(await nights(3, 3), []);
    for (const query of [
      "",
      "?from=2027-02-30&to=2027-03-02",
      `?from=${day(5)}&to=${day(1)}`,
      "?from=0001-01-01&to=9999-12-31",
    ]) {
      assert.equal((await call("GET", `/api/availability${query}`)).status, 400, query);
    }
  });

  test("creating and validating", async () => {
    await fresh();
    const made = await book(10, 13, {}, "  Grace Hopper  ");
    assert.equal(made.status, 201);
    assert.deepEqual(Object.keys(made.body).sort(), [
      "checkIn", "checkOut", "guestName", "holdExpiresAt", "id", "refundAmount", "status", "totalPrice",
    ]);
    assert.equal(made.body.guestName, "Grace Hopper");
    assert.equal(made.body.status, "confirmed");
    assert.equal(made.body.totalPrice, 3 * 36500);
    assert.equal(made.body.holdExpiresAt, null);
    assert.equal(made.body.refundAmount, 0);

    const price = await book(20, 21, { totalPrice: 1, pricePerNight: 1, status: "held" });
    assert.equal(price.body.totalPrice, 36500);
    assert.equal(price.body.status, "confirmed");

    const good = { guestName: "A", checkIn: day(40), checkOut: day(41) };
    const bad = [
      {}, [], null, "x", 3,
      { ...good, guestName: "" }, { ...good, guestName: "    " }, { ...good, guestName: "a".repeat(101) },
      { ...good, guestName: 7 }, { ...good, checkIn: "2027-02-30" }, { ...good, checkIn: "2027-3-1" },
      { ...good, checkIn: `${day(40)}T00:00:00Z` }, { ...good, checkIn: day(-1) },
      { ...good, checkOut: day(40) }, { ...good, checkOut: day(39) }, { ...good, checkOut: day(71) },
      { ...good, hold: true, waitlist: true }, { ...good, hold: "true" }, { ...good, waitlist: 1 },
      { ...good, hold: null },
    ];
    for (const body of bad) {
      assert.equal((await call("POST", "/api/bookings", body)).status, 400, JSON.stringify(body));
    }
    assert.equal((await call("POST", "/api/bookings", undefined, "{nope")).status, 400);
    assert.equal((await call("POST", "/api/bookings", undefined, "")).status, 400);
    assert.equal((await book(100, 130, {}, "a".repeat(100))).status, 201);
    assert.equal((await book(0, 1, {}, "Tonight")).status, 201);
    assert.equal((await call("GET", "/api/bookings")).body.bookings.length, 4);
  });

  test("one guest per night, check-out day is free", async () => {
    await fresh();
    assert.equal((await book(10, 13)).status, 201);
    for (const [from, to] of [[10, 13], [9, 11], [12, 14], [11, 12], [8, 20]]) {
      assert.equal((await book(from, to)).status, 409);
      assert.equal((await book(from, to, { hold: true })).status, 409);
    }
    assert.equal((await book(13, 15)).status, 201);
    assert.equal((await book(8, 10)).status, 201);
    assert.deepEqual((await nights(7, 16)).map((n) => n.available), [true, false, false, false, false, false, false, false, true]);
  });

  test("reading and confirming", async () => {
    await fresh();
    const a = (await book(10, 12, {}, "one")).body;
    const b = (await book(12, 14, { hold: true }, "two")).body;
    const c = (await book(10, 12, { waitlist: true }, "three")).body;
    assert.equal(b.status, "held");
    assert.ok(Math.abs(Date.parse(b.holdExpiresAt) - Date.now() - 600_000) < 5000);
    assert.equal(c.status, "waiting");
    const all = (await call("GET", "/api/bookings")).body.bookings;
    assert.deepEqual(all.map((x) => x.guestName), ["one", "two", "three"]);
    assert.deepEqual(await get(a.id), a);
    assert.equal((await call("GET", "/api/bookings/nope")).status, 404);
    assert.equal((await call("POST", "/api/bookings/nope/confirm")).status, 404);
    assert.equal((await call("GET", "/api/nonsense")).status, 404);

    const confirmed = await call("POST", `/api/bookings/${b.id}/confirm`);
    assert.equal(confirmed.status, 200);
    assert.equal(confirmed.body.status, "confirmed");
    assert.equal(confirmed.body.holdExpiresAt, null);
    assert.deepEqual((await call("POST", `/api/bookings/${b.id}/confirm`)).body, confirmed.body);
    assert.equal((await call("POST", `/api/bookings/${c.id}/confirm`)).status, 409);
    const d = (await book(20, 21)).body;
    await call("DELETE", `/api/bookings/${d.id}`);
    assert.equal((await call("POST", `/api/bookings/${d.id}/confirm`)).status, 409);
  });

  test("moving", async () => {
    await fresh();
    const a = (await book(10, 13)).body;
    const b = (await book(15, 17)).body;
    const moved = await call("PATCH", `/api/bookings/${a.id}`, { checkIn: day(11), checkOut: day(15) });
    assert.equal(moved.status, 200);
    assert.equal(moved.body.id, a.id);
    assert.equal(moved.body.totalPrice, 4 * 36500);
    assert.equal((await nights(10, 11))[0].available, true);
    const clash = await call("PATCH", `/api/bookings/${a.id}`, { checkIn: day(14), checkOut: day(16) });
    assert.equal(clash.status, 409);
    assert.deepEqual(await get(a.id), moved.body);
    assert.equal((await call("PATCH", `/api/bookings/${a.id}`, { checkIn: day(30) })).status, 400);
    assert.equal((await call("PATCH", `/api/bookings/${a.id}`, { checkIn: day(-2), checkOut: day(3) })).status, 400);
    assert.equal((await call("PATCH", "/api/bookings/nope", { checkIn: day(3), checkOut: day(4) })).status, 404);
    const held = (await book(40, 41, { hold: true })).body;
    const waiting = (await book(40, 41, { waitlist: true })).body;
    for (const other of [held, waiting]) {
      assert.equal((await call("PATCH", `/api/bookings/${other.id}`, { checkIn: day(50), checkOut: day(51) })).status, 409);
    }
    await call("DELETE", `/api/bookings/${b.id}`);
    assert.equal((await call("PATCH", `/api/bookings/${b.id}`, { checkIn: day(50), checkOut: day(51) })).status, 409);
  });

  test("cancelling and refunds", async () => {
    await fresh();
    const cases = [[0, 0], [1, 0], [2, 0.5], [6, 0.5], [7, 1], [60, 1]];
    for (const [days, share] of cases) {
      const made = (await book(days, days + 1)).body;
      const gone = await call("DELETE", `/api/bookings/${made.id}`);
      assert.equal(gone.status, 200);
      assert.equal(gone.body.status, "cancelled");
      assert.equal(gone.body.refundAmount, Math.floor(made.totalPrice * share), `${days} days`);
      assert.deepEqual((await call("DELETE", `/api/bookings/${made.id}`)).body, gone.body);
      assert.equal((await nights(days, days + 1))[0].available, true);
    }
    const held = (await book(70, 71, { hold: true })).body;
    const waiting = (await book(70, 71, { waitlist: true })).body;
    for (const other of [waiting, held]) {
      const gone = await call("DELETE", `/api/bookings/${other.id}`);
      assert.equal(gone.body.status, "cancelled");
      assert.equal(gone.body.refundAmount, 0);
      assert.equal(gone.body.holdExpiresAt, null);
    }
    assert.equal((await call("DELETE", "/api/bookings/nope")).status, 404);
  });

  test("waiting list: in order, skipping those that do not fit", async () => {
    await fresh();
    const a = (await book(10, 12)).body;
    const b = (await book(12, 14)).body;
    const big = (await book(10, 14, { waitlist: true }, "big")).body;
    const first = (await book(10, 12, { waitlist: true }, "first")).body;
    const second = (await book(10, 11, { waitlist: true }, "second")).body;
    const free = (await book(30, 31, { waitlist: true }, "free")).body;
    assert.equal(free.status, "confirmed");

    await call("DELETE", `/api/bookings/${a.id}`);
    assert.equal((await get(big.id)).status, "waiting");
    assert.equal((await get(first.id)).status, "confirmed");
    assert.equal((await get(second.id)).status, "waiting");
    assert.equal((await book(10, 11)).status, 409);

    // Moving a booking frees nights too.
    const third = (await book(12, 13, { waitlist: true }, "third")).body;
    assert.equal(third.status, "waiting");
    await call("PATCH", `/api/bookings/${b.id}`, { checkIn: day(20), checkOut: day(22) });
    assert.equal((await get(third.id)).status, "confirmed");
    assert.equal((await get(big.id)).status, "waiting");
    await call("DELETE", `/api/bookings/${first.id}`);
    assert.equal((await get(second.id)).status, "confirmed");
  });

  test("holds expire and serve the waiting list", async () => {
    await fresh({ HOLD_SECONDS: "2" });
    const held = (await book(10, 12, { hold: true })).body;
    const waiting = (await book(10, 12, { waitlist: true })).body;
    assert.equal((await nights(10, 11))[0].available, false);
    await sleep(2200);
    assert.equal((await nights(10, 11))[0].available, false, "the waiting guest has it now");
    assert.equal((await get(held.id)).status, "expired");
    assert.equal((await get(held.id)).holdExpiresAt, null);
    assert.equal((await get(waiting.id)).status, "confirmed");
    assert.equal((await call("POST", `/api/bookings/${held.id}/confirm`)).status, 409);
    assert.equal((await call("DELETE", `/api/bookings/${held.id}`)).status, 409);
  });

  test("holds that ran out while the app was down are handled in order", async () => {
    await fresh({ HOLD_SECONDS: "3" });
    const a = (await book(10, 12, { hold: true }, "A")).body;
    await sleep(700);
    const b = (await book(12, 14, { hold: true }, "B")).body;
    const both = (await book(10, 14, { waitlist: true }, "needs both")).body;
    const one = (await book(10, 11, { waitlist: true }, "needs A")).body;
    const before = (await call("GET", "/api/bookings")).body;
    await stop();
    await sleep(4000);
    await start({ HOLD_SECONDS: "600" });
    assert.equal(before.bookings.length, 4);
    assert.equal((await get(a.id)).status, "expired");
    assert.equal((await get(b.id)).status, "expired");
    // A ran out first, when only "needs A" fitted. "needs both" never fitted.
    assert.equal((await get(one.id)).status, "confirmed");
    assert.equal((await get(both.id)).status, "waiting");
  });

  test("bookings survive a crash, and a restart does not extend a hold", async () => {
    await fresh();
    const held = (await book(10, 12, { hold: true })).body;
    const sure = (await book(12, 14)).body;
    const wait = (await book(12, 14, { waitlist: true })).body;
    await stop();
    await start();
    assert.deepEqual((await call("GET", "/api/bookings")).body.bookings, [held, sure, wait]);
  });

  test("many guests at once", async () => {
    await fresh();
    const same = await Promise.all(Array.from({ length: 80 }, (_, i) => book(10, 12, { hold: i % 2 === 0 })));
    assert.equal(same.filter((r) => r.status === 201).length, 1);
    assert.equal(same.filter((r) => r.status === 409).length, 79);

    let seed = 7;
    const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
    const ids = [];
    for (let round = 0; round < 4; round++) {
      const results = await Promise.all(
        Array.from({ length: 100 }, () => {
          const from = 20 + random(20);
          const kind = random(6);
          if (kind === 0 && ids.length) return call("DELETE", `/api/bookings/${ids[random(ids.length)]}`);
          if (kind === 1 && ids.length) {
            return call("PATCH", `/api/bookings/${ids[random(ids.length)]}`, { checkIn: day(from), checkOut: day(from + 1 + random(4)) });
          }
          return book(from, from + 1 + random(4), kind === 2 ? { waitlist: true } : kind === 3 ? { hold: true } : {});
        }),
      );
      for (const r of results) {
        assert.ok([200, 201, 409].includes(r.status), `unexpected ${r.status} ${JSON.stringify(r.body)}`);
        if (r.status === 201) ids.push(r.body.id);
      }
      const all = (await call("GET", "/api/bookings")).body.bookings;
      const taken = new Set();
      for (const x of all.filter((x) => x.status === "held" || x.status === "confirmed")) {
        for (let d = Date.parse(x.checkIn); d < Date.parse(x.checkOut); d += 86_400_000) {
          assert.ok(!taken.has(d), "double booking");
          taken.add(d);
        }
      }
      for (const x of all.filter((x) => x.status === "waiting")) {
        let fits = true;
        for (let d = Date.parse(x.checkIn); d < Date.parse(x.checkOut); d += 86_400_000) fits &&= !taken.has(d);
        assert.ok(!fits, "a waiting guest was left out although the nights are free");
      }
    }
  });
});
