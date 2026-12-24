// End-to-end tests of the booking API against the built app.
// Run `npm run build` first, then `npm test`.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { DatabaseSync } from "node:sqlite";

const root = path.resolve(import.meta.dirname, "..");
const scratch = path.join(root, ".tmp");
mkdirSync(scratch, { recursive: true });
const DATA_DIR = path.join(mkdtempSync(path.join(scratch, "test-")), "not-yet-created");
const PORT = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}`;
const HOLD_SECONDS = 2;
const PRICE = 42000;

let server;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

async function start() {
  server = spawn(path.join(root, "node_modules/.bin/next"), ["start"], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT), DATA_DIR, HOLD_SECONDS: String(HOLD_SECONDS) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  server.stdout.on("data", (d) => (log += d));
  server.stderr.on("data", (d) => (log += d));
  for (let i = 0; i < 100; i++) {
    try {
      await fetch(`${BASE}/api/room`);
      return;
    } catch {
      await sleep(100);
    }
  }
  throw new Error("server did not start\n" + log);
}

async function stop(signal = "SIGTERM") {
  const exited = new Promise((r) => server.once("exit", r));
  server.kill(signal);
  await exited;
}

async function api(method, url, body) {
  const res = await fetch(BASE + url, {
    method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const book = (guestName, from, to, extra = {}) =>
  api("POST", "/api/bookings", { guestName, checkIn: day(from), checkOut: day(to), ...extra });
const get = async (id) => (await api("GET", `/api/bookings/${id}`)).body;
const cancel = (id) => api("DELETE", `/api/bookings/${id}`);

function isError(res, status) {
  assert.equal(res.status, status, JSON.stringify(res.body));
  assert.equal(typeof res.body.error, "string");
  assert.ok(res.body.error.length > 0);
}

before(start);
after(async () => {
  await stop();
  rmSync(path.dirname(DATA_DIR), { recursive: true, force: true });
});

describe("room and availability", () => {
  test("describes the room", async () => {
    const res = await api("GET", "/api/room");
    assert.equal(res.status, 200);
    assert.equal(res.body.pricePerNight, PRICE);
    assert.ok(res.body.name && res.body.description);
  });

  test("lists every night in order, excluding 'to'", async () => {
    const res = await api("GET", "/api/availability?from=2028-02-27&to=2028-03-02");
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.nights.map((n) => n.date), ["2028-02-27", "2028-02-28", "2028-02-29", "2028-03-01"]);
    assert.ok(res.body.nights.every((n) => n.available === true));
  });

  test("rejects bad ranges", async () => {
    for (const q of ["", "?from=2028-01-01", "?from=2028-02-30&to=2028-03-02", "?from=2028-3-1&to=2028-03-02", "?from=2028-03-02&to=2028-03-01", "?from=0001-01-01&to=9999-12-31"]) {
      isError(await api("GET", "/api/availability" + q), 400);
    }
  });
});

describe("creating bookings", () => {
  test("confirms with the hotel's price, ignoring any price sent", async () => {
    const res = await book("  Ada Lovelace  ", 100, 103, { totalPrice: 1, pricePerNight: 1, status: "held" });
    assert.equal(res.status, 201);
    assert.equal(res.body.guestName, "Ada Lovelace");
    assert.equal(res.body.totalPrice, 3 * PRICE);
    assert.equal(res.body.status, "confirmed");
    assert.equal(res.body.holdExpiresAt, null);
    assert.equal(res.body.refundAmount, 0);
    assert.deepEqual(await get(res.body.id), res.body);
  });

  test("refuses overlaps but lets the check-out day be reused", async () => {
    isError(await book("B", 102, 104), 409);
    isError(await book("B", 99, 101), 409);
    isError(await book("B", 101, 102), 409);
    assert.equal((await book("B", 103, 104)).status, 201);
    assert.equal((await book("C", 99, 100)).status, 201);
  });

  test("rejects invalid requests", async () => {
    const good = { guestName: "A", checkIn: day(200), checkOut: day(201) };
    const bad = [
      "not json",
      "[]",
      "null",
      "",
      { ...good, guestName: "" },
      { ...good, guestName: "    " },
      { ...good, guestName: "x".repeat(101) },
      { ...good, guestName: 5 },
      { ...good, checkIn: undefined },
      { ...good, checkIn: day(-1), checkOut: day(2) },
      { ...good, checkOut: day(200) },
      { ...good, checkOut: day(199) },
      { ...good, checkOut: day(231) },
      { ...good, checkIn: "2027-02-29", checkOut: "2027-03-02" },
      { ...good, checkIn: day(200) + "T00:00:00Z" },
      { ...good, hold: "yes" },
      { ...good, waitlist: 1 },
      { ...good, hold: true, waitlist: true },
    ];
    for (const body of bad) isError(await api("POST", "/api/bookings", body), 400);
  });

  test("accepts the edge cases", async () => {
    assert.equal((await book("x".repeat(100), 200, 230)).status, 201);
    assert.equal((await book("  " + "y".repeat(100) + "  ", 0, 1)).status, 201);
  });

  test("lists bookings oldest first", async () => {
    const { body } = await api("GET", "/api/bookings");
    assert.equal(body.bookings[0].guestName, "Ada Lovelace");
    assert.equal(body.bookings.at(-1).guestName, "y".repeat(100));
  });

  test("unknown ids and paths are JSON 404s", async () => {
    isError(await api("GET", "/api/bookings/nope"), 404);
    isError(await api("DELETE", "/api/bookings/nope"), 404);
    isError(await api("POST", "/api/bookings/nope/confirm"), 404);
    isError(await api("PATCH", "/api/bookings/nope", { checkIn: day(5), checkOut: day(6) }), 404);
    isError(await api("GET", "/api/nothing"), 404);
  });
});

describe("holds, moves, cancelling and refunds", () => {
  test("hold then confirm, idempotently", async () => {
    const before = Date.now();
    const held = (await book("H", 300, 302, { hold: true })).body;
    assert.equal(held.status, "held");
    const expires = Date.parse(held.holdExpiresAt);
    assert.ok(Math.abs(expires - before - HOLD_SECONDS * 1000) < 1000);
    isError(await book("I", 301, 303), 409);
    const first = await api("POST", `/api/bookings/${held.id}/confirm`);
    assert.equal(first.status, 200);
    assert.equal(first.body.status, "confirmed");
    assert.equal(first.body.holdExpiresAt, null);
    assert.deepEqual((await api("POST", `/api/bookings/${held.id}/confirm`)).body, first.body);
  });

  test("an expired hold frees its nights and can't be used", async () => {
    const held = (await book("E", 310, 312, { hold: true })).body;
    await sleep(HOLD_SECONDS * 1000 + 100);
    const now = await get(held.id);
    assert.equal(now.status, "expired");
    assert.equal(now.holdExpiresAt, null);
    isError(await api("POST", `/api/bookings/${held.id}/confirm`), 409);
    isError(await cancel(held.id), 409);
    const nights = (await api("GET", `/api/availability?from=${day(310)}&to=${day(312)}`)).body.nights;
    assert.ok(nights.every((n) => n.available));
    assert.equal((await book("F", 310, 312)).status, 201);
  });

  test("moves a booking, even onto its own nights, and re-prices it", async () => {
    const a = (await book("M", 320, 323)).body;
    const b = (await book("N", 326, 328)).body;
    const moved = await api("PATCH", `/api/bookings/${a.id}`, { checkIn: day(321), checkOut: day(326) });
    assert.equal(moved.status, 200);
    assert.equal(moved.body.id, a.id);
    assert.equal(moved.body.totalPrice, 5 * PRICE);
    isError(await api("PATCH", `/api/bookings/${a.id}`, { checkIn: day(325), checkOut: day(327) }), 409);
    isError(await api("PATCH", `/api/bookings/${a.id}`, { checkIn: day(325) }), 400);
    assert.deepEqual(await get(a.id), moved.body);
    const held = (await book("O", 330, 331, { hold: true })).body;
    isError(await api("PATCH", `/api/bookings/${held.id}`, { checkIn: day(340), checkOut: day(341) }), 409);
    await cancel(b.id);
    isError(await api("PATCH", `/api/bookings/${b.id}`, { checkIn: day(340), checkOut: day(341) }), 409);
  });

  test("refunds by days until check-in", async () => {
    // Nights near today may be taken by earlier tests, so free them first.
    for (const b of (await api("GET", "/api/bookings")).body.bookings) {
      if (b.checkIn < day(15) && b.status === "confirmed") await cancel(b.id);
    }
    const cases = [[0, 0], [1, 0], [2, 0.5], [6, 0.5], [7, 1], [12, 1]];
    for (const [offset, share] of cases) {
      const b = (await book("R", offset, offset + 1)).body;
      const res = await cancel(b.id);
      assert.equal(res.status, 200);
      assert.equal(res.body.status, "cancelled");
      assert.equal(res.body.refundAmount, Math.floor(PRICE * share), `offset ${offset}`);
      assert.deepEqual((await cancel(b.id)).body, res.body, "cancelling twice changes nothing");
    }
  });

  test("held and waiting cancellations refund nothing", async () => {
    const held = (await book("H", 350, 352, { hold: true })).body;
    const waiting = (await book("W", 350, 351, { waitlist: true })).body;
    assert.equal(waiting.status, "waiting");
    const w = await cancel(waiting.id);
    assert.equal(w.body.status, "cancelled");
    assert.equal(w.body.refundAmount, 0);
    const h = await cancel(held.id);
    assert.equal(h.body.refundAmount, 0);
    assert.equal(h.body.holdExpiresAt, null);
  });
});

describe("waiting list", () => {
  test("confirms straight away if the nights are free", async () => {
    assert.equal((await book("Q", 400, 402, { waitlist: true })).body.status, "confirmed");
  });

  test("serves oldest first, skipping those that don't fit", async () => {
    const a = (await book("A", 410, 412)).body;
    const b = (await book("B", 412, 414)).body;
    const big = (await book("big", 410, 414, { waitlist: true })).body;
    const first = (await book("first", 410, 412, { waitlist: true })).body;
    const second = (await book("second", 411, 412, { waitlist: true })).body;
    isError(await api("POST", `/api/bookings/${big.id}/confirm`), 409);
    await cancel(a.id);
    assert.equal((await get(big.id)).status, "waiting");
    assert.equal((await get(first.id)).status, "confirmed");
    assert.equal((await get(second.id)).status, "waiting");
    isError(await book("newcomer", 411, 412), 409);
    await api("PATCH", `/api/bookings/${first.id}`, { checkIn: day(420), checkOut: day(422) });
    assert.equal((await get(second.id)).status, "confirmed", "moving a booking frees nights");
    assert.equal((await get(big.id)).status, "waiting");
    await cancel(second.id);
    await cancel(b.id);
    assert.equal((await get(big.id)).status, "confirmed");
  });

  test("is served the moment a hold expires", async () => {
    await book("H", 430, 432, { hold: true });
    const w = (await book("W", 430, 432, { waitlist: true })).body;
    await sleep(HOLD_SECONDS * 1000 + 100);
    isError(await book("newcomer", 430, 431), 409);
    assert.equal((await get(w.id)).status, "confirmed");
  });
});

describe("restarts", () => {
  test("keeps everything, and replays expiries in order without extending holds", async () => {
    const kept = (await book("Kept", 500, 503)).body;
    // Hold A runs out before hold B. The older waiter needs both; the newer only A.
    const holdA = (await book("A", 510, 512, { hold: true })).body;
    await sleep(600);
    const holdB = (await book("B", 512, 514, { hold: true })).body;
    const older = (await book("older", 510, 514, { waitlist: true })).body;
    const newer = (await book("newer", 510, 512, { waitlist: true })).body;
    await stop("SIGKILL");
    await sleep(HOLD_SECONDS * 1000 + 500);
    await start();
    assert.equal((await get(holdA.id)).status, "expired");
    assert.equal((await get(holdB.id)).status, "expired");
    assert.equal((await get(newer.id)).status, "confirmed", "A's expiry must be handled first");
    assert.equal((await get(older.id)).status, "waiting");
    assert.deepEqual(await get(kept.id), kept);
  });

  test("never confirms a waiting booking whose check-in has passed", async () => {
    const blocker = (await book("blocker", 600, 601)).body;
    const stale = (await book("stale", 600, 601, { waitlist: true })).body;
    const db = new DatabaseSync(path.join(DATA_DIR, "bookings.db"));
    db.prepare("UPDATE bookings SET check_in = ?, check_out = ? WHERE id IN (?, ?)").run(day(-2), day(-1), blocker.id, stale.id);
    db.close();
    await cancel(blocker.id);
    assert.equal((await get(stale.id)).status, "waiting");
  });
});

describe("many guests at once", () => {
  test("only one of 60 simultaneous requests gets the night", async () => {
    const results = await Promise.all(Array.from({ length: 60 }, (_, i) => book(`g${i}`, 700, 702, i % 2 ? { hold: true } : {})));
    assert.equal(results.filter((r) => r.status === 201).length, 1);
    assert.equal(results.filter((r) => r.status === 409).length, 59);
  });

  test("random traffic never double-books or strands a waiter", async () => {
    const ids = [];
    let seed = 7;
    const rand = (n) => (seed = (seed * 48271) % 2147483647) % n;
    for (let round = 0; round < 12; round++) {
      await Promise.all(
        Array.from({ length: 25 }, async () => {
          const from = 800 + rand(30);
          const to = from + 1 + rand(4);
          const pick = rand(10);
          if (pick < 5 || ids.length === 0) {
            const r = await book("r", from, to, pick === 0 ? { hold: true } : pick < 3 ? { waitlist: true } : {});
            if (r.status === 201) ids.push(r.body.id);
          } else if (pick < 7) await cancel(ids[rand(ids.length)]);
          else if (pick < 9) await api("PATCH", `/api/bookings/${ids[rand(ids.length)]}`, { checkIn: day(from), checkOut: day(to) });
          else await api("POST", `/api/bookings/${ids[rand(ids.length)]}/confirm`);
        }),
      );
      if (round === 6) await sleep(HOLD_SECONDS * 1000 + 100);
      const all = (await api("GET", "/api/bookings")).body.bookings.filter((b) => ids.includes(b.id));
      const taken = new Map();
      for (const b of all.filter((b) => b.status === "held" || b.status === "confirmed")) {
        for (let d = Date.parse(b.checkIn); d < Date.parse(b.checkOut); d += 86_400_000) {
          assert.ok(!taken.has(d), `double booking: ${b.id} and ${taken.get(d)}`);
          taken.set(d, b.id);
        }
      }
      for (const w of all.filter((b) => b.status === "waiting")) {
        let blocked = false;
        for (let d = Date.parse(w.checkIn); d < Date.parse(w.checkOut); d += 86_400_000) blocked ||= taken.has(d);
        assert.ok(blocked, `waiting booking ${w.id} should have been confirmed`);
      }
    }
  });
});
