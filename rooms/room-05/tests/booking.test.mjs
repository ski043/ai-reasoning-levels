// Runs the real, built app (`npm run build` first) against throwaway data folders.
//   node --test tests/booking.test.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, describe, test } from "node:test";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const cleanups = [];
after(async () => { for (const c of cleanups) await c(); });
let nextPort = 4100 + (process.pid % 500) * 10;

async function hotel({ holdSeconds = 600, dir = mkdtempSync(path.join(tmpdir(), "room-test-")) } = {}) {
  const port = nextPort++;
  const child = spawn("npm", ["start"], {
    env: { ...process.env, PORT: String(port), DATA_DIR: path.join(dir, "deep", "data"), HOLD_SECONDS: String(holdSeconds) },
    stdio: "ignore", detached: true,
  });
  const base = `http://127.0.0.1:${port}/api`;
  const api = async (method, url, body) => {
    const res = await fetch(base + url, {
      method, headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });
    const data = await res.json();
    if (res.status >= 400) {
      assert.equal(typeof data.error, "string");
      assert.ok(data.error.length > 0);
    }
    return { ...data, status: res.status, data };
  };
  for (let i = 0; ; i++) {
    try { await api("GET", "/room"); break; } catch (e) { if (i > 100) throw e; await sleep(100); }
  }
  let alive = true;
  const stop = (signal = "SIGTERM") => new Promise((r) => {
    if (!alive) return r();
    alive = false;
    child.once("exit", async () => { await sleep(150); r(); });
    process.kill(-child.pid, signal);
  });
  cleanups.push(async () => { await stop("SIGKILL"); rmSync(dir, { recursive: true, force: true }); });
  const h = {
    api, stop, dir,
    book: (guestName, a, b, extra = {}) => api("POST", "/bookings", { guestName, checkIn: day(a), checkOut: day(b), ...extra }),
    get: (id) => api("GET", `/bookings/${id}`),
    free: async (a, b) => (await api("GET", `/availability?from=${day(a)}&to=${day(b)}`)).nights.map((n) => (n.available ? "." : "x")).join(""),
  };
  return h;
}

describe("booking api", { concurrency: true }, () => {
  test("room, shapes, prices, availability and listing", async () => {
    const h = await hotel();
    const room = await h.api("GET", "/room");
    assert.ok(Number.isInteger(room.pricePerNight) && room.pricePerNight > 0 && room.name && room.description);
    const b = await h.book("  Ada Lovelace ", 10, 13, { totalPrice: 1, pricePerNight: 1, status: "held" });
    assert.equal(b.status, 201);
    assert.deepEqual(b.data, {
      id: b.id, guestName: "Ada Lovelace", checkIn: day(10), checkOut: day(13), totalPrice: 3 * room.pricePerNight,
      status: "confirmed", holdExpiresAt: null, refundAmount: 0,
    });
    assert.equal((await h.api("POST", "/bookings", { guestName: "A", checkIn: day(20), checkOut: day(21) })).data.status, "confirmed");
    assert.equal(await h.free(9, 14), ".xxx.");
    assert.deepEqual((await h.get(b.id)).data, b.data);
    assert.equal((await h.book("Next", 13, 14)).data.status, "confirmed");
    assert.equal((await h.book("Before", 9, 10)).data.status, "confirmed");
    assert.equal((await h.book("Clash", 12, 15)).status, 409);
    const { bookings } = await h.api("GET", "/bookings");
    assert.deepEqual(bookings.map((x) => x.guestName), ["Ada Lovelace", "A", "Next", "Before"]);
    assert.equal((await h.get("nope")).status, 404);
    assert.equal((await h.api("GET", "/nothing/here")).status, 404);
  });

  test("invalid requests", async () => {
    const h = await hotel();
    const ok = { guestName: "A", checkIn: day(5), checkOut: day(6) };
    const bad = [
      "{", "", "null", "[]", "3", '"x"', {},
      { ...ok, guestName: "" }, { ...ok, guestName: "   " }, { ...ok, guestName: "x".repeat(101) }, { ...ok, guestName: 5 }, { ...ok, guestName: null },
      { ...ok, checkIn: "2027-02-30" }, { ...ok, checkOut: "2027-13-01" }, { ...ok, checkIn: "2027-3-1" }, { ...ok, checkIn: `${day(5)}T00:00:00Z` }, { ...ok, checkIn: 20270301 },
      { ...ok, checkIn: undefined }, { ...ok, checkOut: undefined },
      { ...ok, checkOut: day(5) }, { ...ok, checkOut: day(4) }, { ...ok, checkOut: day(36) }, { ...ok, checkIn: day(-1) },
      { ...ok, hold: true, waitlist: true }, { ...ok, hold: "true" }, { ...ok, waitlist: 1 }, { ...ok, hold: null },
    ];
    for (const body of bad) assert.equal((await h.api("POST", "/bookings", body)).status, 400, JSON.stringify(body));
    assert.equal((await h.api("GET", "/bookings")).bookings.length, 0);
    for (const q of ["", `?from=${day(1)}`, `?from=${day(3)}&to=${day(1)}`, "?from=2027-02-29&to=2027-03-02", "?from=0001-01-01&to=9999-12-31"])
      assert.equal((await h.api("GET", `/availability${q}`)).status, 400, q);
    assert.equal((await h.api("GET", `/availability?from=${day(1)}&to=${day(1)}`)).nights.length, 0);
    assert.equal((await h.api("POST", "/bookings", { ...ok, guestName: ` ${"é".repeat(100)} ` })).status, 201);
    assert.equal((await h.book("Today", 0, 1)).status, 201);
    assert.equal((await h.book("Long", 10, 40)).status, 201);
    const b = await h.book("Mover", 50, 52);
    for (const body of ["{", {}, { checkIn: day(60) }, { checkOut: day(61) }, { checkIn: day(-2), checkOut: day(2) }, { checkIn: day(60), checkOut: day(91) }, { checkIn: "x", checkOut: day(61) }])
      assert.equal((await h.api("PATCH", `/bookings/${b.id}`, body)).status, 400, JSON.stringify(body));
    assert.deepEqual((await h.get(b.id)).data, b.data);
    assert.equal((await h.api("PATCH", "/bookings/nope", { checkIn: day(60), checkOut: day(61) })).status, 404);
    assert.equal((await h.api("DELETE", "/bookings/nope")).status, 404);
    assert.equal((await h.api("POST", "/bookings/nope/confirm")).status, 404);
  });

  test("moving, cancelling, refunds", async () => {
    const h = await hotel();
    const { pricePerNight: p } = await h.api("GET", "/room");
    const a = await h.book("A", 10, 13), b = await h.book("B", 15, 17);
    const moved = await h.api("PATCH", `/bookings/${a.id}`, { checkIn: day(11), checkOut: day(15) });
    assert.deepEqual(moved.data, { ...a.data, checkIn: day(11), checkOut: day(15), totalPrice: 4 * p });
    assert.equal(await h.free(9, 18), "..xxxxxx.");
    assert.equal((await h.api("PATCH", `/bookings/${a.id}`, { checkIn: day(14), checkOut: day(16) })).status, 409);
    assert.deepEqual((await h.get(a.id)).data, moved.data);
    for (const [from, share] of [[0, 0], [1, 0], [2, 0.5], [6, 0.5], [7, 1]]) {
      const x = await h.book("R", from, from + 1);
      const c = await h.api("DELETE", `/bookings/${x.id}`);
      assert.deepEqual(c.data, { ...x.data, status: "cancelled", refundAmount: Math.floor(p * share) }, `day ${from}`);
      assert.deepEqual((await h.api("DELETE", `/bookings/${x.id}`)).data, c.data);
      assert.equal((await h.api("PATCH", `/bookings/${x.id}`, { checkIn: day(60), checkOut: day(61) })).status, 409);
      assert.equal((await h.api("POST", `/bookings/${x.id}/confirm`)).status, 409);
    }
    const held = await h.book("H", 30, 31, { hold: true });
    assert.equal(held.data.status, "held");
    assert.ok(Math.abs(Date.parse(held.holdExpiresAt) - Date.now() - 600e3) < 3000);
    assert.equal((await h.api("PATCH", `/bookings/${held.id}`, { checkIn: day(60), checkOut: day(61) })).status, 409);
    const ch = await h.api("DELETE", `/bookings/${held.id}`);
    assert.deepEqual([ch.data.status, ch.refundAmount, ch.holdExpiresAt], ["cancelled", 0, null]);
    const h2 = await h.book("H2", 30, 31, { hold: true });
    const conf = await h.api("POST", `/bookings/${h2.id}/confirm`);
    assert.deepEqual([conf.status, conf.data.status, conf.holdExpiresAt], [200, "confirmed", null]);
    assert.deepEqual((await h.api("POST", `/bookings/${h2.id}/confirm`)).data, conf.data);
    assert.equal((await h.api("DELETE", `/bookings/${b.id}`)).refundAmount, 2 * p);
  });

  test("waiting list order, skipping, and moves", async () => {
    const h = await hotel();
    const a = await h.book("A", 10, 14);
    const block = await h.book("Block", 14, 15);
    const w1 = await h.book("W1", 13, 15, { waitlist: true }); // blocked by Block too
    const w2 = await h.book("W2", 10, 12, { waitlist: true });
    const w3 = await h.book("W3", 11, 13, { waitlist: true });
    const w4 = await h.book("W4", 12, 13, { waitlist: true });
    assert.deepEqual([w1, w2, w3, w4].map((w) => w.data.status), Array(4).fill("waiting"));
    assert.equal((await h.book("Free", 20, 21, { waitlist: true })).data.status, "confirmed");
    assert.equal((await h.api("POST", `/bookings/${w1.id}/confirm`)).status, 409);
    assert.equal((await h.api("PATCH", `/bookings/${w1.id}`, { checkIn: day(60), checkOut: day(61) })).status, 409);
    await h.api("DELETE", `/bookings/${a.id}`);
    const st = async () => Promise.all([w1, w2, w3, w4].map(async (w) => (await h.get(w.id)).data.status[0]));
    assert.deepEqual(await st(), ["w", "c", "w", "c"]);
    await h.api("PATCH", `/bookings/${block.id}`, { checkIn: day(40), checkOut: day(41) });
    assert.deepEqual(await st(), ["c", "c", "w", "c"]);
    const cw = await h.api("DELETE", `/bookings/${w3.id}`);
    assert.deepEqual([cw.data.status, cw.refundAmount], ["cancelled", 0]);
    assert.equal(await h.free(9, 16), ".xxxxx.");
  });

  test("holds run out on time, also while the hotel is closed", async () => {
    let h = await hotel({ holdSeconds: 2 });
    const h1 = await h.book("H1", 10, 12, { hold: true });
    const older = await h.book("Older", 10, 14, { waitlist: true }); // needs both holds gone
    const newer = await h.book("Newer", 10, 11, { waitlist: true }); // needs only H1
    await sleep(600);
    const h2 = await h.book("H2", 12, 14, { hold: true });
    const late = await h.book("Late", 13, 14, { waitlist: true });
    await h.stop("SIGKILL");
    await sleep(2800);
    h = await hotel({ holdSeconds: 600, dir: h.dir });
    // H1 ended first: Newer fits then. Older never fits. Late fits once H2 ends.
    assert.equal(await h.free(9, 15), ".x..x.");
    const all = (await h.api("GET", "/bookings")).bookings;
    assert.deepEqual(all.map((b) => [b.guestName, b.status, b.holdExpiresAt]), [
      ["H1", "expired", null], ["Older", "waiting", null], ["Newer", "confirmed", null], ["H2", "expired", null], ["Late", "confirmed", null],
    ]);
    assert.equal((await h.api("POST", `/bookings/${h1.id}/confirm`)).status, 409);
    assert.equal((await h.api("DELETE", `/bookings/${h2.id}`)).status, 409);
    assert.equal((await h.api("PATCH", `/bookings/${h2.id}`, { checkIn: day(60), checkOut: day(61) })).status, 409);
    await h.api("DELETE", `/bookings/${newer.id}`);
    assert.equal((await h.get(older.id)).data.status, "waiting");
    await h.api("DELETE", `/bookings/${late.id}`);
    assert.equal((await h.get(older.id)).data.status, "confirmed");
  });

  test("the first request after expiry sees it, and a restart keeps the clock", async () => {
    let h = await hotel({ holdSeconds: 3 });
    const x = await h.book("X", 10, 12, { hold: true });
    const w = await h.book("W", 11, 12, { waitlist: true });
    await h.stop();
    h = await hotel({ holdSeconds: 900, dir: h.dir });
    const again = await h.get(x.id);
    if (again.data.status === "held") assert.equal(again.holdExpiresAt, x.holdExpiresAt);
    await sleep(Math.max(0, Date.parse(x.holdExpiresAt) - Date.now()) + 5);
    assert.equal((await h.book("Thief", 11, 12)).status, 409); // very first request: the waiting guest wins
    assert.equal((await h.get(x.id)).data.status, "expired");
    assert.equal((await h.get(w.id)).data.status, "confirmed");
    assert.equal((await h.book("Rest", 10, 11)).status, 201);
  });

  test("a waiting guest whose check-in day has passed is never confirmed", async () => {
    let h = await hotel();
    const [host, late, next] = [await h.book("Host", 5, 9), await h.book("Too late", 5, 7, { waitlist: true }), await h.book("Next", 6, 8, { waitlist: true })];
    await h.stop();
    // Let six days go by: every date in the books moves back.
    const db = new DatabaseSync(path.join(h.dir, "deep", "data", "bookings.sqlite"));
    db.exec("UPDATE nights SET date = date(date, '-6 days', '-100 years'); UPDATE nights SET date = date(date, '+100 years'); UPDATE bookings SET check_in = date(check_in, '-6 days'), check_out = date(check_out, '-6 days');");
    db.close();
    h = await hotel({ dir: h.dir });
    assert.equal((await h.api("DELETE", `/bookings/${host.id}`)).data.refundAmount, 0);
    assert.equal((await h.get(late.id)).data.status, "waiting");
    assert.equal((await h.get(next.id)).data.status, "confirmed");
    assert.equal(await h.free(-1, 3), ".xx.");
  });

  test("a crowd at the desk", async () => {
    const h = await hotel();
    const same = await Promise.all(Array.from({ length: 80 }, (_, i) => h.book(`G${i}`, 10, 12, { hold: i % 2 === 0 })));
    assert.equal(same.filter((r) => r.data.id).length, 1);
    assert.equal(same.filter((r) => r.status === 409).length, 79);
    await Promise.all(Array.from({ length: 150 }, (_, i) => {
      const a = 20 + Math.floor(Math.random() * 30), n = 1 + Math.floor(Math.random() * 4);
      return h.book(`C${i}`, a, a + n, { waitlist: i % 3 === 0 }).then(async (r) => {
        if (r.data.id && i % 4 === 0) await h.api("DELETE", `/bookings/${r.id}`);
        if (r.data.id && i % 5 === 0) await h.api("PATCH", `/bookings/${r.id}`, { checkIn: day(a + 2), checkOut: day(a + 2 + n) });
      });
    }));
    await check(h, 15, 60);
  });

  test("random walk against a simple model", async () => {
    const h = await hotel({ holdSeconds: 600 });
    const model = [];
    const taken = (a, b, me) => model.some((m) => m !== me && (m.s === "held" || m.s === "confirmed") && m.a < b && a < m.b);
    const serve = () => { for (const m of model) if (m.s === "waiting" && !taken(m.a, m.b, m)) m.s = "confirmed"; };
    for (let i = 0; i < 700; i++) {
      const a = 8 + Math.floor(Math.random() * 25), b = a + 1 + Math.floor(Math.random() * 5);
      const m = model[Math.floor(Math.random() * model.length)];
      const roll = Math.random();
      if (!m || roll < 0.4) {
        const kind = ["", "hold", "waitlist", "waitlist"][Math.floor(Math.random() * 4)];
        const r = await h.book(`M${i}`, a, b, kind ? { [kind]: true } : {});
        const t = taken(a, b);
        if (t && kind !== "waitlist") assert.equal(r.status, 409);
        else {
          const s = t ? "waiting" : kind === "hold" ? "held" : "confirmed";
          assert.equal(r.data.status, s);
          model.push({ id: r.id, a, b, s });
        }
      } else if (roll < 0.65) {
        const r = await h.api("DELETE", `/bookings/${m.id}`);
        assert.equal(r.data.status, "cancelled");
        m.s = "cancelled"; serve();
      } else if (roll < 0.9) {
        const r = await h.api("PATCH", `/bookings/${m.id}`, { checkIn: day(a), checkOut: day(b) });
        if (m.s !== "confirmed" || taken(a, b, m)) assert.equal(r.status, 409);
        else { assert.equal(r.checkIn, day(a)); m.a = a; m.b = b; serve(); }
      } else {
        const r = await h.api("POST", `/bookings/${m.id}/confirm`);
        if (m.s === "held") m.s = "confirmed";
        assert.equal(r.data.status === "confirmed", m.s === "confirmed");
      }
      if (i % 25 === 0) {
        const all = (await h.api("GET", "/bookings")).bookings;
        assert.deepEqual(all.map((x) => [x.id, x.status, x.checkIn, x.checkOut]), model.map((x) => [x.id, x.s, day(x.a), day(x.b)]));
        await check(h, 5, 45);
      }
    }
  });
});

async function check(h, a, b) {
  const all = (await h.api("GET", "/bookings")).bookings;
  const live = all.filter((x) => x.status === "held" || x.status === "confirmed");
  let expected = "";
  for (let i = a; i < b; i++) {
    const n = live.filter((x) => x.checkIn <= day(i) && day(i) < x.checkOut).length;
    assert.ok(n <= 1, `night ${day(i)} sold ${n} times`);
    expected += n ? "x" : ".";
  }
  assert.equal(await h.free(a, b), expected);
}
