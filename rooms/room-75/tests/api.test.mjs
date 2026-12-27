/**
 * Checks every rule in SPEC.md against the real production server.
 * Run `npm run build` first, then `npm run test:api`.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HOLD_SECONDS = 3;
// ask the system for a port nobody else is using
const PORT = await new Promise((resolve) => {
  const probe = createServer().listen(0, () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});
const BASE = `http://127.0.0.1:${PORT}`;
const sandbox = mkdtempSync(path.join(tmpdir(), "last-minute-"));
const dataDir = path.join(sandbox, "nested", "data"); // does not exist yet

let server;

async function start() {
  server = spawn(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "start"], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, HOLD_SECONDS: String(HOLD_SECONDS) },
    stdio: ["ignore", "ignore", "inherit"],
  });
  for (let attempt = 0; attempt < 300; attempt++) {
    if (server.exitCode !== null) break;
    try {
      if ((await fetch(`${BASE}/api/room`)).ok) return;
    } catch {
      /* not listening yet */
    }
    await sleep(100);
  }
  throw new Error("server did not start");
}

async function stop(signal = "SIGTERM") {
  if (!server || server.exitCode !== null) return;
  const gone = new Promise((resolve) => server.once("exit", resolve));
  server.kill(signal);
  await gone;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function call(method, url, body, raw) {
  const response = await fetch(BASE + url, {
    method,
    headers: body === undefined && raw === undefined ? {} : { "Content-Type": "application/json" },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  const text = await response.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    /* non-JSON answer */
  }
  return { status: response.status, data, headers: response.headers };
}

const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
let cursor = 40;
/** A fresh block of nights no other test touches. */
const block = (nights = 10) => {
  const startAt = cursor;
  cursor += nights + 2;
  return (offset) => day(startAt + offset);
};

const book = (checkIn, checkOut, extra = {}, guestName = "Ada Lovelace") =>
  call("POST", "/api/bookings", { guestName, checkIn, checkOut, ...extra });
const get = async (id) => (await call("GET", `/api/bookings/${id}`)).data;
const free = async (from, to) =>
  (await call("GET", `/api/availability?from=${from}&to=${to}`)).data.nights.map((n) => n.available);

function assertError(response, status) {
  assert.equal(response.status, status, JSON.stringify(response.data));
  assert.equal(typeof response.data?.error, "string");
  assert.ok(response.data.error.length > 0);
}

let PRICE;

before(async () => {
  assert.ok(existsSync(path.join(root, ".next")), "run `npm run build` first");
  await start();
});

after(async () => {
  await stop();
  rmSync(sandbox, { recursive: true, force: true });
});

describe("room and availability", () => {
  it("describes the room", async () => {
    const { status, data } = await call("GET", "/api/room");
    assert.equal(status, 200);
    assert.deepEqual(Object.keys(data).sort(), ["description", "name", "pricePerNight"]);
    assert.ok(Number.isInteger(data.pricePerNight) && data.pricePerNight > 0);
    PRICE = data.pricePerNight;
  });

  it("creates a missing DATA_DIR at startup", async () => {
    assert.ok(existsSync(dataDir));
  });

  it("lists each night in order, excluding `to`", async () => {
    const d = block(5);
    const { status, data } = await call("GET", `/api/availability?from=${d(0)}&to=${d(4)}`);
    assert.equal(status, 200);
    assert.deepEqual(
      data.nights,
      [0, 1, 2, 3].map((i) => ({ date: d(i), available: true })),
    );
    assert.deepEqual((await call("GET", `/api/availability?from=${d(0)}&to=${d(0)}`)).data.nights, []);
  });

  it("crosses month and year ends and leap days", async () => {
    const { data } = await call("GET", "/api/availability?from=2028-02-27&to=2028-03-02");
    assert.deepEqual(
      data.nights.map((n) => n.date),
      ["2028-02-27", "2028-02-28", "2028-02-29", "2028-03-01"],
    );
  });

  it("rejects bad queries", async () => {
    for (const query of [
      "",
      "?from=2027-01-01",
      "?to=2027-01-01",
      "?from=2027-02-30&to=2027-03-05",
      "?from=2027-2-1&to=2027-03-05",
      "?from=2027-03-05&to=2027-03-01",
      "?from=0001-01-01&to=9999-12-31",
      "?from=tomorrow&to=2027-03-01",
    ]) {
      assertError(await call("GET", `/api/availability${query}`), 400);
    }
  });
});

describe("creating bookings", () => {
  it("returns exactly the booking shape", async () => {
    const d = block();
    const { status, data, headers } = await book(d(0), d(3), {}, "  Ada Lovelace  ");
    assert.equal(status, 201);
    assert.deepEqual(data, {
      id: data.id,
      guestName: "Ada Lovelace",
      checkIn: d(0),
      checkOut: d(3),
      totalPrice: 3 * PRICE,
      status: "confirmed",
      holdExpiresAt: null,
      refundAmount: 0,
    });
    assert.equal(typeof data.id, "string");
    assert.equal(headers.get("cache-control"), "no-store");
    assert.deepEqual(await get(data.id), data);
  });

  it("ignores a price sent by the guest", async () => {
    const d = block();
    const { data } = await book(d(0), d(2), { totalPrice: 1, pricePerNight: 1, status: "held" });
    assert.equal(data.totalPrice, 2 * PRICE);
    assert.equal(data.status, "confirmed");
  });

  it("allows one guest per night, with the check-out day free", async () => {
    const d = block();
    assert.equal((await book(d(3), d(6))).status, 201);
    assertError(await book(d(3), d(6)), 409);
    assertError(await book(d(5), d(7)), 409);
    assertError(await book(d(1), d(4)), 409);
    assertError(await book(d(4), d(5)), 409);
    assertError(await book(d(2), d(8)), 409);
    assert.equal((await book(d(6), d(8))).status, 201);
    assert.equal((await book(d(1), d(3))).status, 201);
    assert.deepEqual(await free(d(0), d(9)), [true, false, false, false, false, false, false, false, true]);
  });

  it("enforces the date and name rules", async () => {
    const d = block(40);
    const good = { guestName: "Grace", checkIn: d(0), checkOut: d(1) };
    const bad = [
      { ...good, guestName: "" },
      { ...good, guestName: "    " },
      { ...good, guestName: "x".repeat(101) },
      { ...good, guestName: 42 },
      { ...good, guestName: undefined },
      { ...good, checkIn: undefined },
      { ...good, checkOut: undefined },
      { ...good, checkIn: "2027-02-30", checkOut: "2027-03-02" },
      { ...good, checkIn: "2027-13-01" },
      { ...good, checkIn: `${d(0)}T00:00:00Z` },
      { ...good, checkIn: day(-1), checkOut: day(1) },
      { ...good, checkOut: d(0) },
      { ...good, checkIn: d(3), checkOut: d(2) },
      { ...good, checkOut: d(31) },
      { ...good, hold: true, waitlist: true },
      { ...good, hold: "true" },
      { ...good, waitlist: 1 },
      [good],
      "hello",
      null,
    ];
    for (const body of bad) assertError(await call("POST", "/api/bookings", body), 400);
    assertError(await call("POST", "/api/bookings", undefined, "{not json"), 400);
    assertError(await call("POST", "/api/bookings", undefined, ""), 400);

    assert.equal((await book(d(0), d(30), {}, "x".repeat(100))).status, 201);
    assert.equal((await book(d(32), d(33), {}, `  ${"y".repeat(100)}  `)).status, 201);
    assert.equal((await book(d(34), d(35), { hold: false, waitlist: false }, "Z")).status, 201);
  });

  it("accepts check-in today", async () => {
    const { status, data } = await book(day(0), day(1));
    assert.equal(status, 201);
    assert.equal(data.checkIn, day(0));
  });

  it("lists every booking, oldest first", async () => {
    const d = block();
    const ids = [];
    for (let i = 0; i < 3; i++) ids.push((await book(d(i), d(i + 1))).data.id);
    const { status, data } = await call("GET", "/api/bookings");
    assert.equal(status, 200);
    assert.deepEqual(data.bookings.slice(-3).map((b) => b.id), ids);
  });

  it("answers 404 for unknown bookings and addresses", async () => {
    assertError(await call("GET", "/api/bookings/nope"), 404);
    assertError(await call("POST", "/api/bookings/nope/confirm"), 404);
    assertError(await call("DELETE", "/api/bookings/nope"), 404);
    assertError(await call("PATCH", "/api/bookings/nope", { checkIn: day(9), checkOut: day(10) }), 404);
    assertError(await call("GET", "/api/nothing"), 404);
    assertError(await call("GET", "/api/bookings/a/b/c"), 404);
    assertError(await call("GET", "/api"), 404);
    for (const broken of ["%", "100%", "%zz"]) {
      assertError(await call("GET", `/api/bookings/${broken}`), 404);
      assertError(await call("DELETE", `/api/bookings/${broken}`), 404);
    }
  });
});

describe("holds", () => {
  it("holds, then confirms", async () => {
    const d = block();
    const before = Date.now();
    const { status, data } = await book(d(0), d(2), { hold: true });
    assert.equal(status, 201);
    assert.equal(data.status, "held");
    assert.match(data.holdExpiresAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    const expires = Date.parse(data.holdExpiresAt);
    assert.ok(expires >= before + HOLD_SECONDS * 1000 - 50);
    assert.ok(expires <= Date.now() + HOLD_SECONDS * 1000 + 50);
    assert.deepEqual(await free(d(0), d(2)), [false, false]);
    assertError(await book(d(0), d(1)), 409);

    const confirmed = await call("POST", `/api/bookings/${data.id}/confirm`);
    assert.equal(confirmed.status, 200);
    assert.equal(confirmed.data.status, "confirmed");
    assert.equal(confirmed.data.holdExpiresAt, null);
    const again = await call("POST", `/api/bookings/${data.id}/confirm`);
    assert.equal(again.status, 200);
    assert.deepEqual(again.data, confirmed.data);
    await sleep(HOLD_SECONDS * 1000 + 200);
    assert.equal((await get(data.id)).status, "confirmed");
  });

  it("expires on time and frees the nights", async () => {
    const d = block();
    const { data } = await book(d(0), d(2), { hold: true });
    await sleep(Date.parse(data.holdExpiresAt) - Date.now() + 20);
    const expired = await get(data.id);
    assert.equal(expired.status, "expired");
    assert.equal(expired.holdExpiresAt, null);
    assert.equal(expired.refundAmount, 0);
    assert.deepEqual(await free(d(0), d(2)), [true, true]);
    assertError(await call("POST", `/api/bookings/${data.id}/confirm`), 409);
    assertError(await call("DELETE", `/api/bookings/${data.id}`), 409);
    assertError(await call("PATCH", `/api/bookings/${data.id}`, { checkIn: d(3), checkOut: d(4) }), 409);
    assert.equal((await book(d(0), d(2))).status, 201);
  });

  it("can be cancelled without refund", async () => {
    const d = block();
    const { data } = await book(d(0), d(2), { hold: true });
    assertError(await call("PATCH", `/api/bookings/${data.id}`, { checkIn: d(3), checkOut: d(4) }), 409);
    const cancelled = await call("DELETE", `/api/bookings/${data.id}`);
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.data.status, "cancelled");
    assert.equal(cancelled.data.refundAmount, 0);
    assert.equal(cancelled.data.holdExpiresAt, null);
    assert.deepEqual(await free(d(0), d(2)), [true, true]);
    assertError(await call("POST", `/api/bookings/${data.id}/confirm`), 409);
  });
});

describe("waiting list", () => {
  it("queues only when needed and serves in order", async () => {
    const d = block();
    const direct = await book(d(6), d(7), { waitlist: true });
    assert.equal(direct.data.status, "confirmed");

    const first = (await book(d(0), d(3))).data;
    const w1 = await book(d(1), d(3), { waitlist: true }, "W1");
    const w2 = await book(d(0), d(2), { waitlist: true }, "W2");
    assert.equal(w1.status, 201);
    assert.equal(w1.data.status, "waiting");
    assert.equal(w1.data.totalPrice, 2 * PRICE);
    assert.equal(w2.data.status, "waiting");
    assert.deepEqual(await free(d(0), d(3)), [false, false, false]);
    assertError(await call("POST", `/api/bookings/${w1.data.id}/confirm`), 409);
    assertError(await call("PATCH", `/api/bookings/${w1.data.id}`, { checkIn: d(8), checkOut: d(9) }), 409);

    await call("DELETE", `/api/bookings/${first.id}`);
    assert.equal((await get(w1.data.id)).status, "confirmed");
    assert.equal((await get(w2.data.id)).status, "waiting", "W2 overlaps W1 and keeps waiting");
    assert.deepEqual(await free(d(0), d(3)), [true, false, false]);
    assertError(await book(d(1), d(2)), 409);
  });

  it("skips those that do not fit yet", async () => {
    const d = block();
    const a = (await book(d(0), d(2))).data;
    const b = (await book(d(2), d(4))).data;
    const big = (await book(d(0), d(4), { waitlist: true })).data;
    const small = (await book(d(0), d(2), { waitlist: true })).data;
    await call("DELETE", `/api/bookings/${a.id}`);
    assert.equal((await get(big.id)).status, "waiting");
    assert.equal((await get(small.id)).status, "confirmed");
    await call("DELETE", `/api/bookings/${b.id}`);
    assert.equal((await get(big.id)).status, "waiting");
    await call("DELETE", `/api/bookings/${small.id}`);
    assert.equal((await get(big.id)).status, "confirmed");
  });

  it("lets a waiting guest leave the list", async () => {
    const d = block();
    const a = (await book(d(0), d(2))).data;
    const w = (await book(d(0), d(2), { waitlist: true })).data;
    const left = await call("DELETE", `/api/bookings/${w.id}`);
    assert.equal(left.data.status, "cancelled");
    assert.equal(left.data.refundAmount, 0);
    await call("DELETE", `/api/bookings/${a.id}`);
    assert.equal((await get(w.id)).status, "cancelled");
    assert.deepEqual(await free(d(0), d(2)), [true, true]);
  });

  it("handles separate expiries at their own moments, even unobserved", async () => {
    const d = block();
    const a = (await book(d(0), d(2), { hold: true })).data;
    await sleep(600);
    const b = (await book(d(2), d(4), { hold: true })).data;
    const both = (await book(d(0), d(4), { waitlist: true }, "Both")).data;
    const early = (await book(d(0), d(2), { waitlist: true }, "Early")).data;
    // Nobody asks anything until both holds are long gone.
    await sleep(Date.parse(b.holdExpiresAt) - Date.now() + 300);
    assert.equal((await get(early.id)).status, "confirmed", "served when the first hold ran out");
    assert.equal((await get(both.id)).status, "waiting");
    assert.equal((await get(a.id)).status, "expired");
    assert.deepEqual(await free(d(0), d(4)), [false, false, true, true]);
  });

  it("is served before a new guest the instant a hold runs out", async () => {
    const d = block();
    const held = (await book(d(0), d(2), { hold: true })).data;
    const waiting = (await book(d(0), d(2), { waitlist: true })).data;
    await sleep(Date.parse(held.holdExpiresAt) - Date.now() + 20);
    assertError(await book(d(0), d(2), {}, "Too late"), 409);
    assert.equal((await get(waiting.id)).status, "confirmed");
  });

  it("is served when a booking moves away", async () => {
    const d = block();
    const a = (await book(d(0), d(3))).data;
    const w = (await book(d(0), d(2), { waitlist: true })).data;
    await call("PATCH", `/api/bookings/${a.id}`, { checkIn: d(2), checkOut: d(5) });
    assert.equal((await get(w.id)).status, "confirmed");
    assert.deepEqual(await free(d(0), d(5)), [false, false, false, false, false]);
  });
});

describe("changing dates", () => {
  it("moves a confirmed booking, overlapping itself", async () => {
    const d = block();
    const a = (await book(d(0), d(3))).data;
    const moved = await call("PATCH", `/api/bookings/${a.id}`, { checkIn: d(1), checkOut: d(6) });
    assert.equal(moved.status, 200);
    assert.deepEqual(moved.data, { ...a, checkIn: d(1), checkOut: d(6), totalPrice: 5 * PRICE });
    assert.deepEqual(await free(d(0), d(6)), [true, false, false, false, false, false]);
    const same = await call("PATCH", `/api/bookings/${a.id}`, { checkIn: d(1), checkOut: d(6) });
    assert.equal(same.status, 200);
  });

  it("leaves everything as it was when it cannot move", async () => {
    const d = block();
    const a = (await book(d(0), d(2))).data;
    await book(d(4), d(6));
    assertError(await call("PATCH", `/api/bookings/${a.id}`, { checkIn: d(3), checkOut: d(5) }), 409);
    assertError(await call("PATCH", `/api/bookings/${a.id}`, { checkIn: d(3) }), 400);
    assertError(await call("PATCH", `/api/bookings/${a.id}`, { checkIn: day(-2), checkOut: d(1) }), 400);
    assertError(await call("PATCH", `/api/bookings/${a.id}`, { checkIn: d(0), checkOut: d(31) }), 400);
    assertError(await call("PATCH", `/api/bookings/${a.id}`, undefined, "nope"), 400);
    assert.deepEqual(await get(a.id), a);
    assert.deepEqual(await free(d(0), d(6)), [false, false, true, true, false, false]);
  });
});

describe("cancelling and refunds", () => {
  for (const [ahead, share] of [
    [30, 1],
    [8, 1],
    [7, 1],
    [6, 0.5],
    [2, 0.5],
    [1, 0],
    [0, 0],
  ]) {
    it(`refunds ${share * 100}% with ${ahead} days to go`, async () => {
      // Each case uses one night that no other test books.
      const checkIn = day(ahead);
      const taken = (await call("GET", "/api/bookings")).data.bookings.filter(
        (b) => ["held", "confirmed"].includes(b.status) && b.checkIn <= checkIn && b.checkOut > checkIn,
      );
      for (const b of taken) await call("DELETE", `/api/bookings/${b.id}`);
      const booked = (await book(checkIn, day(ahead + 1))).data;
      assert.equal(booked.status, "confirmed");
      const cancelled = await call("DELETE", `/api/bookings/${booked.id}`);
      assert.equal(cancelled.status, 200);
      assert.equal(cancelled.data.status, "cancelled");
      assert.equal(cancelled.data.refundAmount, Math.floor(booked.totalPrice * share));
      const again = await call("DELETE", `/api/bookings/${booked.id}`);
      assert.equal(again.status, 200);
      assert.deepEqual(again.data, cancelled.data);
      assertError(await call("POST", `/api/bookings/${booked.id}/confirm`), 409);
    });
  }
});

describe("many guests at once", () => {
  it("gives the same nights to exactly one of them", async () => {
    const d = block();
    const results = await Promise.all(
      Array.from({ length: 60 }, (_, i) => book(d(0), d(3), {}, `Guest ${i}`)),
    );
    assert.equal(results.filter((r) => r.status === 201).length, 1);
    assert.equal(results.filter((r) => r.status === 409).length, 59);
  });

  it("never double-books overlapping stays", async () => {
    const d = block(20);
    const results = await Promise.all(
      Array.from({ length: 80 }, (_, i) => {
        const from = i % 14;
        return book(d(from), d(from + 1 + (i % 4)), { hold: i % 3 === 0 }, `Rush ${i}`);
      }),
    );
    const taken = [];
    for (const { status, data } of results) {
      if (status !== 201) continue;
      for (const other of taken) {
        assert.ok(data.checkOut <= other.checkIn || data.checkIn >= other.checkOut, "overlap");
      }
      taken.push(data);
    }
  });
});

describe("restarting", () => {
  it("keeps everything, and holds keep running while the app is off", async () => {
    const d = block();
    const kept = (await book(d(0), d(2))).data;
    const held = (await book(d(2), d(4), { hold: true })).data;
    const waiting = (await book(d(2), d(3), { waitlist: true })).data;
    const survivor = (await book(d(4), d(5), { hold: true })).data;
    const all = (await call("GET", "/api/bookings")).data.bookings;

    await stop("SIGKILL"); // no chance to tidy up
    await start();
    const after = (await call("GET", "/api/bookings")).data.bookings;
    assert.equal(after.length, all.length);
    assert.deepEqual(after.find((b) => b.id === kept.id), kept);
    // Restarting must not give a hold more time.
    const resumed = after.find((b) => b.id === survivor.id);
    if (resumed.status === "held") assert.equal(resumed.holdExpiresAt, survivor.holdExpiresAt);

    await stop();
    await sleep(Math.max(0, Date.parse(survivor.holdExpiresAt) - Date.now()) + 300);
    await start();
    assert.equal((await get(held.id)).status, "expired");
    assert.equal((await get(survivor.id)).status, "expired");
    assert.equal((await get(waiting.id)).status, "confirmed");
    assert.deepEqual(await free(d(0), d(5)), [false, false, false, true, true]);
  });
});
