// Tests the real, built app: `npm run build && npm test`.
// Every suite gets its own server and empty DATA_DIR, so they all run at once.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

const PRICE = 42000;
const DAY = 86400000;
const day = (n) => new Date(Date.now() + n * DAY).toISOString().slice(0, 10);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let nextPort = 4310;

class Hotel {
  constructor(env = {}) {
    this.dir = path.join(mkdtempSync(path.join(tmpdir(), "keeper-")), "nested", "data");
    this.port = nextPort++;
    this.env = env;
  }
  async start() {
    this.proc = spawn("node", ["node_modules/next/dist/bin/next", "start"], {
      env: { ...process.env, PORT: String(this.port), DATA_DIR: this.dir, ...this.env },
      stdio: "ignore",
    });
    for (let i = 0; i < 100; i++) {
      try {
        if ((await fetch(`http://localhost:${this.port}/api/room`)).ok) return this;
      } catch {}
      await sleep(100);
    }
    throw new Error("server did not start");
  }
  async stop(signal = "SIGKILL") {
    const gone = new Promise((r) => this.proc.once("exit", r));
    this.proc.kill(signal);
    await gone;
  }
  async call(method, url, body) {
    const res = await fetch(`http://localhost:${this.port}${url}`, {
      method,
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
      headers: body === undefined ? {} : { "content-type": "application/json" },
    });
    const json = await res.json();
    if (res.status >= 400) assert.equal(typeof json.error, "string", `${method} ${url} needs an error message`);
    return { status: res.status, json };
  }
  book = (a, b, extra = {}) => this.call("POST", "/api/bookings", { guestName: "Ada", checkIn: day(a), checkOut: day(b), ...extra });
  get = async (id) => (await this.call("GET", `/api/bookings/${id}`)).json;
  cancel = (id) => this.call("DELETE", `/api/bookings/${id}`);
  move = (id, a, b) => this.call("PATCH", `/api/bookings/${id}`, { checkIn: day(a), checkOut: day(b) });
  confirm = (id) => this.call("POST", `/api/bookings/${id}/confirm`);
  free = async (a, b) => (await this.call("GET", `/api/availability?from=${day(a)}&to=${day(b)}`)).json.nights.map((n) => n.available);
}

const suites = {
  async basics(h) {
    const room = (await h.call("GET", "/api/room")).json;
    assert.equal(room.pricePerNight, PRICE);
    assert.deepEqual((await h.call("GET", "/api/bookings")).json, { bookings: [] });
    const a = await h.book(10, 13, { guestName: "  Ada  ", totalPrice: 1, status: "held" });
    assert.equal(a.status, 201);
    assert.deepEqual({ ...a.json, id: 0 }, { id: 0, guestName: "Ada", checkIn: day(10), checkOut: day(13), totalPrice: 3 * PRICE, status: "confirmed", holdExpiresAt: null, refundAmount: 0 });
    assert.equal((await h.book(12, 14)).status, 409);
    assert.equal((await h.book(9, 11)).status, 409);
    assert.equal((await h.book(11, 12)).status, 409);
    assert.equal((await h.book(13, 14)).status, 201);
    assert.equal((await h.book(9, 10)).status, 201);
    assert.deepEqual(await h.free(8, 15), [true, false, false, false, false, false, true]);
    assert.deepEqual(await h.get(a.json.id), a.json);
    assert.deepEqual((await h.call("GET", "/api/bookings")).json.bookings.map((b) => b.checkIn), [day(10), day(13), day(9)]);
    for (const [m, u, b] of [["GET", "/api/bookings/nope"], ["DELETE", "/api/bookings/nope"], ["POST", "/api/bookings/nope/confirm"], ["PATCH", "/api/bookings/nope", { checkIn: day(1), checkOut: day(2) }], ["PATCH", "/api/bookings/nope", "{"], ["GET", "/api/nothing"]])
      assert.equal((await h.call(m, u, b)).status, 404, `${m} ${u}`);
    // moving
    assert.equal((await h.move(a.json.id, 11, 14)).status, 409);
    assert.deepEqual(await h.get(a.json.id), a.json);
    const moved = await h.move(a.json.id, 11, 13);
    assert.equal(moved.status, 200);
    assert.equal(moved.json.totalPrice, 2 * PRICE);
    assert.equal(moved.json.id, a.json.id);
    for (const body of ["", "[]", {}, { checkIn: day(20) }, { checkIn: day(20), checkOut: day(20) }, { checkIn: day(-1), checkOut: day(2) }, { checkIn: day(20), checkOut: day(51) }])
      assert.equal((await h.call("PATCH", `/api/bookings/${a.json.id}`, body)).status, 400);
    assert.equal((await h.confirm(a.json.id)).status, 200);
  },

  async validation(h) {
    const ok = { guestName: "Ada", checkIn: day(3), checkOut: day(5) };
    const bad = ["", "{", "null", "[]", '"x"', "7", {}, { ...ok, guestName: "   " }, { ...ok, guestName: 7 }, { ...ok, guestName: null }, { ...ok, guestName: "x".repeat(101) },
      { ...ok, checkIn: day(-1) }, { ...ok, checkOut: day(3) }, { ...ok, checkOut: day(2) }, { ...ok, checkOut: day(34) }, { ...ok, checkIn: "2027-02-30", checkOut: "2027-03-02" },
      { ...ok, checkIn: "2027-2-3" }, { ...ok, checkIn: `${day(3)}T00:00:00Z` }, { ...ok, checkIn: 20270101 }, { ...ok, checkOut: "2027-13-01" }, { ...ok, checkOut: undefined },
      { ...ok, hold: "true" }, { ...ok, hold: 1 }, { ...ok, waitlist: null }, { ...ok, hold: true, waitlist: true }];
    for (const body of bad) assert.equal((await h.call("POST", "/api/bookings", body)).status, 400, JSON.stringify(body));
    assert.equal((await h.call("GET", "/api/bookings")).json.bookings.length, 0);
    for (const q of ["", "?from=2027-01-01", "?from=2027-02-29&to=2027-03-02", "?from=2027-03-02&to=2027-03-01", "?from=x&to=y"])
      assert.equal((await h.call("GET", `/api/availability${q}`)).status, 400, q);
    assert.equal((await h.call("GET", "/api/availability?from=2028-02-28&to=2028-03-01")).json.nights[1].date, "2028-02-29");
    assert.equal((await h.book(0, 30, { guestName: " " + "x".repeat(100) + " " })).status, 201);
    const odd = `O'Brien "🐙"; DROP TABLE\u0000 ünï`;
    assert.equal((await h.book(40, 41, { guestName: odd, hold: false, waitlist: false })).json.guestName, odd);
    assert.equal((await h.book(41, 42, { guestName: "🐙".repeat(100) })).status, 201);
  },

  async refunds(h) {
    for (const [from, to, refund] of [[7, 8, PRICE], [6, 7, PRICE / 2], [2, 3, PRICE / 2], [1, 2, 0], [0, 1, 0]]) {
      const b = (await h.book(from, to)).json;
      const c = await h.cancel(b.id);
      assert.deepEqual(c, { status: 200, json: { ...b, status: "cancelled", refundAmount: refund } });
      assert.deepEqual(await h.cancel(b.id), c);
      assert.equal((await h.confirm(b.id)).status, 409);
      assert.equal((await h.move(b.id, 20, 21)).status, 409);
    }
    const held = (await h.book(10, 12, { hold: true })).json;
    assert.equal((await h.move(held.id, 20, 21)).status, 409);
    assert.equal((await h.cancel(held.id)).json.refundAmount, 0);
    assert.equal((await h.get(held.id)).holdExpiresAt, null);
  },

  async waitlist(h) {
    const a = (await h.book(10, 14)).json;
    const long = (await h.book(9, 13, { waitlist: true })).json;
    const w1 = (await h.book(10, 12, { waitlist: true })).json;
    const w2 = (await h.book(11, 13, { waitlist: true })).json;
    const w3 = (await h.book(12, 14, { waitlist: true })).json;
    assert.deepEqual([long, w1, w2, w3].map((b) => b.status), Array(4).fill("waiting"));
    assert.equal((await h.book(20, 21, { waitlist: true })).json.status, "confirmed");
    const block = (await h.book(9, 10)).json;
    assert.equal((await h.confirm(w1.id)).status, 409);
    await h.cancel(a.id);
    const status = async (...bs) => Promise.all(bs.map(async (b) => (await h.get(b.id)).status));
    assert.deepEqual(await status(long, w1, w2, w3), ["waiting", "confirmed", "waiting", "confirmed"]);
    assert.equal((await h.move(w1.id, 30, 32)).status, 200); // 10,11 free; long still blocked by 9 and 12, w2 by 12
    assert.deepEqual(await status(long, w2), ["waiting", "waiting"]);
    await h.cancel(w3.id); // now w2 (11-13) fits; long is blocked by 9
    assert.deepEqual(await status(long, w2), ["waiting", "confirmed"]);
    await h.cancel(w2.id);
    await h.cancel(long.id);
    await h.cancel(block.id);
    assert.equal((await h.get(long.id)).status, "cancelled");
    assert.deepEqual(await h.free(9, 14), Array(5).fill(true));
  },

  async concurrency(h) {
    const race = await Promise.all(Array.from({ length: 120 }, (_, i) => h.book(10 + (i % 3), 13 + (i % 3), i % 2 ? { hold: true } : {})));
    assert.equal(race.filter((r) => r.status === 201).length, 1);
    const winner = race.find((r) => r.status === 201).json;
    const queue = [];
    for (let i = 0; i < 5; i++) queue.push((await h.book(10, 15, { waitlist: true })).json);
    const [, ...rest] = await Promise.all([h.cancel(winner.id), ...Array.from({ length: 60 }, () => h.book(10, 15))]);
    assert.ok(rest.every((r) => r.status === 409), "a newcomer jumped the queue");
    assert.equal((await h.get(queue[0].id)).status, "confirmed");
    await Promise.all(Array.from({ length: 200 }, (_, i) => h.book(40 + (i * 7) % 60, 41 + (i * 7) % 60 + (i % 4), i % 5 ? {} : { waitlist: true })));
    const all = (await h.call("GET", "/api/bookings")).json.bookings;
    const nights = new Set();
    for (const b of all.filter((b) => b.status === "confirmed" || b.status === "held"))
      for (let t = Date.parse(b.checkIn); t < Date.parse(b.checkOut); t += DAY) assert.ok(!nights.has(t), "double booking"), nights.add(t);
    await h.stop(); // killed outright
    await h.start();
    assert.deepEqual((await h.call("GET", "/api/bookings")).json.bookings, all);
  },

  async holds(h) {
    h.env = { HOLD_SECONDS: "2" };
    await h.stop();
    await h.start();
    const t = Date.now();
    const a = (await h.book(10, 12, { hold: true })).json;
    assert.equal(a.status, "held");
    assert.ok(Math.abs(Date.parse(a.holdExpiresAt) - t - 2000) < 500);
    assert.equal((await h.book(10, 11)).status, 409);
    const kept = (await h.book(20, 21, { hold: true })).json;
    assert.deepEqual((await h.confirm(kept.id)).json, { ...kept, status: "confirmed", holdExpiresAt: null });
    const w = (await h.book(11, 13, { waitlist: true })).json;
    await sleep(Date.parse(a.holdExpiresAt) - Date.now() + 5);
    assert.equal((await h.book(11, 12)).status, 409, "the waiting guest comes first");
    assert.equal((await h.get(w.id)).status, "confirmed");
    assert.deepEqual(await h.get(a.id), { ...a, status: "expired", holdExpiresAt: null });
    assert.equal((await h.cancel(a.id)).status, 409);
    assert.equal((await h.confirm(a.id)).status, 409);

    // Two holds run out, in order, while the app is off. Waiter "both" is oldest but
    // needs both; at the first expiry only "first" fits, and it must win those nights.
    const h1 = (await h.book(30, 32, { hold: true })).json;
    await sleep(300);
    const h2 = (await h.book(32, 34, { hold: true })).json;
    const both = (await h.book(31, 33, { waitlist: true })).json;
    const first = (await h.book(30, 32, { waitlist: true })).json;
    const second = (await h.book(32, 33, { waitlist: true })).json;
    await h.stop();
    await sleep(2300);
    await h.start();
    const list = (await h.call("GET", "/api/bookings")).json.bookings;
    const now = (b) => list.find((x) => x.id === b.id).status;
    assert.deepEqual([h1, h2, both, first, second].map(now), ["expired", "expired", "waiting", "confirmed", "confirmed"]);

    // Holds that ran out two days ago are settled as of two days ago; a waiting stay
    // that began before the nights came free is never confirmed.
    await h.stop();
    const db = new DatabaseSync(path.join(h.dir, "ledger.sqlite"));
    const add = (id, a, b, status, exp = null) =>
      db.prepare("INSERT INTO bookings (id,guest_name,check_in,check_out,total_price,status,hold_expires_at) VALUES (?,?,?,?,?,?,?)").run(id, '"T"', day(a), day(b), PRICE, status, exp);
    add("old", -2, 1, "held", Date.now() - 2 * DAY);
    add("then", -2, -1, "waiting");
    add("late", -3, -2, "waiting");
    add("same1", 60, 61, "held", Date.now() - 1000);
    add("sameWait", 60, 62, "waiting");
    add("same1Wait", 60, 61, "waiting");
    db.prepare("INSERT INTO bookings (id,guest_name,check_in,check_out,total_price,status,hold_expires_at) SELECT 'same2',guest_name,?,?,total_price,'held',hold_expires_at FROM bookings WHERE id='same1'").run(day(61), day(62));
    db.close();
    await h.start();
    const s = async (id) => (await h.get(id)).status;
    assert.deepEqual([await s("old"), await s("then"), await s("late")], ["expired", "confirmed", "waiting"]);
    assert.deepEqual([await s("sameWait"), await s("same1Wait")], ["confirmed", "waiting"]);
  },
};

const wanted = process.argv.slice(2);
const results = await Promise.all(
  Object.entries(suites).filter(([n]) => !wanted.length || wanted.includes(n)).map(async ([name, run]) => {
    const hotel = new Hotel();
    try {
      await hotel.start();
      await run(hotel);
      console.log(`✓ ${name}`);
      return true;
    } catch (error) {
      console.log(`✗ ${name}\n`, error);
      return false;
    } finally {
      await hotel.stop().catch(() => {});
      rmSync(path.resolve(hotel.dir, "../.."), { recursive: true, force: true });
    }
  }),
);
process.exit(results.every(Boolean) ? 0 : 1);
