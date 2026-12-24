// The ledger's rules, tested against a clock the test controls.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { BookingStore } from "../lib/booking/store.ts";
import { fromDayNumber, toDayNumber } from "../lib/booking/dates.ts";

const PRICE = 38000;
const START = Date.parse("2027-01-10T12:00:00.000Z");
const TODAY = "2027-01-10";
const day = (n) => fromDayNumber(toDayNumber(TODAY) + n);

function setup(t, { holdSeconds = 600 } = {}) {
  const dataDir = mkdtempSync(path.join(tmpdir(), "lantern-"));
  const clock = { ms: START };
  const open = () => new BookingStore({ dataDir, pricePerNight: PRICE, holdSeconds, now: () => clock.ms });
  const env = { clock, store: open(), reopen() { env.store.close(); env.store = open(); } };
  env.book = (guestName, from, to, extra = {}) =>
    env.store.create({ guestName, checkIn: day(from), checkOut: day(to), hold: false, waitlist: false, ...extra });
  env.hold = (name, from, to) => env.book(name, from, to, { hold: true });
  env.wait = (name, from, to) => env.book(name, from, to, { waitlist: true });
  env.status = (b) => env.store.get(b.id).status;
  t.after(() => { env.store.close(); rmSync(dataDir, { recursive: true, force: true }); });
  return env;
}
const refused = (status) => (error) => error.name === "BookingError" && error.status === status && error.message.length > 5;

test("a booking has exactly the agreed shape and price", (t) => {
  const { book } = setup(t);
  const { id, ...rest } = book("Ada Lovelace", 5, 8);
  assert.ok(typeof id === "string" && id.length > 0);
  assert.deepEqual(rest, {
    guestName: "Ada Lovelace", checkIn: day(5), checkOut: day(8), totalPrice: 3 * PRICE,
    status: "confirmed", holdExpiresAt: null, refundAmount: 0,
  });
});

test("one guest per night; the check-out day is free again", (t) => {
  const { book, store } = setup(t);
  book("A", 5, 8);
  book("B", 8, 10);
  book("C", 3, 5);
  assert.throws(() => book("D", 7, 9), refused(409));
  assert.throws(() => book("D", 1, 20), refused(409));
  assert.deepEqual(store.availability(day(2), day(11)).map((n) => n.available),
    [true, false, false, false, false, false, false, false, true]);
});

test("a hold ends at exactly holdExpiresAt", (t) => {
  const { hold, store, clock, status } = setup(t);
  const h = hold("H", 1, 2);
  assert.equal(h.status, "held");
  assert.equal(h.holdExpiresAt, new Date(START + 600_000).toISOString());
  clock.ms += 599_999;
  assert.equal(status(h), "held");
  assert.equal(store.availability(day(1), day(2))[0].available, false);
  clock.ms += 1;
  assert.equal(store.availability(day(1), day(2))[0].available, true);
  const after = store.get(h.id);
  assert.equal(after.status, "expired");
  assert.equal(after.holdExpiresAt, null);
  assert.throws(() => store.confirm(h.id), refused(409));
  assert.throws(() => store.cancel(h.id), refused(409));
});

test("confirming a hold is safe to repeat and stops the clock", (t) => {
  const { hold, store, clock, status } = setup(t);
  const h = hold("H", 1, 2);
  const first = store.confirm(h.id);
  assert.equal(first.status, "confirmed");
  assert.equal(first.holdExpiresAt, null);
  assert.deepEqual(store.confirm(h.id), first);
  clock.ms += 10_000_000;
  assert.equal(status(h), "confirmed");
});

test("refunds follow the calendar, not the hour", (t) => {
  const { book, store, clock } = setup(t);
  clock.ms = Date.parse(`${TODAY}T23:59:59.999Z`);
  for (const [from, nights, expected] of [[0, 1, 0], [1, 1, 0], [2, 1, PRICE / 2], [6, 1, PRICE / 2], [7, 3, 3 * PRICE], [30, 1, PRICE]]) {
    const b = book("R", from, from + nights);
    const c = store.cancel(b.id);
    assert.equal(c.refundAmount, expected, `check-in in ${from} days`);
    assert.equal(c.totalPrice, nights * PRICE);
    assert.deepEqual(store.cancel(b.id), c);
  }
  const b = book("Late", 7, 8);
  clock.ms += 1; // midnight: now six days away
  assert.equal(store.cancel(b.id).refundAmount, PRICE / 2);
});

test("an odd price is halved and rounded down", (t) => {
  const dataDir = mkdtempSync(path.join(tmpdir(), "lantern-"));
  const store = new BookingStore({ dataDir, pricePerNight: 333, holdSeconds: 1, now: () => START });
  t.after(() => { store.close(); rmSync(dataDir, { recursive: true }); });
  const b = store.create({ guestName: "O", checkIn: day(3), checkOut: day(4), hold: false, waitlist: false });
  assert.equal(store.cancel(b.id).refundAmount, 166);
});

test("cancelling a hold or a waiting place refunds nothing", (t) => {
  const { hold, wait, store } = setup(t);
  const h = hold("H", 20, 22), w = wait("W", 20, 21);
  assert.equal(store.cancel(w.id).refundAmount, 0);
  assert.equal(store.cancel(h.id).refundAmount, 0);
  assert.equal(store.get(w.id).status, "cancelled");
});

test("moving keeps the id, reprices, and may overlap its own nights", (t) => {
  const { book, store } = setup(t);
  const b = book("M", 5, 8);
  const other = book("N", 10, 12);
  const moved = store.move(b.id, { checkIn: day(6), checkOut: day(10) });
  assert.deepEqual(moved, { ...b, checkIn: day(6), checkOut: day(10), totalPrice: 4 * PRICE });
  assert.throws(() => store.move(b.id, { checkIn: day(8), checkOut: day(11) }), refused(409));
  assert.deepEqual(store.get(b.id), moved);
  assert.deepEqual(store.availability(day(5), day(13)).map((n) => n.available),
    [true, false, false, false, false, false, false, true]);
  assert.throws(() => store.move(b.id, { checkIn: day(-1), checkOut: day(2) }), refused(400));
  store.cancel(other.id);
  assert.throws(() => store.move(other.id, { checkIn: day(20), checkOut: day(21) }), refused(409));
  assert.throws(() => store.move("nobody", { checkIn: day(20), checkOut: day(21) }), refused(404));
});

test("the waiting list is served oldest first and skipped guests keep their place", (t) => {
  const { book, wait, store, status } = setup(t);
  const x = book("X", 5, 7), y = book("Y", 7, 9);
  const w1 = wait("W1", 5, 9), w2 = wait("W2", 6, 7), w3 = wait("W3", 5, 6), w4 = wait("W4", 6, 7);
  assert.deepEqual([w1, w2, w3, w4].map((w) => [w.status, w.holdExpiresAt]), Array(4).fill(["waiting", null]));
  store.cancel(x.id);
  assert.deepEqual([w1, w2, w3, w4].map(status), ["waiting", "confirmed", "confirmed", "waiting"]);
  assert.throws(() => book("New", 5, 6), refused(409));
  store.cancel(y.id);
  assert.equal(status(w1), "waiting");
  store.cancel(w3.id);
  assert.equal(status(w1), "waiting");
  store.cancel(w2.id); // now all of 5–9 is free: W1 is older than W4
  assert.deepEqual([w1, w4].map(status), ["confirmed", "waiting"]);
});

test("a move frees its old nights for the waiting list, but not the ones it keeps", (t) => {
  const { book, wait, store, status } = setup(t);
  const b = book("B", 5, 8);
  const w1 = wait("W1", 5, 7), w2 = wait("W2", 5, 6);
  store.move(b.id, { checkIn: day(6), checkOut: day(9) });
  assert.deepEqual([w1, w2].map(status), ["waiting", "confirmed"]);
});

test("waiting with free nights confirms at once", (t) => {
  assert.equal(setup(t).wait("W", 1, 3).status, "confirmed");
});

test("a waiting stay that should have begun is never confirmed", (t) => {
  const { book, wait, store, clock, status } = setup(t);
  const b = book("B", 0, 4);
  const past = wait("Past", 0, 1), later = wait("Later", 1, 2);
  clock.ms += 86_400_000;
  store.cancel(b.id);
  assert.deepEqual([past, later].map(status), ["waiting", "confirmed"]);
});

test("holds that ran out while the app was off are handled at their own moments", (t) => {
  const env = setup(t);
  const { hold, wait, clock, status } = env;
  const h1 = hold("H1", 0, 1);
  clock.ms += 1000;
  const h2 = hold("H2", 1, 2);
  clock.ms += 1000;
  const both = wait("Both", 0, 2), first = wait("First", 0, 1), second = wait("Second", 1, 2);
  // Off for three days. H1 ended first, so "First" got its night before "Both" could ever fit.
  clock.ms += 3 * 86_400_000;
  env.reopen();
  assert.deepEqual([h1, h2, both, first, second].map(status), ["expired", "expired", "waiting", "confirmed", "confirmed"]);
});

test("holds that end at the same instant free their nights together", (t) => {
  const { hold, wait, clock, status } = setup(t);
  hold("H1", 0, 1); hold("H2", 1, 2);
  const first = wait("Both", 0, 2), second = wait("One", 0, 1);
  clock.ms += 600_000;
  assert.deepEqual([first, second].map(status), ["confirmed", "waiting"]);
});

test("the day a hold ended decides who had already missed check-in", (t) => {
  const env = setup(t);
  env.clock.ms = Date.parse(`${TODAY}T23:55:00.000Z`);
  const before = env.hold("Before midnight", 0, 1); // ends 00:05 tomorrow
  const w = env.wait("W", 0, 1);
  env.clock.ms += 86_400_000;
  assert.equal(env.status(before), "expired");
  assert.equal(env.status(w), "waiting");
});

test("a new guest cannot slip in when a hold has just run out", (t) => {
  const { hold, wait, book, clock, status } = setup(t);
  hold("H", 3, 4);
  const w = wait("W", 3, 4);
  clock.ms += 600_000;
  assert.throws(() => book("Quick", 3, 4), refused(409));
  assert.equal(status(w), "confirmed");
});

test("restarting does not extend a hold", (t) => {
  const env = setup(t);
  const h = env.hold("H", 3, 4);
  env.clock.ms += 300_000;
  env.reopen();
  assert.equal(env.store.get(h.id).holdExpiresAt, h.holdExpiresAt);
  env.clock.ms += 300_000;
  assert.equal(env.status(h), "expired");
});

// The same rules written the slow, obvious way, compared after every step of random histories.
class Model {
  constructor(holdMs) { this.list = []; this.holdMs = holdMs; }
  takes = (b) => b.status === "held" || b.status === "confirmed";
  overlaps = (a, b) => a.checkIn < b.checkOut && b.checkIn < a.checkOut;
  fits = (stay, self) => !this.list.some((b) => b !== self && this.takes(b) && this.overlaps(b, stay));
  serve(today) {
    for (const w of this.list) if (w.status === "waiting" && w.checkIn >= today && this.fits(w, w)) w.status = "confirmed";
  }
  settle(now) {
    const due = [...new Set(this.list.filter((b) => b.status === "held" && b.until <= now).map((b) => b.until))].sort((a, b) => a - b);
    for (const at of due) {
      for (const b of this.list) if (b.status === "held" && b.until === at) b.status = "expired";
      this.serve(new Date(at).toISOString().slice(0, 10));
    }
  }
}

test("servers that start at the same moment on a new folder all open the ledger", async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), "lantern-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const program = `
    const { BookingStore } = await import(${JSON.stringify(new URL("../lib/booking/store.ts", import.meta.url).href)});
    const [folder, at] = process.argv.slice(1);
    while (Date.now() < Number(at));
    new BookingStore({ dataDir: folder, pricePerNight: 1, holdSeconds: 1 }).close();`;
  for (let round = 0; round < 6; round++) {
    const folder = path.join(root, String(round)), at = String(Date.now() + 400);
    const codes = await Promise.all([1, 2, 3].map(async () => {
      const child = spawn(process.execPath, ["--input-type=module", "-e", program, folder, at], { stdio: ["ignore", "ignore", "inherit"] });
      return (await once(child, "exit"))[0];
    }));
    assert.deepEqual(codes, [0, 0, 0]);
  }
});

test("random histories match a naive model of the spec", (t) => {
  let seed = 41;
  const rand = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return Math.floor((seed / 2 ** 32) * n); };
  for (let round = 0; round < 12; round++) {
    const env = setup(t);
    const model = new Model(600_000);
    for (let step = 0; step < 120; step++) {
      env.clock.ms += [0, 1, 60_000, 200_000, 599_999, 600_000, 40_000_000][rand(7)];
      const now = env.clock.ms, today = new Date(now).toISOString().slice(0, 10);
      model.settle(now);
      const base = toDayNumber(today);
      const checkIn = fromDayNumber(base + rand(9)), checkOut = fromDayNumber(toDayNumber(checkIn) + 1 + rand(4));
      const pick = model.list[rand(model.list.length || 1)];
      const action = rand(10);
      let error = 0;
      const attempt = (fn) => { try { return fn(); } catch (e) { if (e.name !== "BookingError") throw e; error = e.status; } };
      if (action < 5 || !pick) {
        const hold = action === 1 || action === 2, waitlist = action === 3 || action === 4;
        const free = model.fits({ checkIn, checkOut });
        const made = attempt(() => env.store.create({ guestName: `g${step}`, checkIn, checkOut, hold, waitlist }));
        assert.equal(error, free || waitlist ? 0 : 409);
        if (made) model.list.push({ id: made.id, checkIn, checkOut, until: now + model.holdMs, status: !free ? "waiting" : hold ? "held" : "confirmed" });
      } else if (action < 7) {
        attempt(() => env.store.cancel(pick.id));
        assert.equal(error, pick.status === "expired" ? 409 : 0);
        if (["held", "confirmed", "waiting"].includes(pick.status)) { pick.status = "cancelled"; model.serve(today); }
      } else if (action === 7) {
        attempt(() => env.store.confirm(pick.id));
        assert.equal(error, ["held", "confirmed"].includes(pick.status) ? 0 : 409);
        if (pick.status === "held") pick.status = "confirmed";
      } else if (action === 8) {
        const ok = pick.status === "confirmed" && model.fits({ checkIn, checkOut }, pick);
        attempt(() => env.store.move(pick.id, { checkIn, checkOut }));
        assert.equal(error, ok ? 0 : 409);
        if (ok) { pick.checkIn = checkIn; pick.checkOut = checkOut; model.serve(today); }
      } else env.reopen();
      const actual = env.store.list();
      assert.deepEqual(actual.map((b) => [b.id, b.checkIn, b.checkOut, b.status]), model.list.map((b) => [b.id, b.checkIn, b.checkOut, b.status]));
      for (const night of env.store.availability(today, fromDayNumber(base + 15))) {
        const taken = model.list.filter((b) => model.takes(b) && b.checkIn <= night.date && night.date < b.checkOut);
        assert.ok(taken.length <= 1);
        assert.equal(night.available, taken.length === 0);
      }
    }
  }
});
