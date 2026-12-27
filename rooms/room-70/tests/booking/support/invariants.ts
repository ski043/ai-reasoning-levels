import assert from "node:assert/strict";
import { datesBetween, utcDateOf } from "../../../lib/booking/dates.ts";
import type { Booking } from "../../../lib/booking/types.ts";
import type { TestHotel } from "./testHotel.ts";

const PRICE_PER_NIGHT = 42_000;

/** What has to be true for any list of bookings at any time. `now` is the moment the list was read. */
export function checkBookings(bookings: readonly Booking[], now: number): void {
  const owners = new Map<string, string>();
  for (const booking of bookings) {
    const nights = datesBetween(booking.checkIn, booking.checkOut);
    assert.equal(booking.totalPrice, nights.length * PRICE_PER_NIGHT);
    assert.ok(nights.length >= 1 && nights.length <= 30);

    if (booking.status === "held") assert.ok(Date.parse(booking.holdExpiresAt!) > now, "a hold is shown after its end");
    else assert.equal(booking.holdExpiresAt, null);
    if (booking.status !== "cancelled") assert.equal(booking.refundAmount, 0);

    if (booking.status === "held" || booking.status === "confirmed") {
      for (const night of nights) {
        assert.ok(!owners.has(night), `${night} is given to both ${owners.get(night)} and ${booking.id}`);
        owners.set(night, booking.id);
      }
    }
  }
  for (const booking of bookings) {
    if (booking.status !== "waiting" || booking.checkIn < utcDateOf(now)) continue;
    const nights = datesBetween(booking.checkIn, booking.checkOut);
    assert.ok(nights.some((night) => owners.has(night)), `${booking.id} waits although all its nights are free`);
  }
}

/** Checks the public view and also that the table of taken nights agrees with it. */
export function checkHotel(hotel: TestHotel): void {
  const bookings = hotel.bookings.list();
  checkBookings(bookings, hotel.time);

  const expected = bookings
    .filter(({ status }) => status === "held" || status === "confirmed")
    .flatMap((booking) => datesBetween(booking.checkIn, booking.checkOut).map((night) => `${night} ${booking.id}`))
    .sort();
  const stored = hotel.database
    .prepare("SELECT night || ' ' || id AS entry FROM nights JOIN bookings ON seq = booking ORDER BY night")
    .all() as { entry: string }[];
  assert.deepEqual(stored.map(({ entry }) => entry), expected);
}
