// Confirming, moving, cancelling, holds and the waiting list.
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { checkHotel } from "./support/invariants.ts";
import { DAY, MINUTE, refusal, SECOND, TestHotel } from "./support/testHotel.ts";

let hotel: TestHotel;
/** Every test opens its hotel here, and the hotel must be in order when the test is over. */
const openHotel = (startTime?: string) => (hotel = new TestHotel(startTime));
afterEach(() => checkHotel(hotel));

describe("confirming", () => {
  test("turns a hold into a booking that no longer runs out", () => {
    openHotel();
    const held = hotel.hold("Ada", "2027-03-01", "2027-03-03");
    const confirmed = hotel.bookings.confirm(held.id);
    assert.deepEqual(confirmed, { ...held, status: "confirmed", holdExpiresAt: null });
    assert.deepEqual(hotel.bookings.confirm(held.id), confirmed, "confirming twice changes nothing");
    hotel.time += DAY;
    assert.deepEqual(hotel.bookings.get(held.id), confirmed);
  });

  test("is refused for waiting, cancelled and expired bookings", () => {
    openHotel();
    const held = hotel.hold("Ada", "2027-03-01", "2027-03-03");
    const waiting = hotel.wait("Bob", "2027-03-01", "2027-03-03");
    const cancelled = hotel.bookings.cancel(hotel.book("Cy", "2027-03-05", "2027-03-06").id);
    assert.throws(() => hotel.bookings.confirm(waiting.id), refusal("conflict", /waiting list/));
    assert.throws(() => hotel.bookings.confirm(cancelled.id), refusal("conflict", /cancelled/));
    hotel.time += 600 * SECOND;
    assert.throws(() => hotel.bookings.confirm(held.id), refusal("conflict", /run out/));
    assert.equal(hotel.summary(), "Ada: expired, Bob: confirmed, Cy: cancelled");
  });
});

describe("moving", () => {
  test("changes dates and price, also when the new stay overlaps the old one", () => {
    openHotel();
    const booking = hotel.book("Ada", "2027-03-01", "2027-03-04");
    const moved = hotel.bookings.move(booking.id, { checkIn: "2027-03-02", checkOut: "2027-03-06" });
    assert.deepEqual(moved, { ...booking, checkIn: "2027-03-02", checkOut: "2027-03-06", totalPrice: 4 * 42_000 });
    assert.deepEqual(hotel.bookings.move(booking.id, { checkIn: "2027-03-02", checkOut: "2027-03-06" }), moved);
    assert.equal(hotel.bookings.availability("2027-03-01", "2027-03-02")[0].available, true);
  });

  test("only looks at the two dates", () => {
    openHotel();
    const booking = hotel.book("Ada", "2027-03-01", "2027-03-04");
    const dates = { checkIn: "2027-03-02", checkOut: "2027-03-03" };
    const moved = hotel.bookings.move(booking.id, { ...dates, guestName: "", status: "held", totalPrice: 0, hold: "x" });
    assert.deepEqual(moved, { ...booking, ...dates, totalPrice: 42_000 });
  });

  test("leaves the booking alone when another guest has the nights", () => {
    openHotel();
    const booking = hotel.book("Ada", "2027-03-01", "2027-03-04");
    hotel.hold("Bob", "2027-03-05", "2027-03-06");
    assert.throws(
      () => hotel.bookings.move(booking.id, { checkIn: "2027-03-03", checkOut: "2027-03-07" }),
      refusal("conflict", /5 March 2027/),
    );
    assert.deepEqual(hotel.bookings.get(booking.id), booking);
  });

  test("checks the request first, then the booking, then its status", () => {
    openHotel();
    const held = hotel.hold("Ada", "2027-03-01", "2027-03-04");
    const valid = { checkIn: "2027-03-02", checkOut: "2027-03-06" };
    const wrongBodies = [
      null, [], {}, { checkIn: "2027-03-02" }, { checkOut: "2027-03-02" }, { checkIn: "2027-03-02", checkOut: "2027-03-02" },
      { checkIn: "2027-03-02", checkOut: "2027-04-02" }, { checkIn: "2027-02-28", checkOut: "2027-03-02" },
    ];
    for (const body of wrongBodies) {
      assert.throws(() => hotel.bookings.move("nobody", body), refusal("invalid"));
      assert.throws(() => hotel.bookings.move(held.id, body), refusal("invalid"));
    }
    assert.throws(() => hotel.bookings.move("nobody", valid), refusal("notFound"));
    assert.throws(() => hotel.bookings.move(held.id, valid), refusal("conflict", /hold/));
  });

  test("is refused unless the booking is confirmed", () => {
    openHotel();
    const later = { checkIn: "2027-04-01", checkOut: "2027-04-02" };
    const held = hotel.hold("Held", "2027-03-01", "2027-03-02");
    const waiting = hotel.wait("Waiting", "2027-03-01", "2027-03-02");
    const cancelled = hotel.bookings.cancel(hotel.book("Cancelled", "2027-03-05", "2027-03-06").id);
    for (const booking of [held, waiting, cancelled]) {
      assert.throws(() => hotel.bookings.move(booking.id, later), refusal("conflict"));
      assert.deepEqual(hotel.bookings.get(booking.id), booking);
    }
    hotel.time += 600 * SECOND;
    assert.throws(() => hotel.bookings.move(held.id, later), refusal("conflict", /run out/));
  });

  test("gives the old nights to the waiting list", () => {
    openHotel();
    const booking = hotel.book("Ada", "2027-03-01", "2027-03-05");
    hotel.wait("Overlaps the new stay", "2027-03-01", "2027-03-04");
    hotel.wait("Fits", "2027-03-01", "2027-03-03");
    hotel.bookings.move(booking.id, { checkIn: "2027-03-03", checkOut: "2027-03-06" });
    assert.equal(hotel.summary(), "Ada: confirmed, Overlaps the new stay: waiting, Fits: confirmed");
  });
});

describe("cancelling", () => {
  test("refunds by the number of days until check-in", () => {
    const refunds: [checkIn: string, checkOut: string, refund: number][] = [
      ["2027-03-01", "2027-03-02", 0],
      ["2027-03-02", "2027-03-03", 0],
      ["2027-03-03", "2027-03-04", 21_000],
      ["2027-03-07", "2027-03-10", 63_000],
      ["2027-03-08", "2027-03-11", 126_000],
      ["2028-03-08", "2028-03-09", 42_000],
    ];
    for (const time of ["2027-03-01T00:00:00.000Z", "2027-03-01T23:59:59.999Z"]) {
      openHotel(time);
      for (const [checkIn, checkOut, refund] of refunds) {
        const booking = hotel.book("Ada", checkIn, checkOut);
        const cancelled = hotel.bookings.cancel(booking.id);
        assert.deepEqual(cancelled, { ...booking, status: "cancelled", refundAmount: refund });
      }
    }
  });

  test("refunds nothing for a stay that has begun, a hold or a waiting booking", () => {
    openHotel();
    const booking = hotel.book("Ada", "2027-03-02", "2027-03-20");
    const held = hotel.hold("Bob", "2027-04-01", "2027-04-02");
    const waiting = hotel.wait("Cy", "2027-04-01", "2027-04-02");
    assert.equal(hotel.bookings.cancel(waiting.id).refundAmount, 0);
    assert.deepEqual(hotel.bookings.cancel(held.id), { ...held, status: "cancelled", holdExpiresAt: null });
    hotel.time += 5 * DAY;
    assert.equal(hotel.bookings.cancel(booking.id).refundAmount, 0);
  });

  test("changes nothing the second time, however late", () => {
    openHotel();
    const booking = hotel.book("Ada", "2027-03-20", "2027-03-22");
    const cancelled = hotel.bookings.cancel(booking.id);
    hotel.book("Bob", "2027-03-20", "2027-03-22");
    hotel.time += 18 * DAY;
    assert.deepEqual(hotel.bookings.cancel(booking.id), cancelled);
    assert.equal(hotel.summary(), "Ada: cancelled, Bob: confirmed");
  });

  test("is refused for an expired hold", () => {
    openHotel();
    const held = hotel.hold("Ada", "2027-03-20", "2027-03-22");
    hotel.time += 600 * SECOND;
    assert.throws(() => hotel.bookings.cancel(held.id), refusal("conflict"));
    assert.equal(hotel.bookings.get(held.id).status, "expired");
  });

  test("refunds a moved booking by its new dates", () => {
    openHotel();
    const booking = hotel.book("Ada", "2027-03-03", "2027-03-04");
    hotel.bookings.move(booking.id, { checkIn: "2027-03-20", checkOut: "2027-03-23" });
    assert.equal(hotel.bookings.cancel(booking.id).refundAmount, 126_000);
  });
});

describe("a hold", () => {
  test("ends at its exact millisecond, for every kind of request", () => {
    openHotel();
    hotel.holdSeconds = 2.5;
    const held = hotel.hold("Ada", "2027-03-01", "2027-03-02");
    assert.equal(held.holdExpiresAt, "2027-03-01T12:00:02.500Z");
    hotel.time += 2499;
    assert.deepEqual(hotel.bookings.get(held.id), held);
    assert.equal(hotel.bookings.availability("2027-03-01", "2027-03-02")[0].available, false);
    hotel.time += 1;
    assert.equal(hotel.bookings.availability("2027-03-01", "2027-03-02")[0].available, true);
    assert.deepEqual(hotel.bookings.get(held.id), { ...held, status: "expired", holdExpiresAt: null });
    assert.equal(hotel.book("Bob", "2027-03-01", "2027-03-02").status, "confirmed");
  });

  test("keeps its end when HOLD_SECONDS changes later", () => {
    openHotel();
    const held = hotel.hold("Ada", "2027-03-01", "2027-03-02", 60);
    hotel.holdSeconds = 9999;
    hotel.time += 60 * SECOND;
    assert.equal(hotel.bookings.get(held.id).status, "expired");
  });

  test("may last no time at all or nearly forever", () => {
    openHotel();
    const brief = hotel.hold("Ada", "2027-03-01", "2027-03-02", 0);
    assert.equal(brief.status, "held");
    assert.equal(hotel.bookings.get(brief.id).status, "expired");
    const endless = hotel.hold("Bob", "2027-03-01", "2027-03-02", 1e300);
    assert.equal(endless.holdExpiresAt, "9999-12-31T23:59:59.999Z");
  });

  test("ends for good even if the request that notices it is refused", () => {
    openHotel();
    const held = hotel.hold("Ada", "2027-03-01", "2027-03-02");
    hotel.wait("Bob", "2027-03-01", "2027-03-02");
    hotel.time += 600 * SECOND;
    assert.throws(() => hotel.book("Cy", "2027-03-01", "2027-03-02"), refusal("conflict"));
    hotel.time -= 5 * SECOND; // Somebody corrects the server's clock.
    assert.equal(hotel.bookings.get(held.id).status, "expired");
    assert.equal(hotel.summary(), "Ada: expired, Bob: confirmed");
  });
});

describe("the waiting list", () => {
  test("is served from oldest to newest and skips those who do not fit", () => {
    openHotel();
    const early = hotel.book("Early", "2027-03-01", "2027-03-04");
    const late = hotel.book("Late", "2027-03-04", "2027-03-06");
    hotel.wait("All of it", "2027-03-01", "2027-03-06");
    hotel.wait("Middle", "2027-03-02", "2027-03-04");
    hotel.wait("Start", "2027-03-01", "2027-03-02");
    hotel.wait("Start again", "2027-03-01", "2027-03-02");
    hotel.bookings.cancel(early.id);
    assert.equal(
      hotel.summary(),
      "Early: cancelled, Late: confirmed, All of it: waiting, Middle: confirmed, Start: confirmed, Start again: waiting",
    );
    const middle = hotel.bookings.list()[3];
    const start = hotel.bookings.list()[4];
    hotel.bookings.cancel(late.id);
    hotel.bookings.cancel(middle.id);
    hotel.bookings.cancel(start.id);
    assert.equal(hotel.bookings.list()[2].status, "confirmed", "the oldest kept its place");
    assert.equal(hotel.bookings.list()[5].status, "waiting");
  });

  test("comes before new guests when a hold runs out", () => {
    openHotel();
    hotel.hold("Ada", "2027-03-01", "2027-03-03");
    const waiting = hotel.wait("Bob", "2027-03-02", "2027-03-04");
    hotel.time += 600 * SECOND;
    assert.throws(() => hotel.book("Cy", "2027-03-03", "2027-03-04"), refusal("conflict"));
    assert.deepEqual(hotel.bookings.get(waiting.id), { ...waiting, status: "confirmed" });
    assert.equal(hotel.wait("Dee", "2027-03-01", "2027-03-02").status, "confirmed");
  });

  test("comes before new guests when a booking is cancelled", () => {
    openHotel();
    const booking = hotel.book("Ada", "2027-03-01", "2027-03-03");
    hotel.wait("Bob", "2027-03-01", "2027-03-03");
    hotel.bookings.cancel(booking.id);
    assert.throws(() => hotel.book("Cy", "2027-03-01", "2027-03-03"), refusal("conflict"));
  });

  test("handles each hold at its own moment when several have run out", () => {
    openHotel();
    hotel.hold("Second to end", "2027-03-05", "2027-03-07", 200);
    hotel.hold("First to end", "2027-03-03", "2027-03-05", 100);
    hotel.wait("Both", "2027-03-03", "2027-03-07");
    hotel.wait("Only the first", "2027-03-04", "2027-03-05");
    hotel.time += 5 * DAY;
    // The first hold sets free what "Only the first" needs, while "Both" still has to wait for the second one.
    assert.equal(
      hotel.summary(),
      "Second to end: expired, First to end: expired, Both: waiting, Only the first: confirmed",
    );
  });

  test("treats holds that end together as one", () => {
    openHotel();
    hotel.hold("A", "2027-03-03", "2027-03-05", 100);
    hotel.hold("B", "2027-03-05", "2027-03-07", 100);
    hotel.wait("Both", "2027-03-03", "2027-03-07");
    hotel.wait("Only the first", "2027-03-04", "2027-03-05");
    hotel.time += 100 * SECOND;
    assert.equal(hotel.summary(), "A: expired, B: expired, Both: confirmed, Only the first: waiting");
  });

  test("never confirms a stay that should have begun before today", () => {
    openHotel("2027-03-01T23:50:00.000Z");
    hotel.hold("Ada", "2027-03-01", "2027-03-04", 10 * 60);
    hotel.wait("Yesterday", "2027-03-01", "2027-03-02");
    hotel.wait("Today", "2027-03-02", "2027-03-03");
    hotel.time += 10 * MINUTE; // Exactly midnight, so "today" is already 2 March.
    assert.equal(hotel.summary(), "Ada: expired, Yesterday: waiting, Today: confirmed");
    const yesterday = hotel.bookings.list()[1];
    assert.equal(hotel.bookings.cancel(yesterday.id).status, "cancelled");
  });

  test("goes by the date of the hold's end, not by the date when somebody notices", () => {
    openHotel("2027-03-01T12:00:00.000Z");
    hotel.hold("Ada", "2027-03-01", "2027-03-04", 60);
    hotel.wait("Bob", "2027-03-01", "2027-03-02");
    hotel.time += 40 * DAY;
    assert.equal(hotel.summary(), "Ada: expired, Bob: confirmed");
  });

  test("does not confirm a passed stay when its nights are cancelled", () => {
    openHotel();
    const booking = hotel.book("Ada", "2027-03-01", "2027-03-10");
    hotel.wait("Passed", "2027-03-02", "2027-03-04");
    hotel.wait("Ahead", "2027-03-05", "2027-03-06");
    hotel.time += 3 * DAY;
    hotel.bookings.cancel(booking.id);
    assert.equal(hotel.summary(), "Ada: cancelled, Passed: waiting, Ahead: confirmed");
  });

  test("lets a guest leave it without disturbing the others", () => {
    openHotel();
    hotel.book("Ada", "2027-03-01", "2027-03-03");
    const waiting = hotel.wait("Bob", "2027-03-01", "2027-03-03");
    hotel.wait("Cy", "2027-03-02", "2027-03-04");
    assert.equal(hotel.bookings.cancel(waiting.id).status, "cancelled");
    assert.equal(hotel.summary(), "Ada: confirmed, Bob: cancelled, Cy: waiting");
  });
});
