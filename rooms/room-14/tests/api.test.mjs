// End-to-end tests of the booking API against the built app.
//   npm run build && npm test
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const freePort = () =>
  new Promise((resolve) => {
    const server = createServer().listen(0, () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

/** One running copy of the app with its own data folder. */
async function startApp({ dataDir, holdSeconds } = {}) {
  dataDir ??= path.join(mkdtempSync(path.join(tmpdir(), "room14-")), "nested", "data");
  const port = await freePort();
  const env = { ...process.env, PORT: String(port), DATA_DIR: dataDir };
  if (holdSeconds !== undefined) env.HOLD_SECONDS = String(holdSeconds);
  else delete env.HOLD_SECONDS;
  const child = spawn(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "start"], {
    cwd: root,
    env,
    stdio: "ignore",
  });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; ; i++) {
    try {
      await fetch(`${base}/api/room`);
      break;
    } catch (error) {
      if (i > 200) throw error;
      await sleep(50);
    }
  }

  async function call(method, url, body) {
    const response = await fetch(base + url, {
      method,
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      body: body === undefined || typeof body === "string" ? body : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  }

  return {
    dataDir,
    call,
    book: (checkIn, checkOut, extra = {}, guestName = "Ada Lovelace") =>
      call("POST", "/api/bookings", { guestName, checkIn: day(checkIn), checkOut: day(checkOut), ...extra }),
    get: async (id) => (await call("GET", `/api/bookings/${id}`)).body,
    async free(from, to) {
      const result = await call("GET", `/api/availability?from=${day(from)}&to=${day(to)}`);
      return result.body.nights.map((night) => night.available);
    },
    stop() {
      return new Promise((resolve) => {
        if (child.exitCode !== null) return resolve();
        child.once("exit", resolve);
        child.kill("SIGKILL"); // the harshest restart there is
      });
    },
    remove: () => rmSync(dataDir, { recursive: true, force: true }),
  };
}

function assertError(result, status) {
  assert.equal(result.status, status, JSON.stringify(result.body));
  assert.equal(typeof result.body.error, "string");
  assert.ok(result.body.error.length > 0);
}

describe("booking API", () => {
  let app;
  before(async () => (app = await startApp()));
  after(async () => {
    await app.stop();
    app.remove();
  });

  it("describes the room", async () => {
    const { status, body } = await app.call("GET", "/api/room");
    assert.equal(status, 200);
    assert.ok(body.name && body.description);
    assert.ok(Number.isInteger(body.pricePerNight) && body.pricePerNight > 0);
  });

  it("starts empty", async () => {
    assert.deepEqual((await app.call("GET", "/api/bookings")).body, { bookings: [] });
    assert.deepEqual(await app.free(1, 4), [true, true, true]);
  });

  it("books a stay at the hotel's price, whatever the guest sends", async () => {
    const { status, body } = await app.book(10, 13, { totalPrice: 1, pricePerNight: 1 }, "  Ada Lovelace ");
    assert.equal(status, 201);
    const price = (await app.call("GET", "/api/room")).body.pricePerNight;
    assert.deepEqual(
      { ...body, id: undefined },
      {
        id: undefined,
        guestName: "Ada Lovelace",
        checkIn: day(10),
        checkOut: day(13),
        totalPrice: 3 * price,
        status: "confirmed",
        holdExpiresAt: null,
        refundAmount: 0,
      },
    );
    assert.deepEqual(await app.free(9, 14), [true, false, false, false, true]);
  });

  it("frees the check-out day for the next guest", async () => {
    assert.equal((await app.book(13, 14)).status, 201);
    assert.equal((await app.book(9, 10)).status, 201);
    assertError(await app.book(12, 15), 409);
    assertError(await app.book(8, 11), 409);
    assertError(await app.book(5, 30), 409);
    assertError(await app.book(11, 12, { hold: true }), 409);
  });

  it("rejects invalid requests with a message", async () => {
    const good = { guestName: "A", checkIn: day(40), checkOut: day(41) };
    const bad = [
      { ...good, guestName: "" },
      { ...good, guestName: "   " },
      { ...good, guestName: "x".repeat(101) },
      { ...good, guestName: 5 },
      { ...good, guestName: undefined },
      { ...good, checkIn: day(-1) },
      { ...good, checkIn: "2027-02-30", checkOut: "2027-03-02" },
      { ...good, checkIn: "2027-2-3" },
      { ...good, checkIn: `${day(40)}T00:00:00Z` },
      { ...good, checkOut: day(40) },
      { ...good, checkOut: day(39) },
      { ...good, checkOut: day(71) },
      { ...good, checkOut: undefined },
      { ...good, hold: "true" },
      { ...good, waitlist: 1 },
      { ...good, hold: null },
      { ...good, hold: true, waitlist: true },
      "not json",
      "[1,2]",
      "null",
      '"text"',
      "",
      `{"guestName":"${"x".repeat(100_000)}"}`,
    ];
    for (const body of bad) assertError(await app.call("POST", "/api/bookings", body), 400);
  });

  it("accepts the limits: 100 characters, 30 nights, today", async () => {
    const long = await app.book(100, 130, {}, `  ${"é".repeat(100)}  `);
    assert.equal(long.status, 201);
    assert.equal([...long.body.guestName].length, 100);
    const emoji = await app.book(130, 131, {}, "🐙".repeat(100));
    assert.equal(emoji.status, 201);
    assert.equal((await app.book(0, 1)).status, 201);
  });

  it("validates availability queries", async () => {
    for (const query of [
      "",
      `?from=${day(1)}`,
      `?to=${day(1)}`,
      `?from=2027-13-01&to=${day(1)}`,
      `?from=${day(5)}&to=${day(1)}`,
      "?from=0001-01-01&to=9999-12-31",
    ]) {
      assertError(await app.call("GET", `/api/availability${query}`), 400);
    }
    assert.deepEqual(await app.free(3, 3), []);
    const span = await app.call("GET", "/api/availability?from=2027-02-27&to=2027-03-02");
    assert.deepEqual(span.body.nights.map((n) => n.date), ["2027-02-27", "2027-02-28", "2027-03-01"]);
  });

  it("answers 404 for anything that does not exist", async () => {
    assertError(await app.call("GET", "/api/bookings/nope"), 404);
    assertError(await app.call("DELETE", "/api/bookings/nope"), 404);
    assertError(await app.call("POST", "/api/bookings/nope/confirm"), 404);
    assertError(await app.call("PATCH", "/api/bookings/nope", { checkIn: day(1), checkOut: day(2) }), 404);
    assertError(await app.call("PATCH", "/api/bookings/nope", "rubbish"), 404);
    assertError(await app.call("GET", "/api/nothing"), 404);
    assertError(await app.call("GET", "/api/bookings/a/b/c"), 404);
  });

  it("holds and confirms", async () => {
    const before = Date.now();
    const held = (await app.book(200, 202, { hold: true })).body;
    assert.equal(held.status, "held");
    assert.match(held.holdExpiresAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    assert.ok(Math.abs(Date.parse(held.holdExpiresAt) - before - 600_000) < 5_000);
    assert.deepEqual(await app.free(200, 202), [false, false]);
    assertError(await app.call("PATCH", `/api/bookings/${held.id}`, { checkIn: day(300), checkOut: day(301) }), 409);

    for (let i = 0; i < 2; i++) {
      const confirmed = await app.call("POST", `/api/bookings/${held.id}/confirm`);
      assert.equal(confirmed.status, 200);
      assert.equal(confirmed.body.status, "confirmed");
      assert.equal(confirmed.body.holdExpiresAt, null);
    }
  });

  it("moves a booking, allowing overlap with its own nights", async () => {
    const mine = (await app.book(220, 223)).body;
    const other = (await app.book(226, 228)).body;
    const moved = await app.call("PATCH", `/api/bookings/${mine.id}`, { checkIn: day(221), checkOut: day(226) });
    assert.equal(moved.status, 200);
    assert.equal(moved.body.id, mine.id);
    assert.equal(moved.body.totalPrice, (mine.totalPrice / 3) * 5);
    assert.deepEqual(await app.free(220, 227), [true, false, false, false, false, false, false]);

    assertError(await app.call("PATCH", `/api/bookings/${mine.id}`, { checkIn: day(224), checkOut: day(227) }), 409);
    assertError(await app.call("PATCH", `/api/bookings/${mine.id}`, { checkIn: day(224) }), 400);
    assertError(await app.call("PATCH", `/api/bookings/${mine.id}`, "{"), 400);
    assertError(await app.call("PATCH", `/api/bookings/${mine.id}`, { checkIn: day(-2), checkOut: day(1) }), 400);
    assert.deepEqual(await app.get(mine.id), moved.body);
    assert.equal(other.status, "confirmed");
  });

  it("refunds by how far away check-in is", async () => {
    const cases = [
      [7, 1], [30, 1], [6, 0.5], [2, 0.5], [1, 0], [0, 0],
    ];
    for (const [offset, share] of cases) {
      // Separate app so the dates near today do not collide with other tests.
      const fresh = await startApp();
      const booking = (await fresh.book(offset, offset + 1)).body;
      const cancelled = await fresh.call("DELETE", `/api/bookings/${booking.id}`);
      assert.equal(cancelled.status, 200);
      assert.equal(cancelled.body.status, "cancelled");
      assert.equal(cancelled.body.refundAmount, Math.floor(booking.totalPrice * share), `${offset} days`);
      assert.deepEqual((await fresh.call("DELETE", `/api/bookings/${booking.id}`)).body, cancelled.body);
      assertError(await fresh.call("POST", `/api/bookings/${booking.id}/confirm`), 409);
      assert.deepEqual(await fresh.free(offset, offset + 1), [true]);
      await fresh.stop();
      fresh.remove();
    }
  });

  it("gives no refund for a hold or a waiting place", async () => {
    const held = (await app.book(240, 241, { hold: true })).body;
    const waiting = (await app.book(240, 242, { waitlist: true })).body;
    assert.equal(waiting.status, "waiting");
    assertError(await app.call("POST", `/api/bookings/${waiting.id}/confirm`), 409);
    assert.equal((await app.call("DELETE", `/api/bookings/${waiting.id}`)).body.refundAmount, 0);
    const released = (await app.call("DELETE", `/api/bookings/${held.id}`)).body;
    assert.equal(released.refundAmount, 0);
    assert.equal(released.holdExpiresAt, null);
    assert.equal((await app.get(waiting.id)).status, "cancelled");
  });

  it("serves the waiting list oldest first, skipping those that do not fit", async () => {
    const a = (await app.book(250, 253)).body;
    const b = (await app.book(253, 255)).body;
    const tooBig = (await app.book(251, 254, { waitlist: true })).body; // needs b's night too
    const first = (await app.book(250, 252, { waitlist: true })).body;
    const loser = (await app.book(251, 252, { waitlist: true })).body;
    const tail = (await app.book(252, 253, { waitlist: true })).body;
    await app.call("DELETE", `/api/bookings/${a.id}`);
    assert.equal((await app.get(tooBig.id)).status, "waiting");
    assert.equal((await app.get(first.id)).status, "confirmed");
    assert.equal((await app.get(loser.id)).status, "waiting");
    assert.equal((await app.get(tail.id)).status, "confirmed");
    assertError(await app.book(250, 251), 409);
    assert.equal(b.status, "confirmed");
  });

  it("serves the waiting list when a booking moves away", async () => {
    const mine = (await app.book(260, 262)).body;
    const waiting = (await app.book(260, 262, { waitlist: true })).body;
    await app.call("PATCH", `/api/bookings/${mine.id}`, { checkIn: day(262), checkOut: day(264) });
    assert.equal((await app.get(waiting.id)).status, "confirmed");
  });

  it("confirms a waitlist request at once if the nights are free", async () => {
    assert.equal((await app.book(270, 271, { waitlist: true })).body.status, "confirmed");
  });

  it("lists every booking oldest first", async () => {
    const { bookings } = (await app.call("GET", "/api/bookings")).body;
    const before = bookings.length;
    const newest = (await app.book(280, 281)).body;
    const after = (await app.call("GET", "/api/bookings")).body.bookings;
    assert.equal(after.length, before + 1);
    assert.equal(after.at(-1).id, newest.id);
    assert.equal(new Set(after.map((b) => b.id)).size, after.length);
  });

  it("never sells a night twice, however many ask at once", async () => {
    const requests = Array.from({ length: 200 }, (_, i) =>
      app.book(400 + (i % 5), 403 + (i % 5), i % 3 === 0 ? { hold: true } : {}, `Guest ${i}`),
    );
    const results = await Promise.all(requests);
    assert.ok(results.every((r) => r.status === 201 || r.status === 409));
    const { bookings } = (await app.call("GET", "/api/bookings")).body;
    const nights = new Map();
    for (const b of bookings.filter((b) => ["held", "confirmed"].includes(b.status))) {
      for (let d = Date.parse(b.checkIn); d < Date.parse(b.checkOut); d += 86_400_000) {
        assert.ok(!nights.has(d), "a night was sold twice");
        nights.set(d, b.id);
      }
    }
  });
});

describe("holds that run out", () => {
  it("frees the nights and serves the waiting list at that moment", async () => {
    const app = await startApp({ holdSeconds: 1 });
    const held = (await app.book(10, 12, { hold: true })).body;
    const waiting = (await app.book(11, 12, { waitlist: true })).body;
    assert.equal(waiting.status, "waiting");
    await sleep(1100);
    // The very first thing a new guest does must not be able to jump the queue.
    assertError(await app.book(11, 12), 409);
    assert.equal((await app.get(held.id)).status, "expired");
    assert.equal((await app.get(held.id)).holdExpiresAt, null);
    assert.equal((await app.get(waiting.id)).status, "confirmed");
    assert.deepEqual(await app.free(10, 12), [true, false]);
    assertError(await app.call("POST", `/api/bookings/${held.id}/confirm`), 409);
    assertError(await app.call("DELETE", `/api/bookings/${held.id}`), 409);
    await app.stop();
    app.remove();
  });

  it("handles several expiries in order, even while switched off", async () => {
    let app = await startApp({ holdSeconds: 2 });
    const first = (await app.book(20, 22, { hold: true })).body; // lapses first
    await sleep(300);
    const second = (await app.book(22, 24, { hold: true })).body; // lapses second
    const wide = (await app.book(20, 24, { waitlist: true })).body; // oldest, needs both
    const early = (await app.book(20, 22, { waitlist: true })).body; // fits after the first
    await app.stop();
    await sleep(2300);
    app = await startApp({ dataDir: app.dataDir, holdSeconds: 600 });
    assert.equal((await app.get(early.id)).status, "confirmed");
    assert.equal((await app.get(wide.id)).status, "waiting");
    assert.equal((await app.get(first.id)).status, "expired");
    assert.equal((await app.get(second.id)).status, "expired");
    assert.deepEqual(await app.free(20, 24), [false, false, true, true]);
    await app.stop();
    app.remove();
  });
});

describe("restarting", () => {
  it("keeps every booking, hold and waiting place, and does not extend holds", async () => {
    let app = await startApp({ holdSeconds: 900 });
    await app.book(30, 32);
    const held = (await app.book(32, 33, { hold: true })).body;
    await app.book(30, 33, { waitlist: true });
    const before = (await app.call("GET", "/api/bookings")).body;
    await app.stop();
    app = await startApp({ dataDir: app.dataDir, holdSeconds: 9000 });
    assert.deepEqual((await app.call("GET", "/api/bookings")).body, before);
    assert.equal((await app.get(held.id)).holdExpiresAt, held.holdExpiresAt);
    await app.stop();
    app.remove();
  });
});

describe("framework edges", () => {
  it("still answers in JSON", async () => {
    const app = await startApp();
    for (const url of ["/api", "/api/bookings/%ff", "/api/bookings/%E0%A4%A"]) assertError(await app.call("GET", url), 404);
    assertError(await app.call("POST", "/api/bookings", `{"guestName":"${"x".repeat(3_000_000)}"}`), 400);
    await app.stop();
    app.remove();
  });
});
