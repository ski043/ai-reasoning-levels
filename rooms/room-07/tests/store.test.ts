import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { BookingStore } from "../lib/server/booking-store.ts";
import { BookingError } from "../lib/server/errors.ts";
import { dayOf, formatDate, parseDate } from "../lib/shared/dates.ts";
import { ROOM } from "../lib/shared/room.ts";
import type { Booking } from "../lib/shared/types.ts";

const SECOND = 1000;
const HOUR = 3600 * SECOND;
const DAY = 24 * HOUR;
const NOON = Date.parse("2027-01-10T12:00:00.000Z");

/** A store with a clock the test can turn by hand. Days count from the starting day. */
function setup({ holdSeconds = 600, start = NOON, file = ":memory:" } = {}) {
  const clock = { now: start };
  const open = () => new BookingStore({ file, holdSeconds, clock: () => clock.now });
  const day = (offset: number) => formatDate(dayOf(start) + offset);
  const stay = (from: number, to: number) => ({ checkIn: day(from), checkOut: day(to) });
  return { store: open(), open, clock, day, stay };
}

const status = (store: BookingStore, booking: Booking) => store.get(booking.id).status;

function refuses(code: number, work: () => unknown) {
  assert.throws(work, (error) => error instanceof BookingError && error.status === code);
}

describe("dates", () => {
  test("accepts only real calendar dates", () => {
    assert.equal(formatDate(parseDate("2028-02-29")!), "2028-02-29");
    for (const bad of [
      "2027-02-29", "2027-02-30", "2027-13-01", "2027-00-10", "2027-01-00", "2027-01-32",
      "2027-1-1", "27-01-01", "2027/01/01", "2027-01-01T00:00:00Z", " 2027-01-01", "2027-01-01\n",
      "", "tomorrow", null, undefined, 20270101, {}, [],
    ]) {
      assert.equal(parseDate(bad), null, JSON.stringify(bad));
    }
  });
});

describe("holds", () => {
  test("a hold ends at exactly holdExpiresAt", () => {
    const { store, clock, stay } = setup();
    const held = store.create({ guestName: "A", ...stay(5, 7), hold: true });
    assert.equal(held.status, "held");
    assert.equal(held.holdExpiresAt, new Date(NOON + 600 * SECOND).toISOString());

    clock.now = NOON + 600 * SECOND - 1;
    assert.equal(status(store, held), "held");
    refuses(409, () => store.create({ guestName: "B", ...stay(6, 8) }));

    clock.now += 1;
    const expired = store.get(held.id);
    assert.equal(expired.status, "expired");
    assert.equal(expired.holdExpiresAt, null);
    assert.equal(expired.refundAmount, 0);
    refuses(409, () => store.confirm(held.id));
    refuses(409, () => store.cancel(held.id));
    refuses(409, () => store.move(held.id, stay(9, 10)));
    assert.equal(store.create({ guestName: "B", ...stay(6, 8) }).status, "confirmed");
  });

  test("holds that ran out one after the other are replayed one after the other", () => {
    const { store, clock, stay } = setup();
    // The first hold frees nights 1-2 before the second frees nights 2-3.
    const first = store.create({ guestName: "H1", ...stay(1, 2), hold: true });
    clock.now += 60 * SECOND;
    const second = store.create({ guestName: "H2", ...stay(2, 3), hold: true });
    const both = store.create({ guestName: "both", ...stay(1, 3), waitlist: true });
    const early = store.create({ guestName: "early", ...stay(1, 2), waitlist: true });
    const late = store.create({ guestName: "late", ...stay(2, 3), waitlist: true });

    clock.now += 2 * DAY; // Nobody asked anything in between.
    assert.deepEqual(
      [first, second, both, early, late].map((booking) => status(store, booking)),
      ["expired", "expired", "waiting", "confirmed", "confirmed"],
    );
  });

  test("holds that run out in the same moment free their nights together", () => {
    const { store, clock, stay } = setup();
    store.create({ guestName: "H1", ...stay(1, 2), hold: true });
    store.create({ guestName: "H2", ...stay(2, 3), hold: true });
    const both = store.create({ guestName: "both", ...stay(1, 3), waitlist: true });
    const one = store.create({ guestName: "one", ...stay(1, 2), waitlist: true });
    clock.now += 600 * SECOND;
    assert.equal(status(store, both), "confirmed");
    assert.equal(status(store, one), "waiting");
  });

  test("the waiting list is judged by the day the hold ran out, not the day we notice", () => {
    const start = Date.parse("2027-01-10T23:55:00.000Z");
    const { store, clock, stay } = setup({ start, holdSeconds: 240 });
    store.create({ guestName: "H", ...stay(0, 1), hold: true });
    const tonight = store.create({ guestName: "W", ...stay(0, 1), waitlist: true });
    clock.now = start + 3 * DAY;
    assert.equal(status(store, tonight), "confirmed");
  });

  test("a waiting booking whose check-in has passed is never confirmed", () => {
    const start = Date.parse("2027-01-10T23:55:00.000Z");
    const { store, clock, stay } = setup({ start, holdSeconds: 600 });
    store.create({ guestName: "H", ...stay(0, 2), hold: true });
    const yesterday = store.create({ guestName: "W1", ...stay(0, 1), waitlist: true });
    const today = store.create({ guestName: "W2", ...stay(1, 2), waitlist: true });
    clock.now = start + 600 * SECOND; // 00:05 on the next day
    assert.equal(status(store, yesterday), "waiting");
    assert.equal(status(store, today), "confirmed");
  });

  test("a refused request does not undo the holds that ran out before it", () => {
    const { store, clock, stay } = setup();
    const held = store.create({ guestName: "H", ...stay(1, 2), hold: true });
    const waiting = store.create({ guestName: "W", ...stay(1, 2), waitlist: true });
    clock.now += 600 * SECOND;
    refuses(409, () => store.create({ guestName: "new", ...stay(1, 2) }));
    assert.equal(status(store, held), "expired");
    assert.equal(status(store, waiting), "confirmed");
  });

  test("closing and opening the store changes nothing, and holds keep running", () => {
    const folder = mkdtempSync(join(tmpdir(), "room-"));
    try {
      const { store, open, clock, stay } = setup({ file: join(folder, "bookings.sqlite") });
      store.create({ guestName: "A", ...stay(1, 3) });
      const held = store.create({ guestName: "H", ...stay(4, 6), hold: true });
      store.create({ guestName: "W", ...stay(4, 5), waitlist: true });
      const before = store.list();
      store.close();

      clock.now += 300 * SECOND;
      const again = open();
      assert.deepEqual(again.list(), before);
      again.close();

      clock.now = Date.parse(held.holdExpiresAt!);
      const later = open();
      assert.deepEqual(later.list().map((booking) => booking.status), ["confirmed", "expired", "confirmed"]);
      later.close();
    } finally {
      rmSync(folder, { recursive: true });
    }
  });
});

describe("cancelling", () => {
  test("refunds by whole UTC days until check-in", () => {
    for (const [days, share] of [[30, 1], [8, 1], [7, 1], [6, 0.5], [2, 0.5], [1, 0], [0, 0]] as const) {
      const { store, stay } = setup();
      const booking = store.create({ guestName: "A", ...stay(days, days + 1) });
      const cancelled = store.cancel(booking.id);
      assert.equal(cancelled.status, "cancelled");
      assert.equal(cancelled.refundAmount, Math.floor(booking.totalPrice * share), `${days} days`);
      assert.equal(cancelled.totalPrice, booking.totalPrice);
      assert.deepEqual(store.cancel(booking.id), cancelled, "cancelling twice changes nothing");
    }
  });

  test("refunds nothing for a stay that has begun, a hold, or a waiting place", () => {
    const { store, clock, stay } = setup();
    const begun = store.create({ guestName: "A", ...stay(1, 5) });
    const held = store.create({ guestName: "B", ...stay(20, 22), hold: true });
    const waiting = store.create({ guestName: "C", ...stay(20, 22), waitlist: true });
    assert.equal(store.cancel(waiting.id).refundAmount, 0);
    assert.equal(store.cancel(held.id).refundAmount, 0);
    clock.now += 3 * DAY;
    assert.equal(store.cancel(begun.id).refundAmount, 0);
  });

  test("a second cancel keeps the first refund even when the rules have moved on", () => {
    const { store, clock, stay } = setup();
    const booking = store.create({ guestName: "A", ...stay(7, 9) });
    const cancelled = store.cancel(booking.id);
    clock.now += 6 * DAY;
    assert.deepEqual(store.cancel(booking.id), cancelled);
  });
});

describe("waiting list", () => {
  test("is served oldest first, skipping those that still do not fit", () => {
    const { store, stay } = setup();
    const a = store.create({ guestName: "a", ...stay(10, 12) });
    store.create({ guestName: "b", ...stay(12, 14) });
    const tooLong = store.create({ guestName: "too long", ...stay(10, 13), waitlist: true });
    const first = store.create({ guestName: "first", ...stay(11, 12), waitlist: true });
    const second = store.create({ guestName: "second", ...stay(10, 12), waitlist: true });
    const third = store.create({ guestName: "third", ...stay(10, 11), waitlist: true });
    store.cancel(a.id);
    assert.deepEqual(
      [tooLong, first, second, third].map((booking) => status(store, booking)),
      ["waiting", "confirmed", "waiting", "confirmed"],
    );
  });

  test("a move frees nights for the waiting list at once", () => {
    const { store, stay } = setup();
    const mover = store.create({ guestName: "mover", ...stay(10, 14) });
    const waiting = store.create({ guestName: "waiting", ...stay(10, 12), waitlist: true });
    const moved = store.move(mover.id, stay(12, 17));
    assert.equal(moved.id, mover.id);
    assert.equal(moved.totalPrice, 5 * ROOM.pricePerNight);
    assert.equal(status(store, waiting), "confirmed");
    refuses(409, () => store.create({ guestName: "new", ...stay(10, 11) }));
  });

  test("a refused move changes nothing", () => {
    const { store, stay } = setup();
    const mover = store.create({ guestName: "mover", ...stay(10, 12) });
    store.create({ guestName: "other", ...stay(14, 16) });
    const before = store.list();
    refuses(409, () => store.move(mover.id, stay(12, 15)));
    refuses(400, () => store.move(mover.id, stay(12, 12)));
    refuses(400, () => store.move(mover.id, { checkIn: stay(11, 12).checkIn }));
    refuses(404, () => store.move("nobody", stay(20, 21)));
    assert.deepEqual(store.list(), before);
  });

  test("waitlist books directly when the nights are free", () => {
    const { store, stay } = setup();
    assert.equal(store.create({ guestName: "A", ...stay(1, 2), waitlist: true }).status, "confirmed");
  });
});

/**
 * A second, deliberately simple booking system: plain arrays, every rule written out the
 * long way. Thousands of random days at the hotel must end the same in both.
 */
class PlainHotel {
  bookings: Array<Booking & { hold: number | null }> = [];

  taken(day: number, except?: string) {
    return this.bookings.some(
      (b) =>
        b.id !== except &&
        (b.status === "held" || b.status === "confirmed") &&
        parseDate(b.checkIn)! <= day &&
        day < parseDate(b.checkOut)!,
    );
  }

  free(b: { checkIn: string; checkOut: string }, except?: string) {
    for (let day = parseDate(b.checkIn)!; day < parseDate(b.checkOut)!; day++) {
      if (this.taken(day, except)) return false;
    }
    return true;
  }

  serve(at: number) {
    for (const b of this.bookings) {
      if (b.status === "waiting" && parseDate(b.checkIn)! >= dayOf(at) && this.free(b)) b.status = "confirmed";
    }
  }

  passTime(from: number, to: number, step: number) {
    for (let at = from + step; at <= to; at += step) {
      const out = this.bookings.filter((b) => b.status === "held" && b.hold! <= at);
      for (const b of out) Object.assign(b, { status: "expired", hold: null, holdExpiresAt: null });
      if (out.length) this.serve(at);
    }
  }

  view(): Booking[] {
    return this.bookings.map(({ hold: _hold, ...b }) => b);
  }
}

test("random days at the hotel end the same as in a simple model", () => {
  // Deterministic, so a failure can be replayed.
  let seed = 7;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const pick = (n: number) => Math.floor(random() * n);

  for (let round = 0; round < 60; round++) {
    const step = HOUR / 4; // Everything in this test happens on a quarter of an hour.
    const { store, clock } = setup({ holdSeconds: (1 + pick(8)) * 15 * 60, start: NOON });
    const plain = new PlainHotel();

    for (let turn = 0; turn < 120; turn++) {
      const pause = random() < 0.15 ? pick(300) * step : pick(4) * step;
      plain.passTime(clock.now, clock.now + pause, step);
      clock.now += pause;

      const today = dayOf(clock.now);
      const from = today + pick(12);
      const stay = { checkIn: formatDate(from), checkOut: formatDate(from + 1 + pick(5)) };
      const nights = parseDate(stay.checkOut)! - from;
      const known = plain.bookings[pick(Math.max(1, plain.bookings.length))];
      const action = random();

      if (action < 0.5 || !known) {
        const mode = random();
        const hold = mode < 0.35;
        const waitlist = mode > 0.6;
        const free = plain.free(stay);
        let created: Booking | null = null;
        try {
          created = store.create({ guestName: `g${turn}`, ...stay, hold, waitlist });
        } catch (error) {
          assert.ok(error instanceof BookingError && error.status === 409);
        }
        assert.equal(created !== null, free || waitlist);
        if (created) {
          assert.equal(created.status, !free ? "waiting" : hold ? "held" : "confirmed");
          assert.equal(created.totalPrice, nights * ROOM.pricePerNight);
          plain.bookings.push({ ...created, hold: created.holdExpiresAt ? Date.parse(created.holdExpiresAt) : null });
        }
      } else if (action < 0.65) {
        const ok = known.status === "held" || known.status === "confirmed";
        if (ok) {
          Object.assign(known, { status: "confirmed", hold: null, holdExpiresAt: null });
          store.confirm(known.id);
        } else {
          refuses(409, () => store.confirm(known.id));
        }
      } else if (action < 0.82) {
        if (known.status === "confirmed" && plain.free(stay, known.id)) {
          Object.assign(known, stay, { totalPrice: nights * ROOM.pricePerNight });
          plain.serve(clock.now);
          store.move(known.id, stay);
        } else {
          refuses(409, () => store.move(known.id, stay));
        }
      } else if (known.status === "expired") {
        refuses(409, () => store.cancel(known.id));
      } else {
        if (known.status !== "cancelled") {
          const left = parseDate(known.checkIn)! - today;
          const share = left >= 7 ? 1 : left >= 2 ? 0.5 : 0;
          const refundAmount = known.status === "confirmed" ? Math.floor(known.totalPrice * share) : 0;
          const freed = known.status !== "waiting";
          Object.assign(known, { status: "cancelled", hold: null, holdExpiresAt: null, refundAmount });
          if (freed) plain.serve(clock.now);
        }
        store.cancel(known.id);
      }

      assert.deepEqual(store.list(), plain.view(), `round ${round}, turn ${turn}`);
      const window = store.availability({ from: today - 5, to: today + 20 });
      for (const night of window) {
        assert.equal(night.available, !plain.taken(parseDate(night.date)!), night.date);
      }
    }
    store.close();
  }
});
