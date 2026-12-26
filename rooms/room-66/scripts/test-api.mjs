// End-to-end test of the booking API against the built app (`npm run build` first).
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

const PORT = 4166;
const BASE = `http://localhost:${PORT}/api`;
const dataDir = path.join(mkdtempSync(path.join(tmpdir(), "small-hours-")), "nested");
const HOLD = 2;
let server;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

async function start() {
  server = spawn("npx", ["next", "start"], {
    env: { ...process.env, PORT, DATA_DIR: dataDir, HOLD_SECONDS: String(HOLD) },
    stdio: "inherit",
    detached: true,
  });
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${BASE}/room`).then((r) => r.ok, () => false)) return;
    await sleep(100);
  }
  throw new Error("server did not start");
}
/** SIGKILL, so nothing gets a chance to be flushed on the way out. */
async function kill() {
  const gone = new Promise((r) => server.once("exit", r));
  process.kill(-server.pid, "SIGKILL");
  await gone;
}
async function call(method, url, body, raw) {
  const res = await fetch(BASE + url, { method, body: raw ?? (body && JSON.stringify(body)) });
  const data = await res.json();
  if ([400, 404, 409].includes(res.status)) assert.equal(typeof data.error, "string");
  return { status: res.status, data };
}
const book = (guestName, a, b, extra) =>
  call("POST", "/bookings", { guestName, checkIn: day(a), checkOut: day(b), ...extra });
const get = async (id) => (await call("GET", `/bookings/${id}`)).data;
const cancel = (id) => call("DELETE", `/bookings/${id}`);
const move = (id, a, b) => call("PATCH", `/bookings/${id}`, { checkIn: day(a), checkOut: day(b) });
const test = async (name, fn) => {
  await fn();
  console.log("ok  ", name);
};

try {
  await start();
  const { pricePerNight: price } = (await call("GET", "/room")).data;

  await test("starts empty", async () => {
    assert.deepEqual((await call("GET", "/bookings")).data, { bookings: [] });
  });

  await test("booking shape, price is set by the hotel, checkout day is free", async () => {
    const a = await book("  Ada Lovelace ", 10, 13, { totalPrice: 1, status: "held", id: "x" });
    assert.equal(a.status, 201);
    assert.deepEqual(a.data, {
      id: a.data.id, guestName: "Ada Lovelace", checkIn: day(10), checkOut: day(13),
      totalPrice: 3 * price, status: "confirmed", holdExpiresAt: null, refundAmount: 0,
    });
    assert.equal((await book("B", 12, 14)).status, 409);
    assert.equal((await book("B", 13, 14)).status, 201);
    assert.equal((await book("B", 9, 10)).status, 201);
    const { nights } = (await call("GET", `/availability?from=${day(8)}&to=${day(16)}`)).data;
    assert.deepEqual(nights.map((n) => n.available), [true, false, false, false, false, false, true, true]);
    assert.equal(nights[0].date, day(8));
  });

  await test("rejects invalid requests", async () => {
    const ok = { guestName: "X", checkIn: day(40), checkOut: day(41) };
    const bad = [
      { guestName: "" }, { guestName: "   " }, { guestName: 5 }, { guestName: undefined },
      { guestName: "x".repeat(101) }, { guestName: "a\0b" }, { guestName: "\ud800" },
      { checkIn: "2027-02-30" }, { checkIn: "2027-2-3" }, { checkIn: `${day(40)}T00:00:00Z` },
      { checkIn: 20270101 }, { checkOut: undefined }, { checkIn: day(-1) }, { checkOut: day(40) },
      { checkOut: day(39) }, { checkOut: day(71) }, { hold: "true" }, { waitlist: 1 },
      { hold: null }, { hold: true, waitlist: true },
    ];
    for (const b of bad)
      assert.equal((await call("POST", "/bookings", { ...ok, ...b })).status, 400, JSON.stringify(b));
    for (const raw of ["", "{", "[]", "null", '"x"', "x".repeat(1e5)])
      assert.equal((await call("POST", "/bookings", null, raw)).status, 400);
    for (const q of ["", `?from=${day(1)}`, "?from=2027-02-29&to=2027-03-02", `?from=${day(3)}&to=${day(1)}`])
      assert.equal((await call("GET", `/availability${q}`)).status, 400);
    for (const [m, u] of [["GET", "/bookings/nope"], ["DELETE", "/bookings/nope"],
      ["POST", "/bookings/nope/confirm"], ["PATCH", "/bookings/nope"], ["GET", "/nope"]])
      assert.equal((await call(m, u, m === "PATCH" ? ok : undefined)).status, 404);
    const long = await book("😀".repeat(100), 40, 70);
    assert.equal(long.status, 201);
    assert.equal(long.data.guestName, "😀".repeat(100));
    assert.equal((await cancel(long.data.id)).status, 200);
  });

  await test("refund rules", async () => {
    for (const [d, share] of [[0, 0], [1, 0], [2, 0.5], [6, 0.5], [7, 1]]) {
      const b = (await book("R", d, d + 1)).data;
      const c = await cancel(b.id);
      assert.equal(c.data.status, "cancelled");
      assert.equal(c.data.refundAmount, Math.floor(price * share), `day ${d}`);
      assert.deepEqual(await cancel(b.id), c);
      assert.equal((await call("POST", `/bookings/${b.id}/confirm`)).status, 409);
      assert.equal((await move(b.id, 80, 81)).status, 409);
    }
  });

  await test("moving a booking", async () => {
    const a = (await book("M", 100, 103)).data;
    const other = (await book("N", 104, 105)).data;
    const w = (await book("W", 100, 101, { waitlist: true })).data;
    assert.equal(w.status, "waiting");
    assert.equal((await move(a.id, 101, 105)).status, 409);
    assert.deepEqual(await get(a.id), a);
    assert.equal((await call("PATCH", `/bookings/${a.id}`, { checkIn: day(101) })).status, 400);
    const m = await move(a.id, 101, 104);
    assert.deepEqual(m.data, { ...a, checkIn: day(101), checkOut: day(104) });
    assert.equal((await get(w.id)).status, "confirmed");
    assert.equal((await move(a.id, 100, 102)).status, 409);
    assert.equal((await move(other.id, 104, 107)).data.totalPrice, 3 * price);
  });

  await test("waiting list order and skipping", async () => {
    const a = (await book("A", 120, 124)).data;
    const b = (await book("B", 124, 125)).data;
    const w1 = (await book("w1", 123, 125, { waitlist: true })).data;
    const w2 = (await book("w2", 120, 122, { waitlist: true })).data;
    const w3 = (await book("w3", 121, 123, { waitlist: true })).data;
    const w4 = (await book("w4", 122, 123, { waitlist: true })).data;
    assert.equal((await book("free", 126, 127, { waitlist: true })).data.status, "confirmed");
    assert.equal((await call("POST", `/bookings/${w1.id}/confirm`)).status, 409);
    await cancel(a.id);
    const states = async () => Promise.all([w1, w2, w3, w4].map(async (w) => (await get(w.id)).status));
    assert.deepEqual(await states(), ["waiting", "confirmed", "waiting", "confirmed"]);
    await cancel(b.id);
    assert.deepEqual(await states(), ["confirmed", "confirmed", "waiting", "confirmed"]);
    const c = await cancel(w3.id);
    assert.deepEqual([c.data.status, c.data.refundAmount], ["cancelled", 0]);
  });

  await test("holds: confirm, expire, promote", async () => {
    const h = (await book("H", 140, 142, { hold: true })).data;
    assert.equal(h.status, "held");
    assert.ok(Math.abs(Date.parse(h.holdExpiresAt) - Date.now() - HOLD * 1000) < 500);
    assert.equal((await book("X", 141, 142)).status, 409);
    assert.equal((await move(h.id, 143, 144)).status, 409);
    const c = await call("POST", `/bookings/${h.id}/confirm`);
    assert.deepEqual(c.data, { ...h, status: "confirmed", holdExpiresAt: null });
    assert.deepEqual(await call("POST", `/bookings/${h.id}/confirm`), c);

    const h2 = (await book("H2", 145, 146, { hold: true })).data;
    const w = (await book("W", 145, 146, { waitlist: true })).data;
    await sleep(Date.parse(h2.holdExpiresAt) - Date.now() + 2);
    assert.equal((await book("thief", 145, 146)).status, 409);
    assert.equal((await get(h2.id)).status, "expired");
    assert.equal((await get(h2.id)).holdExpiresAt, null);
    assert.equal((await get(w.id)).status, "confirmed");
    assert.equal((await call("POST", `/bookings/${h2.id}/confirm`)).status, 409);
    assert.equal((await cancel(h2.id)).status, 409);
  });

  await test("holds that ran out while the app was killed are settled in order", async () => {
    const h1 = (await book("h1", 160, 161, { hold: true })).data;
    await sleep(300);
    const h2 = (await book("h2", 161, 162, { hold: true })).data;
    // At h1's expiry only w2 fits; it then blocks w1 when h2 runs out.
    const w1 = (await book("w1", 160, 162, { waitlist: true })).data;
    const w2 = (await book("w2", 160, 161, { waitlist: true })).data;
    const before = (await call("GET", "/bookings")).data.bookings;
    await kill();
    await sleep(HOLD * 1000 + 200);
    await start();
    const after = (await call("GET", "/bookings")).data.bookings;
    assert.deepEqual(after.map((b) => b.id), before.map((b) => b.id));
    const s = Object.fromEntries(after.map((b) => [b.id, b.status]));
    assert.deepEqual([h1, h2, w1, w2].map((b) => s[b.id]), ["expired", "expired", "waiting", "confirmed"]);
  });

  await test("many guests at once", async () => {
    const t = performance.now();
    const same = await Promise.all(Array.from({ length: 150 }, (_, i) => book(`g${i}`, 200, 203)));
    assert.equal(same.filter((r) => r.status === 201).length, 1);
    assert.equal(same.filter((r) => r.status === 409).length, 149);
    const mixed = await Promise.all(Array.from({ length: 300 }, (_, i) =>
      book(`m${i}`, 210 + (i % 40), 211 + (i % 40) + (i % 5), i % 3 ? { waitlist: true } : { hold: i % 2 === 0 })));
    const made = mixed.filter((r) => r.status === 201).map((r) => r.data);
    await Promise.all(made.map((b, i) => (i % 2 ? cancel(b.id) : move(b.id, 210 + (i % 50), 212 + (i % 50)))));
    const all = (await call("GET", "/bookings")).data.bookings;
    const taken = new Set();
    for (const b of all.filter((x) => ["held", "confirmed"].includes(x.status)))
      for (let d = Date.parse(b.checkIn); d < Date.parse(b.checkOut); d += 864e5) {
        assert.ok(!taken.has(d), "night taken twice");
        taken.add(d);
      }
    for (const b of all.filter((x) => x.status === "waiting")) {
      let fits = true;
      for (let d = Date.parse(b.checkIn); d < Date.parse(b.checkOut); d += 864e5) fits &&= !taken.has(d);
      assert.ok(!fits, "a waiting guest was passed over");
    }
    console.log(`     ${Math.round(performance.now() - t)} ms`);
  });

  await test("a confirmed answer survives a crash", async () => {
    // Six guests keep booking until the server is killed under them.
    const answered = [];
    let next = 300, failed = 0;
    const guest = async () => {
      for (;;) {
        const n = next++;
        try { answered.push((await book(`c${n}`, n, n + 1)).data); } catch { failed++; return; }
      }
    };
    const guests = Array.from({ length: 6 }, guest);
    await sleep(400);
    await kill();
    await Promise.all(guests);
    assert.ok(answered.length > 10 && failed === 6);
    await start();
    for (const b of answered) assert.deepEqual(await get(b.id), b);
    console.log(`     ${answered.length} bookings answered before the crash, all kept`);
  });
  console.log("\nAll booking tests passed.");
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await kill().catch(() => {});
  rmSync(path.dirname(dataDir), { recursive: true, force: true });
}
