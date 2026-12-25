// Rules of the booking system, with a clock the tests control.
// Run with: npm test

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import { formatDay, parseDay } from "../lib/booking/dates.ts";
import { BookingError } from "../lib/booking/errors.ts";
import { BookingStore, refundFor } from "../lib/booking/store.ts";

const PRICE = 25300;
const T0 = Date.parse("2027-01-10T12:00:00.000Z");
const TODAY = parseDay("2027-01-10")!;

let dir: string;
let now: number;
let store: BookingStore;

const d = (offset: number) => formatDay(TODAY + offset);
const open = (holdSeconds = 600) =>
  new BookingStore({ dataDir: dir, holdSeconds, pricePerNight: PRICE, now: () => now });
const book = (from: number, to: number, extra: object = {}) =>
  store.create({ guestName: "Ada", checkIn: d(from), checkOut: d(to), ...extra });
const status = (id: string) => store.get(id).status;
const refuses = (code: number, fn: () => unknown) =>
  assert.throws(fn, (e) => e instanceof BookingError && e.status === code && e.message.length > 0);
const free = (from: number, to: number) =>
  store.availability(d(from), d(to)).map((n) => n.available);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "room53-"));
  now = T0;
  store = open();
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("booking", () => {
  test("creates a confirmed booking at the hotel's price", () => {
    const b = book(5, 8, { totalPrice: 1, status: "held", id: "mine" });
    assert.equal(b.totalPrice, 3 * PRICE);
    assert.equal(b.status, "confirmed");
    assert.equal(b.holdExpiresAt, null);
    assert.equal(b.refundAmount, 0);
    assert.notEqual(b.id, "mine");
    assert.deepEqual(Object.keys(b).sort(), [
      "checkIn", "checkOut", "guestName", "holdExpiresAt", "id", "refundAmount", "status", "totalPrice",
    ]);
  });

  test("one guest per night, and the check-out day is free", () => {
    book(5, 8);
    refuses(409, () => book(7, 9));
    refuses(409, () => book(4, 6));
    refuses(409, () => book(1, 20));
    book(8, 10);
    book(3, 5);
    assert.deepEqual(free(2, 11), [true, false, false, false, false, false, false, false, true]);
  });

  test("availability lists every night in order and excludes `to`", () => {
    assert.deepEqual(store.availability(d(0), d(2)), [
      { date: d(0), available: true },
      { date: d(1), available: true },
    ]);
    assert.deepEqual(store.availability(d(3), d(3)), []);
    refuses(400, () => store.availability(d(3), d(2)));
    refuses(400, () => store.availability("2027-02-30", d(2)));
    refuses(400, () => store.availability(null, d(2)));
    refuses(400, () => store.availability("0001-01-01", "9999-01-01"));
  });

  test("rejects invalid requests", () => {
    const base = { guestName: "Ada", checkIn: d(1), checkOut: d(3) };
    const bad: unknown[] = [
      null, [], "x", 5, {},
      { ...base, guestName: "" },
      { ...base, guestName: "   " },
      { ...base, guestName: "x".repeat(101) },
      { ...base, guestName: 42 },
      { ...base, checkIn: d(-1) },
      { ...base, checkIn: "2027-13-01" },
      { ...base, checkIn: "2027-02-29" },
      { ...base, checkIn: "2027-1-20" },
      { ...base, checkIn: "2027-01-20T00:00:00Z" },
      { ...base, checkIn: undefined },
      { ...base, checkOut: d(1) },
      { ...base, checkOut: d(0) },
      { ...base, checkOut: d(32) },
      { ...base, hold: "true" },
      { ...base, waitlist: 1 },
      { ...base, hold: null },
      { ...base, hold: true, waitlist: true },
    ];
    for (const body of bad) refuses(400, () => store.create(body));
    assert.equal(store.list().length, 0);
  });

  test("accepts the limits", () => {
    assert.equal(book(0, 30).totalPrice, 30 * PRICE);
    const long = store.create({ guestName: `  ${"é".repeat(100)}  `, checkIn: d(40), checkOut: d(41) });
    assert.equal([...long.guestName].length, 100);
    const emoji = store.create({ guestName: "🎄".repeat(100), checkIn: d(41), checkOut: d(42) });
    assert.equal(emoji.status, "confirmed");
  });

  test("leap days are real dates", () => {
    const b = store.create({ guestName: "Leap", checkIn: "2028-02-28", checkOut: "2028-03-01" });
    assert.equal(b.totalPrice, 2 * PRICE);
  });

  test("lists bookings oldest first; unknown ids are 404", () => {
    const a = book(20, 21);
    const b = book(10, 11);
    const c = book(15, 16);
    assert.deepEqual(store.list().map((x) => x.id), [a.id, b.id, c.id]);
    refuses(404, () => store.get("nope"));
    refuses(404, () => store.confirm("nope"));
    refuses(404, () => store.cancel("nope"));
    refuses(404, () => store.move("nope", { checkIn: d(1), checkOut: d(2) }));
  });
});

describe("holds", () => {
  test("takes the nights until the exact expiry instant", () => {
    const h = book(5, 7, { hold: true });
    assert.equal(h.status, "held");
    assert.equal(h.holdExpiresAt, new Date(T0 + 600_000).toISOString());
    now = T0 + 599_999;
    assert.equal(status(h.id), "held");
    refuses(409, () => book(5, 6));
    now = T0 + 600_000;
    assert.deepEqual(free(5, 7), [true, true]);
    assert.equal(status(h.id), "expired");
    assert.equal(store.get(h.id).holdExpiresAt, null);
    refuses(409, () => store.confirm(h.id));
    refuses(409, () => store.cancel(h.id));
    book(5, 7);
  });

  test("confirm is idempotent and stops the clock", () => {
    const h = book(5, 7, { hold: true });
    assert.equal(store.confirm(h.id).status, "confirmed");
    assert.equal(store.confirm(h.id).status, "confirmed");
    now = T0 + 10_000_000;
    assert.equal(status(h.id), "confirmed");
  });

  test("restarting does not extend a hold, and it can end while closed", () => {
    const h = book(5, 7, { hold: true });
    const w = book(5, 7, { waitlist: true });
    store.close();
    now = T0 + 3_600_000;
    store = open();
    assert.equal(status(h.id), "expired");
    assert.equal(status(w.id), "confirmed");
  });

  test("a refused request does not undo an expiry", () => {
    const h = book(5, 7, { hold: true });
    now = T0 + 600_000;
    refuses(409, () => store.confirm(h.id));
    refuses(400, () => store.create({}));
    now = T0; // even if asked again "earlier", it is on disk
    assert.equal(status(h.id), "expired");
  });
});

describe("waiting list", () => {
  test("joins only when the nights are taken", () => {
    assert.equal(book(5, 7, { waitlist: true }).status, "confirmed");
    const w = book(6, 9, { waitlist: true });
    assert.equal(w.status, "waiting");
    assert.equal(w.totalPrice, 3 * PRICE);
    assert.equal(w.holdExpiresAt, null);
    assert.deepEqual(free(7, 9), [true, true]);
    refuses(409, () => store.confirm(w.id));
  });

  test("is served oldest first, skipping those that do not fit", () => {
    const owner = book(10, 14);
    const blocker = book(14, 16);
    const tooBig = book(12, 16, { waitlist: true });
    const first = book(10, 12, { waitlist: true });
    const second = book(11, 13, { waitlist: true });
    const third = book(12, 14, { waitlist: true });
    store.cancel(owner.id);
    assert.equal(status(tooBig.id), "waiting");
    assert.equal(status(first.id), "confirmed");
    assert.equal(status(second.id), "waiting");
    assert.equal(status(third.id), "confirmed");
    store.cancel(blocker.id);
    store.cancel(first.id);
    assert.equal(status(tooBig.id), "waiting"); // nights 12-13 are `third`'s now
    assert.equal(status(second.id), "waiting"); // and so is night 12
    store.cancel(third.id);
    // Both now fit on their own; the older one wins.
    assert.equal(status(tooBig.id), "confirmed");
    assert.equal(status(second.id), "waiting");
  });

  test("a move frees nights for the waiting list, all at once", () => {
    const owner = book(10, 14);
    const w = book(10, 12, { waitlist: true });
    store.move(owner.id, { checkIn: d(12), checkOut: d(16) });
    assert.equal(status(w.id), "confirmed");
    refuses(409, () => book(10, 11));
  });

  test("cancelling a hold serves the list; cancelling a waiting place does not", () => {
    const h = book(10, 12, { hold: true });
    const w1 = book(10, 12, { waitlist: true });
    const w2 = book(10, 12, { waitlist: true });
    assert.equal(store.cancel(w1.id).status, "cancelled");
    assert.equal(status(w2.id), "waiting");
    store.cancel(h.id);
    assert.equal(status(w1.id), "cancelled");
    assert.equal(status(w2.id), "confirmed");
  });

  test("holds that end at different times are handled one by one", () => {
    const a = book(10, 11, { hold: true }); // ends first
    now = T0 + 1000;
    const b = book(11, 12, { hold: true }); // ends second
    const both = book(10, 12, { waitlist: true }); // older, needs both
    const one = book(10, 11, { waitlist: true }); // younger, needs only the first
    now = T0 + 10_000_000; // nobody called in between
    assert.equal(status(a.id), "expired");
    assert.equal(status(b.id), "expired");
    // When `a` ended, only `one` fitted, so it got the night.
    assert.equal(status(one.id), "confirmed");
    assert.equal(status(both.id), "waiting");
  });

  test("holds that end at the same instant free their nights together", () => {
    book(10, 11, { hold: true });
    book(11, 12, { hold: true });
    const both = book(10, 12, { waitlist: true });
    const one = book(10, 11, { waitlist: true });
    now = T0 + 600_000;
    assert.equal(status(both.id), "confirmed");
    assert.equal(status(one.id), "waiting");
  });

  test("finds a long waiting stay that only touches the freed night at its end", () => {
    const blocker = book(40, 41);
    const long = book(11, 41, { waitlist: true }); // 30 nights, the longest there is
    const other = book(50, 52);
    const elsewhere = book(50, 52, { waitlist: true });
    assert.equal(long.status, "waiting");
    store.cancel(blocker.id);
    assert.equal(status(long.id), "confirmed");
    assert.equal(status(elsewhere.id), "waiting");
    store.cancel(other.id);
    assert.equal(status(elsewhere.id), "confirmed");
  });

  test("never confirms a check-in in the past, judged at the moment the nights free up", () => {
    // Hold ends today at 12:10, noticed two days later.
    book(0, 2, { hold: true });
    const w = book(0, 2, { waitlist: true });
    now = T0 + 2 * 86_400_000;
    assert.equal(status(w.id), "confirmed");
  });

  test("does not confirm a waiting guest whose check-in has passed", () => {
    const owner = book(0, 3);
    const w = book(0, 3, { waitlist: true });
    now = T0 + 86_400_000;
    store.cancel(owner.id);
    assert.equal(status(w.id), "waiting");
  });

  test("a hold that ends after midnight skips yesterday's check-in", () => {
    now = Date.parse("2027-01-10T23:55:00.000Z");
    book(0, 2, { hold: true });
    const w = book(0, 2, { waitlist: true });
    now += 3_600_000;
    assert.equal(status(w.id), "waiting");
  });
});

describe("changing a booking", () => {
  test("may overlap its own nights and is repriced", () => {
    const b = book(10, 12);
    const moved = store.move(b.id, { checkIn: d(11), checkOut: d(15) });
    assert.equal(moved.id, b.id);
    assert.equal(moved.totalPrice, 4 * PRICE);
    assert.deepEqual(free(10, 15), [true, false, false, false, false]);
  });

  test("a clash or bad request leaves it exactly as it was", () => {
    const b = book(10, 12);
    book(15, 17);
    const before = store.get(b.id);
    refuses(409, () => store.move(b.id, { checkIn: d(14), checkOut: d(16) }));
    refuses(400, () => store.move(b.id, { checkIn: d(-1), checkOut: d(2) }));
    refuses(400, () => store.move(b.id, { checkIn: d(20) }));
    refuses(400, () => store.move(b.id, { checkIn: d(20), checkOut: d(60) }));
    assert.deepEqual(store.get(b.id), before);
    assert.deepEqual(free(10, 13), [false, false, true]);
  });

  test("only confirmed bookings move", () => {
    const h = book(10, 12, { hold: true });
    const w = book(10, 12, { waitlist: true });
    const c = book(20, 22);
    store.cancel(c.id);
    for (const id of [h.id, w.id, c.id]) {
      refuses(409, () => store.move(id, { checkIn: d(30), checkOut: d(31) }));
    }
  });
});

describe("cancelling", () => {
  test("refunds by the number of days to check-in", () => {
    const cases: [number, number][] = [
      [0, 0], [1, 0], [2, 0.5], [6, 0.5], [7, 1], [200, 1],
    ];
    for (const [days, share] of cases) {
      const b = book(days, days + 1);
      const c = store.cancel(b.id);
      assert.equal(c.status, "cancelled");
      assert.equal(c.refundAmount, Math.floor(b.totalPrice * share), `${days} days`);
      assert.deepEqual(store.cancel(b.id), c);
      assert.deepEqual(free(days, days + 1), [true]);
    }
    assert.equal(refundFor(3, 25301), 12650);
  });

  test("holds and waiting places cost nothing", () => {
    const h = book(30, 32, { hold: true });
    const w = book(30, 32, { waitlist: true });
    assert.equal(store.cancel(w.id).refundAmount, 0);
    assert.equal(store.cancel(h.id).refundAmount, 0);
    assert.equal(store.get(h.id).holdExpiresAt, null);
    refuses(409, () => store.confirm(h.id));
  });
});

test("everything survives a restart", () => {
  book(5, 7);
  book(5, 7, { waitlist: true });
  book(8, 9, { hold: true });
  const before = store.list();
  store.close();
  store = open();
  assert.deepEqual(store.list(), before);
});
