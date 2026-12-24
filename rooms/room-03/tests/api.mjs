// Full check of the booking API against a freshly started app: `npm run build && npm test`.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const PORT = 4300 + Math.floor(Math.random() * 500);
const dir = mkdtempSync(path.join(tmpdir(), "room-"));
const base = `http://localhost:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let proc;
async function start(hold = "2") {
  proc = spawn("node", ["node_modules/next/dist/bin/next", "start"], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: path.join(dir, "deep/data"), HOLD_SECONDS: hold }, stdio: ["ignore", "ignore", "inherit"],
  });
  for (let i = 0; i < 100; i++) { try { await fetch(base + "/api/room"); return; } catch { await sleep(100); } }
  throw new Error("app did not start");
}
const stop = (sig = "SIGKILL") => new Promise((r) => { if (!proc || proc.exitCode !== null || proc.signalCode) return r(); proc.once("exit", r); proc.kill(sig); });
async function api(method, url, body) {
  const r = await fetch(base + url, { method, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body), headers: { "Content-Type": "application/json" } });
  const json = await r.json();
  if (r.status >= 400) assert.equal(typeof json.error, "string");
  return { s: r.status, b: json };
}
const today = Math.floor(Date.now() / 864e5);
const D = (n) => new Date((today + n) * 864e5).toISOString().slice(0, 10);
const post = (a, b, x = {}) => api("POST", "/api/bookings", { guestName: "Ada", checkIn: D(a), checkOut: D(b), ...x });
const get = (id) => api("GET", "/api/bookings/" + id).then((r) => r.b);
const free = async (a, b) => (await api("GET", `/api/availability?from=${D(a)}&to=${D(b)}`)).b.nights.map((n) => (n.available ? "1" : "0")).join("");
let count = 0;
const test = async (name, fn) => { await fn(); count++; console.log("  ok", name); };

try {
  await start();
  const { b: room } = await api("GET", "/api/room");
  await test("room", () => assert.ok(room.pricePerNight > 0 && room.name && room.description));
  await test("validation", async () => {
    for (const x of [{ guestName: "" }, { guestName: "   " }, { guestName: "x".repeat(101) }, { guestName: 5 }, { guestName: undefined },
      { checkIn: "2027-02-30" }, { checkIn: "2027-3-1" }, { checkIn: 3 }, { checkIn: D(-1) }, { checkIn: D(12) }, { checkOut: D(10) },
      { checkOut: D(41) }, { checkOut: undefined }, { hold: "yes" }, { waitlist: 1 }, { hold: true, waitlist: true }])
      assert.equal((await post(10, 12, x)).s, 400, JSON.stringify(x));
    for (const x of ["{", "", "[]", "null", "3"]) assert.equal((await api("POST", "/api/bookings", x)).s, 400);
    for (const q of ["", "?from=2027-01-01", "?from=2027-02-30&to=2027-03-02", "?from=2027-03-02&to=2027-03-01"])
      assert.equal((await api("GET", "/api/availability" + q)).s, 400);
    assert.deepEqual((await api("GET", "/api/bookings")).b, { bookings: [] });
    for (const [m, u] of [["GET", ""], ["DELETE", ""], ["POST", "/confirm"]]) assert.equal((await api(m, "/api/bookings/nope" + u)).s, 404);
    assert.equal((await api("PATCH", "/api/bookings/nope", { checkIn: D(1), checkOut: D(2) })).s, 404);
  });
  // These groups use different nights, so they run at the same time.
  await Promise.all([
  test("book, turnover day, price, overlap", async () => {
    const r = await post(10, 13, { guestName: "  Ada 🐙 ", totalPrice: 1, pricePerNight: 1 });
    assert.equal(r.s, 201);
    assert.deepEqual(r.b, { id: r.b.id, guestName: "Ada 🐙", checkIn: D(10), checkOut: D(13), totalPrice: 3 * room.pricePerNight, status: "confirmed", holdExpiresAt: null, refundAmount: 0 });
    assert.equal((await post(12, 14)).s, 409);
    assert.equal((await post(13, 14)).s, 201);
    assert.equal((await post(9, 10)).s, 201);
    assert.equal(await free(8, 15), "1000001");
    assert.equal((await post(100, 130)).s, 201);
    assert.equal((await post(129, 131)).s, 409);
    assert.equal((await post(200, 201, { guestName: "🐙".repeat(100) })).s, 201);
    assert.equal((await post(0, 1)).s, 201);
  }),
  test("move", async () => {
    const a = (await post(20, 23)).b, b = (await post(25, 27)).b;
    const w = (await post(20, 21, { waitlist: true })).b;
    assert.equal(w.status, "waiting");
    const p = (x, y, id = a.id) => api("PATCH", "/api/bookings/" + id, { checkIn: D(x), checkOut: D(y) });
    assert.equal((await p(22, 26)).s, 409);
    assert.deepEqual(await get(a.id), a);
    assert.equal((await p(-1, 2)).s, 400);
    assert.equal((await api("PATCH", "/api/bookings/" + a.id, { checkIn: D(22) })).s, 400);
    const m = await p(21, 25);
    assert.deepEqual(m.b, { ...a, checkIn: D(21), checkOut: D(25), totalPrice: 4 * room.pricePerNight });
    assert.equal((await get(w.id)).status, "confirmed");
    assert.equal((await p(20, 25)).s, 409);
    await api("DELETE", "/api/bookings/" + b.id);
    assert.equal((await p(28, 29, b.id)).s, 409);
  }),
  test("refunds", async () => {
    const n = room.pricePerNight;
    for (const [d, want] of [[7, n], [6, n / 2], [2, n / 2], [1, 0]]) {
      const b = (await post(d, d + 1)).b, c = await api("DELETE", "/api/bookings/" + b.id);
      assert.equal(c.s, 200); assert.equal(c.b.status, "cancelled"); assert.equal(c.b.refundAmount, want, `day ${d}`);
      assert.deepEqual((await api("DELETE", "/api/bookings/" + b.id)).b, c.b);
      assert.equal((await api("POST", `/api/bookings/${b.id}/confirm`)).s, 409);
    }
  }),
  test("holds confirm and expire", async () => {
    const h = (await post(40, 42, { hold: true })).b;
    assert.equal(h.status, "held"); assert.match(h.holdExpiresAt, /^\d{4}-.*\.\d{3}Z$/);
    assert.equal((await post(41, 43)).s, 409);
    assert.equal((await api("PATCH", "/api/bookings/" + h.id, { checkIn: D(44), checkOut: D(45) })).s, 409);
    const c = await api("POST", `/api/bookings/${h.id}/confirm`);
    assert.equal(c.b.status, "confirmed"); assert.equal(c.b.holdExpiresAt, null);
    assert.deepEqual((await api("POST", `/api/bookings/${h.id}/confirm`)).b, c.b);
    const e = (await post(50, 52, { hold: true })).b;
    const w = (await post(51, 53, { waitlist: true })).b;
    assert.equal((await api("POST", `/api/bookings/${w.id}/confirm`)).s, 409);
    await sleep(2050);
    assert.equal((await post(52, 53)).s, 409, "waiting guest is served before a new one");
    const x = await get(e.id);
    assert.equal(x.status, "expired"); assert.equal(x.holdExpiresAt, null);
    assert.equal((await get(w.id)).status, "confirmed");
    assert.equal((await api("DELETE", "/api/bookings/" + e.id)).s, 409);
    assert.equal((await api("POST", `/api/bookings/${e.id}/confirm`)).s, 409);
  }),
  test("waiting list order, skipping, keeping place", async () => {
    const a = (await post(60, 64)).b, b = (await post(64, 66)).b;
    const w1 = (await post(62, 65, { waitlist: true })).b, w2 = (await post(60, 62, { waitlist: true })).b, w3 = (await post(61, 63, { waitlist: true })).b;
    await api("DELETE", "/api/bookings/" + a.id);
    assert.deepEqual((await Promise.all([w1, w2, w3].map((w) => get(w.id)))).map((x) => x.status), ["waiting", "confirmed", "waiting"]);
    await api("DELETE", "/api/bookings/" + b.id);
    assert.equal((await get(w1.id)).status, "confirmed");
    assert.equal((await api("DELETE", "/api/bookings/" + w3.id)).b.refundAmount, 0);
    assert.equal((await post(70, 71, { waitlist: true })).b.status, "confirmed");
  }),
  test("50 guests race for one night", async () => {
    const rs = await Promise.all(Array.from({ length: 50 }, (_, i) => post(80, 82, { guestName: "G" + i, hold: i % 2 === 0 })));
    assert.equal(rs.filter((r) => r.s === 201).length, 1);
    assert.equal(rs.filter((r) => r.s === 409).length, 49);
  }),
  ]);
  await test("killed without warning: nothing lost; holds replayed in order while down", async () => {
    // h1 runs out first. w1 needs both holds gone, w2 needs only h1: handled in time order, w2 wins.
    const h1 = (await post(90, 92, { hold: true })).b;
    await sleep(300);
    const h2 = (await post(92, 94, { hold: true })).b;
    const w1 = (await post(91, 93, { waitlist: true })).b, w2 = (await post(90, 91, { waitlist: true })).b, w3 = (await post(91, 93, { waitlist: true })).b;
    const before = (await api("GET", "/api/bookings")).b.bookings;
    await stop();
    // A waiting guest whose check-in has passed must never be served.
    const db = new DatabaseSync(path.join(dir, "deep/data/bookings.sqlite"));
    db.prepare("INSERT INTO bookings (id,guest_name,check_in,check_out,total_price,status) VALUES ('old','Old',?,?,1,'waiting')").run(today - 5, today - 3);
    db.close();
    await sleep(2300);
    await start();
    const after = (await api("GET", "/api/bookings")).b.bookings;
    assert.deepEqual(after.slice(0, -1).map((b) => b.id), before.map((b) => b.id));
    const st = Object.fromEntries(after.map((b) => [b.id, b.status]));
    assert.deepEqual([h1, h2, w1, w2, w3].map((b) => st[b.id]), ["expired", "expired", "confirmed", "confirmed", "waiting"]);
    assert.equal(st.old, "waiting");
  });
  console.log(`${count} groups passed`);
} finally {
  await stop().catch(() => {});
  rmSync(dir, { recursive: true, force: true });
}
