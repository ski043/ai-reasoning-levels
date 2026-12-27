// Which requests are accepted, and what a new booking looks like.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { parseHoldSeconds } from "../../lib/booking/server.ts";
import { readableNights } from "../../lib/booking/wording.ts";
import { refusal, TestHotel } from "./support/testHotel.ts";

const VALID = { guestName: "Ada Lovelace", checkIn: "2027-03-01", checkOut: "2027-03-04" };

describe("a new booking", () => {
  test("is confirmed and has exactly the fields of the API", () => {
    const { id, ...rest } = new TestHotel().bookings.create(VALID);
    assert.match(id, /^[0-9a-f-]{36}$/);
    assert.deepEqual(rest, {
      ...VALID,
      totalPrice: 126_000,
      status: "confirmed",
      holdExpiresAt: null,
      refundAmount: 0,
    });
  });

  test("ignores fields that are not up to the guest", () => {
    const booking = new TestHotel().bookings.create({
      ...VALID,
      id: "mine",
      totalPrice: 1,
      pricePerNight: 1,
      status: "waiting",
      holdExpiresAt: "2030-01-01T00:00:00.000Z",
      refundAmount: 99,
    });
    assert.notEqual(booking.id, "mine");
    assert.equal(booking.totalPrice, 126_000);
    assert.equal(booking.status, "confirmed");
    assert.equal(booking.holdExpiresAt, null);
    assert.equal(booking.refundAmount, 0);
  });

  test("keeps every character of the guest's name, but not the spaces around it", () => {
    const names = ["  Ada  ", "O'Brien \"Bobby\"; DROP TABLE bookings;--", "a\0b", "\ud800", "👩‍👩‍👧 Zoë", "山田太郎", "a\nb\\u0041"];
    const hotel = new TestHotel();
    names.forEach((guestName, index) => {
      const checkIn = `2027-04-${10 + index}`;
      const booking = hotel.bookings.create({ guestName, checkIn, checkOut: `2027-04-${11 + index}` });
      assert.equal(booking.guestName, guestName.trim());
      assert.equal(hotel.bookings.get(booking.id).guestName, guestName.trim());
    });
  });

  test("accepts names of 1 to 100 characters", () => {
    for (const guestName of ["A", "x".repeat(100), "🐈".repeat(100), ` ${"x".repeat(100)}\t`]) {
      assert.equal(new TestHotel().bookings.create({ ...VALID, guestName }).guestName, guestName.trim());
    }
    for (const guestName of ["", "   ", "\n\t", "x".repeat(101), "🐈".repeat(101), 7, null, undefined, ["Ada"], {}]) {
      assert.throws(() => new TestHotel().bookings.create({ ...VALID, guestName }), refusal("invalid", /name/));
    }
  });

  test("needs real dates in the right form", () => {
    const wrongDates = [
      "2027-02-29", "2027-04-31", "2027-13-01", "2027-00-10", "2027-03-00", "2027-3-1", "27-03-01", "2027/03/01",
      "2027-03-01T00:00:00Z", " 2027-03-01", "2027-03-01\n", "+002027-03-01", "tomorrow", "", 20270301, null, undefined,
      ["2027-03-01"], {}, true,
    ];
    for (const wrong of wrongDates) {
      assert.throws(() => new TestHotel().bookings.create({ ...VALID, checkIn: wrong }), refusal("invalid", /check-in date/));
      assert.throws(() => new TestHotel().bookings.create({ ...VALID, checkOut: wrong }), refusal("invalid", /check-out date/));
    }
    const leapDay = new TestHotel().book("Ada", "2028-02-28", "2028-03-01");
    assert.equal(leapDay.totalPrice, 2 * 42_000);
  });

  test("lasts 1 to 30 nights", () => {
    assert.equal(new TestHotel().book("Ada", "2027-03-01", "2027-03-02").totalPrice, 42_000);
    assert.equal(new TestHotel().book("Ada", "2027-03-01", "2027-03-31").totalPrice, 30 * 42_000);
    for (const checkOut of ["2027-04-01", "2028-03-01", "2027-03-01", "2027-02-28"]) {
      assert.throws(() => new TestHotel().book("Ada", "2027-03-01", checkOut), refusal("invalid"));
    }
  });

  test("starts today or later, by the UTC calendar", () => {
    const hotel = new TestHotel("2027-03-01T23:59:59.999Z");
    assert.throws(() => hotel.book("Ada", "2027-02-28", "2027-03-05"), refusal("invalid", /past/));
    assert.equal(hotel.book("Ada", "2027-03-01", "2027-03-02").status, "confirmed");
    hotel.setTime("2027-03-02T00:00:00.000Z");
    assert.throws(() => hotel.book("Bob", "2027-03-01", "2027-03-05"), refusal("invalid", /past/));
  });

  test("needs booleans for hold and waitlist, and not both of them", () => {
    for (const wrong of ["true", 1, 0, null, "", {}]) {
      assert.throws(() => new TestHotel().bookings.create({ ...VALID, hold: wrong }), refusal("invalid", /hold/));
      assert.throws(() => new TestHotel().bookings.create({ ...VALID, waitlist: wrong }), refusal("invalid", /waitlist/));
    }
    assert.throws(() => new TestHotel().bookings.create({ ...VALID, hold: true, waitlist: true }), refusal("invalid"));
    assert.equal(new TestHotel().bookings.create({ ...VALID, hold: false, waitlist: false }).status, "confirmed");
    assert.equal(new TestHotel().bookings.create({ ...VALID, hold: false, waitlist: true }).status, "confirmed");
    assert.equal(new TestHotel().bookings.create({ ...VALID, hold: true, waitlist: false }).status, "held");
  });

  test("needs a JSON object", () => {
    for (const body of [null, undefined, [], [VALID], "text", 5, true]) {
      assert.throws(() => new TestHotel().bookings.create(body), refusal("invalid"));
    }
  });

  test("is refused if any night is taken, and says which", () => {
    const hotel = new TestHotel();
    hotel.book("Ada", "2027-03-05", "2027-03-07");
    assert.throws(() => hotel.book("Bob", "2027-03-04", "2027-03-06"), refusal("conflict", /night of 5 March 2027\./));
    assert.throws(() => hotel.hold("Bob", "2027-03-01", "2027-03-31"), refusal("conflict", /5 March 2027 to 6 March 2027/));
    assert.equal(hotel.book("Bob", "2027-03-03", "2027-03-05").status, "confirmed", "ends when Ada arrives");
    assert.equal(hotel.book("Cy", "2027-03-07", "2027-03-08").status, "confirmed", "starts when Ada leaves");
    assert.equal(hotel.summary(), "Ada: confirmed, Bob: confirmed, Cy: confirmed");
  });
});

describe("reading", () => {
  test("lists bookings of every status in the order of creation", () => {
    const hotel = new TestHotel();
    const held = hotel.hold("Held", "2027-04-01", "2027-04-02");
    hotel.book("Confirmed", "2027-03-01", "2027-03-02");
    const cancelled = hotel.book("Cancelled", "2027-05-01", "2027-05-02");
    hotel.wait("Waiting", "2027-03-01", "2027-03-02");
    hotel.bookings.cancel(cancelled.id);
    hotel.time += 600_000;
    assert.equal(hotel.summary(), "Held: expired, Confirmed: confirmed, Cancelled: cancelled, Waiting: waiting");
    assert.deepEqual(hotel.bookings.get(held.id), hotel.bookings.list()[0]);
  });

  test("does not know ids that were never given out", () => {
    const hotel = new TestHotel();
    for (const id of ["", "1", "nobody", "a\0b", "' OR 1=1 --"]) {
      assert.throws(() => hotel.bookings.get(id), refusal("notFound"));
      assert.throws(() => hotel.bookings.confirm(id), refusal("notFound"));
      assert.throws(() => hotel.bookings.cancel(id), refusal("notFound"));
      assert.throws(() => hotel.bookings.move(id, { checkIn: "2027-03-01", checkOut: "2027-03-02" }), refusal("notFound"));
    }
  });

  test("tells for each night whether it is available", () => {
    const hotel = new TestHotel();
    hotel.book("Ada", "2027-03-02", "2027-03-03");
    hotel.hold("Bob", "2027-03-04", "2027-03-05");
    hotel.wait("Cy", "2027-03-01", "2027-03-05");
    hotel.bookings.cancel(hotel.book("Dee", "2027-03-05", "2027-03-06").id);
    const nights = hotel.bookings.availability("2027-02-28", "2027-03-07");
    assert.deepEqual(
      nights.map(({ date, available }) => `${date} ${available ? "free" : "taken"}`),
      [
        "2027-02-28 free", "2027-03-01 free", "2027-03-02 taken", "2027-03-03 free",
        "2027-03-04 taken", "2027-03-05 free", "2027-03-06 free",
      ],
    );
    hotel.setTime("2027-06-01T00:00:00.000Z");
    assert.equal(hotel.bookings.availability("2027-03-02", "2027-03-03")[0].available, false, "the past stays as it was");
  });

  test("checks the range of nights", () => {
    const { bookings } = new TestHotel();
    assert.deepEqual(bookings.availability("2027-03-01", "2027-03-01"), []);
    assert.equal(bookings.availability("2027-01-01", "2028-01-01").length, 365);
    assert.throws(() => bookings.availability("2027-03-02", "2027-03-01"), refusal("invalid"));
    assert.throws(() => bookings.availability(null, "2027-03-01"), refusal("invalid", /from/));
    assert.throws(() => bookings.availability("2027-03-01", "2027-02-30"), refusal("invalid", /to/));
    assert.equal(bookings.availability("2027-01-01", "2574-08-01").length, 200_000);
    assert.throws(() => bookings.availability("2027-01-01", "2574-08-02"), refusal("invalid", /at most/));
    assert.throws(() => bookings.availability("0001-01-01", "9999-12-31"), refusal("invalid", /at most/));
  });
});

test("HOLD_SECONDS is any number from 0 upwards, otherwise 600", () => {
  for (const [value, expected] of [["2", 2], ["0", 0], ["0.25", 0.25], [" 30 ", 30], ["1e3", 1000]] as const) {
    assert.equal(parseHoldSeconds(value), expected);
  }
  for (const value of [undefined, "", "  ", "-1", "ten", "5s", "Infinity", "NaN"]) assert.equal(parseHoldSeconds(value), 600);
});

test("nights are put into words", () => {
  assert.equal(readableNights(["2027-03-02"]), "the night of 2 March 2027");
  assert.equal(
    readableNights(["2027-02-27", "2027-02-28", "2027-03-01", "2027-03-05", "2027-03-07"]),
    "the nights of 27 February 2027 to 1 March 2027, 5 March 2027 and 7 March 2027",
  );
});
