// Black-box tests of the booking API against the built app.
// Run with: npm run build && npm test
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const scratch = path.join(root, ".test-data");
const next = path.join(root, "node_modules/next/dist/bin/next");
const PRICE = 40_120;
let port = 4300 + Math.floor(Math.random() * 500);

const day = (offset) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function start(name, env = {}) {
  port += 1;
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [next, "start"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: path.join(scratch, name), ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));
  for (let i = 0; ; i++) {
    try {
      await fetch(`${base}/api/room`);
      break;
    } catch {
      if (i > 200) throw new Error("server did not start:\n" + log);
      await sleep(100);
    }
  }
  const call = async (method, url, body, raw) => {
    const response = await fetch(base + url, {
      method,
      headers: body === undefined && raw === undefined ? {} : { "Content-Type": "application/json" },
      body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  };
  const stop = () =>
    new Promise((resolve) => {
      if (child.exitCode !== null) return resolve();
      child.once("exit", resolve);
      child.kill("SIGKILL"); // as rough as possible: nothing may be lost
    });
  const book = (guestName, from, to, extra = {}) =>
    call("POST", "/api/bookings", { guestName, checkIn: day(from), checkOut: day(to), ...extra });
  const get = async (id) => (await call("GET", `/api/bookings/${id}`)).body;
  return { call, stop, book, get, base, log: () => log };
}

test.before(() => rmSync(scratch, { recursive: true, force: true }));
test.after(() => rmSync(scratch, { recursive: true, force: true }));

test("room, availability, creating and validating bookings", async (t) => {
  const s = await start("basics");
  t.after(s.stop);
  assert.ok(existsSync(path.join(scratch, "basics")), "DATA_DIR is created");

  const room = await s.call("GET", "/api/room");
  assert.equal(room.status, 200);
  assert.equal(room.body.pricePerNight, PRICE);
  assert.ok(room.body.name && room.body.description);

  const empty = await s.call("GET", "/api/bookings");
  assert.deepEqual(empty.body, { bookings: [] });

  const made = await s.book("  Ada Lovelace  ", 10, 13, { totalPrice: 1, status: "held", id: "mine" });
  assert.equal(made.status, 201);
  assert.deepEqual(Object.keys(made.body).sort(), [
    "checkIn", "checkOut", "guestName", "holdExpiresAt", "id", "refundAmount", "status", "totalPrice",
  ]);
  assert.equal(made.body.guestName, "Ada Lovelace");
  assert.equal(made.body.totalPrice, 3 * PRICE, "guests cannot set the price");
  assert.equal(made.body.status, "confirmed");
  assert.equal(made.body.holdExpiresAt, null);
  assert.equal(made.body.refundAmount, 0);
  assert.notEqual(made.body.id, "mine");

  const nights = await s.call("GET", `/api/availability?from=${day(9)}&to=${day(14)}`);
  assert.deepEqual(nights.body.nights, [
    { date: day(9), available: true },
    { date: day(10), available: false },
    { date: day(11), available: false },
    { date: day(12), available: false },
    { date: day(13), available: true },
  ]);
  assert.deepEqual((await s.call("GET", `/api/availability?from=${day(3)}&to=${day(3)}`)).body, { nights: [] });
  for (const query of ["", "?from=2027-01-01", "?from=2027-02-30&to=2027-03-02", "?from=2027-03-02&to=2027-03-01",
    "?from=nope&to=2027-03-01", "?from=0001-01-01&to=9999-01-01"]) {
    const r = await s.call("GET", `/api/availability${query}`);
    assert.equal(r.status, 400, `availability${query}`);
    assert.equal(typeof r.body.error, "string");
  }

  assert.equal((await s.book("Overlap", 12, 14)).status, 409);
  assert.equal((await s.book("Overlap", 8, 11)).status, 409);
  assert.equal((await s.book("Around", 9, 20)).status, 409);
  assert.equal((await s.book("Before", 8, 10)).status, 201, "check-out day is free for check-in");
  assert.equal((await s.book("After", 13, 14)).status, 201);
  assert.equal((await s.book("Today", 0, 1)).status, 201);
  assert.equal((await s.book("Thirty", 100, 130)).status, 201);
  assert.equal((await s.book("x".repeat(100), 200, 201)).status, 201);
  assert.equal((await s.book("🐋".repeat(100), 201, 202)).status, 201);

  const ok = { guestName: "A", checkIn: day(40), checkOut: day(41) };
  const bad = [
    { ...ok, guestName: "" }, { ...ok, guestName: "    " }, { ...ok, guestName: "x".repeat(101) },
    { ...ok, guestName: 5 }, { ...ok, guestName: undefined },
    { ...ok, checkIn: undefined }, { ...ok, checkOut: undefined },
    { ...ok, checkIn: "2027-02-29", checkOut: "2027-03-02" }, { ...ok, checkIn: "2027-13-01" },
    { ...ok, checkIn: "27-01-01" }, { ...ok, checkIn: `${day(40)}T00:00:00Z` }, { ...ok, checkIn: 20270101 },
    { ...ok, checkIn: day(-1), checkOut: day(2) },
    { ...ok, checkOut: day(40) }, { ...ok, checkOut: day(39) }, { ...ok, checkOut: day(71) },
    { ...ok, hold: true, waitlist: true }, { ...ok, hold: "true" }, { ...ok, waitlist: 1 }, { ...ok, hold: null },
  ];
  for (const body of bad) {
    const r = await s.call("POST", "/api/bookings", body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.ok(r.body.error.length > 5);
  }
  for (const raw of ["", "{", "[]", "null", '"hi"', "5", "x".repeat(30_000)]) {
    const r = await s.call("POST", "/api/bookings", undefined, raw);
    assert.equal(r.status, 400, raw.slice(0, 20));
  }

  const list = (await s.call("GET", "/api/bookings")).body.bookings;
  assert.deepEqual(list.slice(0, 3).map((b) => b.guestName), ["Ada Lovelace", "Before", "After"]);
  assert.equal(list.length, 7, "refused requests leave nothing behind");

  for (const [method, url] of [["GET", "/api/bookings/nope"], ["DELETE", "/api/bookings/nope"],
    ["POST", "/api/bookings/nope/confirm"], ["PATCH", "/api/bookings/nope"]]) {
    const r = await s.call(method, url, method === "PATCH" ? { checkIn: day(5), checkOut: day(6) } : undefined);
    assert.equal(r.status, 404, `${method} ${url}`);
    assert.equal(typeof r.body.error, "string");
  }
});

test("moving, cancelling, refunds and the waiting list", async (t) => {
  const s = await start("changes");
  t.after(s.stop);

  const a = (await s.book("A", 20, 24)).body;
  const b = (await s.book("B", 24, 26)).body;

  const moved = await s.call("PATCH", `/api/bookings/${a.id}`, { checkIn: day(21), checkOut: day(24), totalPrice: 1 });
  assert.equal(moved.status, 200);
  assert.equal(moved.body.id, a.id);
  assert.equal(moved.body.totalPrice, 3 * PRICE);

  const clash = await s.call("PATCH", `/api/bookings/${a.id}`, { checkIn: day(22), checkOut: day(25) });
  assert.equal(clash.status, 409);
  assert.equal((await s.get(a.id)).checkIn, day(21), "unchanged after a refused move");
  assert.equal((await s.book("probe", 22, 23)).status, 409, "still takes its nights");
  for (const body of [{ checkIn: day(30) }, { checkOut: day(30) }, {}, { checkIn: day(-2), checkOut: day(1) },
    { checkIn: day(30), checkOut: day(61) }]) {
    assert.equal((await s.call("PATCH", `/api/bookings/${a.id}`, body)).status, 400, JSON.stringify(body));
  }

  // waitlist
  const free = await s.book("Free", 50, 52, { waitlist: true });
  assert.equal(free.body.status, "confirmed", "waitlist with free nights confirms");
  const w1 = (await s.book("W1", 20, 25, { waitlist: true })).body; // needs A's and B's nights
  const w2 = (await s.book("W2", 21, 23, { waitlist: true })).body;
  const w3 = (await s.book("W3", 22, 24, { waitlist: true })).body;
  assert.deepEqual([w1.status, w2.status, w3.status], ["waiting", "waiting", "waiting"]);
  assert.equal(w1.totalPrice, 5 * PRICE);
  assert.equal((await s.call("POST", `/api/bookings/${w1.id}/confirm`)).status, 409);
  assert.equal((await s.call("PATCH", `/api/bookings/${w1.id}`, { checkIn: day(70), checkOut: day(71) })).status, 409);

  // Cancel A (21..24): W1 still needs B's night, W2 fits, W3 then does not.
  const gone = await s.call("DELETE", `/api/bookings/${a.id}`);
  assert.equal(gone.body.status, "cancelled");
  assert.equal(gone.body.refundAmount, 3 * PRICE);
  assert.equal((await s.get(w1.id)).status, "waiting");
  assert.equal((await s.get(w2.id)).status, "confirmed");
  assert.equal((await s.get(w3.id)).status, "waiting");
  const again = await s.call("DELETE", `/api/bookings/${a.id}`);
  assert.equal(again.status, 200);
  assert.deepEqual(again.body, gone.body);
  assert.equal((await s.call("POST", `/api/bookings/${a.id}/confirm`)).status, 409);
  assert.equal((await s.call("PATCH", `/api/bookings/${a.id}`, { checkIn: day(70), checkOut: day(71) })).status, 409);

  // Moving W2 away frees 21..23 for W3 (22..24 needs 23, which is free).
  await s.call("PATCH", `/api/bookings/${w2.id}`, { checkIn: day(80), checkOut: day(81) });
  assert.equal((await s.get(w3.id)).status, "confirmed");

  // cancelling a waiting booking
  const left = await s.call("DELETE", `/api/bookings/${w1.id}`);
  assert.equal(left.body.status, "cancelled");
  assert.equal(left.body.refundAmount, 0);
  assert.equal((await s.get(b.id)).status, "confirmed");

  // refund table
  for (const [days, factor] of [[8, 1], [7, 1], [6, 0.5], [2, 0.5], [1, 0], [0, 0]]) {
    const x = (await s.book(`R${days}`, days, days + 1)).body;
    assert.equal(x.status, "confirmed", `day ${days} is free`);
    const r = (await s.call("DELETE", `/api/bookings/${x.id}`)).body;
    assert.equal(r.refundAmount, Math.floor(PRICE * factor), `${days} days out`);
  }
});

test("holds: confirm, expire, and survive a restart", async (t) => {
  let s = await start("holds", { HOLD_SECONDS: "2" });
  t.after(() => s.stop());

  const before = Date.now();
  const h = (await s.book("Holder", 10, 12, { hold: true })).body;
  assert.equal(h.status, "held");
  assert.match(h.holdExpiresAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  assert.ok(Math.abs(Date.parse(h.holdExpiresAt) - before - 2000) < 1000);
  assert.equal((await s.book("Other", 10, 11)).status, 409);

  const c = (await s.book("Keeper", 14, 15, { hold: true })).body;
  const confirmed = await s.call("POST", `/api/bookings/${c.id}/confirm`);
  assert.equal(confirmed.status, 200);
  assert.equal(confirmed.body.status, "confirmed");
  assert.equal(confirmed.body.holdExpiresAt, null);
  assert.deepEqual((await s.call("POST", `/api/bookings/${c.id}/confirm`)).body, confirmed.body);

  const x = (await s.book("Quitter", 16, 17, { hold: true })).body;
  const q = (await s.call("DELETE", `/api/bookings/${x.id}`)).body;
  assert.equal(q.status, "cancelled");
  assert.equal(q.holdExpiresAt, null);
  assert.equal(q.refundAmount, 0);

  const w = (await s.book("Waiter", 10, 11, { waitlist: true })).body;
  await sleep(Date.parse(h.holdExpiresAt) - Date.now() + 30);
  const expired = await s.get(h.id);
  assert.equal(expired.status, "expired");
  assert.equal(expired.holdExpiresAt, null);
  assert.equal((await s.get(w.id)).status, "confirmed", "waiting list served at expiry");
  assert.equal((await s.call("POST", `/api/bookings/${h.id}/confirm`)).status, 409);
  assert.equal((await s.call("DELETE", `/api/bookings/${h.id}`)).status, 409);
  assert.equal((await s.call("PATCH", `/api/bookings/${h.id}`, { checkIn: day(70), checkOut: day(71) })).status, 409);

  // A restart neither loses anything nor extends a hold.
  const late = (await s.book("Late", 30, 31, { hold: true })).body;
  const everything = (await s.call("GET", "/api/bookings")).body;
  await s.stop();
  s = await start("holds", { HOLD_SECONDS: "600" });
  await sleep(Math.max(0, Date.parse(late.holdExpiresAt) - Date.now() + 30));
  const after = (await s.call("GET", "/api/bookings")).body;
  assert.deepEqual(after.bookings.map((b) => b.id), everything.bookings.map((b) => b.id));
  assert.equal(after.bookings.find((b) => b.id === late.id).status, "expired");
});

test("holds that ran out while the app was off are replayed in order", async (t) => {
  let s = await start("replay", { HOLD_SECONDS: "2" });
  t.after(() => s.stop());
  const first = (await s.book("first hold", 10, 11, { hold: true })).body; // night 10
  await s.stop();
  s = await start("replay", { HOLD_SECONDS: "5" });
  const second = (await s.book("second hold", 11, 12, { hold: true })).body; // night 11
  const wide = (await s.book("older, wants both", 10, 12, { waitlist: true })).body;
  const narrow = (await s.book("younger, wants one", 10, 11, { waitlist: true })).body;
  assert.deepEqual([wide.status, narrow.status], ["waiting", "waiting"]);
  assert.ok(Date.parse(first.holdExpiresAt) < Date.parse(second.holdExpiresAt));
  await s.stop();
  await sleep(Math.max(0, Date.parse(second.holdExpiresAt) - Date.now() + 100));
  s = await start("replay");
  // At the first expiry only night 10 was free, so the younger guest got it.
  assert.equal((await s.get(narrow.id)).status, "confirmed");
  assert.equal((await s.get(wide.id)).status, "waiting");
  assert.equal((await s.get(first.id)).status, "expired");
  assert.equal((await s.get(second.id)).status, "expired");
});

test("many guests at once", async (t) => {
  const s = await start("crowd");
  t.after(s.stop);
  const same = await Promise.all(Array.from({ length: 60 }, (_, i) => s.book(`g${i}`, 10, 13)));
  assert.equal(same.filter((r) => r.status === 201).length, 1);
  assert.equal(same.filter((r) => r.status === 409).length, 59);

  const mixed = await Promise.all(
    Array.from({ length: 120 }, (_, i) =>
      s.book(`m${i}`, 20 + (i % 9), 22 + (i % 9) + (i % 3), i % 2 ? { waitlist: true } : { hold: true }),
    ),
  );
  assert.ok(mixed.every((r) => r.status === 201 || r.status === 409));
  const all = (await s.call("GET", "/api/bookings")).body.bookings;
  const taken = new Map();
  for (const b of all.filter((b) => b.status === "held" || b.status === "confirmed")) {
    for (let d = Date.parse(b.checkIn); d < Date.parse(b.checkOut); d += 86_400_000) {
      assert.ok(!taken.has(d), "a night is never sold twice");
      taken.set(d, b.id);
    }
  }
  const winner = same.find((r) => r.status === 201).body;
  const cancels = await Promise.all(Array.from({ length: 20 }, () => s.call("DELETE", `/api/bookings/${winner.id}`)));
  assert.ok(cancels.every((r) => r.status === 200 && r.body.refundAmount === winner.totalPrice));
});

test("odd addresses and oversized but valid requests", async (t) => {
  const s = await start("odd");
  t.after(s.stop);

  for (const [method, url] of [
    ["GET", "/api/bookings/%"],
    ["DELETE", "/api/bookings/%ZZ"],
    ["POST", "/api/bookings/%E0%A4%A/confirm"],
    ["GET", "/api/bookings/a/b"],
    ["GET", "/api/nothing"],
    ["PATCH", "/api/bookings/nope"],
  ]) {
    const r = await s.call(method, url);
    assert.equal(r.status, 404, `${method} ${url}`);
    assert.ok(r.body.error);
  }

  const padded = await s.book(`${" ".repeat(30_000)}Ada`, 5, 6);
  assert.equal(padded.status, 201);
  assert.equal(padded.body.guestName, "Ada");

  const long = await s.call("GET", `/api/availability?from=${day(0)}&to=${day(5000)}`);
  assert.equal(long.status, 200);
  assert.equal(long.body.nights.length, 5000);
});
