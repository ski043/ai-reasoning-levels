// Run after npm run build. Each run has an empty private DATA_DIR.
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { temporaryHotel } from "./server.mjs";

let base;
async function request(method, path, expected, body, origin = base) {
  const res = await fetch(origin + "/" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  const data = await res.json();
  if (expected) assert.equal(res.status, expected, `${method} ${path} ${JSON.stringify(data)}`);
  if (res.status >= 400) {
    assert.deepEqual(Object.keys(data), ["error"]);
    assert.ok(data.error.length);
  }
  return data;
}

const date = (day) => new Date(Date.now() + day * 86_400_000).toISOString().slice(0, 10);
const stay = (start, end) => ({ checkIn: date(start), checkOut: date(end) });
const make = (start, end, extras = {}, code = 201) =>
  request("POST", "bookings", code, {
    guestName: "   千代  ",
    ...stay(start, end),
    ...extras,
  });
const move = (id, start, end, code = 200) => request("PATCH", "bookings/" + id, code, stay(start, end));
const get = (id, code = 200) => request("GET", "bookings/" + id, code);
const list = async () => (await request("GET", "bookings", 200)).bookings;
const cancel = (id, code = 200) => request("DELETE", "bookings/" + id, code);
const confirm = (id, code = 200) => request("POST", "bookings/" + id + "/confirm", code);
const free = async (start, end) =>
  (await request("GET", `availability?from=${date(start)}&to=${date(end)}`, 200)).nights;
const wait = { waitlist: true },
  hold = { hold: true };

test("Hotel booking API", { timeout: 60000 }, async (t) => {
  const { start, stop, cleanup } = temporaryHotel();
  t.after(cleanup);
  const [primary, peer] = await Promise.all([start(60), start(60)]);
  base = primary;
  const { pricePerNight: rate, name, description } = await request("GET", "room", 200);
  assert.ok(name && description && rate > 0 && Number.isInteger(rate));
  await t.test("opens an empty database under concurrent first requests", async () => {
    const results = await Promise.all(
      Array.from({ length: 18 }, (_, i) => request("GET", "bookings", 200, undefined, i % 2 ? peer : primary))
    );
    for (const response of results) assert.deepEqual(response, { bookings: [] });
  });

  await t.test("rejects malformed input and missing ids", async () => {
    for (const body of ["{", "null", "[]", "1", '{"guestName":true}', {}, undefined])
      await request("POST", "bookings", 400, body);
    for (const invalid of [
      { guestName: "" },
      { guestName: "  \t " },
      { guestName: "a".repeat(101) },
      { guestName: 1 },
      { guestName: "a\0b" },
      { guestName: "\ud801" },
      { hold: "true" },
      { hold: null },
      { hold: 1 },
      { waitlist: {} },
      { waitlist: false, hold: [] },
      { ...wait, ...hold },
      { checkIn: date(-1) },
      { checkOut: "2099-02-29" },
      { checkIn: "2030-04-31" },
      { checkIn: new Date().toISOString() },
      { checkOut: null },
      { checkOut: 2000000000000 },
      { checkIn: date(1) + " " },
      { checkIn: [date(1)] },
      stay(1, 1),
      stay(1, 0),
      stay(1, 32),
    ])
      await make(1, 2, invalid, 400);
    for (const query of [
      "",
      "from=2099-01-01",
      "from=2030-01-02&to=2030-01-01",
      "from=2099-02-29&to=2099-03-01",
      "from=2099-02-28&from=2099-02-27&to=2099-03-01",
      "from=2099-12-31&to=2099-12-31",
    ])
      await request("GET", "availability?" + query, 400);
    await get("missing", 404);
    await cancel("missing", 404);
    await confirm("missing", 404);
    await move("missing", 1, 2, 404);
    assert.deepEqual(await list(), []);
  });

  await t.test("calendar, server pricing, holds, overlap, idempotency, checkout and legal moves", async () => {
    const a = await make(1, 4, {
      ...hold,
      totalPrice: 1,
      pricePerNight: 1,
      refundAmount: 9999,
      status: "confirmed",
    });
    assert.equal(a.status, "held");
    assert.ok(Math.abs(Date.parse(a.holdExpiresAt) - Date.now() - 60000) < 2000);
    assert.deepEqual(a, {
      ...stay(1, 4),
      id: a.id,
      guestName: "千代",
      totalPrice: rate * 3,
      status: "held",
      holdExpiresAt: a.holdExpiresAt,
      refundAmount: 0,
    });
    await move(a.id, 1, 2, 409);
    await make(2, 3, {}, 409);
    await make(0, 2, hold, 409);
    assert.deepEqual(
      await free(0, 5),
      [true, false, false, false, true].map((available, i) => ({ date: date(i), available }))
    );
    const b = await make(4, 5, wait);
    assert.equal(b.status, "confirmed");
    const confirmed = await confirm(a.id);
    assert.deepEqual(confirmed, { ...a, status: "confirmed", holdExpiresAt: null });
    assert.deepEqual(await confirm(a.id), confirmed);
    await request("PATCH", "bookings/" + a.id, 400, { checkIn: date(2) });
    await move(a.id, -1, 2, 400);
    await move(a.id, 0, 31, 400);
    await move(a.id, 3, 5, 409);
    assert.deepEqual(await get(a.id), confirmed);
    const moved = await move(a.id, 2, 4);
    assert.deepEqual(moved, { ...confirmed, checkIn: date(2), totalPrice: rate * 2 });
    assert.deepEqual(
      (await list()).map((b) => b.id),
      [a.id, b.id]
    );
    const cancelled = await cancel(a.id);
    assert.deepEqual(await cancel(a.id), cancelled);
    await move(a.id, 0, 1, 409);
    await confirm(a.id, 409);
    await cancel(b.id);
    const long = await make(0, 30, { guestName: "  " + "🌙".repeat(100) + " " });
    assert.equal(long.totalPrice, 30 * rate);
    await cancel(long.id);
    const leap = await request("GET", "availability?from=2028-02-28&to=2028-03-01", 200);
    assert.equal(leap.nights.length, 2);
  });

  await t.test("multi-year availability is ordered across response chunks and leap days", async () => {
    const reserved = await make(1022, 1026);
    const calendar = await free(0, 4097);
    assert.equal(calendar.length, 4097);
    for (const [i, night] of calendar.entries()) {
      assert.deepEqual(night, { date: date(i), available: i < 1022 || i >= 1026 });
    }
    await cancel(reserved.id);
    const month = await request("GET", "availability?from=2400-02-28&to=2400-03-02", 200);
    assert.deepEqual(
      month.nights.map((n) => n.date),
      ["2400-02-28", "2400-02-29", "2400-03-01"]
    );
    await request("GET", "availability?from=2100-02-29&to=2100-03-01", 400);
  });

  await t.test("refund boundaries and non-confirmed cancellations", async () => {
    for (const [day, part] of [
      [0, 0],
      [1, 0],
      [2, 0.5],
      [6, 0.5],
      [7, 1],
      [90, 1],
    ]) {
      const a = await make(day, day + 3);
      const result = await cancel(a.id);
      assert.equal(result.refundAmount, Math.floor(rate * 3 * part));
      assert.deepEqual(await cancel(a.id), result);
    }
    const a = await make(50, 55, hold);
    const b = await make(50, 55, wait);
    assert.equal(b.status, "waiting");
    await confirm(b.id, 409);
    await move(b.id, 12, 16, 409);
    assert.equal((await cancel(b.id)).refundAmount, 0);
    assert.equal((await cancel(a.id)).refundAmount, 0);
    assert.equal((await get(b.id)).status, "cancelled");
  });

  await t.test("queue skips non-fitting stays, keeps their place and handles each release", async () => {
    const a = await make(50, 53);
    const b = await make(53, 55, hold);
    const broad = await make(50, 55, wait);
    const first = await make(50, 51, wait);
    const second = await make(51, 52, wait);
    const last = await make(50, 52, wait);
    await move(a.id, 52, 53);
    assert.equal((await get(first.id)).status, "confirmed");
    assert.equal((await get(second.id)).status, "confirmed");
    assert.equal((await get(last.id)).status, "waiting");
    await cancel(a.id);
    await cancel(b.id);
    await cancel(first.id);
    await cancel(second.id);
    assert.equal((await get(broad.id)).status, "confirmed");
    await make(51, 52, {}, 409);
    await cancel(broad.id);
    assert.equal((await get(last.id)).status, "confirmed");
    await cancel(last.id);
  });

  await t.test("serializes concurrent requests across two app processes", async () => {
    const other = peer;
    const results = await Promise.all(
      Array.from({ length: 64 }, (_, i) =>
        request("POST", "bookings", null, { guestName: String(i), ...stay(80, 84) }, i % 2 ? base : other)
      )
    );
    const winners = results.filter((b) => b.status === "confirmed");
    assert.equal(winners.length, 1);
    assert.equal(results.filter((b) => b.error).length, 63);
    const queued = await Promise.all(
      Array.from({ length: 32 }, (_, i) =>
        request("POST", "bookings", 201, { guestName: String(i), ...wait, ...stay(80, 84) }, i % 2 ? base : other)
      )
    );
    assert.equal(new Set(queued.map((b) => b.id)).size, 32);
    const ordered = (await list()).filter((b) => b.status === "waiting");
    assert.equal(ordered.length, 32);
    await Promise.all([cancel(winners[0].id), ...Array.from({ length: 16 }, () => make(80, 84, {}, 409))]);
    assert.equal((await get(ordered[0].id)).status, "confirmed");
    assert.equal((await list()).filter((b) => b.status === "waiting").length, 31);
  });

  await t.test("restarts preserve live holds and replay offline expirations in time order", async () => {
    const held = await make(136, 138, hold);
    const queued = await make(136, 138, wait);
    const history = await list();
    // Abrupt process loss must preserve the acknowledged bookings and queue.
    await stop("SIGKILL");
    base = await start(2);
    assert.deepEqual(await list(), history);
    assert.deepEqual(await get(held.id), held);
    await make(136, 137, {}, 409);
    await cancel(held.id);
    assert.equal((await get(queued.id)).status, "confirmed");
    const early = await make(110, 112, hold);
    await delay(350);
    const late = await make(112, 113, hold);
    const older = await make(110, 113, wait);
    const newer = await make(110, 112, wait);
    await stop();
    await delay(Math.max(0, Date.parse(late.holdExpiresAt) - Date.now() + 35));
    base = await start(1);
    await make(110, 111, {}, 409);
    assert.deepEqual(await get(early.id), { ...early, status: "expired", holdExpiresAt: null });
    assert.equal((await get(late.id)).status, "expired");
    assert.equal((await get(older.id)).status, "waiting");
    assert.equal((await get(newer.id)).status, "confirmed");
    await cancel(early.id, 409);
    await confirm(late.id, 409);
    const live = await make(120, 125, hold);
    assert.equal((await get(live.id)).status, "held");
    await delay(Math.max(0, Date.parse(live.holdExpiresAt) - Date.now() + 5));
    assert.ok((await free(120, 125)).every((n) => n.available));
    assert.equal((await get(live.id)).status, "expired");
  });

  await t.test("honors the default ten minute hold and handles a release race", async () => {
    await stop();
    base = await start();
    const held = await make(150, 151, hold);
    assert.ok(Math.abs(Date.parse(held.holdExpiresAt) - Date.now() - 600000) < 2000);
    const queued = await make(150, 151, wait);
    const [cancellations, rivals] = await Promise.all([
      Promise.all(Array.from({ length: 5 }, () => cancel(held.id))),
      Promise.all(Array.from({ length: 16 }, () => make(150, 151, {}, 409))),
    ]);
    for (const b of cancellations) assert.deepEqual(b, cancellations[0]);
    assert.equal(rivals.length, 16);
    assert.equal((await get(queued.id)).status, "confirmed");
  });
});
