// End-to-end tests against the built app. Run `npm run build` first, then `npm test`.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

let nextPort = 4600 + Math.floor(Math.random() * 800);
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

class Hotel {
  dir = mkdtempSync(path.join(tmpdir(), "keepsake-"));
  async start(holdSeconds = 600) {
    this.port = nextPort++;
    this.child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start"], {
      env: { ...process.env, PORT: String(this.port), DATA_DIR: path.join(this.dir, "deep/data"), HOLD_SECONDS: String(holdSeconds) },
      stdio: ["ignore", "ignore", "inherit"],
    });
    for (let i = 0; i < 200; i++) {
      try {
        if ((await fetch(`http://localhost:${this.port}/api/room`)).ok) return this;
      } catch {}
      await sleep(50);
    }
    throw new Error("server did not start");
  }
  async stop(signal = "SIGKILL") {
    const gone = new Promise((r) => this.child.once("exit", r));
    this.child.kill(signal);
    await gone;
  }
  async end() {
    await this.stop();
    rmSync(this.dir, { recursive: true });
  }
  db() {
    return new DatabaseSync(path.join(this.dir, "deep/data/bookings.sqlite"));
  }
  async call(method, url, body, raw = false) {
    const res = await fetch(`http://localhost:${this.port}/api${url}`, {
      method,
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
    });
    const data = await res.json();
    if ([400, 404, 409].includes(res.status)) {
      assert.deepEqual(Object.keys(data), ["error"]);
      assert.ok(typeof data.error === "string" && data.error.length > 0);
    }
    return { status: res.status, data };
  }
  book(from, to, extra = {}) {
    return this.call("POST", "/bookings", { guestName: "Ada", checkIn: day(from), checkOut: day(to), ...extra });
  }
  async status(id) {
    return (await this.call("GET", `/bookings/${id}`)).data.status;
  }
}

function withHotel(name, holdSeconds, run) {
  test(name, async () => {
    const hotel = await new Hotel().start(holdSeconds);
    try {
      await run(hotel);
    } finally {
      await hotel.end();
    }
  });
}

describe("booking system", { concurrency: 4 }, () => {
  withHotel("formats, validation and errors", 600, async (h) => {
    const room = (await h.call("GET", "/room")).data;
    assert.ok(room.pricePerNight > 0 && room.name && room.description);

    const made = await h.call("POST", "/bookings", {
      guestName: "  Ada Lovelace ", checkIn: day(10), checkOut: day(13), totalPrice: 1, pricePerNight: 1, status: "held",
    });
    assert.equal(made.status, 201);
    const { id, ...rest } = made.data;
    assert.deepEqual(rest, {
      guestName: "Ada Lovelace", checkIn: day(10), checkOut: day(13), totalPrice: 3 * room.pricePerNight,
      status: "confirmed", holdExpiresAt: null, refundAmount: 0,
    });
    assert.deepEqual((await h.call("GET", `/bookings/${id}`)).data, made.data);

    const good = { guestName: "A", checkIn: day(40), checkOut: day(42) };
    const bad = [
      [], null, "x", 5, {},
      { ...good, guestName: undefined }, { ...good, guestName: "   " }, { ...good, guestName: 7 },
      { ...good, guestName: "x".repeat(101) }, { ...good, checkIn: "2027-02-30" }, { ...good, checkIn: "2027-2-3" },
      { ...good, checkIn: `${day(40)}T00:00:00Z` }, { ...good, checkIn: day(-1) }, { ...good, checkOut: day(40) },
      { ...good, checkOut: day(39) }, { ...good, checkOut: day(71) }, { ...good, checkOut: undefined },
      { ...good, checkIn: 20270101 }, { ...good, hold: "true" }, { ...good, waitlist: 1 }, { ...good, hold: null },
      { ...good, hold: true, waitlist: true },
    ];
    for (const body of bad) assert.equal((await h.call("POST", "/bookings", body)).status, 400, JSON.stringify(body));
    assert.equal((await h.call("POST", "/bookings", "{nope", true)).status, 400);
    assert.equal((await h.call("POST", "/bookings")).status, 400);
    assert.equal((await h.call("GET", "/bookings")).data.bookings.length, 1);

    // Edges that are allowed.
    assert.equal((await h.call("POST", "/bookings", { ...good, checkOut: day(70), guestName: ` ${"🎆".repeat(100)} ` })).status, 201);
    assert.equal((await h.book(0, 1)).status, 201);
    assert.equal((await h.book(13, 14, { hold: false, waitlist: false })).status, 201); // same day turnover

    for (const q of ["", "?from=2027-01-01", "?from=2027-01-05&to=2027-01-01", "?from=2027-02-29&to=2027-03-02", "?from=x&to=y"])
      assert.equal((await h.call("GET", `/availability${q}`)).status, 400, q);
    assert.deepEqual((await h.call("GET", `/availability?from=${day(9)}&to=${day(16)}`)).data.nights,
      [9, 10, 11, 12, 13, 14, 15].map((n) => ({ date: day(n), available: n < 10 || n > 13 })));

    for (const [m, u, b] of [["GET", "/bookings/nope"], ["DELETE", "/bookings/nope"], ["POST", "/bookings/nope/confirm"],
      ["PATCH", "/bookings/nope", { checkIn: day(1), checkOut: day(2) }], ["GET", "/nothing/here"]])
      assert.equal((await h.call(m, u, b)).status, 404, `${m} ${u}`);
  });

  withHotel("moving, cancelling and refunds", 600, async (h) => {
    const { pricePerNight: p } = (await h.call("GET", "/room")).data;
    const a = (await h.book(10, 13)).data;
    const b = (await h.book(15, 17)).data;
    const move = (id, x, y, extra) => h.call("PATCH", `/bookings/${id}`, { checkIn: day(x), checkOut: day(y), ...extra });
    assert.equal((await move(a.id, 12, 16)).status, 409);
    assert.deepEqual((await h.call("GET", `/bookings/${a.id}`)).data, a);
    for (const [x, y] of [[-1, 2], [5, 5], [5, 40]]) assert.equal((await move(a.id, x, y)).status, 400);
    assert.equal((await h.call("PATCH", `/bookings/${a.id}`, { checkIn: day(5) })).status, 400);
    assert.equal((await h.call("PATCH", `/bookings/${a.id}`, "{", true)).status, 400);
    const moved = await move(a.id, 11, 15, { totalPrice: 1 });
    assert.equal(moved.status, 200);
    assert.deepEqual(moved.data, { ...a, checkIn: day(11), checkOut: day(15), totalPrice: 4 * p });

    for (const [from, refund] of [[7, 2 * p], [6, p], [2, p], [1, 0], [0, 0]]) {
      const c = (await h.book(from, from + 2)).data;
      const done = await h.call("DELETE", `/bookings/${c.id}`);
      assert.equal(done.status, 200);
      assert.deepEqual(done.data, { ...c, status: "cancelled", refundAmount: refund }, `day ${from}`);
      assert.deepEqual((await h.call("DELETE", `/bookings/${c.id}`)).data, done.data);
      assert.equal((await move(c.id, 20, 21)).status, 409);
      assert.equal((await h.call("POST", `/bookings/${c.id}/confirm`)).status, 409);
    }
    const held = (await h.book(20, 22, { hold: true })).data;
    assert.equal(held.status, "held");
    assert.ok(Math.abs(Date.parse(held.holdExpiresAt) - Date.now() - 600_000) < 2000);
    assert.equal((await move(held.id, 23, 24)).status, 409);
    const confirmed = await h.call("POST", `/bookings/${held.id}/confirm`);
    assert.deepEqual(confirmed.data, { ...held, status: "confirmed", holdExpiresAt: null });
    assert.deepEqual(await h.call("POST", `/bookings/${held.id}/confirm`), confirmed);
    const h2 = (await h.book(25, 27, { hold: true })).data;
    const gone = (await h.call("DELETE", `/bookings/${h2.id}`)).data;
    assert.deepEqual(gone, { ...h2, status: "cancelled", holdExpiresAt: null });
    assert.equal(await h.status(b.id), "confirmed");
  });

  withHotel("the waiting list is served in order", 600, async (h) => {
    const w = (x, y) => h.book(x, y, { waitlist: true }).then((r) => r.data);
    const a = (await h.book(10, 14)).data;
    const other = (await h.book(16, 18)).data;
    const tooLong = await w(12, 17), first = await w(10, 12), clash = await w(11, 13), second = await w(12, 14);
    assert.deepEqual([tooLong, first, clash, second].map((x) => x.status), Array(4).fill("waiting"));
    assert.equal((await w(30, 31)).status, "confirmed");
    assert.equal((await h.call("POST", `/bookings/${first.id}/confirm`)).status, 409);
    await h.call("DELETE", `/bookings/${a.id}`);
    assert.deepEqual(await Promise.all([tooLong, first, clash, second].map((x) => h.status(x.id))),
      ["waiting", "confirmed", "waiting", "confirmed"]);
    // Moving away frees nights too; a cancelled waiter is never served.
    await h.call("DELETE", `/bookings/${clash.id}`);
    const next = await w(11, 12);
    await h.call("PATCH", `/bookings/${first.id}`, { checkIn: day(9), checkOut: day(11) });
    assert.equal(await h.status(next.id), "confirmed");
    assert.equal(await h.status(clash.id), "cancelled");
    await h.call("DELETE", `/bookings/${second.id}`);
    await h.call("DELETE", `/bookings/${other.id}`);
    assert.equal(await h.status(tooLong.id), "confirmed");
  });

  withHotel("holds run out on time", 2, async (h) => {
    const a = (await h.book(10, 12, { hold: true })).data;
    const waiting = (await h.book(11, 13, { waitlist: true })).data;
    await sleep(Date.parse(a.holdExpiresAt) - Date.now() - 150);
    assert.equal(await h.status(a.id), "held");
    await sleep(Date.parse(a.holdExpiresAt) - Date.now() + 2);
    assert.equal((await h.book(11, 12)).status, 409, "a new guest must not overtake the waiting list");
    const seen = (await h.call("GET", `/bookings/${a.id}`)).data;
    assert.deepEqual(seen, { ...a, status: "expired", holdExpiresAt: null });
    assert.equal(await h.status(waiting.id), "confirmed");
    assert.equal((await h.call("DELETE", `/bookings/${a.id}`)).status, 409);
    assert.equal((await h.call("POST", `/bookings/${a.id}/confirm`)).status, 409);
  });

  withHotel("holds that ran out while the app was off are replayed in order", 600, async (h) => {
    const h1 = (await h.book(10, 12, { hold: true })).data;
    const h2 = (await h.book(12, 14, { hold: true })).data;
    const both = (await h.book(10, 14, { waitlist: true })).data; // needs both holds to be gone
    const late = (await h.book(12, 13, { waitlist: true })).data; // fits as soon as h2 is gone
    const h3 = (await h.book(0, 2, { hold: true })).data;
    const today = (await h.book(0, 1, { waitlist: true })).data;
    const h4 = (await h.book(20, 22, { hold: true })).data;
    const h5 = (await h.book(22, 24, { hold: true })).data;
    const pair = (await h.book(20, 24, { waitlist: true })).data;
    const single = (await h.book(20, 21, { waitlist: true })).data;
    const alive = (await h.book(30, 31, { hold: true })).data;
    await h.stop();
    const db = h.db();
    const at = db.prepare("UPDATE bookings SET hold_expires_ms = ? WHERE id = ?");
    const t = Date.now() - 3 * 86_400_000;
    at.run(t, h2.id); // the later booking runs out first
    at.run(t + 1000, h1.id);
    at.run(t + 5000, h4.id); // these two run out in the same instant
    at.run(t + 5000, h5.id);
    // Three days ago, a stay starting three days ago was still "today": it must be served...
    const shift = db.prepare("UPDATE bookings SET check_in = ?, check_out = ? WHERE id = ?");
    shift.run(day(-3), day(-2), today.id);
    db.prepare("DELETE FROM nights WHERE booking_id = ?").run(h3.id);
    db.prepare("INSERT INTO nights VALUES (?, ?)").run(day(-3), h3.id);
    shift.run(day(-3), day(-2), h3.id);
    at.run(t + 9000, h3.id);
    db.close();
    await h.start(600);
    const s = async (b) => h.status(b.id);
    assert.equal(await s(late), "confirmed");
    assert.equal(await s(both), "waiting");
    assert.equal(await s(pair), "confirmed");
    assert.equal(await s(single), "waiting");
    assert.equal(await s(today), "confirmed");
    assert.deepEqual((await h.call("GET", `/bookings/${alive.id}`)).data, alive, "a restart does not extend a hold");
    // ...but a waiting stay that starts before today is never confirmed by something that happens now.
    await h.stop();
    const db2 = h.db();
    db2.prepare("UPDATE bookings SET check_in = ?, check_out = ? WHERE id = ?").run(day(-1), day(1), single.id);
    db2.close();
    await h.start(600);
    await h.call("DELETE", `/bookings/${late.id}`);
    assert.equal(await s(single), "waiting");
    assert.equal(await s(both), "confirmed");
  });

  withHotel("many guests at once, and a crash in the middle", 600, async (h) => {
    const rush = await Promise.all(Array.from({ length: 60 }, (_, i) => h.book(10 + (i % 3), 13 + (i % 3))));
    assert.equal(rush.filter((r) => r.status === 201).length, 1);
    assert.equal(rush.filter((r) => r.status === 409).length, 59);

    // A random storm; afterwards the books must still add up.
    const ids = [];
    const pick = (n) => Math.floor(Math.random() * n);
    const seen = new Set();
    await Promise.all(Array.from({ length: 24 }, async () => {
      for (let i = 0; i < 25; i++) {
        const from = pick(40), to = from + 1 + pick(5), roll = pick(10), id = ids[pick(ids.length)];
        let r;
        if (roll < 6 || !id) r = await h.book(from, to, [{}, { hold: true }, { waitlist: true }][pick(3)]);
        else if (roll < 8) r = await h.call("DELETE", `/bookings/${id}`);
        else if (roll < 9) r = await h.call("PATCH", `/bookings/${id}`, { checkIn: day(from), checkOut: day(to) });
        else r = await h.call("POST", `/bookings/${id}/confirm`);
        assert.ok([200, 201, 409].includes(r.status), `${r.status}`);
        if (r.status === 201) ids.push(r.data.id), seen.add(r.data.id);
      }
    }));
    const check = async () => {
      const { bookings } = (await h.call("GET", "/bookings")).data;
      const taken = new Map();
      for (const b of bookings.filter((b) => ["held", "confirmed"].includes(b.status)))
        for (let d = b.checkIn; d < b.checkOut; d = new Date(Date.parse(d) + 86_400_000).toISOString().slice(0, 10)) {
          assert.ok(!taken.has(d), `double booking on ${d}`);
          taken.set(d, b.id);
        }
      const nights = (await h.call("GET", `/availability?from=${day(0)}&to=${day(60)}`)).data.nights;
      for (const n of nights) assert.equal(n.available, !taken.has(n.date));
      for (const b of bookings.filter((b) => b.status === "waiting"))
        assert.ok(nights.some((n) => n.date >= b.checkIn && n.date < b.checkOut && !n.available), "a waiting guest was forgotten");
      for (const id of seen) assert.ok(bookings.some((b) => b.id === id), "a booking was lost");
      return bookings;
    };
    const before = await check();
    // Kill the app while guests are booking: everything that was answered must survive.
    const storm = Array.from({ length: 40 }, (_, i) =>
      h.book(i % 40, (i % 40) + 1, { waitlist: true }).then((r) => seen.add(r.data.id), () => {}));
    await Promise.race(storm);
    await h.stop("SIGKILL");
    await Promise.all(storm);
    await h.start(600);
    const after = await check();
    assert.deepEqual(after.slice(0, before.length).map((b) => b.id), before.map((b) => b.id));
  });
});
