// Build first, then run with node --test tests/api.test.mjs.
// Each server runs against disposable storage in this checkout.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { DatabaseSync } from "node:sqlite";
import { resolve } from "node:path";
import { after, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

const temp = mkdtempSync(resolve("tests/api-"));
const servers = new Set();
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const dates = (start, end) => ({ checkIn: day(start), checkOut: day(end) });
const guest = (start, end, options = {}) => ({ guestName: "Ada Lovelace", ...dates(start, end), ...options });
const waiting = { waitlist: true };
const hold = { hold: true };

after(async () => {
  await Promise.all([...servers].map((stop) => stop()));
  rmSync(temp, { recursive: true, force: true });
});

async function start(name, seconds = "") {
  const listener = createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  const port = listener.address().port;
  await new Promise((done) => listener.close(done));
  const url = `http://127.0.0.1:${port}/api/`;
  const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1"], {
    env: {
      ...process.env,
      NEXT_TELEMETRY_DISABLED: "1",
      DATA_DIR: resolve(temp, name),
      HOLD_SECONDS: String(seconds),
      PORT: String(port),
    },
  });
  let log = "";
  child.stdout.on("data", (data) => {
    log += data;
  });
  child.stderr.on("data", (data) => {
    log += data;
  });
  const exited = once(child, "exit");
  async function stop() {
    child.kill("SIGTERM");
    await exited;
    servers.delete(stop);
  }
  servers.add(stop);

  for (let i = 0; i < 150 && child.exitCode === null; i++) {
    const response = await fetch(url + "room").catch(() => null);
    if (response?.ok) break;
    await delay(100);
  }
  async function request(path, method = "GET", body, expected = 200) {
    const res = await fetch(url + path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
    const text = await res.text();
    const acceptable = [expected].flat();
    assert.ok(acceptable.includes(res.status), `${method} ${path}: ${res.status} ${text}\n${log}`);
    const data = JSON.parse(text);
    if (res.status >= 400) {
      assert.deepEqual(Object.keys(data), ["error"]);
      assert.ok(typeof data.error === "string" && data.error.trim());
    }
    return data;
  }
  return {
    stop,
    request,
    room: await request("room"),
    list: async () => (await request("bookings")).bookings,
    availability: async (a, b) => (await request(`availability?from=${day(a)}&to=${day(b)}`)).nights,
    create: (body, code = 201) => request("bookings", "POST", body, code),
    get: (b, code) => request("bookings/" + b.id, "GET", undefined, code),
    confirm: (b, code) => request("bookings/" + b.id + "/confirm", "POST", undefined, code),
    cancel: (b, code) => request("bookings/" + b.id, "DELETE", undefined, code),
    move: (b, body, code) => request("bookings/" + b.id, "PATCH", body, code),
  };
}

test("the server sets the price, honors checkout boundaries, and persists the ledger", async () => {
  const hotel = await start("ledger");
  const { name, description, pricePerNight } = hotel.room;
  assert.ok(name.trim() && description.trim());
  assert.ok(Number.isInteger(pricePerNight) && pricePerNight > 0);
  assert.deepEqual(await hotel.list(), []);
  const b = await hotel.create(
    guest(8, 11, {
      guestName: "  Ada Lovelace ",
      id: "fake",
      status: "cancelled",
      totalPrice: 1,
      pricePerNight: 1,
      refundAmount: 1,
      holdExpiresAt: "fake",
    }),
  );
  assert.ok(b.id && b.id !== "fake");
  assert.deepEqual(b, {
    id: b.id,
    ...guest(8, 11),
    totalPrice: pricePerNight * 3,
    status: "confirmed",
    refundAmount: 0,
    holdExpiresAt: null,
  });
  assert.deepEqual(await hotel.confirm(b), b);
  await hotel.create(guest(10, 12), 409);
  const adjacent = await hotel.create(guest(11, 12, waiting));
  assert.equal(adjacent.status, "confirmed");
  assert.deepEqual(
    await hotel.availability(7, 13),
    [true, false, false, false, false, true].map((available, i) => ({ date: day(i + 7), available })),
  );
  const longRange = await hotel.availability(-502, 530);
  assert.equal(longRange.length, 1032);
  assert.deepEqual(
    longRange.filter((n) => !n.available).map((n) => n.date),
    [8, 9, 10, 11].map(day),
  );
  assert.equal(longRange.at(-1).date, day(529));
  const before = Date.now();
  const h = await hotel.create(guest(12, 13, hold));
  assert.ok(
    Date.parse(h.holdExpiresAt) >= before + 600000 && Date.parse(h.holdExpiresAt) <= Date.now() + 600000,
  );
  const w = await hotel.create(guest(12, 13, waiting));
  await hotel.stop();

  const resumed = await start("ledger", 1);
  assert.deepEqual(await resumed.list(), [b, adjacent, h, w]);
  await resumed.move(h, dates(25, 26), 409);
  await resumed.confirm(w, 409);
  assert.deepEqual(await resumed.confirm(h), { ...h, status: "confirmed", holdExpiresAt: null });
  assert.deepEqual(await resumed.cancel(w), { ...w, status: "cancelled" });
  await resumed.stop();
});

test("bad dates, invalid options, malformed requests and unknown IDs return JSON errors", async () => {
  const hotel = await start("invalid");
  for (const bad of ["{", null, 0, [], {}]) await hotel.create(bad, 400);
  for (const bad of [
    { guestName: 1 },
    { guestName: "   " },
    { guestName: "a".repeat(101) },
    { hold: "true" },
    { waitlist: null },
    { ...hold, ...waiting },
    { checkOut: 1 },
    { checkIn: day(7) + "T00:00:00Z" },
    { checkIn: "2100-02-29", checkOut: "2100-03-01" },
    dates(-1, 1),
    dates(7, 7),
    dates(7, 6),
    dates(7, 38),
  ]) {
    await hotel.create(guest(7, 9, bad), 400);
  }
  for (const query of [
    "",
    "from=2027-01-01",
    "from=2027-02-29&to=2027-03-01",
    "from=2027-03-01&to=2027-01-01",
  ]) {
    await hotel.request("availability?" + query, "GET", undefined, 400);
  }
  const missing = { id: "missing" };
  await hotel.get(missing, 404);
  await hotel.confirm(missing, 404);
  await hotel.cancel(missing, 404);
  await hotel.move(missing, dates(2, 3), 404);
  assert.deepEqual(await hotel.list(), []);
  const b = await hotel.create(guest(2, 32, { guestName: " " + "a".repeat(100) + " " }));
  await hotel.move(b, { checkIn: day(3) }, 400);
  await hotel.move(b, dates(-1, 1), 400);
  await hotel.move(b, dates(1, 32), 400);
  assert.deepEqual(await hotel.get(b), b);
  await hotel.stop();
});

test("moves are atomic and the oldest waiters that fit get newly released nights", async () => {
  const hotel = await start("moves");
  const stay = await hotel.create(guest(7, 10));
  const block = await hotel.create(guest(12, 13, hold));
  const wide = await hotel.create(guest(7, 10, waiting));
  const first = await hotel.create(guest(7, 8, waiting));
  const next = await hotel.create(guest(7, 8, waiting));
  const other = await hotel.create(guest(8, 9, waiting));
  await hotel.move(stay, dates(9, 13), 409);
  assert.deepEqual(await hotel.get(stay), stay);
  const moved = await hotel.move(stay, { ...dates(9, 11), totalPrice: 1, guestName: "Tamper" });
  assert.deepEqual(moved, { ...stay, ...dates(9, 11), totalPrice: 2 * hotel.room.pricePerNight });
  assert.deepEqual(
    (await hotel.list()).map((b) => b.status),
    ["confirmed", "held", "waiting", "confirmed", "waiting", "confirmed"],
  );
  await hotel.cancel(first);
  assert.equal((await hotel.get(next)).status, "confirmed");
  await hotel.cancel(next);
  await hotel.cancel(other);
  await hotel.cancel(stay);
  assert.equal((await hotel.get(wide)).status, "confirmed");
  const wait = await hotel.create(guest(12, 13, waiting));
  assert.deepEqual(await hotel.cancel(block), { ...block, status: "cancelled", holdExpiresAt: null });
  assert.equal((await hotel.get(wait)).status, "confirmed");
  await hotel.stop();
});

test("refund thresholds use UTC days and cancellation is idempotent", async () => {
  const hotel = await start("refunds");
  for (const offset of [0, 1, 2, 6, 7]) {
    const b = await hotel.create(guest(offset, offset + 3));
    const refundAmount = offset >= 7 ? b.totalPrice : offset > 1 ? Math.floor(b.totalPrice / 2) : 0;
    const cancelled = await hotel.cancel(b);
    assert.deepEqual(cancelled, { ...b, status: "cancelled", refundAmount });
    assert.deepEqual(await hotel.cancel(b), cancelled);
    await hotel.confirm(b, 409);
    await hotel.move(b, dates(2, 5), 409);
    assert.ok((await hotel.availability(offset, offset + 3)).every((n) => n.available));
  }
  await hotel.stop();
});

test("competing clients and two Next processes can never claim the same night", async () => {
  const a = await start("race");
  const b = await start("race");
  const race = () =>
    Promise.all(
      Array.from({ length: 48 }, (_, i) =>
        (i % 2 ? a : b).create(guest(1, 3, { guestName: "Guest " + i }), [201, 409]),
      ),
    );
  assert.equal((await race()).filter((result) => result.id).length, 1);
  const [winner] = await a.list();
  const waiter = await b.create(guest(2, 3, waiting));
  const [, contenders] = await Promise.all([a.cancel(winner), race()]);
  assert.ok(contenders.every((result) => result.error));
  assert.equal((await a.get(waiter)).status, "confirmed");
  assert.equal((await b.list()).length, 2);
  await Promise.all([a.stop(), b.stop()]);
});

test("offline expirations replay in order, before a new guest can reserve", async () => {
  const hotel = await start("expiry", 1);
  const first = await hotel.create(guest(4, 5, hold));
  await delay(40);
  const second = await hotel.create(guest(5, 6, hold));
  const both = await hotel.create(guest(4, 6, waiting));
  await hotel.create(guest(4, 5, waiting));
  await hotel.create(guest(5, 6, waiting));
  await hotel.stop();
  await delay(Math.max(0, Date.parse(second.holdExpiresAt) - Date.now() + 5));

  const resumed = await start("expiry");
  await resumed.create(guest(4, 5), 409);
  assert.deepEqual(
    (await resumed.list()).map((b) => b.status),
    ["expired", "expired", "waiting", "confirmed", "confirmed"],
  );
  assert.deepEqual(await resumed.get(first), { ...first, status: "expired", holdExpiresAt: null });
  await resumed.cancel(first, 409);
  await resumed.confirm(second, 409);
  assert.deepEqual(await resumed.get(both), both);
  await resumed.stop();
});

test("a live availability read frees the hold and promotes only the requested nights", async () => {
  const hotel = await start("live", 1);
  const h = await hotel.create(guest(3, 6, hold));
  const waiter = await hotel.create(guest(4, 5, waiting));
  assert.equal(waiter.status, "waiting");
  assert.ok((await hotel.availability(3, 6)).every((n) => !n.available));
  await delay(Math.max(0, Date.parse(h.holdExpiresAt) - Date.now() + 5));
  assert.deepEqual(
    (await hotel.availability(3, 6)).map((n) => n.available),
    [true, false, true],
  );
  assert.equal((await hotel.get(h)).status, "expired");
  assert.equal((await hotel.get(waiter)).status, "confirmed");
  await hotel.stop();
});

test("after midnight, replay checks each waiting guest against the date of release", async () => {
  const hotel = await start("midnight");
  const h = await hotel.create(guest(0, 2, hold));
  const tooLate = await hotel.create(guest(0, 2, waiting));
  const onTime = await hotel.create(guest(0, 2, waiting));
  const latest = await hotel.create(guest(0, 2, waiting));
  await hotel.stop();

  // Recreate a database last opened before yesterday's midnight UTC.
  const db = new DatabaseSync(resolve(temp, "midnight/bookings.sqlite"));
  db.prepare("UPDATE bookings SET holdExpiresAt = ? WHERE id = ?").run(day(-1) + "T23:59:00.000Z", h.id);
  const setArrival = db.prepare("UPDATE bookings SET checkIn = ? WHERE id = ?");
  setArrival.run(day(-2), tooLate.id);
  setArrival.run(day(-1), onTime.id);
  db.close();

  const resumed = await start("midnight");
  assert.equal((await resumed.get(h)).status, "expired");
  assert.equal((await resumed.get(tooLate)).status, "waiting");
  assert.equal((await resumed.get(onTime)).status, "confirmed");
  assert.equal((await resumed.get(latest)).status, "waiting");
  await resumed.stop();
});
